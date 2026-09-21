/**
 * trackSocket.ts
 *
 * Lane 2 — Tracks WebSocket client.
 * Connects to /ws/tracks.
 * Stores latest packet in a mutable buffer (latest-wins).
 *
 * Track arrays MUST NOT live in:
 * - React state
 * - Zustand
 * - TanStack Query
 */

import { TracksPacket } from '../types/contracts';

export interface TrackSocketConfig {
  url?: string;
  onTrackUpdate?: (packet: TracksPacket) => void;
  onConnectionChange?: (isConnected: boolean) => void;
}

export class TrackSocket {
  private url: string;
  private ws: WebSocket | null = null;
  private isIntentionalClose: boolean = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts: number = 0;

  // Mutable latest track buffer (latest-wins)
  private latestPacket: TracksPacket | null = null;
  public packetsReceivedCount: number = 0;
  private onTrackUpdate?: (packet: TracksPacket) => void;
  private onConnectionChange?: (isConnected: boolean) => void;

  constructor(config: TrackSocketConfig = {}) {
    this.url = config.url ?? this.getDefaultUrl();
    this.onTrackUpdate = config.onTrackUpdate;
    this.onConnectionChange = config.onConnectionChange;
  }

  private getDefaultUrl(): string {
    if (typeof window === 'undefined') return 'ws://127.0.0.1:8000/ws/tracks';
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws/tracks`;
  }

  public connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.isIntentionalClose = false;
    try {
      this.ws = new WebSocket(this.url);

      this.ws.onopen = () => {
        this.reconnectAttempts = 0;
        this.onConnectionChange?.(true);
      };

      this.ws.onmessage = (event: MessageEvent) => {
        try {
          const packet: TracksPacket = JSON.parse(event.data);
          if (packet && Array.isArray(packet.tracks)) {
            this.packetsReceivedCount++;
            this.latestPacket = packet;
            this.onTrackUpdate?.(packet);
          }
        } catch {
          // Ignore invalid frames
        }
      };

      this.ws.onclose = () => {
        this.onConnectionChange?.(false);
        this.ws = null;
        if (!this.isIntentionalClose) {
          this.scheduleReconnect();
        }
      };

      this.ws.onerror = () => {
        this.ws?.close();
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  public disconnect(): void {
    this.isIntentionalClose = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.close();
      this.ws = null;
    }
    this.onConnectionChange?.(false);
  }

  public getLatestPacket(): TracksPacket | null {
    return this.latestPacket;
  }

  public clear(): void {
    this.latestPacket = null;
  }

  private scheduleReconnect(): void {
    if (this.isIntentionalClose) return;
    if (this.reconnectTimer) return;

    // Exponential backoff: 500ms, 1s, 2s, capped at 5s
    const delay = Math.min(500 * Math.pow(1.5, this.reconnectAttempts), 5000);
    this.reconnectAttempts++;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }
}
