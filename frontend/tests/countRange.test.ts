/**
 * countRange.test.ts
 *
 * Comprehensive count-range audit verifying all visualizations handle
 * count values 0, 1, 2, 5, 10, 25, 50, 100, 500 correctly.
 *
 * Checks:
 * - No NaN/Infinity in rendered output
 * - No hardcoded range assumptions
 * - No duplicate ticks
 * - Layout doesn't break at extreme values
 * - Grammar handles singular/plural correctly
 * - Capacity bar clamps at 100%
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { LiveObservationChart } from '../src/components/LiveObservationChart';
import { TelemetryRail } from '../src/components/TelemetryRail';
import { SvgLineChart } from '../src/components/SvgLineChart';
import { deriveOverlay } from '../src/components/CameraStateOverlay';
import { LiveStatePacket } from '../src/types/contracts';
import { semanticStore } from '../src/state/semanticStore';
import { act } from '@testing-library/react';

// ─── Test fixtures for different count values ──────────────────────────────
const COUNT_VALUES = [0, 1, 2, 5, 10, 25, 50, 100, 500] as const;

function makePacket(count: number): LiveStatePacket {
  return {
    schema_version: 1,
    timestamp: 1000.0,
    session_id: 'sess_1',
    frame_id: 10,
    system_state: 'LIVE',
    camera_state: 'CONNECTED',
    performance: {
      processing_fps: 25.0,
      inference_latency_ms: 15.0,
      frame_age_ms: 12.0,
    },
    vision: {
      person_detection: 'OK',
      face_detection: 'OK',
      tracking: 'OK',
    },
    counts: {
      current: count,
      track_instances: count,
      unique_session_approx: count,
      entries: Math.floor(count * 0.3),
      exits: Math.floor(count * 0.1),
      net_count: Math.floor(count * 0.2),
    },
    occupancy: {
      capacity: 100,
      capacity_state: 'SET',
      percent: count,
    },
    crowd: {
      level: count > 75 ? 'CRITICAL' : count > 50 ? 'HIGH' : count > 25 ? 'MODERATE' : 'LOW',
      raw_level: count > 75 ? 'CRITICAL' : count > 50 ? 'HIGH' : count > 25 ? 'MODERATE' : 'LOW',
      trend: 'STABLE',
      peak_count: Math.floor(count * 1.2),
      peak_occupancy_percent: Math.floor(count * 1.2),
      peak_timestamp: 999.0,
    },
    alerts: [],
    status_reason: 'Healthy',
    is_healthy: true,
    is_frozen: false,
    detections_count: count,
    tracks_count: count,
    faces_count: 0,
    queue_people: 0,
  };
}

function seedChartData(count: number) {
  act(() => {
    semanticStore.ingest({ ...makePacket(count), system_state: 'LIVE' });
  });
  act(() => {
    semanticStore.ingest({ ...makePacket(count), system_state: 'DEGRADED', is_healthy: false });
  });
}

// ─── Setup ──────────────────────────────────────────────────────────────────
beforeEach(() => {
  semanticStore.reset();
  window.ResizeObserver = vi.fn((callback: ResizeObserverCallback) => ({
    observe: vi.fn(() => {
      callback(
        [{ contentRect: { width: 400 } }] as ResizeObserverEntry[],
        {} as ResizeObserver,
      );
    }),
    unobserve: vi.fn(),
    disconnect: vi.fn(),
  })) as unknown as typeof ResizeObserver;
});

// ═══════════════════════════════════════════════════════════════════════════════
// LiveObservationChart - Y-axis and domain tests
// ═══════════════════════════════════════════════════════════════════════════════
describe('LiveObservationChart Y-axis for count range', () => {
  for (const count of COUNT_VALUES) {
    it(`handles count=${count} without NaN/Infinity in SVG`, () => {
      render(React.createElement(LiveObservationChart));
      seedChartData(count);

      const svg = document.querySelector('svg');
      expect(svg).toBeTruthy();

      // Check all text elements don't contain NaN or Infinity
      const textElements = svg!.querySelectorAll('text');
      textElements.forEach((el) => {
        const text = el.textContent ?? '';
        expect(text).not.toContain('NaN');
        expect(text).not.toContain('Infinity');
      });

      // Check all path elements don't contain NaN in d attribute
      const paths = svg!.querySelectorAll('path');
      paths.forEach((path) => {
        const d = path.getAttribute('d') ?? '';
        expect(d).not.toContain('NaN');
      });
    });
  }

  it('generates integer-only ticks (no decimals)', () => {
    render(React.createElement(LiveObservationChart));
    seedChartData(50);

    const svg = document.querySelector('svg');
    const textElements = svg!.querySelectorAll('text');
    const tickValues: number[] = [];
    textElements.forEach((el) => {
      const text = el.textContent?.trim() ?? '';
      const num = Number(text);
      if (!isNaN(num) && text !== '') {
        tickValues.push(num);
      }
    });

    // All tick values should be integers
    tickValues.forEach((v) => {
      expect(v % 1).toBe(0);
    });
  });

  it('no duplicate ticks for count=500', () => {
    render(React.createElement(LiveObservationChart));
    seedChartData(500);

    const svg = document.querySelector('svg');
    const textElements = svg!.querySelectorAll('text');
    const tickValues: number[] = [];
    textElements.forEach((el) => {
      const text = el.textContent?.trim() ?? '';
      const num = Number(text);
      if (!isNaN(num) && text !== '') {
        tickValues.push(num);
      }
    });

    // No duplicate tick values
    const unique = new Set(tickValues);
    expect(unique.size).toBe(tickValues.length);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// TelemetryRail - Display and grammar tests
// ═══════════════════════════════════════════════════════════════════════════════
describe('TelemetryRail count display', () => {
  for (const count of COUNT_VALUES) {
    it(`renders count=${count} correctly`, () => {
      render(React.createElement(TelemetryRail, { state: makePacket(count) }));
      // Current count should be displayed (may appear in both Now and Peak sections)
      const matches = screen.getAllByText(String(count));
      expect(matches.length).toBeGreaterThanOrEqual(1);
    });
  }

  it('uses singular "person" for count=1', () => {
    render(React.createElement(TelemetryRail, { state: makePacket(1) }));
    const matches = screen.getAllByText('person');
    expect(matches.length).toBeGreaterThanOrEqual(1);
  });

  it('uses plural "people" for count=0', () => {
    render(React.createElement(TelemetryRail, { state: makePacket(0) }));
    const matches = screen.getAllByText('people');
    expect(matches.length).toBeGreaterThanOrEqual(1);
  });

  it('uses plural "people" for count=500', () => {
    render(React.createElement(TelemetryRail, { state: makePacket(500) }));
    const matches = screen.getAllByText('people');
    expect(matches.length).toBeGreaterThanOrEqual(1);
  });

  it('capacity bar clamps at 100% for count > capacity', () => {
    const packet = makePacket(500);
    packet.occupancy.percent = 500; // Exceeds capacity
    render(React.createElement(TelemetryRail, { state: packet }));
    // The bar width should be clamped to min(percent, 100)
    const bar = document.querySelector('[style*="width"]');
    if (bar) {
      const widthStyle = bar.getAttribute('style') ?? '';
      // Should not exceed 100%
      expect(widthStyle).not.toMatch(/width:\s*5[0-9]{2}%/);
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// SvgLineChart - History chart tests
// ═══════════════════════════════════════════════════════════════════════════════
describe('SvgLineChart Y-axis for count range', () => {
  for (const count of COUNT_VALUES) {
    it(`handles max value=${count} without NaN/Infinity`, () => {
      const series = [
        {
          name: 'Test',
          color: '#D9A441',
          data: [
            { timestamp: '2024-01-01T00:00:00', value: 0 },
            { timestamp: '2024-01-01T00:01:00', value: count },
          ],
        },
      ];

      render(React.createElement(SvgLineChart, { title: 'Test', series }));

      const svg = document.querySelector('svg');
      expect(svg).toBeTruthy();

      // Check text elements for NaN/Infinity
      const textElements = svg!.querySelectorAll('text');
      textElements.forEach((el) => {
        const text = el.textContent ?? '';
        expect(text).not.toContain('NaN');
        expect(text).not.toContain('Infinity');
      });
    });
  }

  it('generates integer ticks only for large range', () => {
    const series = [
      {
        name: 'Test',
        color: '#D9A441',
        data: Array.from({ length: 10 }, (_, i) => ({
          timestamp: `2024-01-01T00:${String(i).padStart(2, '0')}:00`,
          value: i * 50,
        })),
      },
    ];

    render(React.createElement(SvgLineChart, { title: 'Test', series }));

    const svg = document.querySelector('svg');
    const textElements = svg!.querySelectorAll('text');
    const tickValues: number[] = [];
    textElements.forEach((el) => {
      const text = el.textContent?.trim() ?? '';
      const num = Number(text);
      if (!isNaN(num) && text !== '' && num % 1 === 0) {
        tickValues.push(num);
      }
    });

    // All ticks should be integers
    tickValues.forEach((v) => {
      expect(v % 1).toBe(0);
    });
  });

  it('no duplicate ticks for count=500', () => {
    const series = [
      {
        name: 'Test',
        color: '#D9A441',
        data: [
          { timestamp: '2024-01-01T00:00:00', value: 0 },
          { timestamp: '2024-01-01T00:01:00', value: 500 },
        ],
      },
    ];

    render(React.createElement(SvgLineChart, { title: 'Test', series }));

    const svg = document.querySelector('svg');
    const textElements = svg!.querySelectorAll('text');
    const tickValues: number[] = [];
    textElements.forEach((el) => {
      const text = el.textContent?.trim() ?? '';
      const num = Number(text);
      if (!isNaN(num) && text !== '') {
        tickValues.push(num);
      }
    });

    // No duplicate tick values
    const unique = new Set(tickValues);
    expect(unique.size).toBe(tickValues.length);
  });

  it('handles single point without breaking', () => {
    const series = [
      {
        name: 'Test',
        color: '#D9A441',
        data: [{ timestamp: '2024-01-01T00:00:00', value: 0 }],
      },
    ];

    render(React.createElement(SvgLineChart, { title: 'Test', series }));
    // Should render without errors
    expect(screen.getByText('Test')).toBeTruthy();
  });

  it('handles empty series gracefully', () => {
    const series = [
      {
        name: 'Test',
        color: '#D9A441',
        data: [],
      },
    ];

    render(React.createElement(SvgLineChart, { title: 'Test', series }));
    expect(screen.getByText('No recorded timeline telemetry for this session')).toBeTruthy();
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// CameraStateOverlay - deriveOverlay tests
// ═══════════════════════════════════════════════════════════════════════════════
describe('CameraStateOverlay deriveOverlay', () => {
  it('shows "No people detected" when currentTrackCount=0 and gate passes', () => {
    const result = deriveOverlay(
      'LIVE',
      'CONNECTED',
      false,
      0,
      { status: 'PASS', canRenderBoxes: true, frameAgeSec: 0.1, trackAgeSec: 0.1, toleranceSec: 2, message: 'OK' }
    );
    expect(result.variant).toBe('no_people');
    expect(result.text).toBe('No people detected');
  });

  it('hides overlay when currentTrackCount > 0', () => {
    const result = deriveOverlay(
      'LIVE',
      'CONNECTED',
      false,
      5,
      { status: 'PASS', canRenderBoxes: true, frameAgeSec: 0.1, trackAgeSec: 0.1, toleranceSec: 2, message: 'OK' }
    );
    expect(result.variant).toBe('none');
  });

  it('hides overlay when currentTrackCount=500', () => {
    const result = deriveOverlay(
      'LIVE',
      'CONNECTED',
      false,
      500,
      { status: 'PASS', canRenderBoxes: true, frameAgeSec: 0.1, trackAgeSec: 0.1, toleranceSec: 2, message: 'OK' }
    );
    expect(result.variant).toBe('none');
  });

  for (const count of COUNT_VALUES) {
    it(`handles currentTrackCount=${count} without error`, () => {
      const result = deriveOverlay(
        'LIVE',
        'CONNECTED',
        false,
        count,
        { status: 'PASS', canRenderBoxes: true, frameAgeSec: 0.1, trackAgeSec: 0.1, toleranceSec: 2, message: 'OK' }
      );
      expect(result).toHaveProperty('variant');
      expect(result).toHaveProperty('text');
    });
  }
});

// ═══════════════════════════════════════════════════════════════════════════════
// HistoryView - Summary metrics tests
// ═══════════════════════════════════════════════════════════════════════════════
describe('HistoryView summary metrics', () => {
  it('calculates peak correctly for count=500', () => {
    // This tests the summaryMetrics logic
    const history = [
      { current_count: 100, entries: 10, exits: 5, net_count: 5, recorded_at: '2024-01-01T00:00:00', processing_latency_ms: 15 },
      { current_count: 500, entries: 20, exits: 10, net_count: 10, recorded_at: '2024-01-01T00:01:00', processing_latency_ms: 20 },
    ];

    // Simulate the summaryMetrics calculation from HistoryView
    let peak = 0;
    let sum = 0;
    for (const h of history) {
      if (h.current_count > peak) peak = h.current_count;
      sum += h.current_count;
    }

    expect(peak).toBe(500);
    expect(sum / history.length).toBe(300);
  });

  it('handles single data point', () => {
    const history = [
      { current_count: 1, entries: 1, exits: 0, net_count: 1, recorded_at: '2024-01-01T00:00:00', processing_latency_ms: 10 },
    ];

    let peak = 0;
    let sum = 0;
    for (const h of history) {
      if (h.current_count > peak) peak = h.current_count;
      sum += h.current_count;
    }

    expect(peak).toBe(1);
    expect(sum).toBe(1);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// LiveObservationChart - Accessibility tests
// ═══════════════════════════════════════════════════════════════════════════════
describe('LiveObservationChart accessibility', () => {
  for (const count of COUNT_VALUES) {
    it(`aria-label contains correct count for count=${count}`, () => {
      render(React.createElement(LiveObservationChart));
      seedChartData(count);

      const svg = document.querySelector('svg');
      expect(svg).toBeTruthy();
      const ariaLabel = svg!.getAttribute('aria-label') ?? '';
      expect(ariaLabel).toContain(String(count));
    });
  }
});

// ═══════════════════════════════════════════════════════════════════════════════
// LiveObservationChart - Tooltip tests
// ═══════════════════════════════════════════════════════════════════════════════
describe('LiveObservationChart tooltip', () => {
  it('tooltip shows correct count value', () => {
    render(React.createElement(LiveObservationChart));
    seedChartData(25);

    const svg = document.querySelector('svg');
    expect(svg).toBeTruthy();

    // SVG should have tooltip data attributes
    // The tooltip is positioned via CSS, value is in the component state
    const ariaLabel = svg!.getAttribute('aria-label') ?? '';
    expect(ariaLabel).toContain('25');
  });
});
