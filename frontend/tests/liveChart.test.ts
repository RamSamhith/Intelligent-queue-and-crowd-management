/**
 * liveChart.test.ts
 *
 * Validates the LiveObservationChart component and TelemetryRail section order.
 *
 * Key implementation notes:
 *   - LiveObservationChart subscribes to the global semanticStore.
 *     To test SVG rendering we must ingest ≥2 packets (the component needs
 *     at least 2 visible samples to exit the empty "building..." state) AND
 *     mock ResizeObserver so containerWidth > 0 (required for SVG rendering).
 *   - TelemetryRail is prop-driven (`state` prop), so tests simply render it
 *     with a basePacket and assert on the section labels.
 *   - Peak section renders the DOM text "Peak" (CSS `uppercase` makes it look
 *     like PEAK on screen, but getByText operates on the DOM text node).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, act } from '@testing-library/react';
import { LiveObservationChart } from '../src/components/LiveObservationChart';
import { TelemetryRail } from '../src/components/TelemetryRail';
import { LiveStatePacket } from '../src/types/contracts';
import { semanticStore } from '../src/state/semanticStore';

// ─── Shared fixture ──────────────────────────────────────────────────────────
const basePacket: LiveStatePacket = {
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
    current: 5,
    track_instances: 10,
    unique_session_approx: 10,
    entries: 2,
    exits: 1,
    net_count: 1,
  },
  occupancy: {
    capacity: 50,
    capacity_state: 'SET',
    percent: 10.0,
  },
  crowd: {
    level: 'LOW',
    raw_level: 'LOW',
    trend: 'STABLE',
    peak_count: 8,
    peak_occupancy_percent: 16.0,
    peak_timestamp: 999.0,
  },
  alerts: [],
  status_reason: 'Healthy',
  is_healthy: true,
  is_frozen: false,
  detections_count: 5,
  tracks_count: 5,
  faces_count: 0,
  queue_people: 0,
};

/**
 * Seed the semantic store with two packets using different system_state
 * values so each triggers an immediate notification (bypassing the 250ms
 * coalesce window). This gives the chart ≥2 samples needed to exit the
 * empty "building..." state and render the SVG.
 *
 * Must be called AFTER the component has mounted (so the useEffect that
 * pushes samples into the ring buffer is already subscribed).
 */
function seedChartData() {
  act(() => {
    semanticStore.ingest({ ...basePacket, system_state: 'LIVE' });
  });
  act(() => {
    // Changing system_state triggers an immediate notify (no coalesce)
    semanticStore.ingest({ ...basePacket, system_state: 'DEGRADED', is_healthy: false });
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// LiveObservationChart
// ═══════════════════════════════════════════════════════════════════════════════
describe('LiveObservationChart', () => {
  beforeEach(() => {
    semanticStore.reset();
    // Mock ResizeObserver so containerWidth > 0, allowing SVG to render.
    window.ResizeObserver = vi.fn((callback: ResizeObserverCallback) => ({
      observe: vi.fn(() => {
        // Immediately fire with a realistic width so setContainerWidth(400) runs.
        callback(
          [{ contentRect: { width: 400 } }] as ResizeObserverEntry[],
          {} as ResizeObserver,
        );
      }),
      unobserve: vi.fn(),
      disconnect: vi.fn(),
    })) as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    semanticStore.reset();
  });

  it('renders without crashing', () => {
    render(React.createElement(LiveObservationChart));
    // Empty state renders "building..." while waiting for samples.
    expect(screen.getByText('building...')).toBeTruthy();
  });

  it('shows 30s, 60s, and 5m window selector buttons', () => {
    render(React.createElement(LiveObservationChart));
    // Window buttons are rendered in both the empty and chart states.
    expect(screen.getByText('30s')).toBeTruthy();
    expect(screen.getByText('60s')).toBeTruthy();
    expect(screen.getByText('5m')).toBeTruthy();
  });

  it('has role="img" and aria-label on SVG', () => {
    render(React.createElement(LiveObservationChart));
    seedChartData();

    const svg = document.querySelector('svg');
    expect(svg).toBeTruthy();
    expect(svg!.getAttribute('role')).toBe('img');
    expect(svg!.getAttribute('aria-label')).toContain('People count chart');
  });

  it('SVG has tabIndex=0 for keyboard navigation', () => {
    render(React.createElement(LiveObservationChart));
    seedChartData();

    const svg = document.querySelector('svg');
    expect(svg).toBeTruthy();
    expect(svg!.getAttribute('tabindex')).toBe('0');
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// TelemetryRail section order
// ═══════════════════════════════════════════════════════════════════════════════
describe('TelemetryRail section order', () => {
  it('renders Now section with current count', () => {
    render(React.createElement(TelemetryRail, { state: basePacket }));
    // "5" is rendered as the current count in its own <span>.
    expect(screen.getByText('5')).toBeTruthy();
  });

  it('does NOT render track_instances section', () => {
    render(React.createElement(TelemetryRail, { state: basePacket }));
    // The component intentionally excludes diagnostic items like track_instances.
    expect(screen.queryByText('Track observations')).not.toBeInTheDocument();
  });

  it('shows Peak section when peak_count > 0', () => {
    render(React.createElement(TelemetryRail, { state: basePacket }));
    // The section header text is "Peak" (CSS uppercase makes it visually
    // appear as PEAK, but DOM text is "Peak").
    expect(screen.getByText('Peak')).toBeTruthy();
  });

  it('shows Flow section when entries > 0', () => {
    render(React.createElement(TelemetryRail, { state: basePacket }));
    expect(screen.getByText('Flow (Crossing)')).toBeInTheDocument();
  });

  it('does NOT show Virtual Gates sublabel', () => {
    render(React.createElement(TelemetryRail, { state: basePacket }));
    expect(screen.queryByText('Virtual Gates')).not.toBeInTheDocument();
  });

  it('shows Capacity section', () => {
    render(React.createElement(TelemetryRail, { state: basePacket }));
    expect(screen.getByText('Capacity')).toBeTruthy();
  });

  it('renders awaiting state when state is null', () => {
    render(React.createElement(TelemetryRail, { state: null }));
    // The ellipsis is the unicode character (…), not three dots.
    expect(screen.getByText(/Awaiting semantic telemetry/)).toBeTruthy();
  });
});
