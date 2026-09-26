import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from '../src/app/App';
import { HistoryView } from '../src/components/HistoryView';
import { useUiStore } from '../src/state/uiStore';
import { semanticStore } from '../src/state/semanticStore';
import {
  SessionRecord,
  MeasurementHistoryRecord,
} from '../src/types/contracts';

/**
 * Regression tests for History navigation / remount stability.
 *
 * Required coverage:
 * 13. Repeated Live <-> History navigation (>= 10 cycles) never leaves a
 *     stuck loading panel or blank shell
 * 14. Multiple consecutive History visits always render success content
 * 15. Successful History render after returning from Live (no alert)
 */

const sessionA: SessionRecord = {
  id: 'sess_a',
  camera_id: 0,
  started_at: '2026-09-24T10:00:00.000Z',
  ended_at: '2026-09-24T10:30:00.000Z',
  status: 'COMPLETED',
};

function historyRecords(
  sessionId: string,
  counts: number[],
  entries: number,
  exits: number
): MeasurementHistoryRecord[] {
  return counts.map((count, i) => ({
    id: i + 1,
    session_id: sessionId,
    recorded_at: `2026-09-24T10:0${i}:00.000Z`,
    current_count: count,
    unique_count: count,
    entries,
    exits,
    net_count: entries - exits,
    occupancy_percent: null,
    crowd_level: 'LOW',
    crowd_trend: 'STABLE',
    peak_count: Math.max(...counts),
    peak_occupancy_percent: null,
    peak_timestamp: null,
    processing_latency_ms: 12.5,
    system_state: 'LIVE',
    camera_state: 'CONNECTED',
    queue_people: null,
  }));
}

const historyA = historyRecords('sess_a', [99, 90], 12, 4);

function jsonResponse(data: unknown, status = 200, statusText = ''): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: statusText || (status === 200 ? 'OK' : 'Error'),
    json: vi.fn(async () => data),
  } as unknown as Response;
}

/** Routes History endpoints to fixtures; everything else (frame/live) 404s
 *  so LiveView's poller/bootstrap fail gracefully as they do offline. */
function stubAppFetch() {
  const mock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/v1/sessions')) return jsonResponse([sessionA]);
    if (url.includes('/api/v1/history/events')) return jsonResponse([]);
    if (url.includes('/api/v1/history/alerts')) return jsonResponse([]);
    if (url.includes('/api/v1/history?')) return jsonResponse(historyA);
    return jsonResponse({}, 404, 'Not Found');
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

/** Never opens; enough surface for TrackSocket/LiveSocket lifecycle. */
class NoopWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState: number = NoopWebSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(_url: string) {}
  send() {}
  close() {
    this.readyState = NoopWebSocket.CLOSED;
    this.onclose?.();
  }
}

const SUCCESS_MARKER = 'Historical Alert Audit Log';
const SHELL_MARKER = 'Historical Observation Console';
const LIVE_MARKER = 'VisionQueue Live Observation';

function createClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
}

function renderApp(client: QueryClient) {
  return render(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(App)
    )
  );
}

beforeEach(() => {
  useUiStore.setState({
    isDiagnosticsOpen: false,
    isFullscreen: false,
    isAlertMuted: false,
    isOverlayVisible: true,
    selectedTrackId: null,
  });
  semanticStore.reset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('History navigation stability', () => {
  it('13/15. survives 10 Live<->History cycles and renders successful History content with no error', async () => {
    stubAppFetch();
    vi.stubGlobal('WebSocket', NoopWebSocket);
    renderApp(createClient());

    for (let i = 0; i < 10; i++) {
      fireEvent.click(screen.getByRole('button', { name: 'Switch to History' }));
      expect(await screen.findByText(SUCCESS_MARKER)).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByText(SHELL_MARKER)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Switch to Live View' }));
      expect(
        await screen.findByLabelText(LIVE_MARKER)
      ).toBeInTheDocument();
    }

    // Final return from Live to History must land on success, not a blank shell.
    fireEvent.click(screen.getByRole('button', { name: 'Switch to History' }));
    expect(await screen.findByText(SUCCESS_MARKER)).toBeInTheDocument();
    expect(screen.getByText('+12 / -4')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('14. renders success content across 10 consecutive History mount visits', async () => {
    stubAppFetch();
    const client = createClient();

    for (let i = 0; i < 10; i++) {
      const view = render(
        React.createElement(
          QueryClientProvider,
          { client },
          React.createElement(HistoryView)
        )
      );
      expect(await screen.findByText(SUCCESS_MARKER)).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      view.unmount();
    }

    client.clear();
  });
});
