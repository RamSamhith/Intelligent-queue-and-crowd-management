/**
 * framePoller.ts
 *
 * Lane 1 — Frame Poller.
 * Continuously polls GET /api/v1/frame with backoff, latest-wins semantics,
 * and visibility handling.
 *
 * Frame data lives in mutable storage, NEVER in React state.
 */

import { FrameDataStore } from '../types/contracts';

export interface FramePollerConfig {
  endpoint?: string;
  desktopFps?: number;
  mobileFps?: number;
  onFrameUpdate?: (frame: FrameDataStore) => void;
  onErrorState?: (isError: boolean, errorMsg?: string) => void;
}

export class FramePoller {
  private endpoint: string;
  private desktopIntervalMs: number;
  private mobileIntervalMs: number;
  private onFrameUpdate?: (frame: FrameDataStore) => void;
  private onErrorState?: (isError: boolean, errorMsg?: string) => void;

  private isRunning: boolean = false;
  private timeoutId: ReturnType<typeof setTimeout> | null = null;
  private activeAbortController: AbortController | null = null;

  // Mutable latest frame storage (never in React state)
  private latestFrame: FrameDataStore | null = null;
  private latestCaptureTs: number = -1;
  private latestCaptureId: number = -1;

  // Diagnostics counters
  public acceptedFramesCount: number = 0;
  public discardedFramesCount: number = 0;

  // Backoff parameters on 503 or network errors
  private failureCount: number = 0;
  private readonly backoffScheduleMs = [500, 1000, 2000, 4000, 8000];

  constructor(config: FramePollerConfig = {}) {
    this.endpoint = config.endpoint ?? '/api/v1/frame';
    const desktopFps = config.desktopFps ?? 3;
    const mobileFps = config.mobileFps ?? 1;
    this.desktopIntervalMs = Math.round(1000 / Math.max(1, desktopFps));
    this.mobileIntervalMs = Math.round(1000 / Math.max(1, mobileFps));
    this.onFrameUpdate = config.onFrameUpdate;
    this.onErrorState = config.onErrorState;

    this.handleVisibilityChange = this.handleVisibilityChange.bind(this);
  }

  public start(): void {
    if (this.isRunning) return;
    this.isRunning = true;

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }

    this.scheduleNextFetch(0);
  }

  public stop(): void {
    this.isRunning = false;
    if (this.timeoutId !== null) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.clear();
  }

  public getLatestFrame(): FrameDataStore | null {
    return this.latestFrame;
  }

  public clear(): void {
    if (this.latestFrame) {
      try {
        this.latestFrame.bitmap.close();
      } catch {
        // ignore
      }
      this.latestFrame = null;
    }
    this.latestCaptureTs = -1;
    this.latestCaptureId = -1;
  }

  private handleVisibilityChange(): void {
    if (typeof document === 'undefined') return;

    if (document.hidden) {
      // Pause polling in background tab
      if (this.timeoutId !== null) {
        clearTimeout(this.timeoutId);
        this.timeoutId = null;
      }
      if (this.activeAbortController) {
        this.activeAbortController.abort();
        this.activeAbortController = null;
      }
    } else {
      // Resume immediately with a single fetch
      this.scheduleNextFetch(0);
    }
  }

  private getDesiredDelayMs(): number {
    if (this.failureCount > 0) {
      const idx = Math.min(this.failureCount - 1, this.backoffScheduleMs.length - 1);
      const baseMs = this.backoffScheduleMs[idx];
      const jitter = Math.floor(Math.random() * (baseMs * 0.2));
      return baseMs + jitter;
    }

    const isMobile =
      typeof window !== 'undefined' &&
      ((typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches) ||
        window.innerWidth < 768 ||
        // @ts-expect-error navigator.connection check
        navigator.connection?.saveData === true);

    return isMobile ? this.mobileIntervalMs : this.desktopIntervalMs;
  }

  private scheduleNextFetch(delayMs: number): void {
    if (!this.isRunning) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    if (this.timeoutId !== null) {
      clearTimeout(this.timeoutId);
    }

    this.timeoutId = setTimeout(() => {
      this.timeoutId = null;
      void this.fetchFrame();
    }, delayMs);
  }

  public async fetchFrame(): Promise<void> {
    if (!this.isRunning) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    // Ensure at most one request in flight
    if (this.activeAbortController) {
      return;
    }

    const abortController = new AbortController();
    this.activeAbortController = abortController;

    try {
      const res = await fetch(this.endpoint, {
        signal: abortController.signal,
        cache: 'no-store',
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      }

      // Parse metadata headers
      const captureIdStr = res.headers.get('x-frame-id') ?? res.headers.get('X-Frame-Id');
      const captureTsStr = res.headers.get('x-capture-timestamp') ?? res.headers.get('X-Capture-Timestamp');
      const widthStr = res.headers.get('x-frame-width') ?? res.headers.get('X-Frame-Width');
      const heightStr = res.headers.get('x-frame-height') ?? res.headers.get('X-Frame-Height');
      const cacheControl = res.headers.get('cache-control') ?? '';

      const captureId = captureIdStr ? parseInt(captureIdStr, 10) : 0;
      const captureTs = captureTsStr ? parseFloat(captureTsStr) : Date.now() / 1000;
      const width = widthStr ? parseInt(widthStr, 10) : 640;
      const height = heightStr ? parseInt(heightStr, 10) : 480;

      // Discard out-of-order response
      if (captureTs < this.latestCaptureTs) {
        this.discardedFramesCount++;
        this.scheduleNextFetch(this.getDesiredDelayMs());
        return;
      }

      // Discard duplicate frame ID if already processed
      if (captureId > 0 && captureId === this.latestCaptureId && this.latestFrame) {
        this.discardedFramesCount++;
        this.failureCount = 0;
        this.onErrorState?.(false);
        this.scheduleNextFetch(this.getDesiredDelayMs());
        return;
      }

      // Decode JPEG image
      const blob = await res.blob();
      const bitmap = await createImageBitmap(blob);

      // Protect against leak if cancelled, stopped, or obsoleted during async decode
      if (!this.isRunning || captureTs < this.latestCaptureTs) {
        try {
          bitmap.close();
        } catch {
          // ignore
        }
        return;
      }

      // Clean up previous bitmap
      if (this.latestFrame) {
        try {
          this.latestFrame.bitmap.close();
        } catch {
          // ignore
        }
      }

      const newFrame: FrameDataStore = {
        captureId,
        captureTs,
        width,
        height,
        cacheControl,
        receivedAt: Date.now(),
        bitmap,
      };

      this.latestFrame = newFrame;
      this.latestCaptureTs = captureTs;
      this.latestCaptureId = captureId;
      this.acceptedFramesCount++;
      this.failureCount = 0;

      this.onErrorState?.(false);
      this.onFrameUpdate?.(newFrame);
    } catch (err) {
      if (abortController.signal.aborted) {
        return;
      }
      this.failureCount++;
      const msg = err instanceof Error ? err.message : String(err);
      this.onErrorState?.(true, msg);
    } finally {
      this.activeAbortController = null;
      if (this.isRunning) {
        this.scheduleNextFetch(this.getDesiredDelayMs());
      }
    }
  }
}
