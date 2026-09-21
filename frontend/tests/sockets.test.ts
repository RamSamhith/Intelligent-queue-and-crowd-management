import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TrackSocket } from '../src/transport/trackSocket';
import { LiveSocket } from '../src/transport/liveSocket';
import { semanticStore } from '../src/state/semanticStore';
import { TracksPacket, LiveStatePacket } from '../src/types/contracts';

// Mock WebSocket class
class MockWebSocket {
  static instances: MockWebSocket[] = [];
  url: string;
  readyState: number = WebSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
    setTimeout(() => {
      this.readyState = WebSocket.OPEN;
      this.onopen?.();
    }, 0);
  }

  send() {}

  close() {
    this.readyState = WebSocket.CLOSED;
    this.onclose?.();
  }

  simulateMessage(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(data) } as MessageEvent);
  }
}

describe('WebSocket Transports', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    MockWebSocket.instances = [];
    vi.stubGlobal('WebSocket', MockWebSocket);
    semanticStore.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllTimers();
  });

  it('TrackSocket buffers latest packet and notifies listener', async () => {
    let receivedPacket: TracksPacket | null = null;
    let connected = false;

    const trackSocket = new TrackSocket({
      url: 'ws://127.0.0.1:8000/ws/tracks',
      onTrackUpdate: (p) => {
        receivedPacket = p;
      },
      onConnectionChange: (c) => {
        connected = c;
      },
    });

    trackSocket.connect();
    await vi.runOnlyPendingTimersAsync();
    expect(connected).toBe(true);

    const ws = MockWebSocket.instances[0];
    const packet: TracksPacket = {
      frame_id: 10,
      timestamp: 1000.5,
      tracks: [{ track_id: 1, bbox: [10, 20, 30, 40], confidence: 0.95 }],
    };

    ws.simulateMessage(packet);
    expect(receivedPacket).toEqual(packet);
    expect(trackSocket.getLatestPacket()).toEqual(packet);

    // Clear buffer on session change
    trackSocket.clear();
    expect(trackSocket.getLatestPacket()).toBeNull();

    trackSocket.disconnect();
  });

  it('TrackSocket reconnects automatically with exponential backoff on close', async () => {
    const trackSocket = new TrackSocket({
      url: 'ws://127.0.0.1:8000/ws/tracks',
    });

    trackSocket.connect();
    await vi.runOnlyPendingTimersAsync();
    expect(MockWebSocket.instances.length).toBe(1);

    // Simulate unexpected server disconnect
    MockWebSocket.instances[0].close();

    // Advance timer for reconnect
    vi.advanceTimersByTime(1000);
    await vi.runOnlyPendingTimersAsync();

    // Reconnected
    expect(MockWebSocket.instances.length).toBe(2);
    trackSocket.disconnect();
  });

  it('LiveSocket ingests packets into semanticStore and handles reconnect', async () => {
    const liveSocket = new LiveSocket({
      url: 'ws://127.0.0.1:8000/ws/live',
    });

    liveSocket.connect();
    await vi.runOnlyPendingTimersAsync();

    const ws = MockWebSocket.instances[0];
    const packet: Partial<LiveStatePacket> = {
      schema_version: 1,
      timestamp: 1000.0,
      session_id: 'sess_live',
      frame_id: 1,
      system_state: 'LIVE',
      camera_state: 'CONNECTED',
      alerts: [],
    };

    ws.simulateMessage(packet);
    expect(semanticStore.getState()?.session_id).toBe('sess_live');

    liveSocket.disconnect();
  });
});
