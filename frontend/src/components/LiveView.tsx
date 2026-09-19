/**
 * LiveView.tsx
 *
 * Primary Live observation interface.
 * Design language: QUIET BROADCAST.
 * Dominant 75-80% viewport area dedicated to the Observation Canvas.
 *
 * Performance architecture:
 * - High-frequency canvas operations run independently via ObservationCanvas single RAF scheduler.
 * - Freshness text updates are isolated within FreshnessIndicator (never forces LiveView re-render).
 * - Direct DOM manipulation for low-frequency ARIA labels (never forces LiveView re-render).
 * - React re-renders occur ONLY when semantic state updates (<= 4 Hz normally).
 */

import React, { useEffect, useRef, useCallback, useState } from 'react';
import { ObservationCanvas } from '../rendering/observationCanvas';
import { FramePoller } from '../transport/framePoller';
import { TrackSocket } from '../transport/trackSocket';
import { LiveSocket } from '../transport/liveSocket';
import { useSemanticState, semanticStore } from '../state/semanticStore';
import { useUiStore } from '../state/uiStore';
import { FreshnessIndicator } from './FreshnessIndicator';
import { AlertRail } from './AlertRail';
import { TelemetryRail } from './TelemetryRail';
import { DiagnosticsDrawer } from './DiagnosticsDrawer';

export const LiveView: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const obsCanvasRef = useRef<ObservationCanvas | null>(null);
  const framePollerRef = useRef<FramePoller | null>(null);
  const trackSocketRef = useRef<TrackSocket | null>(null);
  const liveSocketRef = useRef<LiveSocket | null>(null);

  const semanticState = useSemanticState();
  const { selectedTrackId, setSelectedTrackId } = useUiStore();

  const wsLiveConnectedRef = useRef<boolean>(false);
  const wsTracksConnectedRef = useRef<boolean>(false);
  const [wsLiveConnected, setWsLiveConnected] = useState<boolean>(false);
  const [wsTracksConnected, setWsTracksConnected] = useState<boolean>(false);

  // Low-frequency aria-label updater (<= 1Hz) directly on DOM
  const lastAriaUpdateRef = useRef<number>(0);

  const updateAriaLabel = useCallback(
    (count: number, stateStr: string, frameAge: number) => {
      const now = Date.now();
      if (now - lastAriaUpdateRef.current < 1000) return;
      lastAriaUpdateRef.current = now;

      if (canvasRef.current) {
        const ageText = Number.isFinite(frameAge)
          ? `image ${frameAge.toFixed(1)} seconds old`
          : 'camera feed unavailable';
        canvasRef.current.setAttribute('aria-label', `${count} people, ${stateStr}, ${ageText}`);
      }
    },
    []
  );

  useEffect(() => {
    if (!canvasRef.current) return;

    // 1. Initialize Canvas 2D observation engine
    const obsCanvas = new ObservationCanvas(canvasRef.current, {
      onTrackSelect: (id) => {
        setSelectedTrackId(id);
      },
    });
    obsCanvasRef.current = obsCanvas;
    obsCanvas.start();

    // 2. Initialize Lane 1: Frame Poller (mutable buffer, never in React state)
    const poller = new FramePoller({
      endpoint: '/api/v1/frame',
      desktopFps: 3,
      mobileFps: 1,
      onFrameUpdate: (frame) => {
        obsCanvas.setFrame(frame);
      },
    });
    framePollerRef.current = poller;
    poller.start();

    // 3. Initialize Lane 2: Track Socket (/ws/tracks)
    const trackSocket = new TrackSocket({
      onTrackUpdate: (packet) => {
        obsCanvas.setTracks(packet, semanticStore.getState()?.session_id);
      },
      onConnectionChange: (connected) => {
        wsTracksConnectedRef.current = connected;
        setWsTracksConnected(connected);
      },
    });
    trackSocketRef.current = trackSocket;
    trackSocket.connect();

    // 4. Initialize Lane 3: Live Socket (/ws/live)
    const liveSocket = new LiveSocket({
      onConnectionChange: (connected) => {
        wsLiveConnectedRef.current = connected;
        setWsLiveConnected(connected);
      },
    });
    liveSocketRef.current = liveSocket;
    liveSocket.connect();
    void liveSocket.bootstrapFromRest();

    // 5. Handle session changes: clear stale overlays immediately
    semanticStore.setOnSessionChange((_newSess, _oldSess) => {
      poller.clear();
      trackSocket.clear();
      obsCanvas.setFrame(null);
      obsCanvas.setTracks(null);
    });

    return () => {
      obsCanvas.stop();
      poller.stop();
      trackSocket.disconnect();
      liveSocket.disconnect();
    };
  }, [setSelectedTrackId]);

  // Sync semantic context into canvas renderer
  useEffect(() => {
    if (obsCanvasRef.current && semanticState) {
      obsCanvasRef.current.setSystemContext(
        semanticState.system_state,
        semanticState.is_frozen,
        semanticState.session_id,
        semanticState.performance?.processing_fps ?? 0
      );

      // Low frequency direct DOM ARIA update (<= 1Hz)
      const currentFrame = framePollerRef.current?.getLatestFrame();
      const frameAge = currentFrame
        ? Math.max(0, Date.now() / 1000 - currentFrame.captureTs)
        : Infinity;
      updateAriaLabel(
        semanticState.counts?.current ?? 0,
        semanticState.system_state,
        frameAge
      );
    }
  }, [semanticState, updateAriaLabel]);

  // Sync selected track from UI store to Canvas
  useEffect(() => {
    if (obsCanvasRef.current) {
      obsCanvasRef.current.setSelectedTrackId(selectedTrackId);
    }
  }, [selectedTrackId]);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#121110] relative overflow-hidden">
      {/* Active Alert Banners */}
      {semanticState && <AlertRail alerts={semanticState.alerts} />}

      {/* Quiet transport disconnection strip — only shown when backend is known-live but WS dropped */}
      {semanticState && (!wsLiveConnected || !wsTracksConnected) && (
        <div
          className="px-4 py-1 flex items-center space-x-2 bg-[#1E1D1B] border-b border-[#D9A441]/30 text-[#D9A441] text-[11px] font-mono"
          role="status"
          aria-live="polite"
        >
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#D9A441] animate-pulse" />
          <span>
            {!wsLiveConnected && !wsTracksConnected
              ? 'Live state + track overlay disconnected — reconnecting…'
              : !wsLiveConnected
              ? '/ws/live disconnected — reconnecting…'
              : '/ws/tracks disconnected — reconnecting…'}
          </span>
        </div>
      )}

      {/* Main split: Camera Dominant (75-80%) + Precision Telemetry Rail */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 relative">
        {/* Dominant Observation View (Camera dominant) */}
        <main className="flex-1 flex flex-col min-h-0 relative bg-[#121110] p-3 sm:p-4">
          {/* Observation View Status Bar */}
          <div className="flex items-center justify-between pb-2 sm:pb-3 select-none">
            <div className="flex items-center space-x-2.5">
              <span className="flex h-2 w-2 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#8BA888] opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#8BA888]" />
              </span>
              <span className="text-xs font-mono font-medium text-[#E8E4DD] tracking-wider uppercase">
                Observation Feed · Direct Optical Stream
              </span>
            </div>
            <FreshnessIndicator
              getEvaluation={() => obsCanvasRef.current?.getLatestEvaluation() ?? null}
              isFrozen={semanticState?.is_frozen ?? false}
            />
          </div>

          {/* Canvas Viewport (contain-fit letterboxed container) */}
          <div className="flex-1 min-h-[300px] w-full bg-[#121110] border border-[#2A2825] rounded-md overflow-hidden relative flex items-center justify-center">
            <canvas
              ref={canvasRef}
              role="img"
              aria-label="VisionQueue Live Observation"
              className="w-full h-full block cursor-crosshair touch-none select-none"
              tabIndex={0}
            />
          </div>
        </main>

        {/* Precision Telemetry Rail */}
        <TelemetryRail state={semanticState} />
      </div>

      {/* Diagnostics Slide-over Drawer */}
      <DiagnosticsDrawer
        getLatestFrame={() => framePollerRef.current?.getLatestFrame() ?? null}
        getFreshnessEval={() => obsCanvasRef.current?.getLatestEvaluation() ?? null}
        getDiagnosticsMetrics={() => ({
          lastPaintDurationMs: obsCanvasRef.current?.lastPaintDurationMs ?? 0,
          paintCount: obsCanvasRef.current?.paintCount ?? 0,
          acceptedFramesCount: framePollerRef.current?.acceptedFramesCount ?? 0,
          discardedFramesCount: framePollerRef.current?.discardedFramesCount ?? 0,
          tracksPacketsCount: trackSocketRef.current?.packetsReceivedCount ?? 0,
          livePacketsCount: liveSocketRef.current?.packetsReceivedCount ?? 0,
        })}
        isWsLiveConnected={() => wsLiveConnectedRef.current}
        isWsTracksConnected={() => wsTracksConnectedRef.current}
      />
    </div>
  );
};
