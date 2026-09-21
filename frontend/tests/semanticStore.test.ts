import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { semanticStore } from '../src/state/semanticStore';
import { LiveStatePacket } from '../src/types/contracts';

describe('semanticStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    semanticStore.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllTimers();
    semanticStore.reset();
  });

  const basePacket: LiveStatePacket = {
    schema_version: 1,
    timestamp: 1000.0,
    session_id: 'sess_1',
    frame_id: 10,
    system_state: 'LIVE',
    camera_state: 'CONNECTED',
    performance: {
      processing_fps: 25.0,
      inference_latency_ms: 15.0,
      frame_age_ms: 12.0,
    },
    vision: {
      person_detection: 'OK',
      face_detection: 'OK',
      tracking: 'OK',
    },
    counts: {
      current: 4,
      track_instances: 10,
      unique_session_approx: 10,
      entries: 5,
      exits: 1,
      net_count: 4,
    },
    occupancy: {
      capacity: 50,
      capacity_state: 'SET',
      percent: 8.0,
    },
    crowd: {
      level: 'LOW',
      raw_level: 'LOW',
      trend: 'STABLE',
      peak_count: 4,
      peak_occupancy_percent: 8.0,
      peak_timestamp: 1000.0,
    },
    alerts: [],
    status_reason: 'Healthy',
    is_healthy: true,
    is_frozen: false,
    detections_count: 4,
    tracks_count: 4,
    faces_count: 0,
    queue_people: 0,
  };

  it('coalesces rapid regular metric packets to <= 4Hz', () => {
    let updateCount = 0;
    const unsubscribe = semanticStore.subscribe((state) => {
      if (state) updateCount++;
    });

    // Ingest first packet at t=0
    semanticStore.ingest(basePacket);
    expect(updateCount).toBe(1);

    // Ingest 5 rapid updates within 50ms (representing 25 FPS stream)
    for (let i = 1; i <= 5; i++) {
      vi.advanceTimersByTime(10);
      semanticStore.ingest({
        ...basePacket,
        frame_id: 10 + i,
        counts: { ...basePacket.counts, current: 4 + i },
      });
    }

    // Should NOT have triggered 5 additional React state updates
    expect(updateCount).toBe(1);

    // Advance beyond 250ms window
    vi.advanceTimersByTime(250);
    // Coalesced update emitted
    expect(updateCount).toBe(2);
    expect(semanticStore.getState()?.counts.current).toBe(9);

    unsubscribe();
  });

  it('dispatches immediately when system_state changes', () => {
    let updateCount = 0;
    const unsubscribe = semanticStore.subscribe((state) => {
      if (state) updateCount++;
    });

    semanticStore.ingest(basePacket);
    expect(updateCount).toBe(1);

    // Immediate transition from LIVE to DEGRADED
    semanticStore.ingest({
      ...basePacket,
      system_state: 'DEGRADED',
      is_healthy: false,
    });

    // Emitted immediately without waiting for 250ms timer
    expect(updateCount).toBe(2);
    expect(semanticStore.getState()?.system_state).toBe('DEGRADED');

    unsubscribe();
  });

  it('dispatches immediately when is_frozen changes', () => {
    let updateCount = 0;
    const unsubscribe = semanticStore.subscribe((state) => {
      if (state) updateCount++;
    });

    semanticStore.ingest(basePacket);
    expect(updateCount).toBe(1);

    // Freeze transition
    semanticStore.ingest({
      ...basePacket,
      is_frozen: true,
      status_reason: 'Holding count due to camera dropout',
    });

    expect(updateCount).toBe(2);
    expect(semanticStore.getState()?.is_frozen).toBe(true);

    unsubscribe();
  });

  it('dispatches immediately when active alerts change', () => {
    let updateCount = 0;
    const unsubscribe = semanticStore.subscribe((state) => {
      if (state) updateCount++;
    });

    semanticStore.ingest(basePacket);
    expect(updateCount).toBe(1);

    // Alert fired
    semanticStore.ingest({
      ...basePacket,
      alerts: [
        {
          id: 'alert_1',
          type: 'CRITICAL_OCCUPANCY',
          severity: 'CRITICAL',
          fired_at: 1000.1,
          cleared_at: null,
          status: 'ACTIVE',
          reason: 'Occupancy limit reached',
        },
      ],
    });

    expect(updateCount).toBe(2);
    expect(semanticStore.getState()?.alerts.length).toBe(1);

    unsubscribe();
  });

  it('notifies on session change callback', () => {
    let changedTo = '';
    let changedFrom = '';
    semanticStore.setOnSessionChange((newSess, oldSess) => {
      changedTo = newSess;
      changedFrom = oldSess;
    });

    semanticStore.ingest(basePacket);
    semanticStore.ingest({
      ...basePacket,
      session_id: 'sess_new_uuid',
    });

    expect(changedTo).toBe('sess_new_uuid');
    expect(changedFrom).toBe('sess_1');
  });
});
