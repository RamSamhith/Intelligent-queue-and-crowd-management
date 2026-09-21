/**
 * observationCanvas.ts
 *
 * Canvas 2D observation view renderer.
 * The ONLY hot painter in the application.
 *
 * Architecture:
 * - Single coherent on-demand requestAnimationFrame scheduler (runs ONLY when dirty).
 * - Container dimensions cached on ResizeObserver to avoid layout thrashing.
 * - Freshness checks evaluated on a decoupled 250ms interval (never in 60fps RAF loop).
 * - Bounded memory: renders contain-fit frames & neutral track overlays when gate allows.
 */

import { FrameDataStore, TracksPacket, SystemState } from '../types/contracts';
import { calculateContainFit, transformBBoxToCanvas, isPointInBBox, ContainFitResult } from './transforms';
import { evaluateFreshnessGate, FreshnessEvaluation } from '../transport/freshnessGate';

export interface ObservationCanvasOptions {
  onEvaluationChange?: (evalResult: FreshnessEvaluation) => void;
  onTrackSelect?: (trackId: number | null) => void;
}

export class ObservationCanvas {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private resizeObserver: ResizeObserver | null = null;

  private isRunning: boolean = false;
  private isDirty: boolean = false;
  private rafId: number | null = null;
  private freshnessTimer: ReturnType<typeof setInterval> | null = null;

  // Cached layout dimensions to eliminate main-thread layout thrashing
  private containerWidth: number = 0;
  private containerHeight: number = 0;

  // Frame and track references (mutable latest)
  private currentFrame: FrameDataStore | null = null;
  private currentTracks: TracksPacket | null = null;
  private systemState: SystemState = 'STARTING';
  private isFrozen: boolean = false;
  private currentSessionId: string | null = null;
  private trackSessionId: string | null = null;
  private processingFps: number = 0;

  // Interaction
  private hoveredTrackId: number | null = null;
  private selectedTrackId: number | null = null;
  private isOverlayVisible: boolean = true;
  private lastFit: ContainFitResult | null = null;

  private onEvaluationChange?: (evalResult: FreshnessEvaluation) => void;
  private onTrackSelect?: (trackId: number | null) => void;

  // Freshness evaluation state
  private lastEvaluation: FreshnessEvaluation | null = null;

  // Diagnostics metrics
  public lastPaintDurationMs: number = 0;
  public paintCount: number = 0;

  constructor(canvas: HTMLCanvasElement, options: ObservationCanvasOptions = {}) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Failed to obtain 2D rendering context');
    }
    this.ctx = ctx;
    this.onEvaluationChange = options.onEvaluationChange;
    this.onTrackSelect = options.onTrackSelect;

    this.onAnimationFrame = this.onAnimationFrame.bind(this);
    this.checkFreshness = this.checkFreshness.bind(this);
    this.handleMouseMove = this.handleMouseMove.bind(this);
    this.handleClick = this.handleClick.bind(this);
    this.handleMouseLeave = this.handleMouseLeave.bind(this);

    this.attachEvents();
  }

  private attachEvents(): void {
    this.canvas.addEventListener('mousemove', this.handleMouseMove);
    this.canvas.addEventListener('click', this.handleClick);
    this.canvas.addEventListener('mouseleave', this.handleMouseLeave);

    const parent = this.canvas.parentElement;
    if (parent) {
      this.containerWidth = parent.clientWidth;
      this.containerHeight = parent.clientHeight;
    }

    // Observe parent container size without forcing style recalcs
    if (typeof ResizeObserver !== 'undefined' && parent) {
      this.resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const { width, height } = entry.contentRect;
          if (width > 0 && height > 0) {
            if (width !== this.containerWidth || height !== this.containerHeight) {
              this.containerWidth = width;
              this.containerHeight = height;
              this.markDirty();
            }
          }
        }
      });
      this.resizeObserver.observe(parent);
    }
  }

  public start(): void {
    if (this.isRunning) return;
    this.isRunning = true;

    // Start decoupled freshness timer (4 Hz)
    if (!this.freshnessTimer) {
      this.freshnessTimer = setInterval(this.checkFreshness, 250);
      // Run once immediately
      this.checkFreshness();
    }

    this.markDirty();
  }

  public stop(): void {
    this.isRunning = false;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    if (this.freshnessTimer !== null) {
      clearInterval(this.freshnessTimer);
      this.freshnessTimer = null;
    }

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    this.canvas.removeEventListener('mousemove', this.handleMouseMove);
    this.canvas.removeEventListener('click', this.handleClick);
    this.canvas.removeEventListener('mouseleave', this.handleMouseLeave);
  }

  /**
   * Schedules a single animation frame paint if not already pending.
   * Eliminates continuous 60fps spin when nothing has changed.
   */
  public markDirty(): void {
    this.isDirty = true;
    if (this.isRunning && this.rafId === null) {
      this.rafId = requestAnimationFrame(this.onAnimationFrame);
    }
  }

  public setFrame(frame: FrameDataStore | null): void {
    this.currentFrame = frame;
    this.markDirty();
  }

  public setTracks(tracks: TracksPacket | null, sessionId?: string): void {
    this.currentTracks = tracks;
    if (sessionId) {
      this.trackSessionId = sessionId;
    } else if (tracks === null) {
      this.trackSessionId = null;
    }
    this.markDirty();
  }

  public setSystemContext(
    systemState: SystemState,
    isFrozen: boolean,
    sessionId: string | null,
    processingFps: number = 0
  ): void {
    let changed = false;
    if (this.systemState !== systemState) {
      this.systemState = systemState;
      changed = true;
    }
    if (this.isFrozen !== isFrozen) {
      this.isFrozen = isFrozen;
      changed = true;
    }
    if (this.currentSessionId !== sessionId) {
      this.currentSessionId = sessionId;
      changed = true;
    }
    if (this.processingFps !== processingFps) {
      this.processingFps = processingFps;
      changed = true;
    }
    if (changed) {
      this.checkFreshness();
      this.markDirty();
    }
  }

  public setSelectedTrackId(trackId: number | null): void {
    if (this.selectedTrackId !== trackId) {
      this.selectedTrackId = trackId;
      this.markDirty();
    }
  }

  public setOverlayVisible(visible: boolean): void {
    if (this.isOverlayVisible !== visible) {
      this.isOverlayVisible = visible;
      this.markDirty();
    }
  }

  public getLatestEvaluation(): FreshnessEvaluation | null {
    return this.lastEvaluation;
  }

  /**
   * Decoupled freshness check (runs at 4 Hz, NOT inside 60fps RAF loop).
   */
  private checkFreshness(): void {
    if (!this.isRunning) return;

    const evalResult = evaluateFreshnessGate(
      this.currentFrame,
      this.currentTracks,
      this.systemState,
      this.isFrozen,
      this.currentSessionId,
      this.trackSessionId,
      this.processingFps
    );

    const prev = this.lastEvaluation;
    const gateChanged =
      !prev ||
      prev.canRenderBoxes !== evalResult.canRenderBoxes ||
      prev.status !== evalResult.status;

    this.lastEvaluation = evalResult;

    if (gateChanged) {
      this.markDirty();
    }

    this.onEvaluationChange?.(evalResult);
  }

  /**
   * Dedicated single RAF callback. Paints only when dirty.
   */
  private onAnimationFrame(): void {
    this.rafId = null;
    if (!this.isRunning) return;

    if (this.isDirty) {
      this.isDirty = false;
      this.paint();
    }
  }

  private paint(): void {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

    // Use cached container size to avoid layout thrashing
    const cssW = this.containerWidth > 0 ? this.containerWidth : (this.canvas.parentElement?.clientWidth || this.canvas.clientWidth);
    const cssH = this.containerHeight > 0 ? this.containerHeight : (this.canvas.parentElement?.clientHeight || this.canvas.clientHeight);
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

    if (cssW <= 0 || cssH <= 0) return;

    const srcW = this.currentFrame ? this.currentFrame.width : 640;
    const srcH = this.currentFrame ? this.currentFrame.height : 480;

    const fit = calculateContainFit(srcW, srcH, cssW, cssH, dpr);
    this.lastFit = fit;

    // Resize canvas pixel buffer only when dimensions actually change
    if (this.canvas.width !== fit.canvasWidth || this.canvas.height !== fit.canvasHeight) {
      this.canvas.width = fit.canvasWidth;
      this.canvas.height = fit.canvasHeight;
    }
    const targetStyleW = `${cssW}px`;
    const targetStyleH = `${cssH}px`;
    if (this.canvas.style.width !== targetStyleW) {
      this.canvas.style.width = targetStyleW;
    }
    if (this.canvas.style.height !== targetStyleH) {
      this.canvas.style.height = targetStyleH;
    }

    const ctx = this.ctx;

    // Fill quiet background
    ctx.fillStyle = '#121110';
    ctx.fillRect(0, 0, fit.canvasWidth, fit.canvasHeight);

    // Evaluate freshness gate
    const evalResult = this.lastEvaluation ?? evaluateFreshnessGate(
      this.currentFrame,
      this.currentTracks,
      this.systemState,
      this.isFrozen,
      this.currentSessionId,
      this.trackSessionId,
      this.processingFps
    );

    // Paint camera frame if available
    if (this.currentFrame && this.currentFrame.bitmap) {
      const dx = fit.offX * fit.dpr;
      const dy = fit.offY * fit.dpr;
      const dw = fit.dispW * fit.dpr;
      const dh = fit.dispH * fit.dpr;

      try {
        ctx.drawImage(this.currentFrame.bitmap, dx, dy, dw, dh);
      } catch {
        // Bitmap might be closed during frame change; skip gracefully
        return;
      }

      // If frozen, apply subtle quiet veil overlay
      if (this.isFrozen) {
        ctx.fillStyle = 'rgba(18, 17, 16, 0.45)';
        ctx.fillRect(dx, dy, dw, dh);
      }
    } else {
      // Offline / Starting placeholder
      ctx.fillStyle = '#1E1D1B';
      const dx = fit.offX * fit.dpr;
      const dy = fit.offY * fit.dpr;
      const dw = fit.dispW * fit.dpr;
      const dh = fit.dispH * fit.dpr;
      ctx.fillRect(dx, dy, dw, dh);

      ctx.fillStyle = '#8A857D';
      ctx.font = `${Math.round(14 * fit.dpr)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const msg = this.systemState === 'STARTING' ? 'Connecting to camera feed…' : 'Camera offline';
      ctx.fillText(msg, dx + dw / 2, dy + dh / 2);
    }

    // Paint tracking boxes if and only if gate permits and overlay is visible
    if (this.isOverlayVisible && evalResult.canRenderBoxes && this.currentTracks && !this.isFrozen) {
      this.paintTrackBoxes(ctx, fit, this.currentTracks.tracks);
    }

    this.paintCount++;
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.lastPaintDurationMs = t1 - t0;
  }

  private paintTrackBoxes(
    ctx: CanvasRenderingContext2D,
    fit: ContainFitResult,
    tracks: TracksPacket['tracks']
  ): void {
    // Render at most 50 boxes
    const count = Math.min(tracks.length, 50);

    for (let i = 0; i < count; i++) {
      const track = tracks[i];
      const box = transformBBoxToCanvas(track.bbox, fit);

      const isSelected = track.track_id === this.selectedTrackId;
      const isHovered = track.track_id === this.hoveredTrackId;

      // Restrained styling: thin neutral boxes
      if (isSelected) {
        ctx.strokeStyle = '#D9A441'; // Amber accent for selected
        ctx.lineWidth = 2 * fit.dpr;
        ctx.fillStyle = 'rgba(217, 164, 65, 0.12)';
      } else if (isHovered) {
        ctx.strokeStyle = '#E8E4DD';
        ctx.lineWidth = 1.5 * fit.dpr;
        ctx.fillStyle = 'rgba(232, 228, 221, 0.08)';
      } else {
        ctx.strokeStyle = 'rgba(232, 228, 221, 0.65)';
        ctx.lineWidth = 1 * fit.dpr;
        ctx.fillStyle = 'transparent';
      }

      // Draw box
      ctx.fillRect(box.x, box.y, box.width, box.height);
      ctx.strokeRect(box.x, box.y, box.width, box.height);

      // Track ID badge: hidden normally; visible only on hover or selection
      if (isSelected || isHovered) {
        const text = `ID ${track.track_id}`;
        ctx.font = `${Math.round(11 * fit.dpr)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.textBaseline = 'bottom';
        ctx.textAlign = 'left';

        const textMetrics = ctx.measureText(text);
        const padding = 3 * fit.dpr;
        const badgeW = textMetrics.width + padding * 2;
        const badgeH = 16 * fit.dpr;
        const badgeX = box.x;
        const badgeY = Math.max(0, box.y - badgeH);

        ctx.fillStyle = '#121110';
        ctx.fillRect(badgeX, badgeY, badgeW, badgeH);

        ctx.fillStyle = isSelected ? '#D9A441' : '#E8E4DD';
        ctx.fillText(text, badgeX + padding, badgeY + badgeH - 2 * fit.dpr);
      }
    }
  }

  private handleMouseMove(e: MouseEvent): void {
    if (!this.lastFit || !this.currentTracks || this.isFrozen) return;

    const rect = this.canvas.getBoundingClientRect();
    const cssX = e.clientX - rect.left;
    const cssY = e.clientY - rect.top;

    let foundId: number | null = null;
    const tracks = this.currentTracks.tracks;
    const count = Math.min(tracks.length, 50);

    for (let i = 0; i < count; i++) {
      if (isPointInBBox(cssX, cssY, tracks[i].bbox, this.lastFit)) {
        foundId = tracks[i].track_id;
        break;
      }
    }

    if (foundId !== this.hoveredTrackId) {
      this.hoveredTrackId = foundId;
      this.markDirty();
    }
  }

  private handleClick(e: MouseEvent): void {
    if (!this.lastFit || !this.currentTracks || this.isFrozen) return;

    const rect = this.canvas.getBoundingClientRect();
    const cssX = e.clientX - rect.left;
    const cssY = e.clientY - rect.top;

    let clickedId: number | null = null;
    const tracks = this.currentTracks.tracks;
    const count = Math.min(tracks.length, 50);

    for (let i = 0; i < count; i++) {
      if (isPointInBBox(cssX, cssY, tracks[i].bbox, this.lastFit)) {
        clickedId = tracks[i].track_id;
        break;
      }
    }

    this.selectedTrackId = clickedId;
    this.onTrackSelect?.(clickedId);
    this.markDirty();
  }

  private handleMouseLeave(): void {
    if (this.hoveredTrackId !== null) {
      this.hoveredTrackId = null;
      this.markDirty();
    }
  }
}
