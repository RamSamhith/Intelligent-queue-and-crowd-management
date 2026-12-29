/**
 * historyQueries.ts
 *
 * Lane 4 — Slow Data.
 * TanStack Query hooks for session exploration and historical telemetry.
 * Strictly decoupled from hot live streams.
 *
 * All History fetches go through fetchHistoryJson(), which:
 *  - consumes TanStack Query's AbortSignal (so unmount/cancel aborts the request),
 *  - applies a bounded timeout (HistoryRequestTimeoutError),
 *  - aborts only its LOCAL controller on timeout (caller signal untouched),
 *  - preserves AbortError semantics on caller cancellation,
 *  - throws on HTTP non-2xx before parsing JSON.
 */

import { useQuery } from '@tanstack/react-query';
import {
  SessionRecord,
  MeasurementHistoryRecord,
  EventRecord,
  AlertHistoryRecord,
} from '../types/contracts';
import { isBrowserMode } from '../browser/runtimeMode';
import { localBrowserHistory } from '../browser/sessionStorage';

/** Default bound for every History REST request (ms). */
export const HISTORY_REQUEST_TIMEOUT_MS = 10_000;

/** Thrown when a History request exceeds HISTORY_REQUEST_TIMEOUT_MS. */
export class HistoryRequestTimeoutError extends Error {
  readonly url: string;
  readonly timeoutMs: number;

  constructor(url: string, timeoutMs: number) {
    super(`History request timed out after ${timeoutMs}ms: ${url}`);
    this.name = 'HistoryRequestTimeoutError';
    this.url = url;
    this.timeoutMs = timeoutMs;
  }
}

/** Thrown when a History request completes with a non-2xx HTTP status. */
export class HistoryRequestHttpError extends Error {
  readonly url: string;
  readonly status: number;
  readonly statusText: string;

  constructor(url: string, status: number, statusText: string) {
    super(`History request failed with HTTP ${status} ${statusText}: ${url}`);
    this.name = 'HistoryRequestHttpError';
    this.url = url;
    this.status = status;
    this.statusText = statusText;
  }
}

/**
 * Normalize an abort reason into an Error with name 'AbortError' so
 * TanStack Query recognises cancellation as cancellation, not failure.
 */
function toAbortError(reason: unknown): Error {
  if (reason instanceof Error && reason.name === 'AbortError') {
    return reason;
  }
  const error = new Error(
    typeof reason === 'string' && reason.length > 0
      ? reason
      : 'The operation was aborted.'
  );
  error.name = 'AbortError';
  return error;
}

/**
 * Central History request transport.
 *
 * @param url           Request URL (same endpoints as before).
 * @param callerSignal  TanStack Query's AbortSignal (query cancellation).
 * @param timeoutMs     Local bound; defaults to HISTORY_REQUEST_TIMEOUT_MS.
 *
 * Distinct failure modes:
 *  - caller cancellation -> rejects with AbortError (TanStack treats as cancel)
 *  - local timeout       -> rejects with HistoryRequestTimeoutError; the
 *                           caller's signal is NEVER aborted for a timeout
 *  - HTTP non-2xx        -> rejects with HistoryRequestHttpError
 *  - success             -> resolves with parsed JSON
 */
export async function fetchHistoryJson<T>(
  url: string,
  callerSignal: AbortSignal | undefined,
  timeoutMs: number = HISTORY_REQUEST_TIMEOUT_MS
): Promise<T> {
  if (callerSignal?.aborted) {
    throw toAbortError(callerSignal.reason);
  }

  // Local controller: ONLY this signal is aborted on timeout.
  const localController = new AbortController();
  let timerId: ReturnType<typeof setTimeout> | undefined;
  let onCallerAbort: (() => void) | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = setTimeout(() => {
      // Settle with the timeout error first so it wins the race,
      // then free the underlying request.
      reject(new HistoryRequestTimeoutError(url, timeoutMs));
      localController.abort();
    }, timeoutMs);
  });

  const callerAbortPromise = new Promise<never>((_, reject) => {
    if (!callerSignal) return;
    onCallerAbort = () => reject(toAbortError(callerSignal.reason));
    callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  });

  try {
    const requestPromise = fetch(url, { signal: localController.signal }).then(
      async (response) => {
        if (!response.ok) {
          throw new HistoryRequestHttpError(
            url,
            response.status,
            response.statusText
          );
        }
        return (await response.json()) as T;
      }
    );

    // Promise.race attaches handlers to every branch, so a losing branch
    // can never surface as an unhandled rejection.
    return await Promise.race([
      requestPromise,
      timeoutPromise,
      callerAbortPromise,
    ]);
  } catch (error) {
    // Stop any still-running local request (idempotent no-op otherwise).
    localController.abort();
    throw error;
  } finally {
    if (timerId !== undefined) clearTimeout(timerId);
    if (callerSignal && onCallerAbort) {
      callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }
}

export function useSessionsQuery(limit: number = 50) {
  return useQuery<SessionRecord[]>({
    queryKey: ['sessions', limit],
    queryFn: ({ signal }) => {
      if (isBrowserMode()) {
        return Promise.resolve(localBrowserHistory.getSessions(limit));
      }
      return fetchHistoryJson<SessionRecord[]>(
        `/api/v1/sessions?limit=${limit}`,
        signal
      );
    },
    staleTime: isBrowserMode() ? 2000 : 30000,
  });
}

export function useHistoryQuery(sessionId: string | null, limit: number = 300) {
  return useQuery<MeasurementHistoryRecord[]>({
    queryKey: ['history', sessionId, limit],
    queryFn: ({ signal }) => {
      if (!sessionId) return Promise.resolve([]);
      if (isBrowserMode()) {
        return Promise.resolve(localBrowserHistory.getHistory(sessionId, limit));
      }
      return fetchHistoryJson<MeasurementHistoryRecord[]>(
        `/api/v1/history?session_id=${sessionId}&limit=${limit}`,
        signal
      );
    },
    enabled: Boolean(sessionId),
    staleTime: isBrowserMode() ? 2000 : 60000,
  });
}

export function useEventsQuery(sessionId: string | null, limit: number = 100) {
  return useQuery<EventRecord[]>({
    queryKey: ['history_events', sessionId, limit],
    queryFn: ({ signal }) => {
      if (!sessionId) return Promise.resolve([]);
      if (isBrowserMode()) {
        return Promise.resolve(localBrowserHistory.getEvents(sessionId, limit));
      }
      return fetchHistoryJson<EventRecord[]>(
        `/api/v1/history/events?session_id=${sessionId}&limit=${limit}`,
        signal
      );
    },
    enabled: Boolean(sessionId),
    staleTime: isBrowserMode() ? 2000 : 60000,
  });
}

export function useAlertsHistoryQuery(
  sessionId: string | null,
  limit: number = 100
) {
  return useQuery<AlertHistoryRecord[]>({
    queryKey: ['history_alerts', sessionId, limit],
    queryFn: ({ signal }) => {
      if (!sessionId) return Promise.resolve([]);
      if (isBrowserMode()) {
        return Promise.resolve(localBrowserHistory.getAlerts(sessionId, limit));
      }
      return fetchHistoryJson<AlertHistoryRecord[]>(
        `/api/v1/history/alerts?session_id=${sessionId}&limit=${limit}`,
        signal
      );
    },
    enabled: Boolean(sessionId),
    staleTime: isBrowserMode() ? 2000 : 60000,
  });
}
