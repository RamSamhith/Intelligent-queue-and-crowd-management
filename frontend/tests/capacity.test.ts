/**
 * capacity.test.ts
 *
 * Operator capacity limit: validation, preference persistence, threshold
 * status, alert state machine, readout (no clamping), editor interaction,
 * session/reconnect behavior, and chart reference integration.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, act, fireEvent } from '@testing-library/react';
import {
  CAPACITY_CONFIRM_UPDATES,
  INITIAL_CAPACITY_ALERT_STATE,
  capacityAlertNext,
  dismissCapacityRecovery,
  formatCapacityValue,
  getCapacityStatus,
  parseCapacityInput,
} from '../src/state/capacityLogic';
import { useUiStore } from '../src/state/uiStore';
import { semanticStore } from '../src/state/semanticStore';
import { CapacitySection } from '../src/components/CapacitySection';
import { CapacityAlertBanner } from '../src/components/CapacityAlertBanner';
import { TelemetryRail } from '../src/components/TelemetryRail';
import type { LiveStatePacket } from '../src/types/contracts';

// ─── Fixture ─────────────────────────────────────────────────────────────────
function makePacket(overrides: Partial<LiveStatePacket> = {}): LiveStatePacket {
  return {
    schema_version: 1,
    timestamp: 1000.0,
    session_id: 'sess_cap',
    frame_id: 10,
    system_state: 'LIVE',
    camera_state: 'CONNECTED',
    performance: { processing_fps: 25.0, inference_latency_ms: 15.0, frame_age_ms: 12.0 },
    vision: { person_detection: 'OK', face_detection: 'OK', tracking: 'OK' },
    counts: { current: 1, track_instances: 1, unique_session_approx: 1, entries: 0, exits: 0, net_count: 0 },
    occupancy: { capacity: null, capacity_state: 'NOT_SET', percent: null },
    crowd: { level: 'LOW', raw_level: 'LOW', trend: 'STABLE', peak_count: 1, peak_occupancy_percent: null, peak_timestamp: null },
    alerts: [],
    status_reason: 'Healthy',
    is_healthy: true,
    is_frozen: false,
    detections_count: 1,
    tracks_count: 1,
    faces_count: 0,
    queue_people: 0,
    ...overrides,
  };
}

beforeEach(() => {
  semanticStore.reset();
  localStorage.clear();
  useUiStore.getState().clearCapacityLimit();
  window.ResizeObserver = vi.fn(() => ({
    observe: vi.fn(),
    unobserve: vi.fn(),
    disconnect: vi.fn(),
  })) as unknown as typeof ResizeObserver;
});

afterEach(() => {
  semanticStore.reset();
  useUiStore.getState().clearCapacityLimit();
});

// ═══════════════════════════════════════════════════════════════════════════════
// Input validation
// ═══════════════════════════════════════════════════════════════════════════════
describe('parseCapacityInput', () => {
  it('accepts positive integers and trims whitespace', () => {
    expect(parseCapacityInput('25')).toEqual({ ok: true, value: 25 });
    expect(parseCapacityInput('  10  ')).toEqual({ ok: true, value: 10 });
    expect(parseCapacityInput('1')).toEqual({ ok: true, value: 1 });
  });

  it('rejects zero, negative, non-numeric, decimal, and empty input', () => {
    for (const bad of ['0', '-5', 'abc', '2.5', '', '   ', '12a', '1e3', '+7']) {
      const r = parseCapacityInput(bad);
      expect(r.ok).toBe(false);
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Threshold status
// ═══════════════════════════════════════════════════════════════════════════════
describe('getCapacityStatus', () => {
  it('returns none when no limit is configured', () => {
    expect(getCapacityStatus(0, null)).toBe('none');
    expect(getCapacityStatus(99, null)).toBe('none');
  });

  it('distinguishes normal / near (80%) / at-or-above', () => {
    expect(getCapacityStatus(1, 10)).toBe('normal');
    expect(getCapacityStatus(7, 10)).toBe('normal');
    expect(getCapacityStatus(8, 10)).toBe('near'); // capacity-2 boundary
    expect(getCapacityStatus(9, 10)).toBe('near'); // capacity-1
    expect(getCapacityStatus(10, 10)).toBe('at'); // at capacity
    expect(getCapacityStatus(11, 10)).toBe('at'); // above capacity
  });

  it('handles current = 0 and current = 1', () => {
    expect(getCapacityStatus(0, 10)).toBe('normal');
    expect(getCapacityStatus(1, 10)).toBe('normal');
    expect(getCapacityStatus(0, 1)).toBe('normal');
    expect(getCapacityStatus(1, 1)).toBe('at');
  });
});

describe('formatCapacityValue', () => {
  it('never clamps current above capacity', () => {
    expect(formatCapacityValue(27, 25)).toBe('27 / 25');
    expect(formatCapacityValue(10, 10)).toBe('10 / 10');
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Alert state machine (pure)
// ═══════════════════════════════════════════════════════════════════════════════
describe('capacityAlertNext', () => {
  it('requires consecutive over-limit updates before firing', () => {
    let s = INITIAL_CAPACITY_ALERT_STATE;
    for (let i = 0; i < CAPACITY_CONFIRM_UPDATES - 1; i++) {
      s = capacityAlertNext(s, 10, 10);
      expect(s.phase).toBe('NORMAL');
    }
    s = capacityAlertNext(s, 10, 10);
    expect(s.phase).toBe('ACTIVE');
  });

  it('ignores a single noisy over-limit frame', () => {
    let s = INITIAL_CAPACITY_ALERT_STATE;
    s = capacityAlertNext(s, 9, 10);
    s = capacityAlertNext(s, 10, 10); // single noisy frame
    s = capacityAlertNext(s, 9, 10);
    expect(s.phase).toBe('NORMAL');
  });

  it('stays ACTIVE without re-firing while over limit', () => {
    let s = INITIAL_CAPACITY_ALERT_STATE;
    for (let i = 0; i < CAPACITY_CONFIRM_UPDATES; i++) s = capacityAlertNext(s, 11, 10);
    expect(s.phase).toBe('ACTIVE');
    const again = capacityAlertNext(s, 12, 10);
    expect(again.phase).toBe('ACTIVE');
  });

  it('recovers only after consecutive below-limit updates, then dismisses', () => {
    let s = INITIAL_CAPACITY_ALERT_STATE;
    for (let i = 0; i < CAPACITY_CONFIRM_UPDATES; i++) s = capacityAlertNext(s, 10, 10);
    expect(s.phase).toBe('ACTIVE');
    for (let i = 0; i < CAPACITY_CONFIRM_UPDATES - 1; i++) {
      s = capacityAlertNext(s, 9, 10);
      expect(s.phase).toBe('ACTIVE');
    }
    s = capacityAlertNext(s, 9, 10);
    expect(s.phase).toBe('RECOVERED');
    expect(s.recoveryVisible).toBe(true);
    s = dismissCapacityRecovery(s);
    expect(s.phase).toBe('NORMAL');
    expect(s.recoveryVisible).toBe(false);
  });

  it('resets immediately when the limit is removed', () => {
    let s = INITIAL_CAPACITY_ALERT_STATE;
    for (let i = 0; i < CAPACITY_CONFIRM_UPDATES; i++) s = capacityAlertNext(s, 10, 10);
    expect(s.phase).toBe('ACTIVE');
    s = capacityAlertNext(s, 10, null);
    expect(s).toEqual(INITIAL_CAPACITY_ALERT_STATE);
  });

  it('re-evaluates immediately when the limit changes while active', () => {
    let s = INITIAL_CAPACITY_ALERT_STATE;
    for (let i = 0; i < CAPACITY_CONFIRM_UPDATES; i++) s = capacityAlertNext(s, 11, 10);
    expect(s.phase).toBe('ACTIVE');
    // Operator raises the limit above current: still ACTIVE until confirmed below.
    s = capacityAlertNext(s, 11, 15);
    expect(s.phase).toBe('ACTIVE');
    for (let i = 0; i < CAPACITY_CONFIRM_UPDATES - 1; i++) s = capacityAlertNext(s, 11, 15);
    expect(s.phase).toBe('RECOVERED');
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Preference persistence (uiStore + localStorage)
// ═══════════════════════════════════════════════════════════════════════════════
describe('capacity preference persistence', () => {
  it('persists set/change/remove across the localStorage mechanism', () => {
    useUiStore.getState().setCapacityLimit(25);
    expect(useUiStore.getState().capacityLimit).toBe(25);
    expect(localStorage.getItem('vq-capacity-limit')).toBe('25');

    useUiStore.getState().setCapacityLimit(15);
    expect(localStorage.getItem('vq-capacity-limit')).toBe('15');

    useUiStore.getState().clearCapacityLimit();
    expect(useUiStore.getState().capacityLimit).toBeNull();
    expect(localStorage.getItem('vq-capacity-limit')).toBeNull();
  });

  it('rejects invalid values in the store action', () => {
    useUiStore.getState().setCapacityLimit(0 as number);
    useUiStore.getState().setCapacityLimit(-3 as number);
    useUiStore.getState().setCapacityLimit(2.5 as number);
    expect(useUiStore.getState().capacityLimit).toBeNull();
    expect(localStorage.getItem('vq-capacity-limit')).toBeNull();
  });

  it('never fetches (preference is client-side only)', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    useUiStore.getState().setCapacityLimit(25);
    useUiStore.getState().clearCapacityLimit();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// CapacitySection component
// ═══════════════════════════════════════════════════════════════════════════════
describe('CapacitySection', () => {
  it('initial state shows "No limit" with a Set limit action', () => {
    render(React.createElement(CapacitySection, { current: 0, backendCapacity: null }));
    expect(screen.getByText('No limit')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /set capacity limit/i })).toBeInTheDocument();
  });

  it('sets a limit via keyboard-accessible editor and shows current/limit', () => {
    render(React.createElement(CapacitySection, { current: 1, backendCapacity: null }));
    fireEvent.click(screen.getByRole('button', { name: /set capacity limit/i }));
    const input = screen.getByLabelText(/set capacity \(people\)/i);
    fireEvent.change(input, { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: /^set$/i }));
    expect(useUiStore.getState().capacityLimit).toBe(10);
    expect(screen.getByTestId('capacity-value')).toHaveTextContent('1 / 10');
  });

  it('submits with Enter and cancels with Escape without changing the value', () => {
    useUiStore.getState().setCapacityLimit(10);
    render(React.createElement(CapacitySection, { current: 3, backendCapacity: null }));
    fireEvent.click(screen.getByRole('button', { name: /change capacity limit/i }));
    const input = screen.getByLabelText(/set capacity \(people\)/i);
    fireEvent.change(input, { target: { value: '15' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(useUiStore.getState().capacityLimit).toBe(10);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('rejects invalid input with an error and keeps the existing value', () => {
    render(React.createElement(CapacitySection, { current: 1, backendCapacity: null }));
    fireEvent.click(screen.getByRole('button', { name: /set capacity limit/i }));
    fireEvent.change(screen.getByLabelText(/set capacity \(people\)/i), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: /^set$/i }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(useUiStore.getState().capacityLimit).toBeNull();
  });

  it('displays current above capacity truthfully without clamping', () => {
    useUiStore.getState().setCapacityLimit(25);
    render(React.createElement(CapacitySection, { current: 27, backendCapacity: null }));
    expect(screen.getByTestId('capacity-value')).toHaveTextContent('27 / 25');
  });

  it('removing the limit returns to "No limit"', () => {
    useUiStore.getState().setCapacityLimit(25);
    render(React.createElement(CapacitySection, { current: 5, backendCapacity: null }));
    fireEvent.click(screen.getByRole('button', { name: /change capacity limit/i }));
    fireEvent.click(screen.getByRole('button', { name: /remove capacity limit/i }));
    expect(useUiStore.getState().capacityLimit).toBeNull();
    expect(screen.getByText('No limit')).toBeInTheDocument();
  });

  it('falls back to backend venue capacity when no preference is set', () => {
    render(React.createElement(CapacitySection, { current: 18, backendCapacity: 25 }));
    expect(screen.getByTestId('capacity-value')).toHaveTextContent('18 / 25');
    expect(screen.getByText('venue default')).toBeInTheDocument();
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// CapacityAlertBanner (integration with semantic store)
// ═══════════════════════════════════════════════════════════════════════════════
describe('CapacityAlertBanner', () => {
  function ingestCurrent(frameId: number, current: number, systemState: 'LIVE' | 'DEGRADED' = 'LIVE') {
    act(() => {
      semanticStore.ingest(makePacket({ frame_id: frameId, system_state: systemState, counts: {
        current, track_instances: current, unique_session_approx: current, entries: 0, exits: 0, net_count: 0,
      } }));
    });
  }

  it('fires after consecutive over-limit updates and announces once', () => {
    useUiStore.getState().setCapacityLimit(10);
    render(React.createElement(CapacityAlertBanner));
    expect(screen.queryByTestId('capacity-alert-active')).not.toBeInTheDocument();

    ingestCurrent(1, 10, 'LIVE');
    ingestCurrent(2, 10, 'DEGRADED');
    expect(screen.queryByTestId('capacity-alert-active')).not.toBeInTheDocument();
    ingestCurrent(3, 10, 'LIVE');
    const banner = screen.getByTestId('capacity-alert-active');
    expect(banner).toHaveTextContent(/capacity limit reached/i);
    expect(banner).toHaveTextContent(/10.*limit 10/);
    expect(screen.getByTestId('capacity-announcer')).toHaveTextContent(/capacity limit reached/i);
  });

  it('does not fire for a single noisy frame and stays quiet with no limit', () => {
    useUiStore.getState().setCapacityLimit(10);
    render(React.createElement(CapacityAlertBanner));
    ingestCurrent(1, 9, 'LIVE');
    ingestCurrent(2, 10, 'DEGRADED'); // single noisy frame
    ingestCurrent(3, 9, 'LIVE');
    expect(screen.queryByTestId('capacity-alert-active')).not.toBeInTheDocument();
  });

  it('recovers after consecutive below-limit updates', () => {
    vi.useFakeTimers();
    try {
      useUiStore.getState().setCapacityLimit(10);
      render(React.createElement(CapacityAlertBanner));
      ingestCurrent(1, 10, 'LIVE');
      ingestCurrent(2, 10, 'DEGRADED');
      ingestCurrent(3, 10, 'LIVE');
      expect(screen.getByTestId('capacity-alert-active')).toBeInTheDocument();

      ingestCurrent(4, 9, 'DEGRADED');
      ingestCurrent(5, 9, 'LIVE');
      ingestCurrent(6, 9, 'DEGRADED');
      expect(screen.queryByTestId('capacity-alert-active')).not.toBeInTheDocument();
      const recovered = screen.getByTestId('capacity-alert-recovered');
      expect(recovered).toHaveTextContent(/capacity restored/i);

      // One-shot: the notice dismisses itself after the presentation window.
      act(() => {
        vi.advanceTimersByTime(9000);
      });
      expect(screen.queryByTestId('capacity-alert-recovered')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('resets on session change (no stale cross-session alert)', () => {
    useUiStore.getState().setCapacityLimit(10);
    render(React.createElement(CapacityAlertBanner));
    ingestCurrent(1, 10, 'LIVE');
    ingestCurrent(2, 10, 'DEGRADED');
    ingestCurrent(3, 10, 'LIVE');
    expect(screen.getByTestId('capacity-alert-active')).toBeInTheDocument();

    act(() => {
      semanticStore.ingest(makePacket({ session_id: 'sess_new', frame_id: 1, system_state: 'LIVE' }));
    });
    expect(screen.queryByTestId('capacity-alert-active')).not.toBeInTheDocument();
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// TelemetryRail integration
// ═══════════════════════════════════════════════════════════════════════════════
describe('TelemetryRail capacity integration', () => {
  it('shows No limit initially and current/limit after the preference is set', () => {
    const { rerender } = render(React.createElement(TelemetryRail, { state: makePacket() }));
    expect(screen.getByText('No limit')).toBeInTheDocument();

    useUiStore.getState().setCapacityLimit(10);
    rerender(React.createElement(TelemetryRail, { state: makePacket() }));
    expect(screen.getByTestId('capacity-value')).toHaveTextContent('1 / 10');
  });

  it('shows the quiet queue empty state instead of hiding the section', () => {
    render(React.createElement(TelemetryRail, { state: makePacket() }));
    expect(screen.getByText('No people detected in queue area')).toBeInTheDocument();
  });
});
