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
        className="w-full max-w-lg h-full bg-[#121110] border-l border-[#2A2825] p-5 sm:p-6 overflow-y-auto space-y-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-[#2A2825] pb-4">
          <div className="flex items-center space-x-2.5">
            <Cpu className="w-5 h-5 text-[#D9A441]" />
            <div>
              <h2 className="text-sm font-mono font-semibold tracking-wider uppercase text-[#E8E4DD]">
                System Diagnostics
              </h2>
              <div className="text-[11px] font-mono text-[#6B665E]">
                Operational telemetry & runtime telemetry
              </div>
            </div>
          </div>
          <button
            onClick={() => setDiagnosticsOpen(false)}
            className="p-1.5 rounded border border-[#2A2825] text-[#A7A29A] hover:text-[#E8E4DD] hover:bg-[#1E1D1B] transition-colors"
            aria-label="Close Diagnostics [Esc]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 1. SYSTEM & COORDINATION */}
        <section className="space-y-2">
          <div className="flex items-center space-x-2">
            <Gauge className="w-3.5 h-3.5 text-[#D9A441]" />
            <h3 className="text-xs font-mono font-semibold text-[#A7A29A] uppercase tracking-wider">
              1. System State & Coordination
            </h3>
          </div>
          <div className="p-3.5 rounded bg-[#171614] border border-[#2A2825] font-mono text-xs space-y-2">
            <div className="flex justify-between">
              <span className="text-[#6B665E]">System State</span>
              <span className={`font-semibold ${state?.system_state === 'LIVE' ? 'text-[#8BA888]' : 'text-[#D9A441]'
                }`}>
                {state?.system_state ?? 'STARTING'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Camera Health</span>
              <span className={`font-semibold ${state?.camera_state === 'CONNECTED' ? 'text-[#8BA888]' : 'text-[#D9A441]'
                }`}>
                {state?.camera_state ?? '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Frozen Holding State</span>
              <span className={state?.is_frozen ? 'text-[#D9A441] font-semibold' : 'text-[#8BA888]'}>
                {state?.is_frozen ? 'TRUE (LAST KNOWN HELD)' : 'FALSE (NORMAL)'}
              </span>
            </div>
            {state?.status_reason && (
              <div className="flex flex-col space-y-0.5 pt-1 border-t border-[#2A2825]/60">
                <span className="text-[#6B665E]">Status Reason</span>
                <span className="text-[#D9A441] text-[11px] leading-relaxed break-words">
                  {state.status_reason}
                </span>
              </div>
            )}
          </div>
        </section>

        {/* 2. VISION SUBSYSTEM & RUNTIME */}
        <section className="space-y-2">
          <div className="flex items-center space-x-2">
            <Cpu className="w-3.5 h-3.5 text-[#8BA888]" />
            <h3 className="text-xs font-mono font-semibold text-[#A7A29A] uppercase tracking-wider">
              2. Vision Subsystem & Deep Learning
            </h3>
          </div>
          <div className="p-3.5 rounded bg-[#171614] border border-[#2A2825] font-mono text-xs space-y-2">
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Active Model</span>
              <span className="text-[#E8E4DD]">{statusDetails?.active_model ?? '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Execution Provider</span>
              <span className="text-[#E8E4DD]">
                {statusDetails?.execution_provider ?? '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Hardware Acceleration</span>
              <span className={`font-semibold ${
                statusDetails == null
                  ? 'text-[#6B665E]'
                  : statusDetails.is_gpu
                  ? 'text-[#8BA888]'
                  : 'text-[#D9A441]'
              }`}>
                {statusDetails == null
                  ? '—'
                  : statusDetails.is_gpu
                  ? 'GPU Active (CUDA)'
                  : 'CPU Fallback'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Person Detection Pipeline</span>
              <span className="text-[#8BA888]">{state?.vision.person_detection ?? 'OK'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Face Detection Pipeline</span>
              <span className="text-[#8BA888]">{state?.vision.face_detection ?? 'OK'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">ByteTrack Subsystem</span>
              <span className="text-[#8BA888]">{state?.vision.tracking ?? 'OK'}</span>
            </div>
          </div>
        </section>

        {/* 3. STREAM & SEQUENCES */}
        <section className="space-y-2">
          <div className="flex items-center space-x-2">
            <Film className="w-3.5 h-3.5 text-[#D9A441]" />
            <h3 className="text-xs font-mono font-semibold text-[#A7A29A] uppercase tracking-wider">
              3. Stream & Frame Sequences
            </h3>
          </div>
          <div className="p-3.5 rounded bg-[#171614] border border-[#2A2825] font-mono text-xs space-y-2">
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Camera Capture Frame ID</span>
              <span className="text-[#E8E4DD] font-semibold">{frame?.captureId ?? '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Pipeline Processed Frame ID</span>
              <span className="text-[#E8E4DD] font-semibold">{state?.frame_id ?? '—'}</span>
            </div>
            <div className="flex justify-between text-[11px] text-[#6B665E]">
              <span>Sequence Note</span>
              <span>Independent clocks — never joined by ID</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Frame Dimensions</span>
              <span className="text-[#E8E4DD]">
                {frame ? `${frame.width} × ${frame.height} px` : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Client Frame Age</span>
              <span className="text-[#E8E4DD] tabular-nums">
                {freshness && Number.isFinite(freshness.frameAgeSec)
                  ? `${(freshness.frameAgeSec * 1000).toFixed(0)} ms`
                  : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Client Track Age</span>
              <span className="text-[#E8E4DD] tabular-nums">
                {freshness && Number.isFinite(freshness.trackAgeSec)
                  ? `${(freshness.trackAgeSec * 1000).toFixed(0)} ms`
                  : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Applied Freshness Tolerance</span>
              <span className="text-[#E8E4DD] tabular-nums">
                {freshness ? `${(freshness.toleranceSec * 1000).toFixed(0)} ms` : '—'}
              </span>
            </div>
          </div>
        </section>

        {/* 4. PERFORMANCE & INFERENCE */}
        <section className="space-y-2">
          <div className="flex items-center space-x-2">
            <Cpu className="w-3.5 h-3.5 text-[#8BA888]" />
            <h3 className="text-xs font-mono font-semibold text-[#A7A29A] uppercase tracking-wider">
              4. Inference & Rendering Performance
            </h3>
          </div>
          <div className="p-3.5 rounded bg-[#171614] border border-[#2A2825] font-mono text-xs space-y-2">
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Backend Pipeline Rate</span>
              <span className="text-[#E8E4DD] font-semibold tabular-nums">
                {state?.performance ? `${state.performance.processing_fps.toFixed(1)} FPS` : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Backend Inference Latency</span>
              <span className="text-[#E8E4DD] tabular-nums">
                {state?.performance ? `${state.performance.inference_latency_ms.toFixed(1)} ms` : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Backend Frame Age</span>
              <span className="text-[#E8E4DD] tabular-nums">
                {state?.performance ? `${state.performance.frame_age_ms.toFixed(1)} ms` : '—'}
              </span>
            </div>
            <div className="flex justify-between pt-1 border-t border-[#2A2825]/60">
              <span className="text-[#6B665E]">Client Canvas Paint Duration</span>
              <span className="text-[#8BA888] font-semibold tabular-nums">
                {metrics.lastPaintDurationMs !== undefined ? `${metrics.lastPaintDurationMs.toFixed(2)} ms` : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Client Paint Counter</span>
              <span className="text-[#E8E4DD] tabular-nums">{metrics.paintCount ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">HTTP Frames (Accepted / Discarded)</span>
              <span className="text-[#E8E4DD] tabular-nums">
                {metrics.acceptedFramesCount ?? 0} / {metrics.discardedFramesCount ?? 0}
              </span>
            </div>
          </div>
        </section>

        {/* 5. SESSION & METADATA */}
        <section className="space-y-2">
          <div className="flex items-center space-x-2">
            <Database className="w-3.5 h-3.5 text-[#D9A441]" />
            <h3 className="text-xs font-mono font-semibold text-[#A7A29A] uppercase tracking-wider">
              5. Active Session & Coordination
            </h3>
          </div>
          <div className="p-3.5 rounded bg-[#171614] border border-[#2A2825] font-mono text-xs space-y-2">
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Session ID</span>
              <span className="text-[#E8E4DD] truncate max-w-[240px]" title={state?.session_id}>
                {state?.session_id ?? '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Schema Version</span>
              <span className="text-[#E8E4DD]">v{state?.schema_version ?? 1}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">SQLite Persistence</span>
              <span className={`font-semibold ${
                statusDetails == null
                  ? 'text-[#6B665E]'
                  : statusDetails.persistence_healthy
                  ? 'text-[#8BA888]'
                  : 'text-[#C4553A]'
              }`}>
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
            <Radio className="w-3.5 h-3.5 text-[#8BA888]" />
            <h3 className="text-xs font-mono font-semibold text-[#A7A29A] uppercase tracking-wider">
              6. WebSocket Transports
            </h3>
          </div>
          <div className="p-3.5 rounded bg-[#171614] border border-[#2A2825] font-mono text-xs space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-[#6B665E] flex items-center space-x-1.5">
                <Radio className="w-3 h-3" />
                <span>/ws/live (Semantic State)</span>
              </span>
              <span className={`font-semibold ${wsLive ? 'text-[#8BA888]' : 'text-[#C4553A]'}`}>
                {wsLive ? 'CONNECTED' : 'DISCONNECTED'}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-[#6B665E] flex items-center space-x-1.5">
                <Wifi className="w-3 h-3" />
                <span>/ws/tracks (ByteTrack Overlay)</span>
              </span>
              <span className={`font-semibold ${wsTracks ? 'text-[#8BA888]' : 'text-[#C4553A]'}`}>
                {wsTracks ? 'CONNECTED' : 'DISCONNECTED'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Tracks Packets Ingested</span>
              <span className="text-[#E8E4DD] tabular-nums">{metrics.tracksPacketsCount ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B665E]">Live State Ingested</span>
              <span className="text-[#E8E4DD] tabular-nums">{metrics.livePacketsCount ?? 0}</span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
