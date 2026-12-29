/**
 * analyticsEngine.ts
 *
 * Faithful TypeScript port of VisionQueue's session counting, occupancy,
 * crowd analytics (debounced tiering + trend), and debounced alert engine.
 */

import {
  AlertRecord,
  CapacityState,
  CountsTelemetry,
  CrowdLevel,
  CrowdTelemetry,
  CrowdTrend,
  OccupancyTelemetry,
  TrackItem,
} from '../types/contracts';

const CROWD_ORDER: CrowdLevel[] = ['LOW', 'MODERATE', 'HIGH', 'CRITICAL'];

export interface AnalyticsEngineOptions {
  capacity?: number | null;
  debounceFrames?: number;
  trendWindowSize?: number;
  trendMinDelta?: number;
  alertDebounceSeconds?: number;
  alertClearSeconds?: number;
}

export class BrowserAnalyticsEngine {
  private seenTrackIds = new Set<number>();
  private capacity: number | null;
  private readonly debounceFrames: number;
  private readonly trendWindowSize: number;
  private readonly trendMinDelta: number;
  private readonly alertDebounceSeconds: number;
  private readonly alertClearSeconds: number;

  private debouncedLevel: CrowdLevel = 'LOW';
  private pendingLevel: CrowdLevel = 'LOW';
  private pendingLevelFrames: number = 0;

  private countHistory: number[] = [];
  private peakCount: number = 0;
  private peakOccupancyPercent: number | null = null;
  private peakTimestamp: number | null = null;

  // Alert hysteresis state
  private criticalActive: AlertRecord | null = null;
  private criticalOnSince: number | null = null;
  private criticalOffSince: number | null = null;

  private failureActive: AlertRecord | null = null;
  private failureOnSince: number | null = null;
  private failureOffSince: number | null = null;
  private alertSeq: number = 0;

  constructor(options: AnalyticsEngineOptions = {}) {
    this.capacity = options.capacity ?? null;
    this.debounceFrames = options.debounceFrames ?? 3;
    this.trendWindowSize = options.trendWindowSize ?? 12;
    this.trendMinDelta = options.trendMinDelta ?? 1;
    this.alertDebounceSeconds = options.alertDebounceSeconds ?? 1.5;
    this.alertClearSeconds = options.alertClearSeconds ?? 1.5;
  }

  public setCapacity(capacity: number | null): void {
    this.capacity = capacity !== null && capacity > 0 ? Math.floor(capacity) : null;
  }

  public update(
    tracks: TrackItem[],
    timestampSec: number,
    options: { cameraOffline?: boolean; detectionFailed?: boolean } = {}
  ): {
    counts: CountsTelemetry;
    occupancy: OccupancyTelemetry;
    crowd: CrowdTelemetry;
    alerts: AlertRecord[];
  } {
    for (const t of tracks) {
      this.seenTrackIds.add(t.track_id);
    }

    const current = tracks.length;
    const totalInstances = this.seenTrackIds.size;

    const counts: CountsTelemetry = {
      current,
      track_instances: totalInstances,
      unique_session_approx: totalInstances,
      entries: 0,
      exits: 0,
      net_count: 0,
    };

    const capacityState: CapacityState = this.capacity !== null ? 'SET' : 'NOT_SET';
    const occPercent =
      this.capacity !== null && this.capacity > 0
        ? Math.round((current / this.capacity) * 1000) / 10
        : null;

    const occupancy: OccupancyTelemetry = {
      capacity: this.capacity,
      capacity_state: capacityState,
      percent: occPercent,
    };

    // Peak tracking
    if (current > this.peakCount) {
      this.peakCount = current;
      this.peakOccupancyPercent = occPercent;
      this.peakTimestamp = timestampSec;
    }

    // Raw crowd level
    const rawLevel = this.computeRawLevel(current, occPercent);
    if (rawLevel === this.debouncedLevel) {
      this.pendingLevel = rawLevel;
      this.pendingLevelFrames = 0;
    } else if (rawLevel === this.pendingLevel) {
      this.pendingLevelFrames++;
      if (this.pendingLevelFrames >= this.debounceFrames) {
        this.debouncedLevel = rawLevel;
        this.pendingLevelFrames = 0;
      }
    } else {
      this.pendingLevel = rawLevel;
      this.pendingLevelFrames = 1;
    }

    // Trend calculation
    this.countHistory.push(current);
    if (this.countHistory.length > this.trendWindowSize) {
      this.countHistory.shift();
    }
    const trend = this.computeTrend();

    const crowd: CrowdTelemetry = {
      level: this.debouncedLevel,
      raw_level: rawLevel,
      trend,
      peak_count: this.peakCount,
      peak_occupancy_percent: this.peakOccupancyPercent,
      peak_timestamp: this.peakTimestamp,
    };

    // Alerts with symmetric debounce/clear hysteresis
    const alerts = this.updateAlerts(
      this.debouncedLevel,
      Boolean(options.cameraOffline),
      Boolean(options.detectionFailed),
      timestampSec
    );

    return { counts, occupancy, crowd, alerts };
  }

  public reset(): void {
    this.seenTrackIds.clear();
    this.debouncedLevel = 'LOW';
    this.pendingLevel = 'LOW';
    this.pendingLevelFrames = 0;
    this.countHistory = [];
    this.peakCount = 0;
    this.peakOccupancyPercent = null;
    this.peakTimestamp = null;
    this.criticalActive = null;
    this.criticalOnSince = null;
    this.criticalOffSince = null;
    this.failureActive = null;
    this.failureOnSince = null;
    this.failureOffSince = null;
  }

  private computeRawLevel(current: number, occPercent: number | null): CrowdLevel {
    if (occPercent !== null) {
      if (occPercent >= 90) return 'CRITICAL';
      if (occPercent >= 70) return 'HIGH';
      if (occPercent >= 40) return 'MODERATE';
      return 'LOW';
    }
    // Count-based fallback when operator capacity is unset
    if (current >= 15) return 'CRITICAL';
    if (current >= 8) return 'HIGH';
    if (current >= 4) return 'MODERATE';
    return 'LOW';
  }

  private computeTrend(): CrowdTrend {
    if (this.countHistory.length < 4) return 'STABLE';
    const mid = Math.floor(this.countHistory.length / 2);
    const first = this.countHistory.slice(0, mid);
    const second = this.countHistory.slice(mid);
    const avgFirst = first.reduce((a, b) => a + b, 0) / first.length;
    const avgSecond = second.reduce((a, b) => a + b, 0) / second.length;
    const delta = avgSecond - avgFirst;
    if (delta >= this.trendMinDelta) return 'INCREASING';
    if (delta <= -this.trendMinDelta) return 'DECREASING';
    return 'STABLE';
  }

  private updateAlerts(
    level: CrowdLevel,
    cameraOffline: boolean,
    detectionFailed: boolean,
    nowSec: number
  ): AlertRecord[] {
    // 1. CRITICAL_OCCUPANCY
    const isCritical = CROWD_ORDER.indexOf(level) >= CROWD_ORDER.indexOf('CRITICAL');
    if (isCritical) {
      this.criticalOffSince = null;
      if (!this.criticalActive) {
        if (this.criticalOnSince === null) this.criticalOnSince = nowSec;
        if (nowSec - this.criticalOnSince >= this.alertDebounceSeconds) {
          this.alertSeq++;
          this.criticalActive = {
            id: `alert-occ-${this.alertSeq}`,
            type: 'CRITICAL_OCCUPANCY',
            severity: 'CRITICAL',
            fired_at: nowSec,
            cleared_at: null,
            status: 'ACTIVE',
            reason:
              this.capacity !== null
                ? 'Occupancy reached critical capacity threshold (>= 90%).'
                : 'Observed headcount reached critical crowd level.',
          };
        }
      }
    } else {
      this.criticalOnSince = null;
      if (this.criticalActive) {
        if (this.criticalOffSince === null) this.criticalOffSince = nowSec;
        if (nowSec - this.criticalOffSince >= this.alertClearSeconds) {
          this.criticalActive = null;
          this.criticalOffSince = null;
        }
      }
    }

    // 2. CAMERA_OR_DETECTION_FAILURE
    const isFailure = cameraOffline || detectionFailed;
    if (isFailure) {
      this.failureOffSince = null;
      if (!this.failureActive) {
        if (this.failureOnSince === null) this.failureOnSince = nowSec;
        if (nowSec - this.failureOnSince >= this.alertDebounceSeconds) {
          this.alertSeq++;
          this.failureActive = {
            id: `alert-cam-${this.alertSeq}`,
            type: 'CAMERA_OR_DETECTION_FAILURE',
            severity: 'WARNING',
            fired_at: nowSec,
            cleared_at: null,
            status: 'ACTIVE',
            reason: cameraOffline
              ? 'Browser camera stream disconnected or unavailable.'
              : 'On-device person detection inference failed.',
          };
        }
      }
    } else {
      this.failureOnSince = null;
      if (this.failureActive) {
        if (this.failureOffSince === null) this.failureOffSince = nowSec;
        if (nowSec - this.failureOffSince >= this.alertClearSeconds) {
          this.failureActive = null;
          this.failureOffSince = null;
        }
      }
    }

    const active: AlertRecord[] = [];
    if (this.criticalActive) active.push({ ...this.criticalActive });
    if (this.failureActive) active.push({ ...this.failureActive });
    return active;
  }
}
