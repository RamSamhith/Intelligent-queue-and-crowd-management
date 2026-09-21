import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ObservationCanvas } from '../src/rendering/observationCanvas';
import { FramePoller } from '../src/transport/framePoller';
import { TrackSocket } from '../src/transport/trackSocket';
import { LiveSocket } from '../src/transport/liveSocket';
import { FrameDataStore, TracksPacket } from '../src/types/contracts';

describe('Performance & Lifecycle Scheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllTimers();
  });

  describe('ObservationCanvas Single RAF Scheduler', () => {
    it('does not continuously loop requestAnimationFrame when idle (clean)', () => {
      const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
      const canvasEl = document.createElement('canvas');
      const renderer = new ObservationCanvas(canvasEl);

      renderer.start();
      expect(rafSpy).toHaveBeenCalledTimes(1);

      // Execute the pending RAF callback
      const rafCb = rafSpy.mock.calls[0][0];
      rafCb(0);
      const callsAfterFirstPaint = rafSpy.mock.calls.length;

      // Advance time — renderer should NOT keep scheduling RAF if nothing changed
      vi.advanceTimersByTime(500);
      expect(rafSpy.mock.calls.length).toBe(callsAfterFirstPaint);

      renderer.stop();
    });

    it('coalesces multiple markDirty calls into a single RAF paint', () => {
      const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
      const canvasEl = document.createElement('canvas');
      // Ensure paint() has nonzero dimensions (avoids early return in jsdom)
      const parent = document.createElement('div');
      Object.defineProperty(parent, 'clientWidth', { value: 800 });
      Object.defineProperty(parent, 'clientHeight', { value: 600 });
      parent.appendChild(canvasEl);
      document.body.appendChild(parent);

      const renderer = new ObservationCanvas(canvasEl);

      renderer.start();
      // Execute the initial RAF callback to clear rafId
      const initialCb = rafSpy.mock.calls[0][0];
      initialCb(0);
      rafSpy.mockClear();

      // Trigger markDirty 5 times in rapid succession
      renderer.markDirty();
      renderer.markDirty();
      renderer.markDirty();
      renderer.markDirty();
      renderer.markDirty();

      // Exactly ONE requestAnimationFrame should be scheduled
      expect(rafSpy).toHaveBeenCalledTimes(1);

      // Paint completes when callback fires
      const initialPaintCount = renderer.paintCount;
      const rafCb = rafSpy.mock.calls[0][0];
      rafCb(0);
      expect(renderer.paintCount).toBe(initialPaintCount + 1);

      renderer.stop();
      document.body.removeChild(parent);
    });

    it('cancels pending RAF and cleans up interval on stop()', () => {
      const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame');
      const canvasEl = document.createElement('canvas');
      const renderer = new ObservationCanvas(canvasEl);

      renderer.start();
      renderer.markDirty();

      // Stop should cancel the RAF
      renderer.stop();
      expect(cancelSpy).toHaveBeenCalled();
    });

    it('suppresses bounding boxes during STARTING state and FROZEN state', () => {
      const canvasEl = document.createElement('canvas');
      const renderer = new ObservationCanvas(canvasEl);
      renderer.start();

      const fakeBitmap = {
        width: 640,
        height: 480,
        close: vi.fn(),
      } as unknown as ImageBitmap;

      const frame: FrameDataStore = {
        bitmap: fakeBitmap,
        captureId: 1,
        captureTs: Date.now() / 1000,
        width: 640,
        height: 480,
        receivedAt: Date.now(),
        cacheControl: 'no-store',
      };

      const tracks: TracksPacket = {
        frame_id: 1,
        timestamp: Date.now() / 1000,
        tracks: [{ track_id: 1, bbox: [10, 10, 100, 100], confidence: 0.9 }],
      };

      renderer.setFrame(frame);
      renderer.setTracks(tracks, 'sess_1');

      // Default state is STARTING -> freshness gate returns SYSTEM_NOT_READY
      renderer.setSystemContext('STARTING', false, 'sess_1', 15);
      expect(renderer.getLatestEvaluation()?.canRenderBoxes).toBe(false);
      expect(renderer.getLatestEvaluation()?.status).toBe('SYSTEM_NOT_READY');

      // Switch to LIVE -> boxes allowed
      renderer.setSystemContext('LIVE', false, 'sess_1', 15);
      expect(renderer.getLatestEvaluation()?.canRenderBoxes).toBe(true);

      // Freeze -> boxes suppressed immediately
      renderer.setSystemContext('LIVE', true, 'sess_1', 15);
      expect(renderer.getLatestEvaluation()?.canRenderBoxes).toBe(false);
      expect(renderer.getLatestEvaluation()?.status).toBe('FROZEN');

      // Session mismatch -> boxes suppressed
      renderer.setSystemContext('LIVE', false, 'sess_2', 15);
      expect(renderer.getLatestEvaluation()?.canRenderBoxes).toBe(false);

      renderer.stop();
    });
  });

  describe('FramePoller ImageBitmap Management & In-Flight Invariant', () => {
    it('closes previous ImageBitmap when a newer frame is accepted', async () => {
      const closeSpy1 = vi.fn();
      const closeSpy2 = vi.fn();

      const bitmap1 = { width: 640, height: 480, close: closeSpy1 } as unknown as ImageBitmap;
      const bitmap2 = { width: 640, height: 480, close: closeSpy2 } as unknown as ImageBitmap;

      let call = 0;
      vi.stubGlobal('createImageBitmap', vi.fn().mockImplementation(async () => {
        call++;
        return call === 1 ? bitmap1 : bitmap2;
      }));

      let fetchCall = 0;
      vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => {
        fetchCall++;
        return {
          ok: true,
          headers: new Headers({
            'x-frame-id': String(fetchCall),
            'x-capture-timestamp': String(1000 + fetchCall),
            'x-frame-width': '640',
            'x-frame-height': '480',
          }),
          blob: async () => new Blob([]),
        };
      }));

      const poller = new FramePoller();
      poller.start();

      // First frame
      await vi.runOnlyPendingTimersAsync();
      expect(poller.getLatestFrame()?.captureId).toBe(1);
      expect(closeSpy1).not.toHaveBeenCalled();

      // Second frame
      await vi.runOnlyPendingTimersAsync();
      expect(poller.getLatestFrame()?.captureId).toBe(2);
      // Previous bitmap must have been closed
      expect(closeSpy1).toHaveBeenCalledTimes(1);

      poller.stop();
      // On stop, current frame bitmap is closed
      expect(closeSpy2).toHaveBeenCalledTimes(1);
    });

    it('enforces single in-flight HTTP request invariant', async () => {
      let pendingResolve: ((value: unknown) => void) | null = null;
      const fetchSpy = vi.fn().mockImplementation(() => {
        return new Promise((resolve) => {
          pendingResolve = resolve;
        });
      });
      vi.stubGlobal('fetch', fetchSpy);

      const poller = new FramePoller();
      poller.start();

      // start() schedules fetch via setTimeout(fn, 0); flush it
      await vi.runOnlyPendingTimersAsync();
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      // Attempting to trigger tick while request is in flight should NOT fire another fetch
      vi.advanceTimersByTime(1000);
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      // Now resolve the in-flight fetch
      if (pendingResolve) {
        (pendingResolve as (val: unknown) => void)({
          ok: true,
          headers: new Headers({ 'x-frame-id': '1', 'x-capture-timestamp': '1000' }),
          blob: async () => new Blob([]),
        });
      }
      await vi.runOnlyPendingTimersAsync();

      // Next scheduled tick fires second fetch
      await vi.runOnlyPendingTimersAsync();
      expect(fetchSpy).toHaveBeenCalledTimes(2);

      poller.stop();
    });
  });

  describe('WebSocket Lifecycle Clean Detach', () => {
    it('nulls out all socket event listeners on disconnect() to prevent memory leaks and zombie events', () => {
      class TestWS {
        readyState = 1;
        onopen: (() => void) | null = vi.fn();
        onmessage: ((ev: MessageEvent) => void) | null = vi.fn();
        onclose: (() => void) | null = vi.fn();
        onerror: (() => void) | null = vi.fn();
        close() {}
      }

      const socketInstance = new TestWS();
      vi.stubGlobal('WebSocket', vi.fn().mockImplementation(() => socketInstance));

      const trackSocket = new TrackSocket({ url: 'ws://localhost/ws/tracks' });
      trackSocket.connect();

      expect(socketInstance.onopen).not.toBeNull();
      expect(socketInstance.onmessage).not.toBeNull();
      expect(socketInstance.onclose).not.toBeNull();
      expect(socketInstance.onerror).not.toBeNull();

      trackSocket.disconnect();

      // All handlers must be nulled
      expect(socketInstance.onopen).toBeNull();
      expect(socketInstance.onmessage).toBeNull();
      expect(socketInstance.onclose).toBeNull();
      expect(socketInstance.onerror).toBeNull();
    });

    it('LiveSocket nulls out all event listeners on disconnect()', () => {
      class TestWS {
        readyState = 1;
        onopen: (() => void) | null = vi.fn();
        onmessage: ((ev: MessageEvent) => void) | null = vi.fn();
        onclose: (() => void) | null = vi.fn();
        onerror: (() => void) | null = vi.fn();
        close() {}
      }

      const socketInstance = new TestWS();
      vi.stubGlobal('WebSocket', vi.fn().mockImplementation(() => socketInstance));

      const liveSocket = new LiveSocket({ url: 'ws://localhost/ws/live' });
      liveSocket.connect();

      liveSocket.disconnect();

      expect(socketInstance.onopen).toBeNull();
      expect(socketInstance.onmessage).toBeNull();
      expect(socketInstance.onclose).toBeNull();
      expect(socketInstance.onerror).toBeNull();
    });
  });
});
