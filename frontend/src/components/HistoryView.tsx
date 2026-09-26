/**
 * HistoryView.tsx
 *
 * Route: /history
 * Historical analytics and session review.
 * Design language: QUIET BROADCAST.
 *
 * Analytical Hierarchy:
 * 1. SESSION CONTEXT & CONTROLS
 * 2. SESSION SUMMARY METRICS (Peak, Mean, Flow, Alerts, Latency)
 * 3. PRIMARY OCCUPANCY TIMELINE (with Alert Markers)
 * 4. LINE-CROSSING FLOW DYNAMICS
 * 5. AUDITED ALERTS & EVENTS LOG
 *
 * Uses TanStack Query for slow REST endpoints (decoupled from Live stream).
 * Precision custom SVG charts with full accessible table fallback.
 */

import React, { useState, useMemo, useCallback } from 'react';
import {
  useSessionsQuery,
  useHistoryQuery,
  useEventsQuery,
  useAlertsHistoryQuery,
  HistoryRequestTimeoutError,
} from '../queries/historyQueries';
import { SvgLineChart, ChartMarker } from './SvgLineChart';
import { Calendar, Clock, AlertTriangle, Table, LineChart as ChartIcon, CheckCircle2, TrendingUp, Users } from 'lucide-react';

/* -------------------------------------------------------------------------- */
/*  Explicit page states: LOADING / ERROR / EMPTY                              */
/* -------------------------------------------------------------------------- */

const HistoryLoadingPanel: React.FC<{ label: string }> = ({ label }) => (
  <div
    role="status"
    aria-live="polite"
    className="p-16 text-center text-xs font-mono flex flex-col items-center justify-center space-y-2"
    style={{ color: 'var(--color-text-muted)' }}
  >
    <span
      className="w-2 h-2 rounded-full animate-ping"
      style={{ backgroundColor: 'var(--color-observation)' }}
      aria-hidden="true"
    />
    <span>{label}</span>
  </div>
);

const HistoryErrorPanel: React.FC<{ error: unknown; onRetry: () => void }> = ({
  error,
  onRetry,
}) => {
  const isTimeout = error instanceof HistoryRequestTimeoutError;
  const detail =
    error instanceof Error
      ? error.message
      : 'An unexpected error occurred while loading History data.';
  return (
    <div
      role="alert"
      className="p-8 rounded border text-center text-xs font-mono space-y-3"
      style={{
        borderColor: 'color-mix(in srgb, var(--color-critical) 40%, transparent)',
        backgroundColor: 'var(--color-surface)',
      }}
    >
      <div
        className="flex items-center justify-center space-x-2 font-semibold uppercase tracking-wider"
        style={{ color: 'var(--color-critical)' }}
      >
        <AlertTriangle className="w-4 h-4" aria-hidden="true" />
        <span>History could not be loaded</span>
      </div>
      <p style={{ color: 'var(--color-text-secondary)' }}>
        {isTimeout ? `The request timed out. ${detail}` : detail}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="px-3 py-1.5 rounded border text-xs font-mono transition-colors"
        style={{
          borderColor: 'var(--color-border)',
          backgroundColor: 'var(--color-bg)',
          color: 'var(--color-text-primary)',
        }}
      >
        Retry
      </button>
    </div>
  );
};

const HistoryEmptyPanel: React.FC<{ message: string }> = ({ message }) => (
  <div
    role="status"
    className="p-16 rounded border text-center text-xs font-mono"
    style={{
      borderColor: 'var(--color-border)',
      backgroundColor: 'var(--color-surface)',
      color: 'var(--color-text-muted)',
    }}
  >
    {message}
  </div>
);

export const HistoryView: React.FC = () => {
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [showTableView, setShowTableView] = useState<boolean>(false);
  const [toggleHover, setToggleHover] = useState(false);
  const [selectFocused, setSelectFocused] = useState(false);
  const [hoveredRowIdx, setHoveredRowIdx] = useState<number | null>(null);

  const {
    data: sessions,
    isLoading: sessionsLoading,
    isError: sessionsFailed,
    error: sessionsError,
    refetch: refetchSessions,
  } = useSessionsQuery();

  // Keep the selection valid: auto-select when unset, preserve while present,
  // re-select another valid session if the selected one disappears, and
  // clear it when there are no sessions (never enables dependent queries
  // against a permanently invalid session ID).
  React.useEffect(() => {
    if (!sessions) return;
    if (sessions.length === 0) {
      if (selectedSessionId !== null) {
        setSelectedSessionId(null);
      }
      return;
    }
    const selectedStillExists =
      selectedSessionId !== null &&
      sessions.some((s) => s.id === selectedSessionId);
    if (!selectedStillExists) {
      setSelectedSessionId(sessions[0].id);
    }
  }, [sessions, selectedSessionId]);

  const selectedSession = useMemo(() => {
    return sessions?.find((s) => s.id === selectedSessionId) ?? null;
  }, [sessions, selectedSessionId]);

  const {
    data: history,
    isError: historyFailed,
    error: historyError,
    refetch: refetchHistory,
  } = useHistoryQuery(selectedSessionId);
  const {
    data: events,
    isError: eventsFailed,
    refetch: refetchEvents,
  } = useEventsQuery(selectedSessionId);
  const {
    data: alerts,
    isError: alertsFailed,
    refetch: refetchAlerts,
  } = useAlertsHistoryQuery(selectedSessionId);

  // Manual recovery: refetch exactly the queries that failed.
  const handleRetry = useCallback(() => {
    if (sessionsFailed && sessions === undefined) void refetchSessions();
    if (historyFailed && history === undefined) void refetchHistory();
    if (eventsFailed) void refetchEvents();
    if (alertsFailed) void refetchAlerts();
  }, [
    sessionsFailed,
    sessions,
    refetchSessions,
    historyFailed,
    history,
    refetchHistory,
    eventsFailed,
    refetchEvents,
    alertsFailed,
    refetchAlerts,
  ]);

  // Computed summary metrics
  const summaryMetrics = useMemo(() => {
    if (!history || history.length === 0) {
      return {
        peakCount: 0,
        avgCount: 0,
        totalEntries: 0,
        totalExits: 0,
        netFlow: 0,
        avgLatencyMs: 0,
      };
    }

    let peak = 0;
    let sum = 0;
    let latencySum = 0;
    let latencyCount = 0;

    for (const h of history) {
      if (h.current_count > peak) peak = h.current_count;
      sum += h.current_count;
      if (h.processing_latency_ms !== null && h.processing_latency_ms !== undefined) {
        latencySum += h.processing_latency_ms;
        latencyCount++;
      }
    }

    const lastRecord = history[history.length - 1];

    return {
      peakCount: peak,
      avgCount: sum / history.length,
      totalEntries: lastRecord?.entries ?? 0,
      totalExits: lastRecord?.exits ?? 0,
      netFlow: lastRecord?.net_count ?? 0,
      avgLatencyMs: latencyCount > 0 ? latencySum / latencyCount : 0,
    };
  }, [history]);

  // Alert markers mapped for SvgLineChart
  const alertMarkers: ChartMarker[] = useMemo(() => {
    if (!alerts) return [];
    return alerts.map((al) => ({
      timestamp: al.fired_at,
      label: `${al.severity}: ${al.reason ?? al.type}`,
      severity: al.severity,
    }));
  }, [alerts]);

  // Prepare chart series — NOTE: these color values are DATA props for SvgLineChart,
  // not Tailwind classes. They must remain as hex strings.
  // Backend returns ORDER BY recorded_at DESC (newest first).
  // Chart expects oldest-first (left→right), so reverse.
  const occupancySeries = useMemo(() => {
    if (!history) return [];
    const reversed = [...history].reverse();
    return [
      {
        name: 'People Count',
        color: '#D9A441',
        data: reversed.map((h) => ({
          timestamp: h.recorded_at,
          value: h.current_count,
        })),
      },
    ];
  }, [history]);

  const flowSeries = useMemo(() => {
    if (!history) return [];
    const reversed = [...history].reverse();
    return [
      {
        name: 'Entries',
        color: '#8BA888',
        data: reversed.map((h) => ({
          timestamp: h.recorded_at,
          value: h.entries,
        })),
      },
      {
        name: 'Exits',
        color: '#A7A29A',
        data: reversed.map((h) => ({
          timestamp: h.recorded_at,
          value: h.exits,
        })),
      },
    ];
  }, [history]);

  /**
   * Explicit content states — the shell above always renders; this only
   * selects LOADING / ERROR / EMPTY / SUCCESS for the data region so a
   * failed or missing session can never produce a silent blank page.
   */
  const renderContent = (): React.ReactNode => {
    // Sessions not loaded yet (in-flight or pre-fetch frame)
    if (sessions === undefined && !sessionsFailed) {
      return <HistoryLoadingPanel label="Loading session list…" />;
    }
    // Sessions request failed with no data to show
    if (sessionsFailed && sessions === undefined) {
      return <HistoryErrorPanel error={sessionsError} onRetry={handleRetry} />;
    }
    // No recorded sessions at all
    if (sessions !== undefined && sessions.length === 0) {
      return (
        <HistoryEmptyPanel message="No recorded sessions yet. Start a Live session to begin recording history." />
      );
    }
    // Valid session list, but selection not established yet
    if (!selectedSessionId) {
      return <HistoryLoadingPanel label="Preparing session view…" />;
    }
    // Dependent queries: no data and no failure yet (fetching / paused)
    if (history === undefined && !historyFailed) {
      return (
        <HistoryLoadingPanel label="Loading historical telemetry for session…" />
      );
    }
    // History request failed with no data to show
    if (historyFailed && history === undefined) {
      return <HistoryErrorPanel error={historyError} onRetry={handleRetry} />;
    }
    // Successful response with zero rows (chart mode gets an explicit state)
    if (!showTableView && history !== undefined && history.length === 0) {
      return (
        <HistoryEmptyPanel message="No measurement history recorded for this session." />
      );
    }

    if (showTableView) {
      /* Accessible Table Fallback */
      return (
        <div className="rounded border overflow-x-auto" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
          <table className="w-full text-left text-xs font-mono">
            <thead className="border-b" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)', color: 'var(--color-text-secondary)' }}>
              <tr>
                <th className="px-4 py-2.5">Timestamp</th>
                <th className="px-4 py-2.5">People Count</th>
                <th className="px-4 py-2.5">Crowd Level</th>
                <th className="px-4 py-2.5">Entries</th>
                <th className="px-4 py-2.5">Exits</th>
                <th className="px-4 py-2.5">Net Flow</th>
                <th className="px-4 py-2.5">Latency</th>
              </tr>
            </thead>
            <tbody style={{ color: 'var(--color-text-primary)' }}>
              {history && history.length > 0 ? (
                history.map((row, idx) => (
                  <tr
                    key={row.id}
                    onMouseEnter={() => setHoveredRowIdx(idx)}
                    onMouseLeave={() => setHoveredRowIdx(null)}
                    style={{
                      borderTop: idx > 0 ? '1px solid var(--color-border)' : undefined,
                      backgroundColor: hoveredRowIdx === idx ? 'color-mix(in srgb, var(--color-bg) 50%, transparent)' : undefined,
                    }}
                  >
                    <td className="px-4 py-2">{row.recorded_at.slice(11, 19)}</td>
                    <td className="px-4 py-2 font-semibold tabular-nums">{row.current_count}</td>
                    <td className="px-4 py-2" style={{ color: 'var(--color-text-secondary)' }}>{row.crowd_level ?? '—'}</td>
                    <td className="px-4 py-2 tabular-nums" style={{ color: 'var(--color-sage)' }}>{row.entries}</td>
                    <td className="px-4 py-2 tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>{row.exits}</td>
                    <td className="px-4 py-2 tabular-nums" style={{ color: 'var(--color-observation)' }}>{row.net_count}</td>
                    <td className="px-4 py-2 tabular-nums" style={{ color: 'var(--color-text-muted)' }}>
                      {row.processing_latency_ms ? `${row.processing_latency_ms.toFixed(1)} ms` : '—'}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center" style={{ color: 'var(--color-text-muted)' }}>
                    No measurement history found for this session.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      );
    }

    /* Primary Analytical Timelines — SUCCESS state */
    return (
      <div className="space-y-6">
        {/* Primary Occupancy Timeline */}
        <SvgLineChart
          title="Occupancy & People Count Timeline"
          series={occupancySeries}
          height={230}
          yUnit=""
          markers={alertMarkers}
        />

        {/* Flow Dynamics Timeline */}
        <SvgLineChart
          title="Session Cumulative Line-Crossing Flow"
          series={flowSeries}
          height={200}
          yUnit=""
        />

        {/* 5. AUDITED ALERTS & EVENTS LOG */}
        <div className="rounded border p-4 sm:p-5 space-y-3 select-none" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
          <div className="flex items-center space-x-2 text-xs font-semibold tracking-wider uppercase font-mono" style={{ color: 'var(--color-text-primary)' }}>
            <AlertTriangle className="w-4 h-4" style={{ color: 'var(--color-observation)' }} />
            <span>Historical Alert Audit Log</span>
          </div>

          {/* Audited alerts */}
          {alerts && alerts.length > 0 ? (
            <div className="text-xs font-mono">
              {alerts.map((al, idx) => (
                <div key={al.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5" style={idx > 0 ? { borderTop: '1px solid var(--color-border)' } : undefined}>
                  <div className="flex items-center space-x-2.5">
                    <span
                      className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase border"
                      style={
                        al.severity === 'CRITICAL'
                          ? {
                              backgroundColor: 'color-mix(in srgb, var(--color-critical) 20%, transparent)',
                              color: 'var(--color-critical)',
                              borderColor: 'color-mix(in srgb, var(--color-critical) 40%, transparent)',
                            }
                          : {
                              backgroundColor: 'color-mix(in srgb, var(--color-observation) 20%, transparent)',
                              color: 'var(--color-observation)',
                              borderColor: 'color-mix(in srgb, var(--color-observation) 40%, transparent)',
                            }
                      }
                    >
                      {al.severity}
                    </span>
                    <span style={{ color: 'var(--color-text-primary)' }}>{al.reason ?? al.type}</span>
                  </div>
                  <div className="flex items-center space-x-3 text-[11px]" style={{ color: 'var(--color-text-muted)' }}>
                    <span className="flex items-center space-x-1">
                      <Clock className="w-3 h-3" />
                      <span>Fired: {al.fired_at.slice(11, 19)}</span>
                    </span>
                    {al.cleared_at ? (
                      <span className="flex items-center space-x-1" style={{ color: 'var(--color-sage)' }}>
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Cleared: {al.cleared_at.slice(11, 19)}</span>
                      </span>
                    ) : (
                      <span style={{ color: 'var(--color-observation)' }}>Active at stop</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs font-mono py-1" style={{ color: 'var(--color-text-muted)' }}>
              No alerts fired during this session.
            </div>
          )}

          {/* System Events log if available */}
          {events && events.length > 0 && (
            <div className="pt-3 border-t space-y-2" style={{ borderColor: 'color-mix(in srgb, var(--color-border) 60%, transparent)' }}>
              <div className="text-[11px] font-semibold tracking-wider uppercase font-mono" style={{ color: 'var(--color-text-secondary)' }}>
                Session Events ({events.length})
              </div>
              <div className="text-xs font-mono max-h-40 overflow-y-auto">
                {events.map((ev, idx) => (
                  <div key={ev.id} className="py-1.5 flex items-center justify-between" style={{ borderTop: idx > 0 ? '1px solid color-mix(in srgb, var(--color-border) 40%, transparent)' : undefined, color: 'var(--color-text-secondary)' }}>
                    <span style={{ color: 'var(--color-text-primary)' }}>{ev.event_type}</span>
                    <span className="text-[11px]" style={{ color: 'var(--color-text-muted)' }}>{ev.occurred_at.slice(11, 19)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 p-4 sm:p-6 overflow-y-auto space-y-6" style={{ backgroundColor: 'var(--color-bg)' }}>
      {/* 1. SESSION CONTEXT & CONTROLS */}
      <div className="p-4 rounded-md border flex flex-col lg:flex-row lg:items-center justify-between gap-4 select-none" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
        <div className="flex items-center space-x-3.5">
          <Calendar className="w-5 h-5 shrink-0" style={{ color: 'var(--color-observation)' }} />
          <div>
            <div className="flex items-center space-x-2">
              <h1 className="text-xs font-semibold tracking-wider uppercase font-mono" style={{ color: 'var(--color-text-primary)' }}>
                Historical Observation Console
              </h1>
              {selectedSession && (
                <span
                  className="px-1.5 py-0.2 rounded text-[10px] font-mono uppercase font-semibold border"
                  style={
                    selectedSession.status === 'ACTIVE'
                      ? {
                          backgroundColor: 'color-mix(in srgb, var(--color-sage) 15%, transparent)',
                          color: 'var(--color-sage)',
                          borderColor: 'color-mix(in srgb, var(--color-sage) 30%, transparent)',
                        }
                      : {
                          backgroundColor: 'color-mix(in srgb, var(--color-text-secondary) 15%, transparent)',
                          color: 'var(--color-text-secondary)',
                          borderColor: 'var(--color-border)',
                        }
                  }
                >
                  {selectedSession.status}
                </span>
              )}
            </div>
            <div className="text-[11px] font-mono mt-0.5" style={{ color: 'var(--color-text-muted)' }}>
              Select an operational session to review recorded occupancy and audit events
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {sessionsLoading ? (
            <span className="text-xs font-mono" style={{ color: 'var(--color-text-muted)' }}>Loading sessions…</span>
          ) : (
            <select
              value={selectedSessionId ?? ''}
              onChange={(e) => setSelectedSessionId(e.target.value || null)}
              className="text-xs font-mono px-3 py-1.5 rounded focus:outline-hidden border"
              style={{
                backgroundColor: 'var(--color-bg)',
                borderColor: selectFocused ? 'var(--color-observation)' : 'var(--color-border)',
                color: 'var(--color-text-primary)',
              }}
              onFocus={() => setSelectFocused(true)}
              onBlur={() => setSelectFocused(false)}
              aria-label="Select session"
            >
              {sessions?.map((s) => {
                const startDate = new Date(s.started_at);
                const endDate = s.ended_at ? new Date(s.ended_at) : null;
                const duration = endDate
                  ? Math.round((endDate.getTime() - startDate.getTime()) / 60000)
                  : null;
                
                const timeStr = startDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                const dateStr = startDate.toLocaleDateString([], { month: 'short', day: 'numeric' });
                const durationStr = duration !== null ? `${duration}m` : 'Active';
                
                return (
                  <option key={s.id} value={s.id}>
                    {dateStr} {timeStr} · {durationStr} [{s.status}]
                  </option>
                );
              })}
            </select>
          )}

          {/* Table / Chart view mode toggle */}
          <button
            onClick={() => setShowTableView(!showTableView)}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded border text-xs font-mono transition-colors"
            style={{
              borderColor: 'var(--color-border)',
              backgroundColor: toggleHover ? 'var(--color-surface-raised)' : 'var(--color-bg)',
              color: toggleHover ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
            }}
            onMouseEnter={() => setToggleHover(true)}
            onMouseLeave={() => setToggleHover(false)}
            title="Toggle between precision SVG charts and accessible data table"
            aria-label="Toggle Table View"
          >
            {showTableView ? (
              <>
                <ChartIcon className="w-3.5 h-3.5" style={{ color: 'var(--color-observation)' }} />
                <span>Show Charts</span>
              </>
            ) : (
              <>
                <Table className="w-3.5 h-3.5" style={{ color: 'var(--color-observation)' }} />
                <span>Accessible Table</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 2. SESSION SUMMARY METRICS CONSOLE */}
      {selectedSessionId && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs font-mono select-none">
          <div className="p-3.5 rounded border space-y-1" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
            <span className="text-[10px] uppercase tracking-wider block" style={{ color: 'var(--color-text-muted)' }}>Session Duration</span>
            <span className="text-sm font-semibold flex items-center space-x-1" style={{ color: 'var(--color-text-primary)' }}>
              <Clock className="w-3.5 h-3.5" style={{ color: 'var(--color-text-muted)' }} />
              <span>
                {selectedSession?.ended_at
                  ? `${Math.round(
                      (new Date(selectedSession.ended_at).getTime() -
                        new Date(selectedSession.started_at).getTime()) /
                        60000
                    )} min`
                  : 'Active'}
              </span>
            </span>
          </div>

          <div className="p-3.5 rounded border space-y-1" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
            <span className="text-[10px] uppercase tracking-wider block" style={{ color: 'var(--color-text-muted)' }}>Peak Occupancy</span>
            <span className="text-sm font-semibold flex items-center space-x-1 tabular-nums" style={{ color: 'var(--color-observation)' }}>
              <TrendingUp className="w-3.5 h-3.5" style={{ color: 'var(--color-observation)' }} />
              <span>{summaryMetrics.peakCount} {summaryMetrics.peakCount === 1 ? 'person' : 'people'}</span>
            </span>
          </div>

          <div className="p-3.5 rounded border space-y-1" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
            <span className="text-[10px] uppercase tracking-wider block" style={{ color: 'var(--color-text-muted)' }}>Mean Occupancy</span>
            <span className="text-sm font-semibold flex items-center space-x-1 tabular-nums" style={{ color: 'var(--color-text-primary)' }}>
              <Users className="w-3.5 h-3.5" style={{ color: 'var(--color-text-muted)' }} />
              <span>{Math.round(summaryMetrics.avgCount)} {Math.round(summaryMetrics.avgCount) === 1 ? 'person' : 'people'}</span>
            </span>
          </div>

          <div className="p-3.5 rounded border space-y-1" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
            <span className="text-[10px] uppercase tracking-wider block" style={{ color: 'var(--color-text-muted)' }}>Session Line-Crossing Counters</span>
            <span className="text-sm font-semibold tabular-nums" style={{ color: 'var(--color-sage)' }}>
              +{summaryMetrics.totalEntries} / -{summaryMetrics.totalExits}
            </span>
          </div>

          <div className="p-3.5 rounded border space-y-1" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
            <span className="text-[10px] uppercase tracking-wider block" style={{ color: 'var(--color-text-muted)' }}>Audited Alerts</span>
            <span
              className="text-sm font-semibold flex items-center space-x-1 tabular-nums"
              style={{ color: (alerts?.length ?? 0) > 0 ? 'var(--color-critical)' : 'var(--color-sage)' }}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{alerts?.length ?? 0} events</span>
            </span>
          </div>
        </div>
      )}

      {renderContent()}
    </div>
  );
};
