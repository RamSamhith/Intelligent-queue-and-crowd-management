/**
 * semanticStore.ts
 *
 * Lane 3 — Semantic Store.
 * Receives LiveState packets from /ws/live.
 *
 * Coalesces normal telemetry updates to <= 4Hz (250ms interval) to avoid
 * re-rendering React at 25-30 FPS.
 *
 * Emits IMMEDIATELY upon important alert or state transitions:
 * - session_id changes (new session boundary resets all per-session UI state)
 * - system_state changes
 * - camera_state changes
 * - is_frozen changes
 * - active alert list changes
 */

import { useState, useEffect } from 'react';
import { LiveStatePacket } from '../types/contracts';

type Listener = (state: LiveStatePacket | null) => void;

class SemanticStore {
  private currentState: LiveStatePacket | null = null;
  private listeners: Set<Listener> = new Set();
  private lastEmitTime: number = 0;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingState: LiveStatePacket | null = null;
  private readonly coalesceWindowMs: number = 250; // 4 Hz max for regular metrics

  private onSessionChangeCallback?: (newSessionId: string, oldSessionId: string) => void;

  public getState(): LiveStatePacket | null {
    return this.currentState;
  }

  public setOnSessionChange(cb: (newSessionId: string, oldSessionId: string) => void): void {
    this.onSessionChangeCallback = cb;
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    // Initial call
    listener(this.currentState);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(state: LiveStatePacket | null): void {
    this.currentState = state;
    this.lastEmitTime = Date.now();
    for (const listener of this.listeners) {
      listener(state);
    }
  }

  public ingest(packet: LiveStatePacket): void {
    const prev = this.currentState;

    // Detect session change
    const isSessionChange = Boolean(prev && prev.session_id !== packet.session_id);
    if (isSessionChange) {
      this.onSessionChangeCallback?.(packet.session_id, prev!.session_id);
    }

    // Check for immediate transition triggers
    const isStateTransition = !prev || prev.system_state !== packet.system_state;
    const isCameraTransition = !prev || prev.camera_state !== packet.camera_state;
    const isFrozenTransition = !prev || prev.is_frozen !== packet.is_frozen;

    const prevAlertIds = prev && prev.alerts ? prev.alerts.map((a) => a.id).sort().join(',') : '';
    const nextAlertIds = packet.alerts ? packet.alerts.map((a) => a.id).sort().join(',') : '';
    const isAlertTransition = prevAlertIds !== nextAlertIds;

    const isImmediate =
      isSessionChange ||
      isStateTransition ||
      isCameraTransition ||
      isFrozenTransition ||
      isAlertTransition;

    if (isImmediate) {
      if (this.pendingTimer) {
        clearTimeout(this.pendingTimer);
        this.pendingTimer = null;
        this.pendingState = null;
      }
      this.notify(packet);
      return;
    }

    // Coalesce normal telemetry to <= 4Hz
    const now = Date.now();
    const elapsed = now - this.lastEmitTime;

    if (elapsed >= this.coalesceWindowMs) {
      if (this.pendingTimer) {
        clearTimeout(this.pendingTimer);
        this.pendingTimer = null;
        this.pendingState = null;
      }
      this.notify(packet);
    } else {
      this.pendingState = packet;
      if (!this.pendingTimer) {
        this.pendingTimer = setTimeout(() => {
          this.pendingTimer = null;
          if (this.pendingState) {
            const next = this.pendingState;
            this.pendingState = null;
            this.notify(next);
          }
        }, this.coalesceWindowMs - elapsed);
      }
    }
  }

  public reset(): void {
    if (this.pendingTimer) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
      this.pendingState = null;
    }
    this.notify(null);
  }
}

export const semanticStore = new SemanticStore();

/**
 * React hook to consume throttled LiveState (<=4Hz).
 */
export function useSemanticState(): LiveStatePacket | null {
  const [state, setState] = useState<LiveStatePacket | null>(() => semanticStore.getState());

  useEffect(() => {
    return semanticStore.subscribe((next) => {
      setState(next);
    });
  }, []);

  return state;
}
