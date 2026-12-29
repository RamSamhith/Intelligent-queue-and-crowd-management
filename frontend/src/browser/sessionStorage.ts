/**
 * sessionStorage.ts
 *
 * Strictly isolated per-browser session history storage using localStorage.
 * Stores ONLY derived telemetry measurements, alerts, and events — NEVER raw
 * camera frames or images.
 *
 * Bounded retention prevents unbounded browser storage growth.
 */

import {
  AlertHistoryRecord,
  EventRecord,
  LiveStatePacket,
  MeasurementHistoryRecord,
  SessionRecord,
} from '../types/contracts';

const SESSIONS_KEY = 'vq-browser-sessions-v1';
const MEASUREMENTS_PREFIX = 'vq-browser-meas-v1-';
const EVENTS_PREFIX = 'vq-browser-events-v1-';
const ALERTS_PREFIX = 'vq-browser-alerts-v1-';

const MAX_SESSIONS = 10;
const MAX_MEASUREMENTS_PER_SESSION = 300;
const MAX_EVENTS_PER_SESSION = 100;
const MAX_ALERTS_PER_SESSION = 100;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota / private browsing errors gracefully
  }
}

function removeKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

class LocalBrowserHistoryStore {
  private lastMeasurementMs = new Map<string, number>();
  private lastCrowdLevel = new Map<string, string>();
  private knownAlerts = new Map<string, Set<string>>();
  private seq = 1;

  public startSession(sessionId: string): void {
    const sessions = this.getSessions(100);
    const record: SessionRecord = {
      id: sessionId,
      camera_id: 1,
      started_at: new Date().toISOString(),
      ended_at: null,
      status: 'RUNNING',
    };
    const next = [record, ...sessions.filter((s) => s.id !== sessionId)];

    // Evict oldest sessions beyond MAX_SESSIONS
    if (next.length > MAX_SESSIONS) {
      for (const removed of next.slice(MAX_SESSIONS)) {
        removeKey(MEASUREMENTS_PREFIX + removed.id);
        removeKey(EVENTS_PREFIX + removed.id);
        removeKey(ALERTS_PREFIX + removed.id);
      }
      next.length = MAX_SESSIONS;
    }

    writeJson(SESSIONS_KEY, next);
    this.lastMeasurementMs.set(sessionId, 0);
    this.knownAlerts.set(sessionId, new Set());
  }

  public closeSession(sessionId: string, status: 'STOPPED' | 'FAILED' = 'STOPPED'): void {
    const sessions = this.getSessions(100);
    const updated = sessions.map((s) =>
      s.id === sessionId
        ? { ...s, ended_at: new Date().toISOString(), status }
        : s
    );
    writeJson(SESSIONS_KEY, updated);
    this.lastMeasurementMs.delete(sessionId);
    this.lastCrowdLevel.delete(sessionId);
    this.knownAlerts.delete(sessionId);
  }

  public recordPacket(packet: LiveStatePacket): void {
    const sid = packet.session_id;
    const nowMs = Date.now();
    const lastMs = this.lastMeasurementMs.get(sid) ?? 0;

    // Sample measurements at most once every 2 seconds
    if (nowMs - lastMs >= 2000) {
      this.lastMeasurementMs.set(sid, nowMs);
      const meas = this.getHistory(sid, MAX_MEASUREMENTS_PER_SESSION);
      const rec: MeasurementHistoryRecord = {
        id: this.seq++,
        session_id: sid,
        recorded_at: new Date(packet.timestamp * 1000).toISOString(),
        current_count: packet.counts.current,
        unique_count: packet.counts.unique_session_approx,
        entries: packet.counts.entries,
        exits: packet.counts.exits,
        net_count: packet.counts.net_count,
        occupancy_percent: packet.occupancy.percent,
        crowd_level: packet.crowd.level,
        crowd_trend: packet.crowd.trend,
        peak_count: packet.crowd.peak_count,
        peak_occupancy_percent: packet.crowd.peak_occupancy_percent,
        peak_timestamp: packet.crowd.peak_timestamp
          ? new Date(packet.crowd.peak_timestamp * 1000).toISOString()
          : null,
        processing_latency_ms: packet.performance.inference_latency_ms,
        system_state: packet.system_state,
        camera_state: packet.camera_state,
        queue_people: packet.queue_people,
      };
      // Store newest-first to match backend API ordering
      const next = [rec, ...meas].slice(0, MAX_MEASUREMENTS_PER_SESSION);
      writeJson(MEASUREMENTS_PREFIX + sid, next);
    }

    // Track crowd level change events
    const prevCrowd = this.lastCrowdLevel.get(sid);
    if (prevCrowd !== undefined && prevCrowd !== packet.crowd.level) {
      const events = this.getEvents(sid, MAX_EVENTS_PER_SESSION);
      const ev: EventRecord = {
        id: this.seq++,
        session_id: sid,
        event_type: 'CROWD_LEVEL_CHANGED',
        occurred_at: new Date(packet.timestamp * 1000).toISOString(),
        value: packet.counts.current,
        zone: null,
        metadata_json: JSON.stringify({ from: prevCrowd, to: packet.crowd.level }),
      };
      writeJson(EVENTS_PREFIX + sid, [ev, ...events].slice(0, MAX_EVENTS_PER_SESSION));
    }
    this.lastCrowdLevel.set(sid, packet.crowd.level);

    // Track newly fired alerts
    let seen = this.knownAlerts.get(sid);
    if (!seen) {
      seen = new Set();
      this.knownAlerts.set(sid, seen);
    }
    const storedAlerts = this.getAlerts(sid, MAX_ALERTS_PER_SESSION);
    let alertDirty = false;
    const activeIds = new Set(packet.alerts.map((a) => a.id));

    for (const a of packet.alerts) {
      if (!seen.has(a.id)) {
        seen.add(a.id);
        storedAlerts.unshift({
          id: a.id,
          session_id: sid,
          type: a.type,
          severity: a.severity,
          fired_at: new Date(a.fired_at * 1000).toISOString(),
          cleared_at: null,
          status: 'ACTIVE',
          reason: a.reason,
        });
        alertDirty = true;
      }
    }

    for (const existing of storedAlerts) {
      if (existing.status === 'ACTIVE' && !activeIds.has(existing.id)) {
        existing.status = 'CLEARED';
        existing.cleared_at = new Date().toISOString();
        alertDirty = true;
      }
    }

    if (alertDirty) {
      writeJson(ALERTS_PREFIX + sid, storedAlerts.slice(0, MAX_ALERTS_PER_SESSION));
    }
  }

  public getSessions(limit: number = 50): SessionRecord[] {
    return readJson<SessionRecord[]>(SESSIONS_KEY, []).slice(0, limit);
  }

  public getHistory(sessionId: string, limit: number = 300): MeasurementHistoryRecord[] {
    return readJson<MeasurementHistoryRecord[]>(MEASUREMENTS_PREFIX + sessionId, []).slice(0, limit);
  }

  public getEvents(sessionId: string, limit: number = 100): EventRecord[] {
    return readJson<EventRecord[]>(EVENTS_PREFIX + sessionId, []).slice(0, limit);
  }

  public getAlerts(sessionId: string, limit: number = 100): AlertHistoryRecord[] {
    return readJson<AlertHistoryRecord[]>(ALERTS_PREFIX + sessionId, []).slice(0, limit);
  }
}

export const localBrowserHistory = new LocalBrowserHistoryStore();
