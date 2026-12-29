/**
 * TelemetryRail.tsx
 *
 * Narrow telemetry rail for the Live screen.
 * Section order (per spec):
 *   1. Now — current count + LiveObservationChart
 *   2. Peak / Δ / Trend
 *   3. Flow (Crossing) — conditional
 *   4. Crowd Density — level badge + trend
 *   5. Queue Zone — conditional
 *   6. Capacity
 *
 * Diagnostic items intentionally excluded:
 *   track_instances, faces_count, detections_count,
 *   raw_level, schema_version, "Virtual Gates" label.
 */

import React from 'react';
import { LiveStatePacket, CrowdLevel, CrowdTrend } from '../types/contracts';
import { TrendingUp, TrendingDown, Minus, ArrowDownRight, ArrowUpRight, Scale } from 'lucide-react';
import { LiveObservationChart } from './LiveObservationChart';
import { CapacitySection } from './CapacitySection';

interface TelemetryRailProps {
  state: LiveStatePacket | null;
}

// ─── Crowd badge ────────────────────────────────────────────────────────────
function getCrowdBadge(level: CrowdLevel = 'LOW') {
  switch (level) {
    case 'CRITICAL':
      return {
        label: 'CRITICAL',
        style: {
          color: 'var(--color-critical)',
          borderColor: 'color-mix(in srgb, var(--color-critical) 40%, transparent)',
          backgroundColor: 'color-mix(in srgb, var(--color-critical) 10%, transparent)',
        } as React.CSSProperties,
      };
    case 'HIGH':
      return {
        label: 'HIGH',
        style: {
          color: 'var(--color-observation)',
          borderColor: 'color-mix(in srgb, var(--color-observation) 40%, transparent)',
          backgroundColor: 'color-mix(in srgb, var(--color-observation) 10%, transparent)',
        } as React.CSSProperties,
      };
    case 'MODERATE':
      return {
        label: 'MODERATE',
        style: {
          color: 'var(--color-text-primary)',
          borderColor: 'var(--color-border)',
          backgroundColor: 'var(--color-surface-raised)',
        } as React.CSSProperties,
      };
    case 'LOW':
    default:
      return {
        label: 'LOW',
        style: {
          color: 'var(--color-sage)',
          borderColor: 'color-mix(in srgb, var(--color-sage) 40%, transparent)',
          backgroundColor: 'color-mix(in srgb, var(--color-sage) 10%, transparent)',
        } as React.CSSProperties,
      };
  }
}

// ─── Trend icon ─────────────────────────────────────────────────────────────
function getTrendIcon(trend: CrowdTrend = 'STABLE') {
  switch (trend) {
    case 'INCREASING':
      return <TrendingUp className="w-3.5 h-3.5" style={{ color: 'var(--color-observation)' }} />;
    case 'DECREASING':
      return <TrendingDown className="w-3.5 h-3.5" style={{ color: 'var(--color-sage)' }} />;
    case 'STABLE':
    default:
      return <Minus className="w-3.5 h-3.5" style={{ color: 'var(--color-text-muted)' }} />;
  }
}

// ─── Relative timestamp helper ──────────────────────────────────────────────
// Backend sends epoch timestamps in seconds (time.time()).
// Convert to milliseconds before diffing against Date.now().
function formatRelativeTime(timestampSec: number): string {
  const diffMs = Date.now() - timestampSec * 1000;
  if (diffMs < 0) return 'just now';
  if (diffMs < 60_000) return 'just now';
  const secs = Math.floor(diffMs / 1000);
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

// ═══════════════════════════════════════════════════════════════════════════════
// Component
// ═══════════════════════════════════════════════════════════════════════════════
export const TelemetryRail: React.FC<TelemetryRailProps> = ({ state }) => {
  // ── Null / loading state ────────────────────────────────────────────────────
  if (!state) {
    return (
      <aside
        className="w-full lg:w-80 flex flex-col p-3 sm:p-4 border-t lg:border-t-0 lg:border-l select-none text-[10px] sm:text-xs"
        style={{
          backgroundColor: 'var(--color-surface)',
          borderColor: 'var(--color-border)',
          color: 'var(--color-text-muted)',
        }}
      >
        <div className="flex items-center space-x-2 animate-pulse">
          <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: 'var(--color-text-muted)' }} />
          <span>Awaiting semantic telemetry…</span>
        </div>
      </aside>
    );
  }

  const { counts, occupancy, crowd, is_frozen, status_reason, queue_people } = state;
  const crowdBadge = getCrowdBadge(crowd?.level);

  // Line crossing is configured if entries or exits or net_count have non-zero activity
  const isLineCrossingConfigured =
    counts && (counts.entries > 0 || counts.exits > 0 || counts.net_count !== 0);

  // Peak data
  const peakCount = crowd?.peak_count ?? 0;
  const peakTimestamp = crowd?.peak_timestamp ?? null;

  return (
    <aside
      className="block w-full lg:w-80 lg:shrink-0 lg:flex lg:flex-col border-t lg:border-t-0 lg:border-l select-none divide-y lg:overflow-y-auto relative isolate"
      style={{
        backgroundColor: 'var(--color-surface)',
        borderColor: 'var(--color-border)',
        // @ts-expect-error -- CSS custom property for divide
        '--tw-divide-color': 'var(--color-border)',
      }}
    >
      {/* ── 1. NOW — Dominant current count + chart ──────────────────────── */}
      <div className="p-3 sm:p-4 lg:p-5 space-y-1.5 sm:space-y-2">
        <div className="flex items-center justify-between text-xs" style={{ color: 'var(--color-text-secondary)' }}>
          <span
            className="font-mono text-[11px] font-semibold tracking-wider uppercase"
            style={{ color: 'var(--color-text-secondary)' }}
          >
            Now
          </span>
          {is_frozen && (
            <span
              className="px-1.5 py-0.5 rounded text-[10px] font-mono uppercase"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--color-observation) 15%, transparent)',
                color: 'var(--color-observation)',
                border: '1px solid color-mix(in srgb, var(--color-observation) 30%, transparent)',
              }}
            >
              Held / Stale
            </span>
          )}
        </div>

        <div className="flex items-baseline space-x-2 sm:space-x-3 pt-1 sm:pt-1.5">
          <span
            className="text-3xl sm:text-4xl lg:text-5xl font-mono font-bold tracking-tight tabular-nums"
            style={{ color: is_frozen ? 'var(--color-observation)' : 'var(--color-text-primary)' }}
          >
            {counts?.current ?? 0}
          </span>
          <span className="text-[10px] sm:text-xs font-mono" style={{ color: 'var(--color-text-muted)' }}>
            {counts?.current === 1 ? 'person' : 'people'}
          </span>
        </div>

        {is_frozen && status_reason && (
          <div
            className="mt-1.5 sm:mt-2.5 p-1.5 sm:p-2 rounded text-[10px] sm:text-[11px] font-mono leading-tight"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--color-observation) 10%, transparent)',
              border: '1px solid color-mix(in srgb, var(--color-observation) 25%, transparent)',
              color: 'var(--color-observation)',
            }}
          >
            {status_reason}
          </div>
        )}

        {/* LiveObservationChart (replaces old 32px LiveTrace) */}
        <div className="pt-1 sm:pt-2">
          <LiveObservationChart />
        </div>
      </div>

      {/* ── 2. PEAK / Δ / TREND ──────────────────────────────────────────── */}
      {peakCount > 0 && (
        <div className="p-3 sm:p-4 lg:p-5 space-y-2 sm:space-y-2.5">
          <div
            className="text-[10px] sm:text-[11px] font-mono font-semibold tracking-wider uppercase"
            style={{ color: 'var(--color-text-secondary)' }}
          >
            Peak
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-baseline space-x-1.5">
              <span
                className="font-mono text-lg sm:text-xl font-bold tabular-nums"
                style={{ color: 'var(--color-text-primary)' }}
              >
                {peakCount}
              </span>
              <span className="text-[10px] sm:text-xs font-mono" style={{ color: 'var(--color-text-muted)' }}>
                {peakCount === 1 ? 'person' : 'people'}
              </span>
            </div>
            {peakTimestamp !== null && (
              <span
                className="text-[10px] sm:text-[11px] font-mono tabular-nums"
                style={{ color: 'var(--color-text-muted)' }}
              >
                {formatRelativeTime(peakTimestamp)}
              </span>
            )}
          </div>
          {/* Trend indicator */}
          <div
            className="flex items-center space-x-1 sm:space-x-1.5 text-[10px] sm:text-xs font-mono px-2 sm:px-2.5 py-0.5 sm:py-1 rounded"
            style={{
              backgroundColor: 'var(--color-bg)',
              border: '1px solid var(--color-border)',
              color: 'var(--color-text-secondary)',
            }}
            title={`Trend: ${crowd?.trend ?? 'STABLE'}`}
          >
            {getTrendIcon(crowd?.trend)}
            <span className="capitalize" style={{ color: 'var(--color-text-primary)' }}>
              {crowd?.trend?.toLowerCase() ?? 'stable'}
            </span>
          </div>
        </div>
      )}

      {/* ── 3. FLOW (Crossing) — conditional ─────────────────────────────── */}
      {isLineCrossingConfigured && (
        <div className="p-3 sm:p-4 lg:p-5 space-y-2 sm:space-y-2.5">
          <div
            className="text-[10px] sm:text-[11px] font-mono font-semibold tracking-wider uppercase"
            style={{ color: 'var(--color-text-secondary)' }}
          >
            Flow (Crossing)
          </div>
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2 text-center">
            {/* In */}
            <div
              className="p-2 sm:p-2.5 rounded"
              style={{ backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
            >
              <div
                className="flex items-center justify-center space-x-0.5 sm:space-x-1 text-[9px] sm:text-[10px] font-mono uppercase mb-0.5 sm:mb-1"
                style={{ color: 'var(--color-text-muted)' }}
              >
                <ArrowDownRight className="w-3 h-3" style={{ color: 'var(--color-sage)' }} />
                <span>In</span>
              </div>
              <div
                className="font-mono text-sm sm:text-base font-semibold tabular-nums"
                style={{ color: 'var(--color-text-primary)' }}
              >
                {counts.entries}
              </div>
            </div>

            {/* Out */}
            <div
              className="p-2 sm:p-2.5 rounded"
              style={{ backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
            >
              <div
                className="flex items-center justify-center space-x-0.5 sm:space-x-1 text-[9px] sm:text-[10px] font-mono uppercase mb-0.5 sm:mb-1"
                style={{ color: 'var(--color-text-muted)' }}
              >
                <ArrowUpRight className="w-3 h-3" style={{ color: 'var(--color-text-secondary)' }} />
                <span>Out</span>
              </div>
              <div
                className="font-mono text-sm sm:text-base font-semibold tabular-nums"
                style={{ color: 'var(--color-text-primary)' }}
              >
                {counts.exits}
              </div>
            </div>

            {/* Net */}
            <div
              className="p-2 sm:p-2.5 rounded"
              style={{ backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
            >
              <div
                className="flex items-center justify-center space-x-0.5 sm:space-x-1 text-[9px] sm:text-[10px] font-mono uppercase mb-0.5 sm:mb-1"
                style={{ color: 'var(--color-text-muted)' }}
              >
                <Scale className="w-3 h-3" style={{ color: 'var(--color-observation)' }} />
                <span>Net</span>
              </div>
              <div
                className="font-mono text-sm sm:text-base font-semibold tabular-nums"
                style={{ color: 'var(--color-text-primary)' }}
              >
                {counts.net_count}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── 4. CROWD DENSITY — level badge + trend ───────────────────────── */}
      <div className="p-3 sm:p-4 lg:p-5 space-y-2 sm:space-y-2.5">
        <div
          className="text-[10px] sm:text-[11px] font-mono font-semibold tracking-wider uppercase"
          style={{ color: 'var(--color-text-secondary)' }}
        >
          Crowd Density
        </div>
        <div className="flex items-center justify-between">
          <div
            className="px-2 sm:px-2.5 py-0.5 sm:py-1 rounded border text-[10px] sm:text-xs font-mono font-semibold tracking-wide"
            style={crowdBadge.style}
          >
            {crowdBadge.label}
          </div>
          <div
            className="flex items-center space-x-1 sm:space-x-1.5 text-[10px] sm:text-xs font-mono px-2 sm:px-2.5 py-0.5 sm:py-1 rounded"
            style={{
              backgroundColor: 'var(--color-bg)',
              border: '1px solid var(--color-border)',
              color: 'var(--color-text-secondary)',
            }}
            title={`Trend: ${crowd?.trend ?? 'STABLE'}`}
          >
            {getTrendIcon(crowd?.trend)}
            <span className="capitalize" style={{ color: 'var(--color-text-primary)' }}>
              {crowd?.trend?.toLowerCase() ?? 'stable'}
            </span>
          </div>
        </div>
      </div>

      {/* ── 5. QUEUE ZONE ──────────────────────────────────────────────── */}
      <div className="p-3 sm:p-4 lg:p-5 flex flex-wrap items-center justify-between gap-2">
        <span
          className="text-[10px] sm:text-[11px] font-mono font-semibold tracking-wider uppercase"
          style={{ color: 'var(--color-text-secondary)' }}
        >
          Queue Zone
        </span>
        {queue_people > 0 ? (
          <span
            className="font-mono text-xs sm:text-sm font-semibold px-2 sm:px-2.5 py-0.5 sm:py-1 rounded"
            style={{
              color: 'var(--color-text-primary)',
              backgroundColor: 'var(--color-bg)',
              border: '1px solid var(--color-border)',
            }}
          >
            {queue_people} waiting
          </span>
        ) : (
          <span
            className="font-mono text-[10px] sm:text-xs"
            style={{ color: 'var(--color-text-muted)' }}
          >
            No people detected in queue area
          </span>
        )}
      </div>

      {/* ── 6. CAPACITY — operator limit + live occupancy ────────────────── */}
      <CapacitySection
        current={counts?.current ?? 0}
        backendCapacity={
          occupancy?.capacity !== null && occupancy?.capacity !== undefined
            ? occupancy.capacity
            : null
        }
      />
    </aside>
  );
};
