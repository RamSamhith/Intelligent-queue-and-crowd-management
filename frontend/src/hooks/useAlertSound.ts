/**
 * useAlertSound.ts
 *
 * Subscribes to semanticStore alert transitions and plays a short
 * Web Audio API notification chime when a new alert becomes active.
 *
 * State logic:
 *   - Initial page load with existing alerts: NO sound
 *   - inactive -> active: play once
 *   - active -> active (same alert): no sound
 *   - active -> inactive: no sound
 *   - inactive -> active (after clear): play once
 *   - Multiple alerts arriving together: at most one sound
 *
 * Uses Web Audio API — no external files or dependencies.
 */

import { useEffect, useRef } from 'react';
import { semanticStore } from '../state/semanticStore';
import { useUiStore } from '../state/uiStore';
import type { AlertSeverity } from '../types/contracts';

/* -------------------------------------------------------------------------- */
/*  Audio synthesis                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Play a short notification chime using the Web Audio API.
 * Designed to be mockable: looks up `AudioContext` from the global scope.
 */
export function playChime(severity: AlertSeverity): void {
  try {
    // Look up AudioContext from global scope each call for testability
    const AudioCtx =
      typeof window !== 'undefined'
        ? (globalThis as any).AudioContext as (new () => AudioContext) | undefined
        : undefined;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const resume = ctx.state === 'suspended' ? ctx.resume() : Promise.resolve();

    resume.then(() => {
      const now = ctx.currentTime;

      if (severity === 'CRITICAL') {
        // Three-note ascending chime — more noticeable
        const notes = [523.25, 659.25, 783.99]; // C5, E5, G5
        notes.forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = freq;
          gain.gain.setValueAtTime(0, now + i * 0.12);
          gain.gain.linearRampToValueAtTime(0.15, now + i * 0.12 + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.25);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + i * 0.12);
          osc.stop(now + i * 0.12 + 0.3);
        });
      } else {
        // Two-note subtle chime — WARNING or unrecognised severity
        const notes = [880, 1108.73]; // A5, C#6
        notes.forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = freq;
          gain.gain.setValueAtTime(0, now + i * 0.1);
          gain.gain.linearRampToValueAtTime(0.1, now + i * 0.1 + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.1 + 0.2);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + i * 0.1);
          osc.stop(now + i * 0.1 + 0.25);
        });
      }
    }).catch(() => {
      // Autoplay blocked or AudioContext unavailable — fail silently
    });
  } catch {
    // AudioContext not available — fail silently
  }
}

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function getActiveAlertIds(alerts: { id: string; status: string }[] | undefined): string {
  if (!alerts || alerts.length === 0) return '';
  return alerts
    .filter((a) => a.status === 'ACTIVE')
    .map((a) => a.id)
    .sort()
    .join(',');
}

function getHighestSeverity(
  alerts: { severity: AlertSeverity; status: string }[] | undefined
): AlertSeverity | null {
  if (!alerts || alerts.length === 0) return null;
  const active = alerts.filter((a) => a.status === 'ACTIVE');
  if (active.length === 0) return null;
  if (active.some((a) => a.severity === 'CRITICAL')) return 'CRITICAL';
  return 'WARNING';
}

/* -------------------------------------------------------------------------- */
/*  Hook                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Hook: watch alert transitions on semanticStore and play notification sound.
 * Mount inside LiveView (or any component that has semanticStore active).
 */
export function useAlertSound(): void {
  const hasInitializedRef = useRef(false);
  const prevAlertIdsRef = useRef('');

  useEffect(() => {
    const unsubscribe = semanticStore.subscribe((packet) => {
      if (!packet) return;

      // Gate: respect sound preference
      if (!useUiStore.getState().isAlertSoundEnabled) {
        prevAlertIdsRef.current = getActiveAlertIds(packet.alerts);
        return;
      }

      const currentActiveIds = getActiveAlertIds(packet.alerts);

      if (!hasInitializedRef.current) {
        // First packet: record state, do NOT play sound
        hasInitializedRef.current = true;
        prevAlertIdsRef.current = currentActiveIds;
        return;
      }

      // Compare with previous
      const prevIds = prevAlertIdsRef.current;
      prevAlertIdsRef.current = currentActiveIds;

      if (currentActiveIds === prevIds) {
        // No change in active alerts — no sound
        return;
      }

      if (currentActiveIds.length === 0) {
        // All alerts cleared — no sound
        return;
      }

      // Check if there are new alert IDs that weren't in the previous set
      const prevSet = new Set(prevIds.split(',').filter(Boolean));
      const currentIds = currentActiveIds.split(',').filter(Boolean);
      const hasNew = currentIds.some((id) => !prevSet.has(id));

      if (hasNew) {
        // New alert(s) became active — play at most one sound
        const severity = getHighestSeverity(packet.alerts);
        if (severity) {
          playChime(severity);
        }
      }
    });

    return () => unsubscribe();
  }, []);
}
