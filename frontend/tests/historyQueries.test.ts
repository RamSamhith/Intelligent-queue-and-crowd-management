import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fetchHistoryJson,
  HistoryRequestTimeoutError,
  HistoryRequestHttpError,
  HISTORY_REQUEST_TIMEOUT_MS,
  useSessionsQuery,
  useHistoryQuery,
} from '../src/queries/historyQueries';
import { SessionRecord } from '../src/types/contracts';

/**
 * Regression tests for History transport & query hooks.
 *
 * Required coverage (task B-transport):
 *  1. Successful sessions request (JSON parsed, AbortSignal passed to fetch)
 *  2. HTTP non-2xx -> HistoryRequestHttpError (JSON not parsed)
 *  3. Caller abort -> AbortError name preserved, underlying request aborted,
 *     TanStack cancelQueries does NOT surface an error state
 *  4. Local timeout -> HistoryRequestTimeoutError, caller signal NOT aborted
 *  5. Dependent query disabled for null sessionId / enabled for a valid one
 *  6. queryFn consumes the TanStack signal -> unmount aborts the request
 */

function jsonResponse(data: unknown, status = 200, statusText = ''): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: statusText || (status === 200 ? 'OK' : 'Error'),
    json: vi.fn(async () => data),
  } as unknown as Response;
}

const sessionA: SessionRecord = {
  id: 'sess_a',
  camera_id: 0,
  started_at: '2026-09-24T10:00:00.000Z',
  ended_at: '2026-09-24T10:30:00.000Z',
  status: 'COMPLETED',
};

function createClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
}

function createWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client }, children);
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('fetchHistoryJson transport', () => {
  it('1. resolves parsed JSON and passes an AbortSignal to fetch on success', async () => {
    const payload: SessionRecord[] = [sessionA];
    let capturedInit: RequestInit | undefined;
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      capturedInit = init;
      return jsonResponse(payload);
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchHistoryJson<SessionRecord[]>(
      '/api/v1/sessions?limit=50',
      undefined
    );

    expect(result).toEqual(payload);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(capturedInit?.signal).toBeInstanceOf(AbortSignal);
    expect(capturedInit?.signal?.aborted).toBe(false);
  });

  it('2. rejects with HistoryRequestHttpError on non-2xx before parsing JSON', async () => {
    const jsonSpy = vi.fn(async () => ({}));
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
      json: jsonSpy,
    }) as unknown as Response);
    vi.stubGlobal('fetch', fetchMock);

    const error = await fetchHistoryJson('/api/v1/sessions', undefined).catch(
      (e: unknown) => e
    );

    expect(error).toBeInstanceOf(HistoryRequestHttpError);
    expect((error as HistoryRequestHttpError).status).toBe(500);
    expect(jsonSpy).not.toHaveBeenCalled();
  });

  it('3a. rejects with AbortError when the caller aborts, and aborts the underlying request', async () => {
    const controller = new AbortController();
    let localSignal: AbortSignal | undefined;
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          localSignal = init?.signal ?? undefined;
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('The operation was aborted.', 'AbortError'))
          );
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    const promise = fetchHistoryJson('/api/v1/history', controller.signal);
    const assertion = expect(promise).rejects.toMatchObject({
      name: 'AbortError',
    });
    controller.abort();
    await assertion;

    expect(localSignal).toBeInstanceOf(AbortSignal);
    expect(localSignal?.aborted).toBe(true);
  });

  it('3b. rejects with AbortError for an already-aborted signal without calling fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    controller.abort();

    await expect(
      fetchHistoryJson('/api/v1/history', controller.signal)
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('4. rejects with HistoryRequestTimeoutError after the local timeout without aborting the caller signal', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    let localSignal: AbortSignal | undefined;
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          localSignal = init?.signal ?? undefined;
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('The operation was aborted.', 'AbortError'))
          );
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    const promise = fetchHistoryJson(
      '/api/v1/history',
      controller.signal,
      HISTORY_REQUEST_TIMEOUT_MS
    );
    const assertion = expect(promise).rejects.toBeInstanceOf(
      HistoryRequestTimeoutError
    );
    await vi.advanceTimersByTimeAsync(HISTORY_REQUEST_TIMEOUT_MS);
    await assertion;

    // Caller (TanStack) signal untouched by the local timeout…
    expect(controller.signal.aborted).toBe(false);
    // …but the local request was cancelled.
    expect(localSignal?.aborted).toBe(true);
  });
});

describe('History query hooks (TanStack integration)', () => {
  it('6. consumes the TanStack signal: unmount aborts the in-flight request', async () => {
    let localSignal: AbortSignal | undefined;
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          localSignal = init?.signal ?? undefined;
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('The operation was aborted.', 'AbortError'))
          );
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    const client = createClient();
    const { unmount } = renderHook(() => useSessionsQuery(), {
      wrapper: createWrapper(client),
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(localSignal?.aborted).toBe(false);

    unmount();
    // The abort propagates through promise reactions; let them flush before asserting.
    await act(async () => {});

    expect(localSignal?.aborted).toBe(true);
    // Cancellation must not be recorded as a query failure.
    expect(
      client.getQueryState(['sessions', 50])?.status
    ).not.toBe('error');
    client.clear();
  });

  it('3c. cancelQueries aborts the request and leaves the query without an error state', async () => {
    let localSignal: AbortSignal | undefined;
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          localSignal = init?.signal ?? undefined;
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('The operation was aborted.', 'AbortError'))
          );
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    const client = createClient();
    const { result } = renderHook(() => useSessionsQuery(), {
      wrapper: createWrapper(client),
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    await act(async () => {
      await client.cancelQueries({ queryKey: ['sessions', 50] });
    });

    expect(localSignal?.aborted).toBe(true);
    // Query state is already reverted; the hook snapshot catches up on re-render.
    await waitFor(() => expect(result.current.fetchStatus).toBe('idle'));
    expect(result.current.isError).toBe(false);
    client.clear();
  });

  it('5a. dependent history query stays disabled (no fetch) when sessionId is null', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const client = createClient();
    const { result } = renderHook(() => useHistoryQuery(null), {
      wrapper: createWrapper(client),
    });

    expect(result.current.fetchStatus).toBe('idle');
    expect(result.current.isPending).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    client.clear();
  });

  it('5b. dependent history query fetches with session_id when sessionId is valid', async () => {
    const fetchMock = vi.fn(async (_url: string) => jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);

    const client = createClient();
    const { result } = renderHook(() => useHistoryQuery('sess_a'), {
      wrapper: createWrapper(client),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('/api/v1/history?');
    expect(url).toContain('session_id=sess_a');
    client.clear();
  });
});
