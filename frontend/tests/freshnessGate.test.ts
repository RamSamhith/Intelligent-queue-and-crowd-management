import { describe, it, expect } from 'vitest';
import {
  calculateTolerance,
  evaluateFreshnessGate,
} from '../src/transport/freshnessGate';
import { FrameMetadata, TracksPacket } from '../src/types/contracts';

describe('freshnessGate and track synchronization', () => {
  const dummyFrame: FrameMetadata = {
    captureId: 100,
    captureTs: 1000.0,
    width: 640,
    height: 480,
    cacheControl: 'no-store',
    receivedAt: 1000100,
  };

  const dummyTracks: TracksPacket = {
    frame_id: 85, // Note: intentionally different sequence from captureId!
    timestamp: 1000.1,
    tracks: [
      {
        track_id: 1,
        bbox: [10, 10, 100, 100],
        confidence: 0.9,
      },
    ],
  };

  it('calculates adaptive tolerance with floor of 0.75 seconds', () => {
    // 30 FPS -> 2.5 / 30 = 0.083 -> clamped to 0.75
    expect(calculateTolerance(30)).toBe(0.75);
    // 10 FPS -> 2.5 / 10 = 0.25 -> clamped to 0.75
    expect(calculateTolerance(10)).toBe(0.75);
    // 2 FPS -> 2.5 / 2 = 1.25 -> exceeds 0.75
    expect(calculateTolerance(2)).toBe(1.25);
    // 0 FPS -> safe handling max(0, 1) = 1 -> 2.5 / 1 = 2.5
    expect(calculateTolerance(0)).toBe(2.5);
  });

  it('passes gate when live and within freshness bounds', () => {
    const now = 1000.2; // frameAge = 0.2s, trackAge = 0.1s
    const res = evaluateFreshnessGate(
      dummyFrame,
      dummyTracks,
      'LIVE',
      false,
      'sess_1',
      'sess_1',
      20.0,
      now
    );

    expect(res.canRenderBoxes).toBe(true);
    expect(res.status).toBe('PASS');
  });

  it('suppresses boxes when is_frozen is true', () => {
    const now = 1000.2;
    const res = evaluateFreshnessGate(
      dummyFrame,
      dummyTracks,
      'LIVE',
      true, // is_frozen = true
      'sess_1',
      'sess_1',
      20.0,
      now
    );

    expect(res.canRenderBoxes).toBe(false);
    expect(res.status).toBe('FROZEN');
    expect(res.message).toContain('Holding last reliable count');
  });

  it('suppresses boxes when system_state is STARTING', () => {
    const res = evaluateFreshnessGate(
      dummyFrame,
      dummyTracks,
      'STARTING',
      false,
      'sess_1',
      'sess_1',
      20.0,
      1000.2
    );

    expect(res.canRenderBoxes).toBe(false);
    expect(res.status).toBe('SYSTEM_NOT_READY');
  });

  it('suppresses boxes when system_state is UNSTABLE, OFFLINE, or STOPPING', () => {
    for (const state of ['UNSTABLE', 'OFFLINE', 'STOPPING'] as const) {
      const res = evaluateFreshnessGate(
        dummyFrame,
        dummyTracks,
        state,
        false,
        'sess_1',
        'sess_1',
        20.0,
        1000.2
      );
      expect(res.canRenderBoxes).toBe(false);
      expect(res.status).toBe('SYSTEM_NOT_READY');
    }
  });

  it('allows boxes when system_state is DEGRADED but freshness passes', () => {
    const res = evaluateFreshnessGate(
      dummyFrame,
      dummyTracks,
      'DEGRADED',
      false,
      'sess_1',
      'sess_1',
      20.0,
      1000.2
    );

    expect(res.canRenderBoxes).toBe(true);
    expect(res.status).toBe('PASS');
  });

  it('suppresses boxes when frame is older than 2.5 seconds', () => {
    const now = 1003.0; // frameAge = 3.0s > 2.5s
    const res = evaluateFreshnessGate(
      dummyFrame,
      dummyTracks,
      'LIVE',
      false,
      'sess_1',
      'sess_1',
      20.0,
      now
    );

    expect(res.canRenderBoxes).toBe(false);
    expect(res.status).toBe('STALE_FRAME');
  });

  it('suppresses boxes when track packet is older than tolerance', () => {
    // tolerance for 20 FPS is 0.75s
    const now = 1001.0; // track timestamp = 1000.1, trackAge = 0.9s > 0.75s
    const res = evaluateFreshnessGate(
      dummyFrame,
      dummyTracks,
      'LIVE',
      false,
      'sess_1',
      'sess_1',
      20.0,
      now
    );

    expect(res.canRenderBoxes).toBe(false);
    expect(res.status).toBe('STALE_TRACKS');
  });

  it('suppresses boxes on session mismatch', () => {
    const res = evaluateFreshnessGate(
      dummyFrame,
      dummyTracks,
      'LIVE',
      false,
      'sess_A',
      'sess_B', // different session ID
      20.0,
      1000.2
    );

    expect(res.canRenderBoxes).toBe(false);
    expect(res.status).toBe('SESSION_MISMATCH');
  });

  it('suppresses boxes when no tracks are present', () => {
    const emptyTracks: TracksPacket = {
      frame_id: 86,
      timestamp: 1000.1,
      tracks: [],
    };

    const res = evaluateFreshnessGate(
      dummyFrame,
      emptyTracks,
      'LIVE',
      false,
      'sess_1',
      'sess_1',
      20.0,
      1000.2
    );

    expect(res.canRenderBoxes).toBe(false);
    expect(res.status).toBe('NO_TRACKS');
  });

  it('scales tolerance smoothly for sub-1 FPS mobile WASM inference', () => {
    expect(calculateTolerance(0.5)).toBe(5);
    expect(calculateTolerance(0.25)).toBe(10);
    expect(calculateTolerance(0.1)).toBe(10); // capped at 10s

    // At 0.5 FPS, a frame/track that is 3.2s old is still valid between frames
    const res = evaluateFreshnessGate(
      dummyFrame,
      dummyTracks,
      'LIVE',
      false,
      'sess_1',
      'sess_1',
      0.5,
      1003.2
    );

    expect(res.canRenderBoxes).toBe(true);
    expect(res.status).toBe('PASS');
    expect(res.toleranceSec).toBe(5);
  });
});
