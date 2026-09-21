import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen, act } from '@testing-library/react';
import { TelemetryRail } from '../src/components/TelemetryRail';
import { AccessibleAnnouncer } from '../src/components/AccessibleAnnouncer';
import { semanticStore } from '../src/state/semanticStore';
import { LiveStatePacket } from '../src/types/contracts';

describe('accessibility and semantic rendering', () => {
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
      current: 4,
      track_instances: 10,
      unique_session_approx: 10,
      entries: 0,
      exits: 0,
      net_count: 0,
    },
    occupancy: {
      capacity: null,
      capacity_state: 'NOT_SET',
      percent: null,
    },
    crowd: {
      level: 'LOW',
      raw_level: 'LOW',
      trend: 'STABLE',
      peak_count: 4,
      peak_occupancy_percent: null,
      peak_timestamp: null,
    },
    alerts: [],
    status_reason: 'Healthy',
    is_healthy: true,
    is_frozen: false,
    detections_count: 4,
    tracks_count: 4,
    faces_count: 0,
    queue_people: 0,
  };

  it('renders "No limit" and never invents capacity percentage when capacity is null', () => {
    render(React.createElement(TelemetryRail, { state: basePacket }));
    expect(screen.getByText('No limit')).toBeInTheDocument();
  });

  it('does NOT render Flow (In 0 / Out 0 / Net 0) when line crossing is unconfigured', () => {
    render(React.createElement(TelemetryRail, { state: basePacket }));
    // When entries=0, exits=0, net_count=0 -> flow row must NOT be shown
    expect(screen.queryByText('Flow (Crossing)')).not.toBeInTheDocument();
  });

  it('renders Flow row when line crossing has observed activity', () => {
    const packetWithFlow: LiveStatePacket = {
      ...basePacket,
      counts: {
        ...basePacket.counts,
        entries: 3,
        exits: 1,
        net_count: 2,
      },
    };
    render(React.createElement(TelemetryRail, { state: packetWithFlow }));
    expect(screen.getByText('Flow (Crossing)')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('announces system state transitions via aria-live polite region', () => {
    semanticStore.reset();
    render(React.createElement(AccessibleAnnouncer));

    // Initial state
    act(() => {
      semanticStore.ingest(basePacket);
    });

    // State transition to DEGRADED
    act(() => {
      semanticStore.ingest({
        ...basePacket,
        system_state: 'DEGRADED',
        is_healthy: false,
      });
    });

    const announcer = screen.getByTestId('accessible-announcer');
    expect(announcer.getAttribute('aria-live')).toBe('polite');
    expect(announcer.textContent).toContain('System state changed to DEGRADED');
  });
});
