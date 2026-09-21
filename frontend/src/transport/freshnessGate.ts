/**
 * freshnessGate.ts
 *
 * Evaluates whether track bounding boxes are valid to render on top of the
 * latest camera frame.
 *
 * CRITICAL ARCHITECTURAL GUARANTEE:
 * NEVER compares X-Frame-Id with /ws/tracks.frame_id!
 * Uses temporal freshness gating with adaptive tolerance.
 */

import { SystemState, TracksPacket, FrameMetadata } from '../types/contracts';

export type FreshnessGateStatus =
  | 'PASS'
  | 'NO_FRAME'
  | 'STALE_FRAME'
  | 'NO_TRACKS'
  | 'STALE_TRACKS'
  | 'SYSTEM_NOT_READY'
  | 'FROZEN'
  | 'SESSION_MISMATCH';

export interface FreshnessEvaluation {
  canRenderBoxes: boolean;
  status: FreshnessGateStatus;
  message: string;
  frameAgeSec: number;
  trackAgeSec: number;
  toleranceSec: number;
}

/**
 * Calculates adaptive tolerance based on processing FPS.
 * tolerance = max(0.75 seconds, 2.5 / max(processing_fps, 1))
 */
export function calculateTolerance(processingFps: number = 0): number {
  const safeFps = Math.max(processingFps, 1);
  return Math.max(0.75, 2.5 / safeFps);
}

/**
 * Evaluates the freshness gate for box rendering.
 */
export function evaluateFreshnessGate(
  frame: FrameMetadata | null,
  trackPacket: TracksPacket | null,
  systemState: SystemState,
  isFrozen: boolean,
  currentSessionId: string | null,
  trackSessionId: string | null,
  processingFps: number = 0,
  clientNowSec: number = Date.now() / 1000
): FreshnessEvaluation {
  const toleranceSec = calculateTolerance(processingFps);

  if (!frame) {
    return {
      canRenderBoxes: false,
      status: 'NO_FRAME',
      message: 'No camera frame',
      frameAgeSec: Infinity,
      trackAgeSec: Infinity,
      toleranceSec,
    };
  }

  const frameAgeSec = Math.max(0, clientNowSec - frame.captureTs);

  if (isFrozen) {
    return {
      canRenderBoxes: false,
      status: 'FROZEN',
      message: 'Holding last reliable count — not live',
      frameAgeSec,
      trackAgeSec: Infinity,
      toleranceSec,
    };
  }

  if (systemState === 'STARTING') {
    return {
      canRenderBoxes: false,
      status: 'SYSTEM_NOT_READY',
      message: 'Pipeline starting',
      frameAgeSec,
      trackAgeSec: Infinity,
      toleranceSec,
    };
  }

  if (systemState !== 'LIVE' && systemState !== 'DEGRADED') {
    return {
      canRenderBoxes: false,
      status: 'SYSTEM_NOT_READY',
      message: `System ${systemState.toLowerCase()}`,
      frameAgeSec,
      trackAgeSec: Infinity,
      toleranceSec,
    };
  }

  if (frameAgeSec > 2.5) {
    return {
      canRenderBoxes: false,
      status: 'STALE_FRAME',
      message: 'Camera feed stale',
      frameAgeSec,
      trackAgeSec: Infinity,
      toleranceSec,
    };
  }

  if (!trackPacket) {
    return {
      canRenderBoxes: false,
      status: 'NO_TRACKS',
      message: 'No tracks received',
      frameAgeSec,
      trackAgeSec: Infinity,
      toleranceSec,
    };
  }

  const trackAgeSec = Math.max(0, clientNowSec - trackPacket.timestamp);

  // Check session matching if both session IDs are known
  if (currentSessionId && trackSessionId && currentSessionId !== trackSessionId) {
    return {
      canRenderBoxes: false,
      status: 'SESSION_MISMATCH',
      message: 'Session mismatch',
      frameAgeSec,
      trackAgeSec,
      toleranceSec,
    };
  }

  if (trackAgeSec > toleranceSec) {
    return {
      canRenderBoxes: false,
      status: 'STALE_TRACKS',
      message: 'Tracking stale',
      frameAgeSec,
      trackAgeSec,
      toleranceSec,
    };
  }

  if (trackPacket.tracks.length === 0) {
    return {
      canRenderBoxes: false,
      status: 'NO_TRACKS',
      message: 'No tracks observed',
      frameAgeSec,
      trackAgeSec,
      toleranceSec,
    };
  }

  return {
    canRenderBoxes: true,
    status: 'PASS',
    message: 'Live',
    frameAgeSec,
    trackAgeSec,
    toleranceSec,
  };
}
