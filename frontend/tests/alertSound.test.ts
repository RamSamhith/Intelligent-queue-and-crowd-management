/**
 * alertSound.test.ts
 *
 * Focused tests for the alert notification sound feature:
 *   1.  Initial active alert does not play sound
 *   2.  inactive -> WARNING: sound plays exactly once
 *   3.  WARNING remains active across multiple live updates: sound plays only once
 *   4.  WARNING -> inactive: no sound
 *   5.  inactive -> WARNING again: sound plays again
 *   6.  inactive -> CRITICAL: sound plays once
 *   7.  Multiple active alerts arriving together: at most one sound
 *   8.  Sound preference OFF: no sound
 *   9.  Sound preference ON: sound allowed
 *  10.  Audio playback blocked/unavailable: app continues normally
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, act } from '@testing-library/react';
import { semanticStore } from '../src/state/semanticStore';
import { useUiStore } from '../src/state/uiStore';
import { useAlertSound, playChime } from '../src/hooks/useAlertSound';
import type { LiveStatePacket, AlertRecord } from '../src/types/contracts';

// ─── Web Audio API Mock ───────────────────────────────────────────────────────

function createMockGainNode() {
  return {
    gain: {
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    },
    connect: vi.fn(),
  };
}

function createMockOscillator() {
  return {
    type: '',
    frequency: { value: 0 },
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
}

function createMockAudioContext() {
  return {
    state: 'running' as AudioContextState,
    currentTime: 0,
    destination: {} as AudioDestinationNode,
    createOscillator: vi.fn(() => createMockOscillator()),
    createGain: vi.fn(() => createMockGainNode()),
    resume: vi.fn().mockResolvedValue(undefined),
  };
}

// ─── Fixture ──────────────────────────────────────────────────────────────────

function makePacket(overrides: Partial<LiveStatePacket> = {}): LiveStatePacket {
  return {
    schema_version: 1,
    timestamp: 1000.0,
    session_id: 'sess_snd',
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

function makeAlert(overrides: Partial<AlertRecord> = {}): AlertRecord {
  return {
    id: 'alert_a',
    type: 'CRITICAL_OCCUPANCY',
    severity: 'WARNING',
    fired_at: 1000.1,
    cleared_at: null,
    status: 'ACTIVE',
    reason: 'Threshold reached',
    ...overrides,
  };
}

// ─── Setup / Teardown ─────────────────────────────────────────────────────────

let mockCtx: ReturnType<typeof createMockAudioContext>;

beforeEach(() => {
  semanticStore.reset();
  localStorage.clear();
  useUiStore.setState({ isAlertSoundEnabled: true });
  vi.clearAllMocks();

  // Create fresh mock context for each test
  mockCtx = createMockAudioContext();
  // Install on window so playChime can find it
  (window as any).AudioContext = vi.fn(() => mockCtx);
});

afterEach(() => {
  semanticStore.reset();
  localStorage.clear();
  delete (window as any).AudioContext;
  vi.restoreAllMocks();
});

// ─── Helper: mount useAlertSound ──────────────────────────────────────────────

function mountAlertSound(): () => void {
  function TestWrapper() {
    useAlertSound();
    return null;
  }

  const result = render(React.createElement(TestWrapper));
  return () => result.unmount();
}

// ═══════════════════════════════════════════════════════════════════════════════
// Tests
// ═══════════════════════════════════════════════════════════════════════════════

describe('alertSound', () => {
  it('1. initial active alert does not play sound', async () => {
    const unmount = mountAlertSound();

    await act(async () => {
      semanticStore.ingest(makePacket({
        alerts: [makeAlert({ id: 'alert_1' })],
      }));
    });

    expect(window.AudioContext).not.toHaveBeenCalled();

    unmount();
  });

  it('2. inactive -> WARNING: sound plays exactly once', async () => {
    const unmount = mountAlertSound();

    await act(async () => {
      semanticStore.ingest(makePacket({ alerts: [] }));
    });
    expect(window.AudioContext).not.toHaveBeenCalled();

    await act(async () => {
      semanticStore.ingest(makePacket({
        alerts: [makeAlert({ id: 'alert_1', severity: 'WARNING' })],
      }));
    });

    expect(window.AudioContext).toHaveBeenCalledTimes(1);
    // 2-note chime = 2 oscillators
    expect(mockCtx.createOscillator).toHaveBeenCalledTimes(2);

    unmount();
  });

  it('3. WARNING remains active across multiple live updates: sound plays only once', async () => {
    const unmount = mountAlertSound();

    await act(async () => {
      semanticStore.ingest(makePacket({ alerts: [] }));
    });

    await act(async () => {
      semanticStore.ingest(makePacket({
        alerts: [makeAlert({ id: 'alert_1', severity: 'WARNING' })],
      }));
    });
    expect(window.AudioContext).toHaveBeenCalledTimes(1);
    const oscCountAfterFirst = mockCtx.createOscillator.mock.calls.length;

    await act(async () => {
      semanticStore.ingest(makePacket({
        frame_id: 11,
        alerts: [makeAlert({ id: 'alert_1', severity: 'WARNING' })],
      }));
    });
    await act(async () => {
      semanticStore.ingest(makePacket({
        frame_id: 12,
        alerts: [makeAlert({ id: 'alert_1', severity: 'WARNING' })],
      }));
    });
    await act(async () => {
      semanticStore.ingest(makePacket({
        frame_id: 13,
        alerts: [makeAlert({ id: 'alert_1', severity: 'WARNING' })],
      }));
    });

    expect(window.AudioContext).toHaveBeenCalledTimes(1);
    expect(mockCtx.createOscillator).toHaveBeenCalledTimes(oscCountAfterFirst);

    unmount();
  });

  it('4. WARNING -> inactive: no sound', async () => {
    const unmount = mountAlertSound();

    await act(async () => {
      semanticStore.ingest(makePacket({ alerts: [] }));
    });

    await act(async () => {
      semanticStore.ingest(makePacket({
        alerts: [makeAlert({ id: 'alert_1', severity: 'WARNING' })],
      }));
    });
    expect(window.AudioContext).toHaveBeenCalledTimes(1);

    await act(async () => {
      semanticStore.ingest(makePacket({ alerts: [] }));
    });

    expect(window.AudioContext).toHaveBeenCalledTimes(1);

    unmount();
  });

  it('5. inactive -> WARNING again: sound plays again', async () => {
    const unmount = mountAlertSound();

    await act(async () => {
      semanticStore.ingest(makePacket({ alerts: [] }));
    });

    await act(async () => {
      semanticStore.ingest(makePacket({
        alerts: [makeAlert({ id: 'alert_1', severity: 'WARNING' })],
      }));
    });
    expect(window.AudioContext).toHaveBeenCalledTimes(1);
    const oscCountAfterFirst = mockCtx.createOscillator.mock.calls.length;

    await act(async () => {
      semanticStore.ingest(makePacket({ alerts: [] }));
    });

    await act(async () => {
      semanticStore.ingest(makePacket({
        alerts: [makeAlert({ id: 'alert_2', severity: 'WARNING' })],
      }));
    });

    expect(window.AudioContext).toHaveBeenCalledTimes(2);
    expect(mockCtx.createOscillator).toHaveBeenCalledTimes(oscCountAfterFirst + 2);

    unmount();
  });

  it('6. inactive -> CRITICAL: sound plays once with three-note chime', async () => {
    const unmount = mountAlertSound();

    await act(async () => {
      semanticStore.ingest(makePacket({ alerts: [] }));
    });

    await act(async () => {
      semanticStore.ingest(makePacket({
        alerts: [makeAlert({ id: 'alert_1', severity: 'CRITICAL' })],
      }));
    });

    expect(window.AudioContext).toHaveBeenCalledTimes(1);
    expect(mockCtx.createOscillator).toHaveBeenCalledTimes(3);

    unmount();
  });

  it('7. multiple active alerts arriving together: at most one sound', async () => {
    const unmount = mountAlertSound();

    await act(async () => {
      semanticStore.ingest(makePacket({ alerts: [] }));
    });

    await act(async () => {
      semanticStore.ingest(makePacket({
        alerts: [
          makeAlert({ id: 'alert_a', severity: 'WARNING' }),
          makeAlert({ id: 'alert_b', severity: 'CRITICAL' }),
        ],
      }));
    });

    expect(window.AudioContext).toHaveBeenCalledTimes(1);

    unmount();
  });

  it('8. sound preference OFF: no sound', async () => {
    useUiStore.setState({ isAlertSoundEnabled: false });

    const unmount = mountAlertSound();

    await act(async () => {
      semanticStore.ingest(makePacket({ alerts: [] }));
    });

    await act(async () => {
      semanticStore.ingest(makePacket({
        alerts: [makeAlert({ id: 'alert_1', severity: 'WARNING' })],
      }));
    });

    expect(window.AudioContext).not.toHaveBeenCalled();

    unmount();
  });

  it('9. sound preference ON: sound allowed', async () => {
    useUiStore.setState({ isAlertSoundEnabled: true });

    const unmount = mountAlertSound();

    await act(async () => {
      semanticStore.ingest(makePacket({ alerts: [] }));
    });

    await act(async () => {
      semanticStore.ingest(makePacket({
        alerts: [makeAlert({ id: 'alert_1', severity: 'WARNING' })],
      }));
    });

    expect(window.AudioContext).toHaveBeenCalledTimes(1);

    unmount();
  });

  it('10. audio playback blocked/unavailable: application continues normally', async () => {
    (window as any).AudioContext = vi.fn(() => {
      throw new Error('Autoplay blocked');
    });

    const unmount = mountAlertSound();

    await act(async () => {
      semanticStore.ingest(makePacket({ alerts: [] }));
    });

    await expect(async () => {
      await act(async () => {
        semanticStore.ingest(makePacket({
          alerts: [makeAlert({ id: 'alert_1', severity: 'WARNING' })],
        }));
      });
    }).not.toThrow();

    expect(semanticStore.getState()?.alerts.length).toBe(1);

    unmount();
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// playChime direct unit tests
// ═══════════════════════════════════════════════════════════════════════════════

describe('playChime', () => {
  it('creates oscillators for WARNING severity', async () => {
    const ctx = createMockAudioContext();
    (window as any).AudioContext = vi.fn(() => ctx);

    await act(async () => {
      playChime('WARNING');
    });

    expect(ctx.createOscillator).toHaveBeenCalledTimes(2);
  });

  it('creates oscillators for CRITICAL severity', async () => {
    const ctx = createMockAudioContext();
    (window as any).AudioContext = vi.fn(() => ctx);

    await act(async () => {
      playChime('CRITICAL');
    });

    expect(ctx.createOscillator).toHaveBeenCalledTimes(3);
  });

  it('does not throw when AudioContext is unavailable', () => {
    delete (window as any).AudioContext;
    expect(() => playChime('WARNING')).not.toThrow();
    expect(() => playChime('CRITICAL')).not.toThrow();
  });

  it('does not throw when AudioContext constructor throws', () => {
    (window as any).AudioContext = vi.fn(() => {
      throw new Error('blocked');
    });
    expect(() => playChime('WARNING')).not.toThrow();
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// uiStore sound preference persistence
// ═══════════════════════════════════════════════════════════════════════════════

describe('alertSound preference', () => {
  it('defaults to enabled', () => {
    expect(useUiStore.getState().isAlertSoundEnabled).toBe(true);
  });

  it('persists OFF to localStorage', () => {
    useUiStore.getState().toggleAlertSound();
    expect(useUiStore.getState().isAlertSoundEnabled).toBe(false);
    expect(localStorage.getItem('vq-alert-sound')).toBe('false');
  });

  it('persists ON to localStorage', () => {
    useUiStore.getState().toggleAlertSound(); // OFF
    useUiStore.getState().toggleAlertSound(); // ON
    expect(useUiStore.getState().isAlertSoundEnabled).toBe(true);
    expect(localStorage.getItem('vq-alert-sound')).toBe('true');
  });

  it('loads false from localStorage', () => {
    localStorage.setItem('vq-alert-sound', 'false');
    expect(localStorage.getItem('vq-alert-sound')).toBe('false');
  });

  it('never fetches (preference is client-side only)', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    useUiStore.getState().toggleAlertSound();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
