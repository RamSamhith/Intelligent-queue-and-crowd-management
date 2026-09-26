import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HistoryView } from '../src/components/HistoryView';
import { HistoryRequestTimeoutError } from '../src/queries/historyQueries';
import {
  SessionRecord,
  MeasurementHistoryRecord,
} from '../src/types/contracts';

/**
 * Regression tests for HistoryView page states, session auto-selection,
 * retry recovery, and late-response isolation.
 *
 * Required coverage (task HistoryView):
 *  5. History loading state visible (shell never blank)
 *  6. History error state (role=alert, actionable message)
 *  7. Retry action recovers from failure
 *  8. Empty sessions state
 *  9. Valid automatic session selection
 * 10. Disappearing selected session -> re-select a valid one; empty list clears
 * 11. Dependent queries never stay enabled against an invalid session ID
 * 12. Late response cannot overwrite another session's data
 *     (+ timeout-specific error message variant of 6)
 */

const sessionA: SessionRecord = {
  id: 'sess_a',
  camera_id: 0,
  started_at: '2026-09-24T10:00:00.000Z',
  ended_at: '2026-09-24T10:30:00.000Z',
  status: 'COMPLETED',
};
const sessionB: SessionRecord = {
  id: 'sess_b',
  camera_id: 0,
  started_at: '2026-09-24T11:00:00.000Z',
  ended_at: '2026-09-24T11:10:00.000Z',
  status: 'COMPLETED',
};

/** Newest-first records; identical cumulative counters per session so
 *  summary totals are deterministic: A -> "+12 / -4", B -> "+5 / -2". */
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
const historyB = historyRecords('sess_b', [3, 1], 5, 2);

function jsonResponse(data: unknown, status = 200, statusText = ''): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: statusText || (status === 200 ? 'OK' : 'Error'),
    json: vi.fn(async () => data),
  } as unknown as Response;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface RouterOptions {
  sessions: () => Response | Promise<Response>;
  history: (url: string) => Response | Promise<Response>;
  events?: () => Response | Promise<Response>;
  alerts?: () => Response | Promise<Response>;
}

function stubFetchRouter(opts: RouterOptions) {
  const mock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/v1/sessions')) return opts.sessions();
    if (url.includes('/api/v1/history/events'))
      return opts.events ? opts.events() : jsonResponse([]);
    if (url.includes('/api/v1/history/alerts'))
      return opts.alerts ? opts.alerts() : jsonResponse([]);
    if (url.includes('/api/v1/history?')) return opts.history(url);
    return jsonResponse({}, 404, 'Not Found');
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

function createClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
}

function renderHistory(client: QueryClient) {
  return render(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(HistoryView)
    )
  );
}

const SUCCESS_MARKER = 'Historical Alert Audit Log';
const SHELL_MARKER = 'Historical Observation Console';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('HistoryView explicit page states', () => {
  it('5. shows a loading status panel while the session list is in flight (shell always visible)', () => {
    stubFetchRouter({
      sessions: () => new Promise<Response>(() => undefined),
      history: () => jsonResponse([]),
    });
    renderHistory(createClient());

    expect(screen.getByText(SHELL_MARKER)).toBeInTheDocument();
    const status = screen.getByRole('status');
    expect(status.textContent).toContain('Loading session list');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('8. shows the empty state when there are no recorded sessions and never fetches dependent data', async () => {
    const fetchMock = stubFetchRouter({
      sessions: () => jsonResponse([]),
      history: () => jsonResponse(historyA),
    });
    renderHistory(createClient());

    expect(
      await screen.findByText(/No recorded sessions yet/)
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    const dependentCalls = fetchMock.mock.calls.filter((call) =>
      String(call[0]).includes('session_id=')
    );
    expect(dependentCalls).toHaveLength(0);
  });

  it('6a. shows an actionable error panel (role=alert) when the sessions request fails', async () => {
    stubFetchRouter({
      sessions: () => jsonResponse({}, 500, 'Internal Server Error'),
      history: () => jsonResponse(historyA),
    });
    renderHistory(createClient());

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('History could not be loaded');
    expect(alert.textContent).toContain('HTTP 500');
    expect(
      screen.getByRole('button', { name: 'Retry' })
    ).toBeInTheDocument();
  });

  it('6b. shows an actionable error panel when the history endpoint fails after sessions load', async () => {
    let historyCalls = 0;
    stubFetchRouter({
      sessions: () => jsonResponse([sessionA, sessionB]),
      history: () => {
        historyCalls++;
        return jsonResponse({}, 503, 'Service Unavailable');
      },
    });
    renderHistory(createClient());

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('History could not be loaded');
    expect(screen.getByText(SHELL_MARKER)).toBeInTheDocument();
    expect(screen.queryByText(SUCCESS_MARKER)).not.toBeInTheDocument();
  });

  it('6c. renders the timeout-specific message when the history request times out', async () => {
    stubFetchRouter({
      sessions: () => jsonResponse([sessionA]),
      history: (url) =>
        Promise.reject(new HistoryRequestTimeoutError(url, 10_000)),
    });
    renderHistory(createClient());

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The request timed out');
    expect(alert.textContent).toContain('History could not be loaded');
  });

  it('7. Retry recovers from a sessions failure and renders success content', async () => {
    let sessionsCalls = 0;
    stubFetchRouter({
      sessions: () => {
        sessionsCalls++;
        if (sessionsCalls === 1) {
          return jsonResponse({}, 500, 'Internal Server Error');
        }
        return jsonResponse([sessionA, sessionB]);
      },
      history: (url) =>
        url.includes('session_id=sess_a')
          ? jsonResponse(historyA)
          : jsonResponse(historyB),
    });
    renderHistory(createClient());

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('History could not be loaded');

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText(SUCCESS_MARKER)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(sessionsCalls).toBeGreaterThanOrEqual(2);
  });

  it('7b. Retry recovers from a history endpoint failure', async () => {
    let historyCalls = 0;
    stubFetchRouter({
      sessions: () => jsonResponse([sessionA]),
      history: () => {
        historyCalls++;
        if (historyCalls === 1) {
          return jsonResponse({}, 500, 'Internal Server Error');
        }
        return jsonResponse(historyA);
      },
    });
    renderHistory(createClient());

    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText(SUCCESS_MARKER)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(historyCalls).toBeGreaterThanOrEqual(2);
  });
});

describe('HistoryView session selection', () => {
  it('9. auto-selects the first valid session and fetches its dependent data', async () => {
    const fetchMock = stubFetchRouter({
      sessions: () => jsonResponse([sessionA, sessionB]),
      history: (url) =>
        url.includes('session_id=sess_a')
          ? jsonResponse(historyA)
          : jsonResponse(historyB),
    });
    renderHistory(createClient());

    const select = (await screen.findByLabelText(
      'Select session'
    )) as HTMLSelectElement;
    expect(select.value).toBe('sess_a');

    expect(await screen.findByText(SUCCESS_MARKER)).toBeInTheDocument();
    expect(screen.getByText('+12 / -4')).toBeInTheDocument();
    expect(screen.queryByText('+5 / -2')).not.toBeInTheDocument();

    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls.some((u) => u.includes('session_id=sess_a'))).toBe(true);
  });

  it('10a. re-selects a valid session when the selected one disappears from the list', async () => {
    const fetchMock = stubFetchRouter({
      sessions: () => jsonResponse([sessionA, sessionB]),
      history: (url) =>
        url.includes('session_id=sess_a')
          ? jsonResponse(historyA)
          : jsonResponse(historyB),
    });
    const client = createClient();
    renderHistory(client);

    const select = (await screen.findByLabelText(
      'Select session'
    )) as HTMLSelectElement;
    expect(select.value).toBe('sess_a');
    await screen.findByText('+12 / -4');
    const sessAFetchesBefore = fetchMock.mock.calls.filter((call) =>
      String(call[0]).includes('session_id=sess_a')
    ).length;

    // Session A vanishes from the refreshed session list.
    act(() => {
      client.setQueryData(['sessions', 50], [sessionB]);
    });

    await waitForValue(select, 'sess_b');
    expect(await screen.findByText('+5 / -2')).toBeInTheDocument();
    expect(screen.queryByText('+12 / -4')).not.toBeInTheDocument();

    // No new fetches against the disappeared session after the switch.
    const sessAFetchesAfter = fetchMock.mock.calls.filter((call) =>
      String(call[0]).includes('session_id=sess_a')
    ).length;
    expect(sessAFetchesAfter).toBe(sessAFetchesBefore);

    // Dependent query for the vanished session is no longer active.
    await waitFor(() => {
      expect(
        client.getQueryState(['history', 'sess_a', 300])?.fetchStatus
      ).not.toBe('fetching');
    });
  });

  it('10b/11. clears the selection when the list becomes empty and disables dependent queries', async () => {
    const fetchMock = stubFetchRouter({
      sessions: () => jsonResponse([sessionA, sessionB]),
      history: (url) =>
        url.includes('session_id=sess_a')
          ? jsonResponse(historyA)
          : jsonResponse(historyB),
    });
    const client = createClient();
    renderHistory(client);

    await screen.findByLabelText('Select session');
    await screen.findByText('+12 / -4');
    const totalSessionIdCalls = () =>
      fetchMock.mock.calls.filter((call) =>
        String(call[0]).includes('session_id=')
      ).length;
    const callsBefore = totalSessionIdCalls();

    act(() => {
      client.setQueryData(['sessions', 50], []);
    });

    expect(await screen.findByText(/No recorded sessions yet/)).toBeInTheDocument();
    // Dependent queries must not keep running against the old session.
    await waitFor(() => {
      expect(
        client.getQueryState(['history', 'sess_a', 300])?.fetchStatus
      ).not.toBe('fetching');
      expect(
        client.getQueryCache().findAll({ fetchStatus: 'fetching' })
      ).toHaveLength(0);
    });
    expect(totalSessionIdCalls()).toBe(callsBefore);
  });

  it('12. a late response for the previous session cannot overwrite the newly selected session', async () => {
    const pendingA = deferred<Response>();
    stubFetchRouter({
      sessions: () => jsonResponse([sessionA, sessionB]),
      history: (url) => {
        if (url.includes('session_id=sess_a')) return pendingA.promise;
        return jsonResponse(historyB);
      },
    });
    renderHistory(createClient());

    // Session A auto-selected; its history request is still in flight.
    const select = (await screen.findByLabelText(
      'Select session'
    )) as HTMLSelectElement;
    expect(select.value).toBe('sess_a');
    expect(
      await screen.findByText(/Loading historical telemetry/)
    ).toBeInTheDocument();

    // Operator switches to session B while A is pending.
    fireEvent.change(select, { target: { value: 'sess_b' } });

    expect(await screen.findByText('+5 / -2')).toBeInTheDocument();
    expect(screen.queryByText('+12 / -4')).not.toBeInTheDocument();
    expect(select.value).toBe('sess_b');

    // A's late response arrives after the switch.
    await act(async () => {
      pendingA.resolve(jsonResponse(historyA));
      await Promise.resolve();
      await Promise.resolve();
    });

    // B's data must remain authoritative.
    expect(screen.getByText('+5 / -2')).toBeInTheDocument();
    expect(screen.queryByText('+12 / -4')).not.toBeInTheDocument();
    expect(select.value).toBe('sess_b');
  });
});

async function waitForValue(select: HTMLSelectElement, value: string) {
  await waitFor(() => {
    expect(select.value).toBe(value);
  });
}
