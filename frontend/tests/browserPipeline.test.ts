import { describe, it, expect, beforeEach } from 'vitest';
import { postprocessYolo26End2End } from '../src/browser/browserDetector';
import { ByteTrackLite } from '../src/browser/bytetrackLite';
import { BrowserAnalyticsEngine } from '../src/browser/analyticsEngine';
import { localBrowserHistory } from '../src/browser/sessionStorage';
import { getRuntimeMode } from '../src/browser/runtimeMode';

describe('Browser CV Pipeline', () => {
  describe('runtimeMode', () => {
    it('defaults to backend in local/test environment', () => {
      expect(getRuntimeMode()).toBe('backend');
    });
  });

  describe('postprocessYolo26End2End', () => {
    const meta = {
      scale: 0.5, // 1280x720 scaled by 0.5 => 640x360
      padLeft: 0,
      padTop: 140,
      origWidth: 1280,
      origHeight: 720,
    };

    it('filters by person class and confidence, and un-letterboxes accurately', () => {
      // [x1, y1, x2, y2, conf, class_id]
      const raw = new Float32Array([
        // valid person
        100, 200, 200, 400, 0.85, 0,
        // non-person class (car = 2)
        10, 150, 100, 300, 0.95, 2,
        // low confidence person
        50, 200, 90, 350, 0.12, 0,
        // non-finite row
        NaN, 200, 300, 400, 0.9, 0,
        // degenerate zero-area box
        100, 200, 100, 400, 0.9, 0,
      ]);

      const dets = postprocessYolo26End2End(raw, meta, 0.25, 0);
      expect(dets).toHaveLength(1);
      expect(dets[0].classId).toBe(0);
      expect(dets[0].confidence).toBeCloseTo(0.85, 3);
      expect(dets[0].bbox).toEqual([200, 120, 400, 520]);
    });

    it('clips coordinates to original frame boundaries', () => {
      const raw = new Float32Array([-50, 100, 800, 600, 0.7, 0]);
      const dets = postprocessYolo26End2End(raw, meta, 0.25, 0);
      expect(dets).toHaveLength(1);
      expect(dets[0].bbox).toEqual([0, 0, 1280, 720]);
    });
  });

  describe('ByteTrackLite', () => {
    it('maintains persistent track IDs across consecutive frames and resets cleanly', () => {
      const tracker = new ByteTrackLite();
      const f1 = tracker.update([
        { bbox: [100, 100, 200, 300], confidence: 0.9, classId: 0 },
      ]);
      expect(f1).toHaveLength(1);
      const id1 = f1[0].track_id;

      // Slightly shifted detection should preserve track_id
      const f2 = tracker.update([
        { bbox: [108, 104, 208, 304], confidence: 0.88, classId: 0 },
      ]);
      expect(f2).toHaveLength(1);
      expect(f2[0].track_id).toBe(id1);

      // Low-confidence detection should recover the track (Stage 2 ByteTrack)
      const f3 = tracker.update([
        { bbox: [112, 106, 212, 306], confidence: 0.35, classId: 0 },
      ]);
      expect(f3).toHaveLength(1);
      expect(f3[0].track_id).toBe(id1);

      tracker.reset();
      const f4 = tracker.update([
        { bbox: [100, 100, 200, 300], confidence: 0.9, classId: 0 },
      ]);
      expect(f4[0].track_id).toBe(0);
    });
  });

  describe('BrowserAnalyticsEngine', () => {
    it('computes occupancy, debounced crowd tier, peak, and debounced critical alert', () => {
      const engine = new BrowserAnalyticsEngine({
        capacity: 10,
        debounceFrames: 2,
        alertDebounceSeconds: 1.5,
        alertClearSeconds: 1.5,
      });

      const mkTracks = (n: number) =>
        Array.from({ length: n }, (_, i) => ({
          track_id: i,
          bbox: [i * 10, 0, i * 10 + 10, 20] as [number, number, number, number],
          confidence: 0.9,
        }));

      const s1 = engine.update(mkTracks(9), 100.0);
      expect(s1.counts.current).toBe(9);
      expect(s1.occupancy.percent).toBe(90);
      expect(s1.crowd.raw_level).toBe('CRITICAL');
      expect(s1.crowd.level).toBe('LOW'); // debounced

      const s2 = engine.update(mkTracks(9), 100.5);
      expect(s2.crowd.level).toBe('CRITICAL'); // promoted after 2 frames
      expect(s2.alerts).toHaveLength(0); // waiting for alertDebounceSeconds

      const s3 = engine.update(mkTracks(9), 102.5);
      expect(s3.alerts).toHaveLength(1);
      expect(s3.alerts[0].type).toBe('CRITICAL_OCCUPANCY');
      expect(s3.crowd.peak_count).toBe(9);
    });

    it('fires camera failure alert after debounce window', () => {
      const engine = new BrowserAnalyticsEngine({ alertDebounceSeconds: 1.0 });
      const s1 = engine.update([], 10.0, { cameraOffline: true });
      expect(s1.alerts).toHaveLength(0);
      const s2 = engine.update([], 11.2, { cameraOffline: true });
      expect(s2.alerts).toHaveLength(1);
      expect(s2.alerts[0].type).toBe('CAMERA_OR_DETECTION_FAILURE');
    });
  });

  describe('localBrowserHistory', () => {
    beforeEach(() => {
      localStorage.clear();
    });

    it('stores isolated session records and telemetry without raw frames', () => {
      localBrowserHistory.startSession('sess-test-1');
      localBrowserHistory.recordPacket({
        schema_version: 1,
        timestamp: Date.now() / 1000,
        session_id: 'sess-test-1',
        frame_id: 1,
        system_state: 'LIVE',
        camera_state: 'CONNECTED',
        performance: { processing_fps: 4.5, inference_latency_ms: 120, frame_age_ms: 0 },
        vision: { person_detection: 'OK', face_detection: 'OK', tracking: 'OK' },
        counts: { current: 2, track_instances: 2, unique_session_approx: 2, entries: 0, exits: 0, net_count: 0 },
        occupancy: { capacity: 10, capacity_state: 'SET', percent: 20 },
        crowd: { level: 'LOW', raw_level: 'LOW', trend: 'STABLE', peak_count: 2, peak_occupancy_percent: 20, peak_timestamp: Date.now() / 1000 },
        alerts: [],
        status_reason: 'ok',
        is_healthy: true,
        is_frozen: false,
        detections_count: 2,
        tracks_count: 2,
        faces_count: 0,
        queue_people: 0,
      });
      localBrowserHistory.closeSession('sess-test-1', 'STOPPED');

      const sessions = localBrowserHistory.getSessions();
      expect(sessions).toHaveLength(1);
      expect(sessions[0].status).toBe('STOPPED');

      const history = localBrowserHistory.getHistory('sess-test-1');
      expect(history).toHaveLength(1);
      expect(history[0].current_count).toBe(2);
    });
  });
});
