/**
 * LiveObservationChart.tsx
 *
 * Full observation-grade time-series chart for VisionQueue.
 * Replaces the old LiveTrace.tsx sparkline with a quiet, instrument-style
 * chart for people-count history.
 *
 * Architecture:
 *   - Zero external chart libraries. Pure SVG + React.
 *   - Local ring buffer (1200 samples) fed by semanticStore subscription.
 *   - CSS variables from index.css for all colors.
 *   - TypeScript strict. No `any`.
 *
 * Design: QUIET INSTRUMENT — amber observation line, minimal chrome,
 * integer-only Y axis, crosshair inspection, frozen/peak/capacity references.
 */

import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  memo,
} from 'react';
import { useSemanticState } from '../state/semanticStore';
import { useUiStore } from '../state/uiStore';
import type { ChartWindow } from '../types/ui';
import type { AlertRecord } from '../types/contracts';

// ─── Constants ──────────────────────────────────────────────────────────────
const MAX_POINTS = 1200;

const WINDOW_OPTIONS: Array<{ label: string; value: ChartWindow }> = [
  { label: '30s', value: 30 },
  { label: '60s', value: 60 },
  { label: '5m', value: 300 },
];

/** Padding inside the SVG viewport, in pixels. */
const PAD_LEFT = 36;
const PAD_RIGHT = 8;
const PAD_TOP = 4;
const PAD_BOTTOM = 4;

// ─── Types ──────────────────────────────────────────────────────────────────
interface Sample {
  time: number;
  count: number;
}

interface LiveObservationChartProps {
  className?: string;
}

// ─── Helpers ────────────────────────────────────────────────────────────────
function formatHMS(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function formatRelative(ts: number, now: number): string {
  const diffMs = now - ts;
  if (diffMs < 3000) return 'now';
  const secs = Math.round(diffMs / 1000);
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  const remSecs = secs % 60;
  return remSecs > 0 ? `${mins}m ${remSecs}s ago` : `${mins}m ago`;
}

function clampIndex(idx: number, len: number): number {
  if (len === 0) return 0;
  if (idx < 0) return 0;
  if (idx >= len) return len - 1;
  return idx;
}

// ─── Component ──────────────────────────────────────────────────────────────
export const LiveObservationChart = memo<LiveObservationChartProps>(
  function LiveObservationChart({ className }) {
    // ── Store subscriptions ────────────────────────────────────────────────
    const semanticState = useSemanticState();
    const chartWindow = useUiStore((s) => s.chartWindow);
    const setChartWindow = useUiStore((s) => s.setChartWindow);
    // Operator capacity preference (localStorage). Falls back to the backend
    // venue capacity when no preference is set. Display-only reference.
    const uiCapacityLimit = useUiStore((s) => s.capacityLimit);

    // ── Local ring buffer ──────────────────────────────────────────────────
    const samplesRef = useRef<Sample[]>([]);
    const prevSessionRef = useRef<string | null>(null);
    const [sampleVersion, setSampleVersion] = useState(0);

    // Push a sample when semanticState changes
    useEffect(() => {
      if (!semanticState) return;

      const sessionId = semanticState.session_id;

      // Clear buffer on session change
      if (prevSessionRef.current !== null && prevSessionRef.current !== sessionId) {
        samplesRef.current = [];
      }
      prevSessionRef.current = sessionId;

      // Don't add samples when frozen — hold current state
      if (semanticState.is_frozen) return;

      const time = Date.now();
      const count = semanticState.counts?.current ?? 0;
      const buf = samplesRef.current;

      if (buf.length >= MAX_POINTS) {
        buf.shift();
      }
      buf.push({ time, count });

      setSampleVersion((n) => n + 1);
    }, [semanticState]);

    // ── Container sizing ───────────────────────────────────────────────────
    const containerRef = useRef<HTMLDivElement>(null);
    const [containerWidth, setContainerWidth] = useState<number>(0);

    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;

      const observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          setContainerWidth(entry.contentRect.width);
        }
      });
      observer.observe(el);
      return () => observer.disconnect();
    }, []);

    // Responsive body height via CSS variables
    const [bodyHeight, setBodyHeight] = useState<number>(160);
    useEffect(() => {
      const compute = () => {
        const w = window.innerWidth;
        if (w >= 1024) return 168;
        if (w >= 768) return 160;
        return 144;
      };
      setBodyHeight(compute());

      const onResize = () => setBodyHeight(compute());
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }, []);

    // ── Slicing visible samples ────────────────────────────────────────────
    const visibleSamples = useMemo(() => {
      const buf = samplesRef.current;
      if (buf.length === 0) return [];

      const windowSec = chartWindow; // 30 | 60 | 300
      const windowMs = windowSec * 1000;
      const now = buf[buf.length - 1].time;
      const cutoff = now - windowMs;

      // Binary search for the first sample >= cutoff
      let lo = 0;
      let hi = buf.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (buf[mid].time < cutoff) {
          lo = mid + 1;
        } else {
          hi = mid;
        }
      }
      // Include one sample before cutoff for continuity
      const start = lo > 0 ? lo - 1 : lo;
      return buf.slice(start);
    }, [chartWindow, sampleVersion]);

    // ── Y-axis domain ──────────────────────────────────────────────────────
    // The domain always grows to include the effective capacity reference so
    // the line is never clipped; data readability is preserved because the
    // domain only expands (never rescales below the data range).
    const backendCapacity = semanticState?.occupancy?.capacity ?? null;
    const effectiveCapacity =
      uiCapacityLimit ??
      (backendCapacity && backendCapacity > 0 ? backendCapacity : null);
    const yDomain = useMemo(() => {
      if (visibleSamples.length === 0)
        return { min: 0, max: Math.max(4, effectiveCapacity ?? 0) };
      let max = 0;
      for (const s of visibleSamples) {
        if (s.count > max) max = s.count;
      }
      return {
        min: 0,
        max: Math.max(4, max + 1, effectiveCapacity ?? 0),
      };
    }, [visibleSamples, effectiveCapacity]);

    // ── Integer tick values ────────────────────────────────────────────────
    const yTicks = useMemo(() => {
      const ticks: number[] = [];
      for (let i = yDomain.min; i <= yDomain.max; i++) {
        ticks.push(i);
      }
      return ticks;
    }, [yDomain]);

    // ── Scale functions ────────────────────────────────────────────────────
    const chartWidth = useMemo(
      () => Math.max(0, containerWidth - PAD_LEFT - PAD_RIGHT),
      [containerWidth],
    );

    const xScale = useCallback(
      (time: number): number => {
        if (visibleSamples.length < 2) return PAD_LEFT + chartWidth / 2;
        const tMin = visibleSamples[0].time;
        const tMax = visibleSamples[visibleSamples.length - 1].time;
        const range = tMax - tMin;
        if (range <= 0) return PAD_LEFT + chartWidth / 2;
        return PAD_LEFT + ((time - tMin) / range) * chartWidth;
      },
      [visibleSamples, chartWidth],
    );

    const yScale = useCallback(
      (count: number): number => {
        const range = yDomain.max - yDomain.min;
        if (range <= 0) return PAD_TOP;
        return (
          PAD_TOP +
          (1 - (count - yDomain.min) / range) * (bodyHeight - PAD_TOP - PAD_BOTTOM)
        );
      },
      [yDomain, bodyHeight],
    );

    // ── Path data (line + area) ────────────────────────────────────────────
    const { linePath, areaPath } = useMemo(() => {
      if (visibleSamples.length === 0) return { linePath: '', areaPath: '' };

      const points = visibleSamples.map(
        (s) => `${xScale(s.time).toFixed(2)},${yScale(s.count).toFixed(2)}`,
      );

      const lp = `M${points.join('L')}`;

      // Area: close to bottom at same x coordinates
      const firstX = xScale(visibleSamples[0].time).toFixed(2);
      const lastX = xScale(visibleSamples[visibleSamples.length - 1].time).toFixed(2);
      const bottomY = yScale(yDomain.min).toFixed(2);
      const ap = `M${firstX},${bottomY}L${points.join('L')}L${lastX},${bottomY}Z`;

      return { linePath: lp, areaPath: ap };
    }, [visibleSamples, xScale, yScale, yDomain.min]);

    // ── Current value ──────────────────────────────────────────────────────
    const currentValue = useMemo(() => {
      if (visibleSamples.length === 0) return 0;
      return visibleSamples[visibleSamples.length - 1].count;
    }, [visibleSamples]);

    // ── Header/footer timestamps ───────────────────────────────────────────
    const startTimeLabel = useMemo(() => {
      if (visibleSamples.length === 0) return '';
      return formatHMS(visibleSamples[0].time);
    }, [visibleSamples]);

    const endTimeLabel = useMemo(() => {
      if (visibleSamples.length === 0) return '';
      return formatHMS(visibleSamples[visibleSamples.length - 1].time);
    }, [visibleSamples]);

    // ── Pointer interaction state ──────────────────────────────────────────
    const [pointerX, setPointerX] = useState<number | null>(null);
    const [cursorIndex, setCursorIndex] = useState<number | null>(null);
    const svgRef = useRef<SVGSVGElement>(null);

    const hoveredIndex = useMemo(() => {
      // Use keyboard cursor first
      if (cursorIndex !== null) return clampIndex(cursorIndex, visibleSamples.length);
      if (pointerX === null || visibleSamples.length === 0) return null;

      // Convert pointer X to a time, then find nearest sample
      const svgEl = svgRef.current;
      if (!svgEl) return null;

      const svgRect = svgEl.getBoundingClientRect();
      const relX = pointerX - svgRect.left;

      // Map to data time
      const dataX = relX - PAD_LEFT;
      const tMin = visibleSamples[0].time;
      const tMax = visibleSamples[visibleSamples.length - 1].time;
      const range = tMax - tMin;
      if (range <= 0) return 0;

      const hoverTime = tMin + (dataX / chartWidth) * range;

      // Binary search for nearest
      let lo = 0;
      let hi = visibleSamples.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (visibleSamples[mid].time < hoverTime) {
          lo = mid + 1;
        } else {
          hi = mid;
        }
      }
      // Check lo-1 vs lo
      if (lo > 0) {
        const dPrev = Math.abs(visibleSamples[lo - 1].time - hoverTime);
        const dCurr = Math.abs(visibleSamples[lo].time - hoverTime);
        if (dPrev < dCurr) lo = lo - 1;
      }
      return lo;
    }, [pointerX, cursorIndex, visibleSamples, chartWidth]);

    const hoveredSample = useMemo(() => {
      if (hoveredIndex === null) return null;
      return visibleSamples[hoveredIndex] ?? null;
    }, [hoveredIndex, visibleSamples]);

    // Crosshair X position in SVG coords
    const crosshairX = useMemo(() => {
      if (hoveredIndex === null || visibleSamples.length === 0) return null;
      return xScale(visibleSamples[hoveredIndex].time);
    }, [hoveredIndex, visibleSamples, xScale]);

    // Crosshair Y position
    const crosshairY = useMemo(() => {
      if (hoveredIndex === null || visibleSamples.length === 0) return null;
      return yScale(visibleSamples[hoveredIndex].count);
    }, [hoveredIndex, visibleSamples, yScale]);

    // ── Pointer handlers ───────────────────────────────────────────────────
    const handlePointerMove = useCallback(
      (e: React.PointerEvent<SVGSVGElement>) => {
        setPointerX(e.clientX);
        setCursorIndex(null); // clear keyboard cursor on pointer use
      },
      [],
    );

    const handlePointerLeave = useCallback(() => {
      setPointerX(null);
      setCursorIndex(null);
    }, []);

    // ── Keyboard handler ───────────────────────────────────────────────────
    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent<SVGSVGElement>) => {
        if (visibleSamples.length === 0) return;

        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          setPointerX(null); // clear pointer cursor on keyboard use

          setCursorIndex((prev) => {
            const current = prev !== null ? prev : visibleSamples.length - 1;
            const next =
              e.key === 'ArrowLeft'
                ? clampIndex(current - 1, visibleSamples.length)
                : clampIndex(current + 1, visibleSamples.length);
            return next;
          });
        }

        if (e.key === 'Enter') {
          // Announce current value via aria-label (browser handles this)
          const idx = cursorIndex !== null ? cursorIndex : visibleSamples.length - 1;
          const sample = visibleSamples[clampIndex(idx, visibleSamples.length)];
          if (sample) {
            const label = `People count ${sample.count} at ${formatHMS(sample.time)}`;
            svgRef.current?.setAttribute('aria-label', label);
          }
        }
      },
      [visibleSamples, cursorIndex],
    );

    // ── Frozen state ───────────────────────────────────────────────────────
    const isFrozen = semanticState?.is_frozen ?? false;

    // ── Peak reference ─────────────────────────────────────────────────────
    const peakCount = semanticState?.crowd?.peak_count ?? 0;
    const showPeakLine = useMemo(() => {
      if (peakCount <= 0) return false;
      return peakCount >= yDomain.min && peakCount <= yDomain.max;
    }, [peakCount, yDomain]);
    const peakY = useMemo(() => (showPeakLine ? yScale(peakCount) : null), [showPeakLine, yScale, peakCount]);

    // ── Capacity reference ─────────────────────────────────────────────────
    // Single subtle line: operator preference ("LIMIT n") takes precedence,
    // otherwise the backend venue capacity ("CAP n"). Never a data series.
    const capacity = effectiveCapacity;
    const capacityLabel =
      uiCapacityLimit !== null && uiCapacityLimit !== undefined ? 'LIMIT' : 'CAP';
    const showCapacityLine = useMemo(() => {
      if (!capacity || capacity <= 0) return false;
      return capacity >= yDomain.min && capacity <= yDomain.max;
    }, [capacity, yDomain]);
    const capacityY = useMemo(
      () => (showCapacityLine && capacity ? yScale(capacity) : null),
      [showCapacityLine, yScale, capacity],
    );

    // ── Alert pins ─────────────────────────────────────────────────────────
    const activeAlerts = useMemo(() => {
      if (!semanticState?.alerts) return [];
      return semanticState.alerts.filter(
        (a: AlertRecord) => a.status === 'ACTIVE',
      );
    }, [semanticState?.alerts]);

    // ── Tooltip position ───────────────────────────────────────────────────
    const TOOLTIP_HALF_W = 70;
    const tooltipData = useMemo(() => {
      if (hoveredIndex === null || !hoveredSample || crosshairX === null || crosshairY === null) {
        return null;
      }
      // Clamp x so the tooltip never clips at left/right viewport edges
      const clampedX = Math.max(PAD_LEFT + TOOLTIP_HALF_W, Math.min(crosshairX, containerWidth - PAD_RIGHT - TOOLTIP_HALF_W));
      return {
        x: clampedX,
        y: crosshairY,
        count: hoveredSample.count,
        time: formatHMS(hoveredSample.time),
        relative: formatRelative(hoveredSample.time, Date.now()),
        isNow: hoveredIndex === visibleSamples.length - 1,
      };
    }, [hoveredIndex, hoveredSample, crosshairX, crosshairY, visibleSamples.length, containerWidth]);

    // ── Current value dot position ─────────────────────────────────────────
    const currentDotX = useMemo(() => {
      if (visibleSamples.length === 0) return null;
      return xScale(visibleSamples[visibleSamples.length - 1].time);
    }, [visibleSamples, xScale]);

    const currentDotY = useMemo(() => yScale(currentValue), [yScale, currentValue]);

    // ── SVG dimensions ─────────────────────────────────────────────────────
    const svgWidth = containerWidth;
    const svgHeight = bodyHeight;
    const innerWidth = chartWidth;
    const innerHeight = bodyHeight - PAD_TOP - PAD_BOTTOM;

    // ── Y grid lines ───────────────────────────────────────────────────────
    const yGridLines = useMemo(() => {
      // Show ~3 guide lines: pick a subset if there are too many
      const result: Array<{ y: number; label: number }> = [];
      const step = yTicks.length > 8 ? Math.ceil(yTicks.length / 4) : 1;
      for (let i = 0; i < yTicks.length; i += step) {
        const tick = yTicks[i];
        const y = yScale(tick);
        // Only draw if within the SVG viewport
        if (y >= PAD_TOP && y <= svgHeight - PAD_BOTTOM) {
          result.push({ y, label: tick });
        }
      }
      return result;
    }, [yTicks, yScale, svgHeight]);

    // ── Keyboard cursor crosshair ──────────────────────────────────────────
    const keyboardCrosshairX = useMemo(() => {
      if (cursorIndex === null || visibleSamples.length === 0) return null;
      const idx = clampIndex(cursorIndex, visibleSamples.length);
      return xScale(visibleSamples[idx].time);
    }, [cursorIndex, visibleSamples, xScale]);

    const keyboardCrosshairY = useMemo(() => {
      if (cursorIndex === null || visibleSamples.length === 0) return null;
      const idx = clampIndex(cursorIndex, visibleSamples.length);
      return yScale(visibleSamples[idx].count);
    }, [cursorIndex, visibleSamples, yScale]);

    const activeCrosshairX = crosshairX ?? keyboardCrosshairX;
    const activeCrosshairY = crosshairY ?? keyboardCrosshairY;
    const isCrosshairActive = activeCrosshairX !== null && activeCrosshairY !== null;

    // ── SVG aria-label ─────────────────────────────────────────────────────
    const svgAriaLabel = useMemo(() => {
      return `People count chart. Current: ${currentValue}. Window: ${chartWindow}s.`;
    }, [currentValue, chartWindow]);

    // ── Peak badge for header ──────────────────────────────────────────────
    const showPeakBadge = peakCount > 0;

    // ── Empty state ────────────────────────────────────────────────────────
    if (visibleSamples.length < 2) {
      return (
        <div
          ref={containerRef}
          className={`w-full min-w-0 overflow-hidden ${className ?? ''}`.trim()}
          style={{ position: 'relative' }}
        >
          {/* Header */}
          <div
            className="flex items-center justify-between px-2"
            style={{ height: 'var(--instrument-header-h)' }}
          >
            <div className="flex items-center gap-1">
              {WINDOW_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setChartWindow(opt.value)}
                  className="px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors"
                  style={{
                    color:
                      chartWindow === opt.value
                        ? 'var(--color-observation)'
                        : 'var(--color-text-muted)',
                    backgroundColor:
                      chartWindow === opt.value
                        ? 'color-mix(in srgb, var(--color-observation) 12%, transparent)'
                        : 'transparent',
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Empty chart area */}
          <div
            className="flex items-center justify-center"
            style={{
              height: bodyHeight,
              color: 'var(--color-text-muted)',
            }}
          >
            <span className="text-[11px] font-mono">building...</span>
          </div>

          {/* Footer */}
          <div
            className="flex items-center justify-between px-2"
            style={{
              height: 'var(--instrument-footer-h)',
              color: 'var(--color-text-muted)',
            }}
          >
            <span className="text-[10px] font-mono">&mdash;</span>
            <span className="text-[10px] font-mono">&mdash;</span>
          </div>
        </div>
      );
    }

    // ── Render ─────────────────────────────────────────────────────────────
    return (
      <div
        ref={containerRef}
        className={`w-full min-w-0 overflow-hidden ${className ?? ''}`.trim()}
        style={{ position: 'relative' }}
      >
        {/* ── Header (28px) ─────────────────────────────────────────────── */}
        <div
          className="flex items-center justify-between px-2 gap-1"
          style={{ height: 'var(--instrument-header-h)' }}
        >
          <div className="flex items-center gap-0.5 shrink-0">
            {WINDOW_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                onClick={() => setChartWindow(opt.value)}
                className="px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors"
                style={{
                  color:
                    chartWindow === opt.value
                      ? 'var(--color-observation)'
                      : 'var(--color-text-muted)',
                  backgroundColor:
                    chartWindow === opt.value
                      ? 'color-mix(in srgb, var(--color-observation) 12%, transparent)'
                      : 'transparent',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 min-w-0 shrink overflow-hidden whitespace-nowrap">
            {/* HELD tag */}
            {isFrozen && (
              <span
                className="px-1.5 py-0.5 rounded text-[10px] font-mono font-medium shrink-0"
                style={{
                  color: 'var(--color-observation)',
                  backgroundColor: 'color-mix(in srgb, var(--color-observation) 15%, transparent)',
                  border: '1px solid color-mix(in srgb, var(--color-observation) 30%, transparent)',
                }}
              >
                HELD
              </span>
            )}

            {/* Peak badge */}
            {showPeakBadge && (
              <span
                className="text-[10px] font-mono tabular-nums hidden sm:inline shrink-0"
                style={{ color: 'var(--color-text-muted)' }}
              >
                peak {peakCount}
              </span>
            )}

            {/* Current value */}
            <span
              className="text-[11px] font-mono tabular-nums font-medium shrink-0"
              style={{ color: 'var(--color-observation)' }}
            >
              {currentValue}
            </span>
          </div>
        </div>

        {/* ── Chart SVG ─────────────────────────────────────────────────── */}
        {svgWidth > 0 && (
          <svg
            ref={svgRef}
            width={svgWidth}
            height={svgHeight}
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            tabIndex={0}
            role="img"
            aria-label={svgAriaLabel}
            onPointerMove={handlePointerMove}
            onPointerLeave={handlePointerLeave}
            onKeyDown={handleKeyDown}
            className="block"
          >
            {/* ── Grid lines ──────────────────────────────────────────── */}
            {yGridLines.map((gl) => (
              <line
                key={gl.label}
                x1={PAD_LEFT}
                y1={gl.y}
                x2={svgWidth - PAD_RIGHT}
                y2={gl.y}
                stroke="var(--color-chart-grid)"
                strokeWidth={1}
              />
            ))}

            {/* ── Y-axis ticks ────────────────────────────────────────── */}
            {yGridLines.map((gl) => (
              <text
                key={`tick-${gl.label}`}
                x={PAD_LEFT - 6}
                y={gl.y}
                textAnchor="end"
                dominantBaseline="middle"
                fill="var(--color-text-muted)"
                fontSize={9}
                fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
              >
                {gl.label}
              </text>
            ))}

            {/* ── Peak reference line ─────────────────────────────────── */}
            {showPeakLine && peakY !== null && (
              <>
                <line
                  x1={PAD_LEFT}
                  y1={peakY}
                  x2={svgWidth - PAD_RIGHT}
                  y2={peakY}
                  stroke="var(--color-observation)"
                  strokeWidth={1.2}
                  strokeDasharray="6 3"
                />
                <text
                  x={svgWidth - PAD_RIGHT - 2}
                  y={peakY - 4}
                  textAnchor="end"
                  fill="var(--color-observation)"
                  fontSize={8}
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                >
                  PEAK {peakCount}
                </text>
              </>
            )}

            {/* ── Capacity reference line ─────────────────────────────── */}
            {showCapacityLine && capacityY !== null && capacity && (
              <>
                <line
                  x1={PAD_LEFT}
                  y1={capacityY}
                  x2={svgWidth - PAD_RIGHT}
                  y2={capacityY}
                  stroke="var(--color-critical)"
                  strokeWidth={1.2}
                  strokeDasharray="6 3"
                />
                <text
                  x={svgWidth - PAD_RIGHT - 2}
                  y={capacityY - 4}
                  textAnchor="end"
                  fill="var(--color-critical)"
                  fontSize={8}
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                >
                  {capacityLabel} {capacity}
                </text>
              </>
            )}

            {/* ── Alert pins ──────────────────────────────────────────── */}
            {activeAlerts.map((alert) => {
              // Backend sends epoch seconds; chart samples use Date.now() (ms)
              const alertTime = alert.fired_at * 1000;
              // Only show if within visible window
              const tMin = visibleSamples[0]?.time ?? 0;
              const tMax = visibleSamples[visibleSamples.length - 1]?.time ?? 0;
              if (alertTime < tMin || alertTime > tMax) return null;

              const ax = xScale(alertTime);
              return (
                <g key={alert.id}>
                  <line
                    x1={ax}
                    y1={PAD_TOP}
                    x2={ax}
                    y2={svgHeight - PAD_BOTTOM}
                    stroke="var(--color-critical)"
                    strokeWidth={1}
                    strokeDasharray="2 2"
                  />
                  <circle
                    cx={ax}
                    cy={PAD_TOP + 2}
                    r={2}
                    fill="var(--color-critical)"
                  />
                </g>
              );
            })}

            {/* ── Area fill ────────────────────────────────────────────── */}
            <path
              d={areaPath}
              fill="var(--color-observation)"
              fillOpacity={0.08}
              stroke="none"
            />

            {/* ── Line path ───────────────────────────────────────────── */}
            <path
              d={linePath}
              fill="none"
              stroke="var(--color-observation)"
              strokeWidth={1.75}
              strokeLinejoin="round"
              strokeLinecap="round"
              strokeDasharray={isFrozen ? '4 3' : undefined}
            />

            {/* ── Current value dot ───────────────────────────────────── */}
            {currentDotX !== null && (
              <circle
                cx={currentDotX}
                cy={currentDotY}
                r={2.5}
                fill="var(--color-observation)"
                stroke="var(--color-surface)"
                strokeWidth={1}
              />
            )}

            {/* ── Crosshair line ──────────────────────────────────────── */}
            {isCrosshairActive && activeCrosshairX !== null && (
              <line
                x1={activeCrosshairX}
                y1={PAD_TOP}
                x2={activeCrosshairX}
                y2={svgHeight - PAD_BOTTOM}
                stroke="var(--color-text-muted)"
                strokeWidth={1}
                strokeOpacity={0.5}
                pointerEvents="none"
              />
            )}

            {/* ── Crosshair dot ──────────────────────────────────────── */}
            {isCrosshairActive && activeCrosshairX !== null && activeCrosshairY !== null && (
              <circle
                cx={activeCrosshairX}
                cy={activeCrosshairY}
                r={3}
                fill="var(--color-surface)"
                stroke="var(--color-observation)"
                strokeWidth={1.5}
                pointerEvents="none"
              />
            )}

            {/* ── Hit testing overlay (transparent, captures pointer) ─── */}
            <rect
              x={PAD_LEFT}
              y={PAD_TOP}
              width={innerWidth}
              height={innerHeight}
              fill="transparent"
              pointerEvents="all"
            />
          </svg>
        )}

          {/* ── Tooltip (positioned absolutely over the SVG) ──────────────── */}
          {tooltipData && (
            <div
              className="pointer-events-none absolute z-50"
              style={{
                left: tooltipData.x,
                top: tooltipData.y + 28 - 12, // offset by header height, then up 12px
                transform: 'translate(-50%, -100%)',
              backgroundColor: 'var(--color-tooltip-bg)',
              border: '1px solid var(--color-tooltip-border)',
              color: 'var(--color-tooltip-text)',
              borderRadius: 4,
              padding: '6px 10px',
              fontSize: 11,
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
              whiteSpace: 'nowrap',
              lineHeight: 1.4,
            }}
          >
            <div className="font-medium">{tooltipData.count}</div>
            <div style={{ color: 'var(--color-text-secondary)', fontSize: 10 }}>
              {tooltipData.time}
              {!tooltipData.isNow && (
                <>
                  <span style={{ opacity: 0.4 }}> · </span>
                  <span style={{ opacity: 0.7 }}>{tooltipData.relative}</span>
                </>
              )}
              {tooltipData.isNow && (
                <>
                  <span style={{ opacity: 0.4 }}> · </span>
                  <span style={{ opacity: 0.7 }}>now</span>
                </>
              )}
            </div>
            {isFrozen && (
              <div
                style={{
                  color: 'var(--color-frozen)',
                  fontSize: 9,
                  marginTop: 2,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                }}
              >
                held
              </div>
            )}
          </div>
        )}

        {/* ── Footer (24px) ─────────────────────────────────────────────── */}
        <div
          className="flex items-center justify-between px-2"
          style={{
            height: 'var(--instrument-footer-h)',
            color: 'var(--color-text-muted)',
          }}
        >
          <span className="text-[10px] font-mono">{startTimeLabel}</span>
          <span className="text-[10px] font-mono">{endTimeLabel}</span>
        </div>
      </div>
    );
  },
);
