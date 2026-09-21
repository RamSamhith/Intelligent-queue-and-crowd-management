/**
 * capacityLogic.ts
 *
 * Pure, UI-framework-free logic for the operator capacity limit feature.
 * All functions are deterministic and unit-testable without React.
 *
 * Architecture notes:
 * - Capacity limit is a USER PREFERENCE (persisted in uiStore/localStorage).
 * - Live occupancy (`current`) always comes from the backend LiveState.
 * - This module never fetches, never touches the backend, never clamps counts.
 */

export type CapacityStatus = 'none' | 'normal' | 'near' | 'at';

/** Ratio of current/capacity at which the UI shows the "approaching" state. */
export const CAPACITY_NEAR_RATIO = 0.8;

/**
 * Consecutive semantic updates required to fire (or clear) the capacity
 * alert. Debounces single noisy frames without touching backend semantics.
 */
export const CAPACITY_CONFIRM_UPDATES = 3;

/** Maximum positive integer accepted as a capacity limit. */
export const CAPACITY_MAX = 100000;

export interface CapacityParseOk {
  ok: true;
  value: number;
}

export interface CapacityParseErr {
  ok: false;
  error: string;
}

export type CapacityParseResult = CapacityParseOk | CapacityParseErr;

/**
 * Validate raw operator input. Accepts only positive integers.
 * Trims whitespace safely; rejects zero/negative/non-numeric/empty.
 */
export function parseCapacityInput(raw: string): CapacityParseResult {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: false, error: 'Enter a number of people.' };
  }
  if (!/^[0-9]+$/.test(trimmed)) {
    return { ok: false, error: 'Use whole people only (e.g. 25).' };
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value <= 0) {
    return { ok: false, error: 'Capacity must be at least 1 person.' };
  }
  if (value > CAPACITY_MAX) {
    return { ok: false, error: `Capacity must be at most ${CAPACITY_MAX}.` };
  }
  return { ok: true, value };
}

/**
 * Derive the display status for a (current, capacity) pair.
 * `capacity === null` means no limit is configured.
 */
export function getCapacityStatus(
  current: number,
  capacity: number | null,
): CapacityStatus {
  if (capacity === null || capacity <= 0) return 'none';
  if (current >= capacity) return 'at';
  if (current >= capacity * CAPACITY_NEAR_RATIO) return 'near';
  return 'normal';
}

/**
 * Format the capacity readout. Never clamps: current > capacity is shown
 * truthfully (e.g. "27 / 25").
 */
export function formatCapacityValue(current: number, capacity: number): string {
  return `${current} / ${capacity}`;
}

// ─── Alert state machine ─────────────────────────────────────────────────────

export type CapacityAlertPhase = 'NORMAL' | 'ACTIVE' | 'RECOVERED';

export interface CapacityAlertState {
  phase: CapacityAlertPhase;
  /** Consecutive updates with current >= capacity (while not ACTIVE). */
  overStreak: number;
  /** Consecutive updates with current < capacity (while ACTIVE). */
  underStreak: number;
  /** Whether the one-shot recovery notice is still visible. */
  recoveryVisible: boolean;
}

export const INITIAL_CAPACITY_ALERT_STATE: CapacityAlertState = {
  phase: 'NORMAL',
  overStreak: 0,
  underStreak: 0,
  recoveryVisible: false,
};

/**
 * Advance the capacity alert state machine by one semantic update.
 *
 * - NORMAL → ACTIVE after CAPACITY_CONFIRM_UPDATES consecutive over-limit updates.
 * - ACTIVE stays ACTIVE while current >= capacity (no duplicate alerts).
 * - ACTIVE → RECOVERED after CAPACITY_CONFIRM_UPDATES consecutive below-limit updates.
 * - RECOVERED is a one-shot notice; call `dismissCapacityRecovery` after presenting it.
 * - capacity === null (or invalid) forces NORMAL and clears all streaks/flags.
 * - Changing the limit is handled naturally: the next updates re-evaluate
 *   against the new limit (an ACTIVE alert clears via RECOVERED only after
 *   confirmed below-limit updates; if the new state is immediately satisfied
 *   the streak logic still applies — no stale notifications).
 */
export function capacityAlertNext(
  prev: CapacityAlertState,
  current: number,
  capacity: number | null,
): CapacityAlertState {
  if (capacity === null || capacity <= 0) {
    return { ...INITIAL_CAPACITY_ALERT_STATE };
  }
  const over = current >= capacity;

  if (prev.phase === 'ACTIVE') {
    if (over) {
      return { ...prev, underStreak: 0, recoveryVisible: false };
    }
    const underStreak = prev.underStreak + 1;
    if (underStreak >= CAPACITY_CONFIRM_UPDATES) {
      return {
        phase: 'RECOVERED',
        overStreak: 0,
        underStreak: 0,
        recoveryVisible: true,
      };
    }
    return { ...prev, underStreak };
  }

  // NORMAL or RECOVERED (recovery notice pending counts as below-limit baseline)
  if (over) {
    const overStreak = prev.overStreak + 1;
    if (overStreak >= CAPACITY_CONFIRM_UPDATES) {
      return {
        phase: 'ACTIVE',
        overStreak: 0,
        underStreak: 0,
        recoveryVisible: false,
      };
    }
    return {
      ...prev,
      phase: 'NORMAL',
      overStreak,
      underStreak: 0,
      recoveryVisible: false,
    };
  }
  return { ...INITIAL_CAPACITY_ALERT_STATE };
}

/** Hide the one-shot recovery notice, returning to NORMAL. */
export function dismissCapacityRecovery(
  prev: CapacityAlertState,
): CapacityAlertState {
  if (prev.phase !== 'RECOVERED') return prev;
  return { ...prev, phase: 'NORMAL', recoveryVisible: false };
}
