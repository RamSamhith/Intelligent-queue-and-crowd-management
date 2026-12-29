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
import { BrowserCameraService } from '../browser/browserCameraService';
import { isBrowserMode } from '../browser/runtimeMode';
import { BrowserCameraSnapshot } from '../browser/types';
import { useSemanticState, semanticStore } from '../state/semanticStore';
import { useUiStore } from '../state/uiStore';
import { BrowserCameraControls } from './BrowserCameraControls';
import { FreshnessIndicator } from './FreshnessIndicator';
import { AlertRail } from './AlertRail';
import { CapacityAlertBanner } from './CapacityAlertBanner';
import { TelemetryRail } from './TelemetryRail';
import { DiagnosticsDrawer } from './DiagnosticsDrawer';
import { CameraStateOverlay } from './CameraStateOverlay';
import { useAlertSound } from '../hooks/useAlertSound';

const INITIAL_BROWSER_SNAPSHOT: BrowserCameraSnapshot = {
  phase: 'idle',
  statusMessage: 'Ready — select a camera and click Start Monitoring.',
  errorMessage: null,
  executionProvider: 'none',
  activeModel: 'yolo26n.onnx',
  devices: [],
  selectedDeviceId: '',
  isMonitoring: false,
  confidenceThreshold: 0.25,
  sessionId: null,
  lastInferenceMs: 0,
  framesProcessed: 0,
};

export const LiveView: React.FC = () => {
  useAlertSound();

  const browserMode = isBrowserMode();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const obsCanvasRef = useRef<ObservationCanvas | null>(null);
  const framePollerRef = useRef<FramePoller | null>(null);
  const trackSocketRef = useRef<TrackSocket | null>(null);
  const liveSocketRef = useRef<LiveSocket | null>(null);
  const browserServiceRef = useRef<BrowserCameraService | null>(null);

  const semanticState = useSemanticState();
  const { selectedTrackId, setSelectedTrackId, isOverlayVisible, capacityLimit } = useUiStore();

  const wsLiveConnectedRef = useRef<boolean>(false);
  const wsTracksConnectedRef = useRef<boolean>(false);
  const [wsLiveConnected, setWsLiveConnected] = useState<boolean>(false);
  const [wsTracksConnected, setWsTracksConnected] = useState<boolean>(false);
  const [browserSnapshot, setBrowserSnapshot] = useState<BrowserCameraSnapshot>(INITIAL_BROWSER_SNAPSHOT);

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
        canvasRef.current.setAttribute('aria-label', `${count} ${count === 1 ? 'person' : 'people'}, ${stateStr}, ${ageText}`);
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

    if (browserMode) {
      // Browser Mode: run ONNX Runtime Web + ByteTrack + Analytics locally on visitor's camera
      const svc = new BrowserCameraService({
        onFrame: (frame) => {
          obsCanvas.setFrame(frame);
        },
        onTracks: (packet, sessionId) => {
          obsCanvas.setTracks(packet, sessionId ?? semanticStore.getState()?.session_id);
        },
        onLiveState: (state) => {
          semanticStore.ingest(state);
        },
        onSnapshotChange: (snap) => {
          setBrowserSnapshot(snap);
        },
      });
      svc.setCapacity(useUiStore.getState().capacityLimit);
      browserServiceRef.current = svc;
      void svc.refreshDevices();

      return () => {
        obsCanvas.stop();
        void svc.dispose();
        browserServiceRef.current = null;
      };
    }

    // Backend Mode (local python run.py): unchanged 3-lane transport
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
  }, [browserMode, setSelectedTrackId]);

  // Keep browser analytics capacity synced with operator capacity preference
  useEffect(() => {
    if (browserMode && browserServiceRef.current) {
      browserServiceRef.current.setCapacity(capacityLimit);
    }
  }, [browserMode, capacityLimit]);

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
      const currentFrame = browserMode
        ? browserServiceRef.current?.getLatestFrame()
        : framePollerRef.current?.getLatestFrame();
      const frameAge = currentFrame
        ? Math.max(0, Date.now() / 1000 - currentFrame.captureTs)
        : Infinity;
      updateAriaLabel(
        semanticState.counts?.current ?? 0,
        semanticState.system_state,
        frameAge
      );
    }
  }, [browserMode, semanticState, updateAriaLabel]);

  // Sync selected track from UI store to Canvas
  useEffect(() => {
    if (obsCanvasRef.current) {
      obsCanvasRef.current.setSelectedTrackId(selectedTrackId);
    }
  }, [selectedTrackId]);

  // Sync overlay visibility from UI store to Canvas
  useEffect(() => {
    if (obsCanvasRef.current) {
      obsCanvasRef.current.setOverlayVisible(isOverlayVisible);
    }
  }, [isOverlayVisible]);

  return (
    <div
      className="block w-full lg:flex-1 lg:flex lg:flex-col lg:min-h-0 relative lg:overflow-hidden"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      {/* Active Alert Banners (backend) + local capacity alert */}
      {semanticState && <AlertRail alerts={semanticState.alerts} />}
      <CapacityAlertBanner />

      {/* Quiet transport disconnection strip — only shown in backend mode when backend is known-live but WS dropped */}
      {!browserMode && semanticState && (!wsLiveConnected || !wsTracksConnected) && (
        <div
          className="px-4 py-1 flex items-center space-x-2 text-[11px] font-mono"
          style={{
            backgroundColor: 'var(--color-surface-raised)',
            borderBottom: '1px solid color-mix(in srgb, var(--color-observation) 30%, transparent)',
            color: 'var(--color-observation)',
          }}
          role="status"
          aria-live="polite"
        >
          <span
            className="inline-block w-1.5 h-1.5 rounded-full animate-pulse"
            style={{ backgroundColor: 'var(--color-observation)' }}
          />
          <span>
            {!wsLiveConnected && !wsTracksConnected
              ? 'Live state + track overlay disconnected — reconnecting…'
              : !wsLiveConnected
              ? '/ws/live disconnected — reconnecting…'
              : '/ws/tracks disconnected — reconnecting…'}
          </span>
        </div>
      )}

      {/* Main split: block vertical stack on mobile (<1024px) prevents any camera/graph overlap;
          side-by-side flex layout preserved identically on desktop (>=1024px). */}
      <div className="block w-full lg:flex-1 lg:flex lg:flex-row lg:min-h-0 relative">
        {/* Dominant Observation View (Camera dominant) */}
        <main
          className="block w-full lg:flex-1 lg:flex lg:flex-col lg:min-h-0 min-w-0 relative p-3 sm:p-4 isolate"
          style={{ backgroundColor: 'var(--color-bg)' }}
        >
          {/* Browser-mode camera selection & start/stop controls */}
          {browserMode && (
            <BrowserCameraControls
              snapshot={browserSnapshot}
              onStart={() => void browserServiceRef.current?.startMonitoring()}
              onStop={() => browserServiceRef.current?.stopMonitoring()}
              onReset={() => browserServiceRef.current?.resetSession()}
              onSelectDevice={(id) => void browserServiceRef.current?.setSelectedDeviceId(id)}
              onRefreshDevices={() => void browserServiceRef.current?.refreshDevices()}
            />
          )}

          {/* Observation View Status Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 sm:pb-3 select-none min-w-0">
            <div className="flex items-center space-x-2.5 min-w-0">
              <span
                className="text-xs font-mono font-medium tracking-wider uppercase truncate"
                style={{ color: 'var(--color-text-secondary)' }}
              >
                {semanticState?.session_id
                  ? `Session ${semanticState.session_id.slice(0, 8)}`
                  : 'Observation'}
              </span>
              {/* Subtle camera context: single-camera V1 source + camera state */}
              <span
                className="text-[10px] font-mono tracking-wider uppercase hidden sm:inline shrink-0"
                style={{ color: 'var(--color-text-muted)' }}
                aria-label={`Camera 01, ${semanticState?.camera_state ?? 'unknown'}`}
              >
                {browserMode
                  ? `BROWSER CAM · ${semanticState?.camera_state ?? 'IDLE'}`
                  : `CAM 01 · ${semanticState?.camera_state ?? '—'}`}
              </span>
            </div>
            <FreshnessIndicator
              getEvaluation={() => obsCanvasRef.current?.getLatestEvaluation() ?? null}
              isFrozen={semanticState?.is_frozen ?? false}
              sessionId={semanticState?.session_id}
            />
          </div>

          {/* Canvas Viewport (independent contained box on mobile, flex-1 on desktop) */}
          <div
            className="w-full aspect-[4/3] sm:aspect-video lg:aspect-auto lg:flex-1 min-h-[220px] sm:min-h-[280px] lg:min-h-[300px] rounded-md overflow-hidden relative"
            style={{
              backgroundColor: 'var(--color-bg)',
              border: '1px solid var(--color-border)',
            }}
          >
            <canvas
              ref={canvasRef}
              role="img"
              aria-label="VisionQueue Live Observation"
              className="w-full h-full block cursor-crosshair touch-none select-none"
              tabIndex={0}
            />
            {/* Camera state DOM overlay — sits above canvas, pointer-events disabled */}
            <CameraStateOverlay
              systemState={semanticState?.system_state}
              cameraState={semanticState?.camera_state}
              isFrozen={semanticState?.is_frozen ?? false}
              currentTrackCount={semanticState?.counts?.current ?? 0}
              getEvaluation={() => obsCanvasRef.current?.getLatestEvaluation() ?? null}
              onClearSelectedTrack={() => setSelectedTrackId(null)}
            />
          </div>
        </main>

        {/* Precision Telemetry Rail */}
        <TelemetryRail state={semanticState} />
      </div>

      {/* Diagnostics Slide-over Drawer */}
      <DiagnosticsDrawer
        getLatestFrame={() =>
          browserMode
            ? browserServiceRef.current?.getLatestFrame() ?? null
            : framePollerRef.current?.getLatestFrame() ?? null
        }
        getFreshnessEval={() => obsCanvasRef.current?.getLatestEvaluation() ?? null}
        getDiagnosticsMetrics={() => ({
          lastPaintDurationMs: obsCanvasRef.current?.lastPaintDurationMs ?? 0,
          paintCount: obsCanvasRef.current?.paintCount ?? 0,
          acceptedFramesCount: browserMode
            ? browserSnapshot.framesProcessed
            : framePollerRef.current?.acceptedFramesCount ?? 0,
          discardedFramesCount: framePollerRef.current?.discardedFramesCount ?? 0,
          tracksPacketsCount: browserMode
            ? browserSnapshot.framesProcessed
            : trackSocketRef.current?.packetsReceivedCount ?? 0,
          livePacketsCount: browserMode
            ? browserSnapshot.framesProcessed
            : liveSocketRef.current?.packetsReceivedCount ?? 0,
        })}
        isWsLiveConnected={() =>
          browserMode ? browserSnapshot.isMonitoring : wsLiveConnectedRef.current
        }
        isWsTracksConnected={() =>
          browserMode ? browserSnapshot.isMonitoring : wsTracksConnectedRef.current
        }
      />
    </div>
  );
};
