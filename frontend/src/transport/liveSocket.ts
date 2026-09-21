/**
 * liveSocket.ts
 *
 * Lane 3 — Live WebSocket client.
 * Connects to /ws/live and feeds packets into semanticStore.
 */

import { LiveStatePacket } from '../types/contracts';
import { semanticStore } from '../state/semanticStore';

export interface LiveSocketConfig {
  url?: string;
  onConnectionChange?: (isConnected: boolean) => void;
}

export class LiveSocket {
  private url: string;
  private ws: WebSocket | null = null;
  private isIntentionalClose: boolean = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts: number = 0;
  public packetsReceivedCount: number = 0;
  private onConnectionChange?: (isConnected: boolean) => void;

  constructor(config: LiveSocketConfig = {}) {
    this.url = config.url ?? this.getDefaultUrl();
    this.onConnectionChange = config.onConnectionChange;
  }

  private getDefaultUrl(): string {
    if (typeof window === 'undefined') return 'ws://127.0.0.1:8000/ws/live';
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws/live`;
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
          const packet: LiveStatePacket = JSON.parse(event.data);
          if (packet && packet.schema_version === 1) {
            this.packetsReceivedCount++;
            semanticStore.ingest(packet);
          }
        } catch {
          // Ignore malformed payloads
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

  public async bootstrapFromRest(): Promise<void> {
    try {
      const res = await fetch('/api/v1/live');
      if (res.ok) {
        const state: LiveStatePacket = await res.json();
        if (state && state.schema_version === 1) {
          semanticStore.ingest(state);
        }
      }
    } catch {
      // 503 if pipeline is not running yet; normal on bootstrap
    }
  }

  private scheduleReconnect(): void {
    if (this.isIntentionalClose) return;
    if (this.reconnectTimer) return;

    const delay = Math.min(500 * Math.pow(1.5, this.reconnectAttempts), 5000);
    this.reconnectAttempts++;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
      // On reconnect, optionally bootstrap state
      void this.bootstrapFromRest();
    }, delay);
  }
}
