/**
 * CapacityAlertBanner.tsx
 *
 * Frontend-local capacity alert, rendered in the AlertRail area beneath the
 * header / above the camera. It mirrors the AlertRail visual language without
 * covering the camera.
 *
 * State machine (see capacityLogic.ts):
 *   NORMAL → (3 consecutive over-limit updates) → ACTIVE
 *   ACTIVE → (3 consecutive below-limit updates) → RECOVERED (one-shot notice)
 *   RECOVERED → NORMAL after a short presentation window.
 *
 * - Fires only on confirmed transitions: no per-frame/per-render duplicates.
 * - Announces only meaningful state changes via a polite live region.
 * - Never fabricates occupancy: all counts come from the semantic live state.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useSemanticState } from '../state/semanticStore';
import { useUiStore } from '../state/uiStore';
import {
  INITIAL_CAPACITY_ALERT_STATE,
  capacityAlertNext,
  dismissCapacityRecovery,
  type CapacityAlertState,
} from '../state/capacityLogic';

/** How long the recovery notice stays visible (ms). */
export const CAPACITY_RECOVERY_VISIBLE_MS = 8000;

export const CapacityAlertBanner: React.FC = () => {
  const semanticState = useSemanticState();
  const capacityLimit = useUiStore((s) => s.capacityLimit);

  const [machine, setMachine] = useState<CapacityAlertState>(
    INITIAL_CAPACITY_ALERT_STATE,
  );
  const machineRef = useRef(machine);
  machineRef.current = machine;

  const current = semanticState?.counts?.current ?? 0;
  const backendCapacity = semanticState?.occupancy?.capacity ?? null;
  const effective =
    capacityLimit ??
    (backendCapacity && backendCapacity > 0 ? backendCapacity : null);

  // Advance the machine once per semantic update (not per render), and
  // immediately re-evaluate when the operator changes/removes the limit.
  const lastSeenRef = useRef<{ frame: number; session: string | null }>({
    frame: -1,
    session: null,
  });
  const lastEffectiveRef = useRef<number | null>(null);
  useEffect(() => {
    if (!semanticState) return;
    const key = semanticState.session_id;
    // Session change resets the machine: counts from a prior session must
    // never leak into the new session's alert state.
    if (lastSeenRef.current.session !== null && lastSeenRef.current.session !== key) {
      const reset = capacityAlertNext(INITIAL_CAPACITY_ALERT_STATE, current, effective);
      setMachine(reset);
      lastSeenRef.current = { frame: semanticState.frame_id, session: key };
      lastEffectiveRef.current = effective;
      return;
    }
    const frameNew =
      lastSeenRef.current.frame !== semanticState.frame_id ||
      lastSeenRef.current.session !== key;
    const capacityChanged = lastEffectiveRef.current !== effective;
    if (!frameNew && !capacityChanged) {
      return;
    }
    lastSeenRef.current = { frame: semanticState.frame_id, session: key };
    lastEffectiveRef.current = effective;
    setMachine((prev) => capacityAlertNext(prev, current, effective));
  }, [semanticState, current, effective]);

  // Auto-dismiss the one-shot recovery notice.
  useEffect(() => {
    if (machine.phase !== 'RECOVERED' || !machine.recoveryVisible) return;
    const t = setTimeout(() => {
      setMachine((prev) => dismissCapacityRecovery(prev));
    }, CAPACITY_RECOVERY_VISIBLE_MS);
    return () => clearTimeout(t);
  }, [machine.phase, machine.recoveryVisible]);

  const announcement = useMemo(() => {
    if (machine.phase === 'ACTIVE' && effective !== null) {
      return `Capacity limit reached. Current occupancy is ${current} ${current === 1 ? 'person' : 'people'}, limit ${effective}.`;
    }
    if (machine.phase === 'RECOVERED' && machine.recoveryVisible && effective !== null) {
      return `Capacity restored. Current occupancy is ${current} ${current === 1 ? 'person' : 'people'}, limit ${effective}.`;
    }
    return '';
  }, [machine.phase, machine.recoveryVisible, current, effective]);

  if (machine.phase !== 'ACTIVE' && !(machine.phase === 'RECOVERED' && machine.recoveryVisible)) {
    // Quiet empty state: no banner, but keep the polite announcer mounted so
    // transitions are announced exactly once.
    return <div aria-live="polite" className="sr-only" data-testid="capacity-announcer" />;
  }

  const isActive = machine.phase === 'ACTIVE';
  const borderStyle: React.CSSProperties = isActive
    ? {
        borderColor: 'color-mix(in srgb, var(--color-critical) 60%, transparent)',
        backgroundColor: 'color-mix(in srgb, var(--color-critical) 10%, transparent)',
        color: 'var(--color-critical)',
      }
    : {
        borderColor: 'color-mix(in srgb, var(--color-sage) 60%, transparent)',
        backgroundColor: 'color-mix(in srgb, var(--color-sage) 10%, transparent)',
        color: 'var(--color-sage)',
      };

  return (
    <div className="w-full space-y-2 mb-3" data-testid="capacity-alert-area">
      {/* Polite announcer: text changes only on alert transitions. */}
      <div aria-live="polite" className="sr-only" data-testid="capacity-announcer">
        {announcement}
      </div>
      <div
        className="flex items-center justify-between px-3.5 py-2.5 rounded border text-xs select-none"
        style={borderStyle}
        role="alert"
        data-testid={isActive ? 'capacity-alert-active' : 'capacity-alert-recovered'}
      >
        <div className="flex items-center space-x-2.5 min-w-0">
          {isActive ? (
            <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--color-critical)' }} aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--color-sage)' }} aria-hidden="true" />
          )}
          <div className="min-w-0">
            <span className="font-mono font-semibold tracking-wide uppercase mr-2">
              {isActive ? 'Capacity limit reached' : 'Capacity restored'}
            </span>
            <span style={{ color: 'var(--color-text-primary)' }}>
              {current} {current === 1 ? 'person' : 'people'} · limit {effective}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
