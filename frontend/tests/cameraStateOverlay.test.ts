/**
 * cameraStateOverlay.test.ts
 *
 * Unit tests for deriveOverlay — the pure priority-ordered state machine
 * that drives the CameraStateOverlay DOM text.
 *
 * No React, no DOM, no timers: pure function testing only.
 */

import { describe, it, expect } from 'vitest';
import { deriveOverlay } from '../src/components/CameraStateOverlay';
import type { FreshnessEvaluation } from '../src/transport/freshnessGate';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeEval(
  status: FreshnessEvaluation['status'],
  canRenderBoxes: boolean = status === 'PASS'
): FreshnessEvaluation {
  return {
    canRenderBoxes,
    status,
    message: '',
    frameAgeSec: 0.1,
    trackAgeSec: 0.1,
    toleranceSec: 0.75,
  };
}

// ---------------------------------------------------------------------------
// Priority 1 — STARTING / no state yet
// ---------------------------------------------------------------------------

describe('deriveOverlay — Priority 1: connecting', () => {
  it('returns connecting when systemState is undefined (no backend state yet)', () => {
    const result = deriveOverlay(undefined, undefined, false, 0, null);
    expect(result.variant).toBe('connecting');
    expect(result.text).toBe('Connecting to camera\u2026');
  });

  it('returns connecting when systemState is STARTING', () => {
    const result = deriveOverlay('STARTING', 'CONNECTED', false, 5, makeEval('PASS'));
    expect(result.variant).toBe('connecting');
    expect(result.text).toBe('Connecting to camera\u2026');
  });
});

// ---------------------------------------------------------------------------
// Priority 2 — Camera / system unavailable
// ---------------------------------------------------------------------------

describe('deriveOverlay — Priority 2: unavailable', () => {
  it('returns unavailable when systemState is OFFLINE', () => {
    const result = deriveOverlay('OFFLINE', 'CONNECTED', false, 0, makeEval('PASS'));
    expect(result.variant).toBe('unavailable');
    expect(result.text).toBe('Camera unavailable');
  });

  it('returns unavailable when systemState is STOPPING', () => {
    const result = deriveOverlay('STOPPING', 'CONNECTED', false, 0, makeEval('PASS'));
    expect(result.variant).toBe('unavailable');
  });

  it('returns unavailable when systemState is UNSTABLE', () => {
    const result = deriveOverlay('UNSTABLE', 'CONNECTED', false, 0, makeEval('PASS'));
    expect(result.variant).toBe('unavailable');
  });

  it('returns unavailable when cameraState is OFFLINE', () => {
    const result = deriveOverlay('LIVE', 'OFFLINE', false, 5, makeEval('PASS'));
    expect(result.variant).toBe('unavailable');
  });

  it('returns unavailable when cameraState is RECONNECTING', () => {
    const result = deriveOverlay('LIVE', 'RECONNECTING', false, 5, makeEval('PASS'));
    expect(result.variant).toBe('unavailable');
  });

  it('returns unavailable when gate status is STALE_FRAME', () => {
    const result = deriveOverlay('LIVE', 'CONNECTED', false, 0, makeEval('STALE_FRAME', false));
    expect(result.variant).toBe('unavailable');
  });

  it('returns unavailable when gate status is NO_FRAME', () => {
    const result = deriveOverlay('LIVE', 'CONNECTED', false, 0, makeEval('NO_FRAME', false));
    expect(result.variant).toBe('unavailable');
  });

  it('returns unavailable when gate status is SYSTEM_NOT_READY', () => {
    const result = deriveOverlay('LIVE', 'CONNECTED', false, 0, makeEval('SYSTEM_NOT_READY', false));
    expect(result.variant).toBe('unavailable');
  });

  it('does NOT fire unavailable when evaluation is null (evaluation not yet received)', () => {
    // null evaluation should not trigger gateUnavailable — only evaluated after gate known
    const result = deriveOverlay('LIVE', 'CONNECTED', false, 3, null);
    // With null evaluation, frozen=false, LIVE/CONNECTED and tracks present → none
    expect(result.variant).toBe('none');
  });
});

// ---------------------------------------------------------------------------
// Priority 3 — Frozen
// ---------------------------------------------------------------------------

describe('deriveOverlay — Priority 3: frozen', () => {
  it('returns frozen when isFrozen is true and system is LIVE', () => {
    const result = deriveOverlay('LIVE', 'CONNECTED', true, 3, makeEval('FROZEN', false));
    expect(result.variant).toBe('frozen');
    expect(result.text).toBe('Holding last reliable view \u2014 not live');
  });

  it('returns frozen even when evaluation is null (isFrozen takes priority after unavailable check)', () => {
    const result = deriveOverlay('LIVE', 'CONNECTED', true, 0, null);
    expect(result.variant).toBe('frozen');
  });

  it('frozen does NOT fire when systemState is OFFLINE (unavailable has higher priority)', () => {
    const result = deriveOverlay('OFFLINE', 'CONNECTED', true, 0, null);
    expect(result.variant).toBe('unavailable');
  });
});

// ---------------------------------------------------------------------------
// Priority 4 — Track overlay unavailable
// ---------------------------------------------------------------------------

describe('deriveOverlay — Priority 4: tracks_stale', () => {
  it('returns tracks_stale when gate blocks on STALE_TRACKS', () => {
    const result = deriveOverlay('LIVE', 'CONNECTED', false, 0, makeEval('STALE_TRACKS', false));
    expect(result.variant).toBe('tracks_stale');
    expect(result.text).toBe('Track overlay unavailable \u2014 awaiting fresh data');
  });

  it('returns tracks_stale when gate blocks on NO_TRACKS', () => {
    const result = deriveOverlay('LIVE', 'CONNECTED', false, 0, makeEval('NO_TRACKS', false));
    expect(result.variant).toBe('tracks_stale');
  });

  it('returns tracks_stale when gate blocks on SESSION_MISMATCH', () => {
    const result = deriveOverlay('LIVE', 'CONNECTED', false, 0, makeEval('SESSION_MISMATCH', false));
    expect(result.variant).toBe('tracks_stale');
  });

  it('does NOT return tracks_stale when canRenderBoxes is true (PASS with zero tracks → no_people)', () => {
    const result = deriveOverlay('LIVE', 'CONNECTED', false, 0, makeEval('PASS', true));
    expect(result.variant).toBe('no_people');
  });

  it('does NOT fire tracks_stale when frozen (frozen has higher priority)', () => {
    const result = deriveOverlay('LIVE', 'CONNECTED', true, 0, makeEval('STALE_TRACKS', false));
    expect(result.variant).toBe('frozen');
  });
});

// ---------------------------------------------------------------------------
// Priority 5 — No people detected
// ---------------------------------------------------------------------------

describe('deriveOverlay — Priority 5: no_people', () => {
  it('returns no_people when gate passes and currentTrackCount is zero', () => {
    const result = deriveOverlay('LIVE', 'CONNECTED', false, 0, makeEval('PASS', true));
    expect(result.variant).toBe('no_people');
    expect(result.text).toBe('No people detected');
  });

  it('does NOT claim no_people when tracks are temporarily absent (NO_TRACKS without canRenderBoxes)', () => {
    // NO_TRACKS with canRenderBoxes=false → tracks_stale, NOT no_people
    const result = deriveOverlay('LIVE', 'CONNECTED', false, 0, makeEval('NO_TRACKS', false));
    expect(result.variant).toBe('tracks_stale');
    expect(result.variant).not.toBe('no_people');
  });

  it('does NOT claim no_people when evaluation is null (freshness not yet known)', () => {
    const result = deriveOverlay('LIVE', 'CONNECTED', false, 0, null);
    // With null evaluation, no_people check skipped → falls to none
    expect(result.variant).toBe('none');
  });
});

// ---------------------------------------------------------------------------
// Priority 6 — Overlay hidden
// ---------------------------------------------------------------------------

describe('deriveOverlay — Priority 6: none (overlay hidden)', () => {
  it('returns none when gate passes and people are present', () => {
    const result = deriveOverlay('LIVE', 'CONNECTED', false, 3, makeEval('PASS', true));
    expect(result.variant).toBe('none');
    expect(result.text).toBe('');
  });

  it('returns none when DEGRADED but gate passes with people present', () => {
    const result = deriveOverlay('DEGRADED', 'CONNECTED', false, 1, makeEval('PASS', true));
    expect(result.variant).toBe('none');
  });
});
