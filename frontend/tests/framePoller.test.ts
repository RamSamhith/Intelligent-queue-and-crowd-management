import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FramePoller } from '../src/transport/framePoller';

describe('FramePoller', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllTimers();
  });

  it('correctly parses all required metadata headers on 200 OK response', async () => {
    const mockHeaders = new Headers({
      'x-frame-id': '42',
      'x-capture-timestamp': '1740000000.123456',
      'x-frame-width': '640',
      'x-frame-height': '480',
      'cache-control': 'no-store, must-revalidate',
    });

    const mockBlob = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        headers: mockHeaders,
        blob: async () => mockBlob,
      })
    );

    let receivedFrame: unknown = null;
    const poller = new FramePoller({
      onFrameUpdate: (frame) => {
        receivedFrame = frame;
      },
    });

    poller.start();
    await vi.runOnlyPendingTimersAsync();

    expect(receivedFrame).not.toBeNull();
    const f = receivedFrame as {
      captureId: number;
      captureTs: number;
      width: number;
      height: number;
      cacheControl: string;
    };
    expect(f.captureId).toBe(42);
    expect(f.captureTs).toBe(1740000000.123456);
    expect(f.width).toBe(640);
    expect(f.height).toBe(480);
    expect(f.cacheControl).toContain('no-store');

    poller.stop();
  });

  it('handles missing or malformed headers gracefully with fallbacks', async () => {
    const emptyHeaders = new Headers({});
    const mockBlob = new Blob([], { type: 'image/jpeg' });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        headers: emptyHeaders,
        blob: async () => mockBlob,
      })
    );

    let receivedFrame: unknown = null;
    const poller = new FramePoller({
      onFrameUpdate: (frame) => {
        receivedFrame = frame;
      },
    });

    poller.start();
    await vi.runOnlyPendingTimersAsync();

    expect(receivedFrame).not.toBeNull();
    const f = receivedFrame as { captureId: number; width: number; height: number };
    expect(f.captureId).toBe(0);
    expect(f.width).toBe(640);
    expect(f.height).toBe(480);

    poller.stop();
  });

  it('skips duplicate frame IDs without re-invoking onFrameUpdate', async () => {
    const headers1 = new Headers({
      'x-frame-id': '10',
      'x-capture-timestamp': '1000.0',
      'x-frame-width': '640',
      'x-frame-height': '480',
    });

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: headers1,
      blob: async () => new Blob([], { type: 'image/jpeg' }),
    });
    vi.stubGlobal('fetch', mockFetch);

    let frameUpdates = 0;
    const poller = new FramePoller({
      onFrameUpdate: () => {
        frameUpdates++;
      },
    });

    poller.start();
    // First fetch
    await vi.runOnlyPendingTimersAsync();
    expect(frameUpdates).toBe(1);

    // Second fetch with identical frame ID (normal camera repeat)
    await vi.runOnlyPendingTimersAsync();
    // Should NOT re-decode duplicate frame
    expect(frameUpdates).toBe(1);

    poller.stop();
  });

  it('discards out-of-order responses with older capture timestamp', async () => {
    let callCount = 0;
    const mockFetch = vi.fn().mockImplementation(async () => {
      callCount++;
      if (callCount === 1) {
        return {
          ok: true,
          headers: new Headers({
            'x-frame-id': '10',
            'x-capture-timestamp': '1000.5',
          }),
          blob: async () => new Blob([], { type: 'image/jpeg' }),
        };
      } else {
        // Second response arrives with older timestamp (out of order network response)
        return {
          ok: true,
          headers: new Headers({
            'x-frame-id': '9',
            'x-capture-timestamp': '1000.2',
          }),
          blob: async () => new Blob([], { type: 'image/jpeg' }),
        };
      }
    });
    vi.stubGlobal('fetch', mockFetch);

    let latestReceivedId = 0;
    const poller = new FramePoller({
      onFrameUpdate: (frame) => {
        latestReceivedId = frame.captureId;
      },
    });

    poller.start();
    await vi.runOnlyPendingTimersAsync();
    expect(latestReceivedId).toBe(10);

    await vi.runOnlyPendingTimersAsync();
    // Should remain 10, discard 9
    expect(latestReceivedId).toBe(10);

    poller.stop();
  });

  it('applies exponential backoff on 503 error without crashing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
      })
    );

    let hasError = false;
    const poller = new FramePoller({
      onErrorState: (err) => {
        hasError = err;
      },
    });

    poller.start();
    await vi.runOnlyPendingTimersAsync();

    expect(hasError).toBe(true);
    poller.stop();
  });

  it('pauses polling when document is hidden and resumes when visible', async () => {
    let fetchCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () => {
        fetchCount++;
        return {
          ok: true,
          headers: new Headers({ 'x-frame-id': String(fetchCount) }),
          blob: async () => new Blob([], { type: 'image/jpeg' }),
        };
      })
    );

    const poller = new FramePoller();
    poller.start();
    await vi.runOnlyPendingTimersAsync();
    expect(fetchCount).toBe(1);

    // Hide document
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));

    // Advance timers while hidden
    vi.advanceTimersByTime(2000);
    // Should NOT fetch while hidden
    expect(fetchCount).toBe(1);

    // Reveal document
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));

    await vi.runOnlyPendingTimersAsync();
    // Resumes immediately
    expect(fetchCount).toBe(2);

    poller.stop();
  });
});
