/**
 * CameraStateOverlay.tsx
 *
 * Lightweight DOM overlay over the camera viewport.
 * Truthfully reflects the established system state in DOM text (not canvas-painted)
 * so that the label is accessible to screen readers.
 *
 * Priority order (highest to lowest):
 *   1. System not yet known / STARTING            → Connecting to camera…
 *   2. Camera unavailable (OFFLINE/RECONNECTING,
 *      STALE_FRAME, NO_FRAME, SYSTEM_NOT_READY)   → Camera unavailable
 *   3. Frozen / held state                        → Holding last reliable view — not live
 *   4. Fresh frame but tracking unavailable       → Track overlay unavailable — awaiting fresh data
 *   5. Gate PASS + zero tracks                    → No people detected
 *   6. Gate PASS + tracks present                 → (overlay hidden — canvas boxes speak for themselves)
 *
 * Rules:
 * - Derives everything from real frontend/backend state.
 * - Never invents zone/ROI information.
 * - Never claims "No people detected" unless the freshness gate has fully passed.
 * - DOM text only — no canvas-painted text additions.
 * - No animations, gradients, shadows, or dependencies.
 * - Pointer-events disabled so canvas interactions pass through.
 *
 * The overlay renders at z-20 so it is the SINGLE authoritative text source,
 * superseding any canvas-painted placeholder text beneath it.
 */

import React, { useState, useEffect } from 'react';
import { FreshnessEvaluation } from '../transport/freshnessGate';
import { SystemState, CameraHealthState } from '../types/contracts';

export interface CameraStateOverlayProps {
  /** System state from the live semantic packet */
  systemState: SystemState | undefined;
  /** Camera health state from the live semantic packet */
  cameraState: CameraHealthState | undefined;
  /** Whether the backend is holding a frozen frame */
  isFrozen: boolean;
  /** Current track count from live semantic packet (counts.current) */
  currentTrackCount: number;
  /** Getter for freshness evaluation from ObservationCanvas (polled, not React state) */
  getEvaluation: () => FreshnessEvaluation | null;
  /** Called when frozen to clear stale selected track geometry */
  onClearSelectedTrack: () => void;
}

type OverlayVariant = 'connecting' | 'unavailable' | 'frozen' | 'tracks_stale' | 'no_people' | 'none';

interface OverlaySpec {
  variant: OverlayVariant;
  text: string;
}

export function deriveOverlay(
  systemState: SystemState | undefined,
  cameraState: CameraHealthState | undefined,
  isFrozen: boolean,
  currentTrackCount: number,
  evaluation: FreshnessEvaluation | null
): OverlaySpec {
  // 1. No backend state yet or system is STARTING
  if (!systemState || systemState === 'STARTING') {
    return { variant: 'connecting', text: 'Connecting to camera…' };
  }

  // 2. Camera/system unavailable
  //    Covers: OFFLINE, STOPPING, UNSTABLE system states,
  //    camera_state OFFLINE/RECONNECTING, STALE_FRAME, NO_FRAME gate results.
  const systemOffline =
    systemState === 'OFFLINE' ||
    systemState === 'STOPPING' ||
    systemState === 'UNSTABLE';

  const cameraNotConnected =
    cameraState === 'OFFLINE' || cameraState === 'RECONNECTING';

  const gateUnavailable =
    evaluation !== null &&
    (evaluation.status === 'STALE_FRAME' ||
      evaluation.status === 'NO_FRAME' ||
      evaluation.status === 'SYSTEM_NOT_READY');

  if (systemOffline || cameraNotConnected || gateUnavailable) {
    return { variant: 'unavailable', text: 'Camera unavailable' };
  }

  // 3. Frozen / held state
  if (isFrozen) {
    return { variant: 'frozen', text: 'Holding last reliable view — not live' };
  }

  // 4. System is LIVE/DEGRADED, camera connected, not frozen — check track overlay
  //    Only claim track stale if gate is actually blocking renders for track reasons.
  const trackOverlayUnavailable =
    evaluation !== null &&
    !evaluation.canRenderBoxes &&
    (evaluation.status === 'STALE_TRACKS' ||
      evaluation.status === 'NO_TRACKS' ||
      evaluation.status === 'SESSION_MISMATCH');

  if (trackOverlayUnavailable) {
    return {
      variant: 'tracks_stale',
      text: 'Track overlay unavailable — awaiting fresh data',
    };
  }

  // 5. Gate fully passed, fresh frame + fresh tracks — but zero people present.
  //    Use counts.current from semantic state as the authoritative person count.
  //    The gate passing means: system LIVE/DEGRADED, frame fresh, tracks fresh, session match.
  if (evaluation !== null && evaluation.canRenderBoxes && currentTrackCount === 0) {
    return { variant: 'no_people', text: 'No people detected' };
  }

  // 6. Everything is fine and people are present — hide overlay
  return { variant: 'none', text: '' };
}

export const CameraStateOverlay: React.FC<CameraStateOverlayProps> = ({
  systemState,
  cameraState,
  isFrozen,
  currentTrackCount,
  getEvaluation,
  onClearSelectedTrack,
}) => {
  const [evaluation, setEvaluation] = useState<FreshnessEvaluation | null>(
    () => getEvaluation()
  );

  // Poll freshness evaluation at 4 Hz (same cadence as ObservationCanvas freshness timer)
  useEffect(() => {
    const timer = setInterval(() => {
      setEvaluation(getEvaluation());
    }, 250);
    return () => clearInterval(timer);
  }, [getEvaluation]);

  // Clear selected track when frozen to prevent stale geometry from implying live data
  useEffect(() => {
    if (isFrozen) {
      onClearSelectedTrack();
    }
  }, [isFrozen, onClearSelectedTrack]);

  const spec = deriveOverlay(systemState, cameraState, isFrozen, currentTrackCount, evaluation);

  if (spec.variant === 'none') return null;

  // Colour mapping via CSS variables — restrained, no background fills
  const textColorVar: Record<OverlayVariant, string> = {
    connecting: 'var(--color-text-muted)',
    unavailable: 'var(--color-text-secondary)',
    frozen: 'var(--color-observation)',
    tracks_stale: 'var(--color-text-muted)',
    no_people: 'var(--color-text-muted)',
    none: '',
  };

  // Never place diagnostic/tracking status text across the center of a person's face.
  // Keep `tracks_stale` and `no_people` anchored cleanly along the bottom edge.
  if (spec.variant === 'tracks_stale' || spec.variant === 'no_people') {
    return (
      <div
        className="absolute inset-x-0 bottom-2 z-20 flex justify-center px-2 pointer-events-none select-none"
        aria-live="polite"
        aria-atomic="true"
      >
        <span
          className="px-2.5 py-1 rounded text-[11px] font-mono tracking-wide border"
          style={{
            color: textColorVar[spec.variant],
            backgroundColor: 'color-mix(in srgb, var(--color-bg) 85%, transparent)',
            borderColor: 'var(--color-border)',
          }}
          role="status"
          aria-label={spec.text}
        >
          {spec.text}
        </span>
      </div>
    );
  }

  return (
    <div
      className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none select-none"
      style={{ background: 'transparent' }}
      aria-live="polite"
      aria-atomic="true"
    >
      <span
        className="text-xs font-mono tracking-wide"
        style={{ color: textColorVar[spec.variant] }}
        role="status"
        aria-label={spec.text}
      >
        {spec.text}
      </span>
    </div>
  );
};
