/**
 * bytetrackLite.ts
 *
 * Faithful TypeScript implementation of VisionQueue's ByteTrack multi-object
 * tracking algorithm (matching visionqueue/tracking/bytetrack.py):
 *   1. High-confidence detections matched to tracked + lost tracks via IoU.
 *   2. Low-confidence detections recover remaining tracked/lost tracks via IoU.
 *   3. New tracks initialized from unmatched detections >= newTrackThresh.
 *   4. Lost tracks buffered up to maxTimeLost frames before removal.
 */

import { TrackItem } from '../types/contracts';
import { BrowserDetection } from './types';

export interface ByteTrackOptions {
  trackHighThresh?: number;
  trackLowThresh?: number;
  newTrackThresh?: number;
  matchIouThresh?: number;
  lowMatchIouThresh?: number;
  maxTimeLost?: number;
}

type InternalTrackState = 'NEW' | 'TRACKED' | 'LOST' | 'REMOVED';

interface InternalTrack {
  trackId: number;
  bbox: [number, number, number, number];
  velocity: [number, number, number, number];
  confidence: number;
  state: InternalTrackState;
  age: number;
  hitStreak: number;
  startFrame: number;
  endFrame: number;
}

function computeIoU(
  a: [number, number, number, number],
  b: [number, number, number, number]
): number {
  const x1 = Math.max(a[0], b[0]);
  const y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[2], b[2]);
  const y2 = Math.min(a[3], b[3]);

  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const inter = interW * interH;
  if (inter <= 0) return 0;

  const areaA = Math.max(0, a[2] - a[0]) * Math.max(0, a[3] - a[1]);
  const areaB = Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const union = areaA + areaB - inter;
  return union > 0 ? inter / union : 0;
}

interface MatchPair {
  trackIdx: number;
  detIdx: number;
  iou: number;
}

function greedyMatch(
  tracks: InternalTrack[],
  dets: BrowserDetection[],
  minIoU: number
): { matches: MatchPair[]; unmatchedTracks: number[]; unmatchedDets: number[] } {
  const candidates: MatchPair[] = [];
  for (let ti = 0; ti < tracks.length; ti++) {
    for (let di = 0; di < dets.length; di++) {
      const iou = computeIoU(tracks[ti].bbox, dets[di].bbox);
      if (iou >= minIoU) {
        candidates.push({ trackIdx: ti, detIdx: di, iou });
      }
    }
  }

  candidates.sort((a, b) => b.iou - a.iou);

  const usedTracks = new Set<number>();
  const usedDets = new Set<number>();
  const matches: MatchPair[] = [];

  for (const c of candidates) {
    if (usedTracks.has(c.trackIdx) || usedDets.has(c.detIdx)) continue;
    usedTracks.add(c.trackIdx);
    usedDets.add(c.detIdx);
    matches.push(c);
  }

  const unmatchedTracks: number[] = [];
  for (let ti = 0; ti < tracks.length; ti++) {
    if (!usedTracks.has(ti)) unmatchedTracks.push(ti);
  }

  const unmatchedDets: number[] = [];
  for (let di = 0; di < dets.length; di++) {
    if (!usedDets.has(di)) unmatchedDets.push(di);
  }

  return { matches, unmatchedTracks, unmatchedDets };
}

export class ByteTrackLite {
  private readonly trackHighThresh: number;
  private readonly trackLowThresh: number;
  private readonly newTrackThresh: number;
  private readonly matchIouThresh: number;
  private readonly lowMatchIouThresh: number;
  private readonly maxTimeLost: number;

  private trackedTracks: InternalTrack[] = [];
  private lostTracks: InternalTrack[] = [];
  private frameId: number = 0;
  private nextTrackId: number = 0;

  constructor(options: ByteTrackOptions = {}) {
    this.trackHighThresh = options.trackHighThresh ?? 0.5;
    this.trackLowThresh = options.trackLowThresh ?? 0.1;
    this.newTrackThresh = options.newTrackThresh ?? 0.45;
    // Python ByteTrackConfig uses distance threshold 0.8 => IoU >= 0.2
    this.matchIouThresh = options.matchIouThresh ?? 0.2;
    // Second stage distance threshold 0.5 => IoU >= 0.5
    this.lowMatchIouThresh = options.lowMatchIouThresh ?? 0.5;
    // Browser runs ~2-10 FPS, so default buffer covers several seconds
    this.maxTimeLost = options.maxTimeLost ?? 12;
  }

  public update(detections: BrowserDetection[]): TrackItem[] {
    this.frameId++;

    const highDets: BrowserDetection[] = [];
    const lowDets: BrowserDetection[] = [];

    for (const det of detections) {
      if (det.confidence >= this.trackHighThresh) {
        highDets.push(det);
      } else if (det.confidence > this.trackLowThresh) {
        lowDets.push(det);
      }
    }

    // 1. Constant-velocity prediction for active and lost tracks
    for (const t of this.trackedTracks) {
      this.predict(t);
    }
    for (const t of this.lostTracks) {
      this.predict(t);
    }

    // 2. Stage 1: match high-confidence detections to tracked + lost pool
    const pool = [...this.trackedTracks, ...this.lostTracks];
    const stage1 = greedyMatch(pool, highDets, this.matchIouThresh);

    const reactivated = new Set<InternalTrack>();
    for (const m of stage1.matches) {
      const trk = pool[m.trackIdx];
      const det = highDets[m.detIdx];
      const wasLost = trk.state === 'LOST';
      this.updateTrack(trk, det);
      if (wasLost) {
        trk.state = 'TRACKED';
        reactivated.add(trk);
      }
    }

    const unmatchedHighDets = stage1.unmatchedDets.map((idx) => highDets[idx]);

    // 3. Stage 2: recover unmatched tracked/lost tracks using low-confidence detections
    const stage2Pool = stage1.unmatchedTracks
      .map((idx) => pool[idx])
      .filter((t) => t.state === 'TRACKED' || t.state === 'LOST');

    const stage2 = greedyMatch(stage2Pool, lowDets, this.lowMatchIouThresh);
    const recoveredSet = new Set<InternalTrack>();
    for (const m of stage2.matches) {
      const trk = stage2Pool[m.trackIdx];
      const det = lowDets[m.detIdx];
      const wasLost = trk.state === 'LOST';
      this.updateTrack(trk, det);
      recoveredSet.add(trk);
      if (wasLost) {
        trk.state = 'TRACKED';
        reactivated.add(trk);
      }
    }

    // 4. Mark still-unmatched tracked tracks as LOST
    const stage1UnmatchedSet = new Set(stage1.unmatchedTracks.map((idx) => pool[idx]));
    const stillTracked: InternalTrack[] = [];
    const newlyLost: InternalTrack[] = [];

    for (const t of this.trackedTracks) {
      if (stage1UnmatchedSet.has(t) && !recoveredSet.has(t)) {
        t.state = 'LOST';
        t.hitStreak = 0;
        newlyLost.push(t);
      } else {
        stillTracked.push(t);
      }
    }

    // Re-add reactivated lost tracks
    for (const t of reactivated) {
      if (!stillTracked.includes(t)) {
        stillTracked.push(t);
      }
    }

    // Keep surviving lost tracks within buffer
    const keptLost = this.lostTracks.filter(
      (t) => !reactivated.has(t) && this.frameId - t.endFrame <= this.maxTimeLost
    );
    this.lostTracks = [...keptLost, ...newlyLost];
    this.trackedTracks = stillTracked;

    // 5. Initialize new tracks from remaining high-confidence detections
    for (const det of unmatchedHighDets) {
      if (det.confidence >= this.newTrackThresh) {
        this.trackedTracks.push({
          trackId: this.nextTrackId++,
          bbox: [...det.bbox],
          velocity: [0, 0, 0, 0],
          confidence: det.confidence,
          state: 'TRACKED',
          age: 1,
          hitStreak: 1,
          startFrame: this.frameId,
          endFrame: this.frameId,
        });
      }
    }

    // Return active tracks in backend TrackItem contract shape
    return this.trackedTracks
      .filter((t) => t.state === 'TRACKED')
      .map((t) => ({
        track_id: t.trackId,
        bbox: [
          Math.round(t.bbox[0] * 100) / 100,
          Math.round(t.bbox[1] * 100) / 100,
          Math.round(t.bbox[2] * 100) / 100,
          Math.round(t.bbox[3] * 100) / 100,
        ] as [number, number, number, number],
        confidence: Math.round(t.confidence * 10000) / 10000,
      }));
  }

  public reset(): void {
    this.trackedTracks = [];
    this.lostTracks = [];
    this.frameId = 0;
    this.nextTrackId = 0;
  }

  private predict(t: InternalTrack): void {
    const damping = 0.5;
    t.bbox = [
      t.bbox[0] + t.velocity[0] * damping,
      t.bbox[1] + t.velocity[1] * damping,
      t.bbox[2] + t.velocity[2] * damping,
      t.bbox[3] + t.velocity[3] * damping,
    ];
    t.age++;
  }

  private updateTrack(t: InternalTrack, det: BrowserDetection): void {
    const alpha = 0.4;
    t.velocity = [
      (1 - alpha) * t.velocity[0] + alpha * (det.bbox[0] - t.bbox[0]),
      (1 - alpha) * t.velocity[1] + alpha * (det.bbox[1] - t.bbox[1]),
      (1 - alpha) * t.velocity[2] + alpha * (det.bbox[2] - t.bbox[2]),
      (1 - alpha) * t.velocity[3] + alpha * (det.bbox[3] - t.bbox[3]),
    ];
    t.bbox = [...det.bbox];
    t.confidence = det.confidence;
    t.endFrame = this.frameId;
    t.hitStreak++;
  }
}
