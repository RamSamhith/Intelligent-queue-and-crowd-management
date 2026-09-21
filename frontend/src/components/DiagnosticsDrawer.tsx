/**
 * DiagnosticsDrawer.tsx
 *
 * Slide-over drawer containing technical telemetry and internal operational metrics.
 * Separated from the primary Quiet Broadcast observation view.
 *
 * Organized into 6 distinct analytical domains:
 * 1. SYSTEM & COORDINATION
 * 2. VISION SUBSYSTEM & RUNTIME
 * 3. STREAM & SEQUENCES
 * 4. PERFORMANCE & INFERENCE
 * 5. SESSION & METADATA
 * 6. PERSISTENCE & TRANSPORTS
 */

import React, { useEffect, useState } from 'react';
import { useUiStore } from '../state/uiStore';
import { useSemanticState } from '../state/semanticStore';
import { FreshnessEvaluation } from '../transport/freshnessGate';
import { FrameMetadata, StatusResponse } from '../types/contracts';
import { X, Cpu, Wifi, Radio, Gauge, Film, Database } from 'lucide-react';

export interface DiagnosticsMetrics {
  lastPaintDurationMs?: number;
  paintCount?: number;
  acceptedFramesCount?: number;
  discardedFramesCount?: number;
  tracksPacketsCount?: number;
  livePacketsCount?: number;
}

export interface DiagnosticsDrawerProps {
  latestFrame?: FrameMetadata | null;
  getLatestFrame?: () => FrameMetadata | null;
  freshnessEval?: FreshnessEvaluation | null;
  getFreshnessEval?: () => FreshnessEvaluation | null;
  wsLiveConnected?: boolean;
  wsTracksConnected?: boolean;
  isWsLiveConnected?: () => boolean;
  isWsTracksConnected?: () => boolean;
  getDiagnosticsMetrics?: () => DiagnosticsMetrics;
}

export const DiagnosticsDrawer: React.FC<DiagnosticsDrawerProps> = ({
  latestFrame: propFrame,
  getLatestFrame,
  freshnessEval: propFreshness,
  getFreshnessEval,
  wsLiveConnected: propWsLive,
  wsTracksConnected: propWsTracks,
  isWsLiveConnected,
  isWsTracksConnected,
  getDiagnosticsMetrics,
}) => {
  const { isDiagnosticsOpen, setDiagnosticsOpen } = useUiStore();
  const state = useSemanticState();
  const [statusDetails, setStatusDetails] = useState<StatusResponse | null>(null);
  const [, setPollTick] = useState<number>(0);
  const [closeHover, setCloseHover] = useState(false);

  // Poll diagnostics metrics while drawer is open
  useEffect(() => {
    if (!isDiagnosticsOpen) return;

    let isMounted = true;
    const fetchStatus = () => {
      fetch('/api/v1/status')
        .then((res) => (res.ok ? res.json() : null))
        .then((data: StatusResponse | null) => {
          if (isMounted && data) {
            setStatusDetails(data);
          }
        })
        .catch(() => { });
    };

    fetchStatus();

    const interval = setInterval(() => {
      setPollTick((t) => t + 1);
    }, 500);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [isDiagnosticsOpen]);

  if (!isDiagnosticsOpen) return null;

  const frame = getLatestFrame ? getLatestFrame() : propFrame;
  const freshness = getFreshnessEval ? getFreshnessEval() : propFreshness;
  const wsLive = isWsLiveConnected ? isWsLiveConnected() : (propWsLive ?? false);
  const wsTracks = isWsTracksConnected ? isWsTracksConnected() : (propWsTracks ?? false);
  const metrics = getDiagnosticsMetrics ? getDiagnosticsMetrics() : {};

  // Derived color values for conditional states
  const systemStateColor = state?.system_state === 'LIVE' ? 'var(--color-sage)' : 'var(--color-observation)';
  const cameraHealthColor = state?.camera_state === 'CONNECTED' ? 'var(--color-sage)' : 'var(--color-observation)';
  const frozenColor = state?.is_frozen ? 'var(--color-observation)' : 'var(--color-sage)';
  const hwAccelColor = statusDetails == null
    ? 'var(--color-text-muted)'
    : statusDetails.is_gpu
    ? 'var(--color-sage)'
    : 'var(--color-observation)';
  const persistenceColor = statusDetails == null
    ? 'var(--color-text-muted)'
    : statusDetails.persistence_healthy
    ? 'var(--color-sage)'
    : 'var(--color-critical)';
  const wsLiveColor = wsLive ? 'var(--color-sage)' : 'var(--color-critical)';
  const wsTracksColor = wsTracks ? 'var(--color-sage)' : 'var(--color-critical)';

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 select-none"
      onClick={() => setDiagnosticsOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Diagnostics Drawer"
      data-testid="diagnostics-drawer"
    >
      <div
        className="w-full max-w-lg h-full border-l p-5 sm:p-6 overflow-y-auto space-y-6 shadow-2xl"
        style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b pb-4" style={{ borderColor: 'var(--color-border)' }}>
          <div className="flex items-center space-x-2.5">
            <Cpu className="w-5 h-5" style={{ color: 'var(--color-observation)' }} />
            <div>
              <h2 className="text-sm font-mono font-semibold tracking-wider uppercase" style={{ color: 'var(--color-text-primary)' }}>
                System Diagnostics
              </h2>
              <div className="text-[11px] font-mono" style={{ color: 'var(--color-text-muted)' }}>
                Operational telemetry & runtime telemetry
              </div>
            </div>
          </div>
          <button
            onClick={() => setDiagnosticsOpen(false)}
            className="p-1.5 rounded border transition-colors"
            style={{
              borderColor: 'var(--color-border)',
              color: closeHover ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
              backgroundColor: closeHover ? 'var(--color-surface-raised)' : undefined,
            }}
            onMouseEnter={() => setCloseHover(true)}
            onMouseLeave={() => setCloseHover(false)}
            aria-label="Close Diagnostics [Esc]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 1. SYSTEM & COORDINATION */}
        <section className="space-y-2">
          <div className="flex items-center space-x-2">
            <Gauge className="w-3.5 h-3.5" style={{ color: 'var(--color-observation)' }} />
            <h3 className="text-xs font-mono font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-secondary)' }}>
              1. System State & Coordination
            </h3>
          </div>
          <div className="p-3.5 rounded font-mono text-xs space-y-2" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>System State</span>
              <span className="font-semibold" style={{ color: systemStateColor }}>
                {state?.system_state ?? 'STARTING'}
              </span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Camera Health</span>
              <span className="font-semibold" style={{ color: cameraHealthColor }}>
                {state?.camera_state ?? '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Frozen Holding State</span>
              <span className={state?.is_frozen ? 'font-semibold' : undefined} style={{ color: frozenColor }}>
                {state?.is_frozen ? 'TRUE (LAST KNOWN HELD)' : 'FALSE (NORMAL)'}
              </span>
            </div>
            {state?.status_reason && (
              <div className="flex flex-col space-y-0.5 pt-1 border-t" style={{ borderColor: 'color-mix(in srgb, var(--color-border) 60%, transparent)' }}>
                <span style={{ color: 'var(--color-text-muted)' }}>Status Reason</span>
                <span className="text-[11px] leading-relaxed break-words" style={{ color: 'var(--color-observation)' }}>
                  {state.status_reason}
                </span>
              </div>
            )}
          </div>
        </section>

        {/* 2. VISION SUBSYSTEM & RUNTIME */}
        <section className="space-y-2">
          <div className="flex items-center space-x-2">
            <Cpu className="w-3.5 h-3.5" style={{ color: 'var(--color-sage)' }} />
            <h3 className="text-xs font-mono font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-secondary)' }}>
              2. Vision Subsystem & Deep Learning
            </h3>
          </div>
          <div className="p-3.5 rounded font-mono text-xs space-y-2" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Active Model</span>
              <span style={{ color: 'var(--color-text-primary)' }}>{statusDetails?.active_model ?? '—'}</span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Execution Provider</span>
              <span style={{ color: 'var(--color-text-primary)' }}>
                {statusDetails?.execution_provider ?? '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Hardware Acceleration</span>
              <span className="font-semibold" style={{ color: hwAccelColor }}>
                {statusDetails == null
                  ? '—'
                  : statusDetails.is_gpu
                  ? 'GPU Active (CUDA)'
                  : 'CPU Fallback'}
              </span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Person Detection Pipeline</span>
              <span style={{ color: 'var(--color-sage)' }}>{state?.vision.person_detection ?? 'OK'}</span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>ByteTrack Subsystem</span>
              <span style={{ color: 'var(--color-sage)' }}>{state?.vision.tracking ?? 'OK'}</span>
            </div>
          </div>
        </section>

        {/* 3. STREAM & SEQUENCES */}
        <section className="space-y-2">
          <div className="flex items-center space-x-2">
            <Film className="w-3.5 h-3.5" style={{ color: 'var(--color-observation)' }} />
            <h3 className="text-xs font-mono font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-secondary)' }}>
              3. Stream & Frame Sequences
            </h3>
          </div>
          <div className="p-3.5 rounded font-mono text-xs space-y-2" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Camera Capture Frame ID</span>
              <span className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>{frame?.captureId ?? '—'}</span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Pipeline Processed Frame ID</span>
              <span className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>{state?.frame_id ?? '—'}</span>
            </div>
            <div className="flex justify-between text-[11px]" style={{ color: 'var(--color-text-muted)' }}>
              <span>Sequence Note</span>
              <span>Independent clocks — never joined by ID</span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Frame Dimensions</span>
              <span style={{ color: 'var(--color-text-primary)' }}>
                {frame ? `${frame.width} × ${frame.height} px` : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Client Frame Age</span>
              <span className="tabular-nums" style={{ color: 'var(--color-text-primary)' }}>
                {freshness && Number.isFinite(freshness.frameAgeSec)
                  ? `${(freshness.frameAgeSec * 1000).toFixed(0)} ms`
                  : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Client Track Age</span>
              <span className="tabular-nums" style={{ color: 'var(--color-text-primary)' }}>
                {freshness && Number.isFinite(freshness.trackAgeSec)
                  ? `${(freshness.trackAgeSec * 1000).toFixed(0)} ms`
                  : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Applied Freshness Tolerance</span>
              <span className="tabular-nums" style={{ color: 'var(--color-text-primary)' }}>
                {freshness ? `${(freshness.toleranceSec * 1000).toFixed(0)} ms` : '—'}
              </span>
            </div>
          </div>
        </section>

        {/* 4. PERFORMANCE & INFERENCE */}
        <section className="space-y-2">
          <div className="flex items-center space-x-2">
            <Cpu className="w-3.5 h-3.5" style={{ color: 'var(--color-sage)' }} />
            <h3 className="text-xs font-mono font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-secondary)' }}>
              4. Inference & Rendering Performance
            </h3>
          </div>
          <div className="p-3.5 rounded font-mono text-xs space-y-2" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Backend Pipeline Rate</span>
              <span className="font-semibold tabular-nums" style={{ color: 'var(--color-text-primary)' }}>
                {state?.performance ? `${state.performance.processing_fps.toFixed(1)} FPS` : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Backend Inference Latency</span>
              <span className="tabular-nums" style={{ color: 'var(--color-text-primary)' }}>
                {state?.performance ? `${state.performance.inference_latency_ms.toFixed(1)} ms` : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Backend Frame Age</span>
              <span className="tabular-nums" style={{ color: 'var(--color-text-primary)' }}>
                {state?.performance ? `${state.performance.frame_age_ms.toFixed(1)} ms` : '—'}
              </span>
            </div>
            <div className="flex justify-between pt-1 border-t" style={{ borderColor: 'color-mix(in srgb, var(--color-border) 60%, transparent)' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>Client Canvas Paint Duration</span>
              <span className="font-semibold tabular-nums" style={{ color: 'var(--color-sage)' }}>
                {metrics.lastPaintDurationMs !== undefined ? `${metrics.lastPaintDurationMs.toFixed(2)} ms` : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Client Paint Counter</span>
              <span className="tabular-nums" style={{ color: 'var(--color-text-primary)' }}>{metrics.paintCount ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>HTTP Frames (Accepted / Discarded)</span>
              <span className="tabular-nums" style={{ color: 'var(--color-text-primary)' }}>
                {metrics.acceptedFramesCount ?? 0} / {metrics.discardedFramesCount ?? 0}
              </span>
            </div>
          </div>
        </section>

        {/* 5. SESSION & METADATA */}
        <section className="space-y-2">
          <div className="flex items-center space-x-2">
            <Database className="w-3.5 h-3.5" style={{ color: 'var(--color-observation)' }} />
            <h3 className="text-xs font-mono font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-secondary)' }}>
              5. Active Session & Coordination
            </h3>
          </div>
          <div className="p-3.5 rounded font-mono text-xs space-y-2" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Session ID</span>
              <span className="truncate max-w-[240px]" style={{ color: 'var(--color-text-primary)' }} title={state?.session_id}>
                {state?.session_id ?? '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Schema Version</span>
              <span style={{ color: 'var(--color-text-primary)' }}>v{state?.schema_version ?? 1}</span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>SQLite Persistence</span>
              <span className="font-semibold" style={{ color: persistenceColor }}>
                {statusDetails == null
                  ? '—'
                  : statusDetails.persistence_healthy
                  ? 'HEALTHY'
                  : 'UNHEALTHY'}
              </span>
            </div>
          </div>
        </section>

        {/* 6. TRANSPORTS & CONNECTIVITY */}
        <section className="space-y-2">
          <div className="flex items-center space-x-2">
            <Radio className="w-3.5 h-3.5" style={{ color: 'var(--color-sage)' }} />
            <h3 className="text-xs font-mono font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-secondary)' }}>
              6. WebSocket Transports
            </h3>
          </div>
          <div className="p-3.5 rounded font-mono text-xs space-y-2" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
            <div className="flex justify-between items-center">
              <span className="flex items-center space-x-1.5" style={{ color: 'var(--color-text-muted)' }}>
                <Radio className="w-3 h-3" />
                <span>/ws/live (Semantic State)</span>
              </span>
              <span className="font-semibold" style={{ color: wsLiveColor }}>
                {wsLive ? 'CONNECTED' : 'DISCONNECTED'}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="flex items-center space-x-1.5" style={{ color: 'var(--color-text-muted)' }}>
                <Wifi className="w-3 h-3" />
                <span>/ws/tracks (ByteTrack Overlay)</span>
              </span>
              <span className="font-semibold" style={{ color: wsTracksColor }}>
                {wsTracks ? 'CONNECTED' : 'DISCONNECTED'}
              </span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Tracks Packets Ingested</span>
              <span className="tabular-nums" style={{ color: 'var(--color-text-primary)' }}>{metrics.tracksPacketsCount ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-text-muted)' }}>Live State Ingested</span>
              <span className="tabular-nums" style={{ color: 'var(--color-text-primary)' }}>{metrics.livePacketsCount ?? 0}</span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
