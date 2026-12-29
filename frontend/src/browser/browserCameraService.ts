/**
 * browserCameraService.ts
 *
 * Orchestrates the complete VisionQueue pipeline inside the visitor's browser:
 *   navigator.mediaDevices.getUserMedia()
 *     -> BrowserPersonDetector (ONNX Runtime Web: yolo26n.onnx, WebGPU/WASM)
 *     -> ByteTrackLite (two-stage IoU tracking with persistent Track IDs)
 *     -> BrowserAnalyticsEngine (counting, occupancy, crowd tiers, alerts)
 *     -> LiveStatePacket / TracksPacket / FrameDataStore -> existing UI
 *
 * Privacy guarantee: All video frames are processed strictly in local browser
 * memory and NEVER transmitted to any server or persisted to storage.
 */

import {
  CameraHealthState,
  FrameDataStore,
  LiveStatePacket,
  SystemState,
  TracksPacket,
} from '../types/contracts';
import { BrowserPersonDetector } from './browserDetector';
import { ByteTrackLite } from './bytetrackLite';
import { BrowserAnalyticsEngine } from './analyticsEngine';
import { localBrowserHistory } from './sessionStorage';
import {
  BrowserCameraDevice,
  BrowserCameraSnapshot,
  BrowserPipelinePhase,
  ExecutionProviderName,
} from './types';

function generateSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatCameraError(err: unknown): string {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Camera access requires a secure HTTPS connection (or localhost).';
  }
  const name = err instanceof Error ? err.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Camera permission was denied. Please allow camera access in your browser settings and try again.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No camera was found on this device. Connect a webcam or try a mobile device.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'Your camera is already in use by another application or browser tab.';
    case 'OverconstrainedError':
      return 'The selected camera does not support the requested video settings. Try another camera.';
    case 'AbortError':
      return 'Camera startup was interrupted. Please try again.';
    case 'SecurityError':
      return 'Camera access was blocked by browser security policy.';
    default:
      return err instanceof Error
        ? err.message
        : 'Unable to access your camera. Check permissions and try again.';
  }
}

export interface BrowserCameraServiceCallbacks {
  onFrame?: (frame: FrameDataStore | null) => void;
  onTracks?: (packet: TracksPacket | null, sessionId?: string) => void;
  onLiveState?: (state: LiveStatePacket) => void;
  onSnapshotChange?: (snapshot: BrowserCameraSnapshot) => void;
}

// Reuse a single detector instance across Live <-> History route switches
// and Start/Stop cycles so the ONNX model is initialized only once per tab.
let sharedDetector: BrowserPersonDetector | null = null;
function getSharedDetector(): BrowserPersonDetector {
  if (!sharedDetector) {
    sharedDetector = new BrowserPersonDetector();
  }
  return sharedDetector;
}

function isMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  return coarse || window.innerWidth < 768;
}

export class BrowserCameraService {
  private readonly detector = getSharedDetector();
  private readonly tracker = new ByteTrackLite();
  private readonly analytics = new BrowserAnalyticsEngine();
  private readonly callbacks: BrowserCameraServiceCallbacks;

  private stream: MediaStream | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private captureCanvas: HTMLCanvasElement | null = null;
  private captureCtx: CanvasRenderingContext2D | null = null;

  private isMonitoring = false;
  private loopTimer: ReturnType<typeof setTimeout> | null = null;
  private isProcessingFrame = false;
  private lastSemanticEmitMs = 0;

  private phase: BrowserPipelinePhase = 'idle';
  private statusMessage = 'Ready — select a camera and click Start Monitoring.';
  private errorMessage: string | null = null;
  private executionProvider: ExecutionProviderName = this.detector.activeProvider;
  private devices: BrowserCameraDevice[] = [];
  private selectedDeviceId = '';
  private confidenceThreshold = 0.25;
  private sessionId: string | null = null;
  private frameSeq = 0;
  private lastInferenceMs = 0;
  private fpsWindow: number[] = [];
  private lastFrameObj: FrameDataStore | null = null;
  private boundVisibilityHandler: (() => void) | null = null;
  private boundDeviceChangeHandler: (() => void) | null = null;

  constructor(callbacks: BrowserCameraServiceCallbacks = {}) {
    this.callbacks = callbacks;

    if (typeof document !== 'undefined') {
      this.boundVisibilityHandler = () => {
        if (document.hidden && this.isMonitoring) {
          this.statusMessage = 'Paused while tab is in background.';
          this.emitSnapshot();
        } else if (!document.hidden && this.isMonitoring) {
          this.statusMessage = 'Monitoring live camera feed.';
          this.emitSnapshot();
          this.scheduleNextTick(0);
        }
      };
      document.addEventListener('visibilitychange', this.boundVisibilityHandler);
    }

    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
      this.boundDeviceChangeHandler = () => {
        void this.refreshDevices();
      };
      navigator.mediaDevices.addEventListener('devicechange', this.boundDeviceChangeHandler);
    }
  }

  public getSnapshot(): BrowserCameraSnapshot {
    return {
      phase: this.phase,
      statusMessage: this.statusMessage,
      errorMessage: this.errorMessage,
      executionProvider: this.executionProvider,
      activeModel: this.detector.activeModelName,
      devices: [...this.devices],
      selectedDeviceId: this.selectedDeviceId,
      isMonitoring: this.isMonitoring,
      confidenceThreshold: this.confidenceThreshold,
      sessionId: this.sessionId,
      lastInferenceMs: Math.round(this.lastInferenceMs),
      framesProcessed: this.frameSeq,
    };
  }

  public getLatestFrame(): FrameDataStore | null {
    return this.lastFrameObj;
  }

  public setCapacity(capacity: number | null): void {
    this.analytics.setCapacity(capacity);
  }

  public setConfidenceThreshold(value: number): void {
    this.confidenceThreshold = value;
    this.detector.setConfidenceThreshold(value);
    this.emitSnapshot();
  }

  public async setSelectedDeviceId(deviceId: string): Promise<void> {
    this.selectedDeviceId = deviceId;
    this.emitSnapshot();
    if (this.isMonitoring) {
      await this.startMonitoring(deviceId);
    }
  }

  public async refreshDevices(): Promise<BrowserCameraDevice[]> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      this.devices = [];
      this.emitSnapshot();
      return [];
    }

    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = all.filter((d) => d.kind === 'videoinput');
      this.devices = videoInputs.map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Camera ${idx + 1}`,
      }));

      if (
        this.devices.length > 0 &&
        !this.devices.some((d) => d.deviceId === this.selectedDeviceId)
      ) {
        this.selectedDeviceId = this.devices[0].deviceId;
      }
      this.emitSnapshot();
      return this.devices;
    } catch {
      return this.devices;
    }
  }

  public async startMonitoring(deviceIdOverride?: string): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.phase = 'error';
      this.errorMessage =
        typeof window !== 'undefined' && !window.isSecureContext
          ? 'Camera access requires HTTPS (or localhost).'
          : 'This browser does not support camera access (getUserMedia).';
      this.statusMessage = 'Camera unavailable';
      this.emitSnapshot();
      return;
    }

    // Clean up any existing stream cleanly before starting a new one
    this.stopStreamOnly();
    if (this.loopTimer !== null) {
      clearTimeout(this.loopTimer);
      this.loopTimer = null;
    }

    const targetDeviceId = deviceIdOverride ?? this.selectedDeviceId;
    this.errorMessage = null;

    // 1. Load ONNX model once if not already loaded
    if (!this.detector.isLoaded) {
      this.phase = 'loading_model';
      this.statusMessage = `Downloading & initializing ${this.detector.activeModelName}…`;
      this.emitSnapshot();
      try {
        this.executionProvider = await this.detector.load((msg) => {
          this.statusMessage = msg;
          this.emitSnapshot();
        });
      } catch (err) {
        this.phase = 'error';
        this.errorMessage =
          err instanceof Error
            ? `AI model failed to load: ${err.message}`
            : 'AI model failed to load in this browser.';
        this.statusMessage = 'Model load failed';
        this.emitSnapshot();
        return;
      }
    }

    // 2. Request visitor camera permission & video stream
    this.phase = 'requesting_camera';
    this.statusMessage = 'Requesting camera permission…';
    this.emitSnapshot();

    const isMobile = isMobileViewport();
    // YOLO26 letterboxes to 640x640, so capturing 640x480 on mobile eliminates
    // up to 6x wasted pixel copies/memory with zero loss in detection accuracy.
    const sizeConstraints: MediaTrackConstraints = isMobile
      ? { width: { ideal: 640, max: 960 }, height: { ideal: 480, max: 720 }, frameRate: { ideal: 15, max: 24 } }
      : { width: { ideal: 1280, max: 1920 }, height: { ideal: 720, max: 1080 } };

    const videoConstraints: MediaTrackConstraints = targetDeviceId
      ? {
          deviceId: { exact: targetDeviceId },
          ...sizeConstraints,
        }
      : {
          facingMode: { ideal: 'environment' },
          ...sizeConstraints,
        };

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });
      } catch (err) {
        // Fallback if a saved deviceId no longer exists
        if (
          targetDeviceId &&
          err instanceof Error &&
          (err.name === 'OverconstrainedError' || err.name === 'NotFoundError')
        ) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          });
        } else {
          throw err;
        }
      }

      this.stream = stream;

      // Listen for physical camera disconnect / permission revoke
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.addEventListener('ended', () => {
          if (this.isMonitoring) {
            this.handleCameraDisconnected();
          }
        });
      }

      // Now that permission is granted, refresh labels
      await this.refreshDevices();
      const activeSettings = videoTrack?.getSettings();
      if (activeSettings?.deviceId) {
        this.selectedDeviceId = activeSettings.deviceId;
      }

      // Attach to hidden video element
      const video = document.createElement('video');
      video.playsInline = true;
      video.muted = true;
      video.autoplay = true;
      video.srcObject = stream;
      await video.play();
      this.videoEl = video;

      if (!this.captureCanvas) {
        this.captureCanvas = document.createElement('canvas');
        this.captureCtx = this.captureCanvas.getContext('2d');
      }

      // 3. Start isolated session
      this.tracker.reset();
      this.analytics.reset();
      this.frameSeq = 0;
      this.fpsWindow = [];
      this.sessionId = generateSessionId();
      localBrowserHistory.startSession(this.sessionId);

      this.isMonitoring = true;
      this.phase = 'running';
      this.statusMessage = 'Monitoring live camera feed.';
      this.emitSnapshot();

      this.emitState('STARTING', 'CONNECTED', 'Initial frame acquired, starting detection…', [], 0, 0, true, false);
      this.scheduleNextTick(0);
    } catch (err) {
      this.stopStreamOnly();
      this.isMonitoring = false;
      this.phase = 'error';
      this.errorMessage = formatCameraError(err);
      this.statusMessage = 'Camera unavailable';
      this.emitSnapshot();
    }
  }

  public stopMonitoring(): void {
    if (!this.isMonitoring && !this.stream) {
      return;
    }

    this.phase = 'stopping';
    this.isMonitoring = false;
    if (this.loopTimer !== null) {
      clearTimeout(this.loopTimer);
      this.loopTimer = null;
    }

    this.stopStreamOnly();

    if (this.sessionId) {
      this.emitState('STOPPING', 'OFFLINE', 'Monitoring stopped by user.', [], 0, 0, true, false);
      localBrowserHistory.closeSession(this.sessionId, 'STOPPED');
    }

    this.clearLatestFrame();
    this.callbacks.onFrame?.(null);
    this.callbacks.onTracks?.(null);

    this.phase = 'idle';
    this.statusMessage = 'Monitoring stopped. Click Start Monitoring to begin again.';
    this.emitSnapshot();
  }

  public resetSession(): void {
    if (!this.isMonitoring) return;

    if (this.sessionId) {
      localBrowserHistory.closeSession(this.sessionId, 'STOPPED');
    }

    this.tracker.reset();
    this.analytics.reset();
    this.frameSeq = 0;
    this.fpsWindow = [];
    this.sessionId = generateSessionId();
    localBrowserHistory.startSession(this.sessionId);
    this.callbacks.onTracks?.(null);
    this.statusMessage = 'Session reset. Monitoring live camera feed.';
    this.emitSnapshot();
  }

  public async dispose(): Promise<void> {
    this.stopMonitoring();
    if (this.boundVisibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.boundVisibilityHandler);
      this.boundVisibilityHandler = null;
    }
    if (
      this.boundDeviceChangeHandler &&
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices?.removeEventListener
    ) {
      navigator.mediaDevices.removeEventListener('devicechange', this.boundDeviceChangeHandler);
      this.boundDeviceChangeHandler = null;
    }
    // Intentionally keep sharedDetector alive across Live <-> History route switches
    // so the ONNX model session is never re-downloaded or re-compiled unnecessarily.
  }

  private handleCameraDisconnected(): void {
    this.isMonitoring = false;
    if (this.loopTimer !== null) {
      clearTimeout(this.loopTimer);
      this.loopTimer = null;
    }
    this.stopStreamOnly();

    if (this.sessionId) {
      this.emitState(
        'OFFLINE',
        'OFFLINE',
        'Camera disconnected unexpectedly.',
        [],
        0,
        0,
        false,
        true
      );
      localBrowserHistory.closeSession(this.sessionId, 'FAILED');
    }

    this.phase = 'error';
    this.errorMessage = 'Camera was disconnected. Reconnect your camera and click Start Monitoring.';
    this.statusMessage = 'Camera disconnected';
    this.emitSnapshot();
  }

  private stopStreamOnly(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore
        }
      }
      this.stream = null;
    }
    if (this.videoEl) {
      try {
        this.videoEl.pause();
        this.videoEl.srcObject = null;
      } catch {
        // Ignore
      }
      this.videoEl = null;
    }
  }

  private clearLatestFrame(): void {
    if (this.lastFrameObj) {
      try {
        this.lastFrameObj.bitmap.close();
      } catch {
        // Ignore
      }
      this.lastFrameObj = null;
    }
  }

  private scheduleNextTick(delayMs: number): void {
    if (!this.isMonitoring) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (this.loopTimer !== null) clearTimeout(this.loopTimer);
    this.loopTimer = setTimeout(() => {
      this.loopTimer = null;
      void this.tick();
    }, delayMs);
  }

  private async tick(): Promise<void> {
    if (!this.isMonitoring || this.isProcessingFrame) return;
    if (!this.videoEl || this.videoEl.readyState < 2) {
      this.scheduleNextTick(100);
      return;
    }
    if (typeof document !== 'undefined' && document.hidden) return;

    this.isProcessingFrame = true;
    const tickStart = performance.now();

    try {
      const width = this.videoEl.videoWidth;
      const height = this.videoEl.videoHeight;
      if (!width || !height || !this.captureCanvas || !this.captureCtx) {
        this.scheduleNextTick(100);
        return;
      }

      // Snapshot current video frame to canvas so detection & display match identically
      if (this.captureCanvas.width !== width || this.captureCanvas.height !== height) {
        this.captureCanvas.width = width;
        this.captureCanvas.height = height;
      }
      this.captureCtx.drawImage(this.videoEl, 0, 0, width, height);

      // Run real YOLO26 ONNX detection
      const { detections, inferenceMs } = await this.detector.detect(this.captureCanvas);
      this.lastInferenceMs = inferenceMs;

      if (!this.isMonitoring) return;

      // Run ByteTrack multi-object tracking
      const tracks = this.tracker.update(detections);
      this.frameSeq++;
      const nowSec = Date.now() / 1000;

      // Update FPS rolling window
      this.fpsWindow.push(nowSec);
      while (this.fpsWindow.length > 15 || (this.fpsWindow.length > 1 && nowSec - this.fpsWindow[0] > 5)) {
        this.fpsWindow.shift();
      }
      const span =
        this.fpsWindow.length > 1
          ? Math.max(0.1, this.fpsWindow[this.fpsWindow.length - 1] - this.fpsWindow[0])
          : 1;
      const fps = this.fpsWindow.length > 1 ? (this.fpsWindow.length - 1) / span : 0;

      // Create ImageBitmap for ObservationCanvas
      const bitmap = await createImageBitmap(this.captureCanvas);
      if (!this.isMonitoring) {
        try { bitmap.close(); } catch { /* noop */ }
        return;
      }

      this.clearLatestFrame();
      const frameStore: FrameDataStore = {
        captureId: this.frameSeq,
        captureTs: nowSec,
        width,
        height,
        cacheControl: 'no-store',
        receivedAt: Date.now(),
        bitmap,
      };
      this.lastFrameObj = frameStore;
      this.callbacks.onFrame?.(frameStore);

      const tracksPacket: TracksPacket = {
        frame_id: this.frameSeq,
        timestamp: nowSec,
        tracks,
      };
      this.callbacks.onTracks?.(tracksPacket, this.sessionId ?? undefined);

      // Throttle React semantic store updates on mobile (~3 Hz max) while canvas
      // still paints every completed inference immediately.
      const nowMs = Date.now();
      const semanticMinMs = isMobileViewport() ? 330 : 120;
      if (this.frameSeq === 1 || nowMs - this.lastSemanticEmitMs >= semanticMinMs) {
        this.lastSemanticEmitMs = nowMs;
        this.emitState(
          'LIVE',
          'CONNECTED',
          `On-device ${this.executionProvider.toUpperCase()} inference active`,
          tracks,
          detections.length,
          fps,
          true,
          false
        );
        this.emitSnapshot();
      }
    } catch (err) {
      console.error('[BrowserCameraService] Inference error:', err);
      this.emitState(
        'DEGRADED',
        'CONNECTED',
        'Detection inference error on current frame.',
        [],
        0,
        0,
        false,
        false,
        true
      );
    } finally {
      this.isProcessingFrame = false;
      if (this.isMonitoring) {
        const elapsed = performance.now() - tickStart;
        const mobile = isMobileViewport();
        // Adaptive pacing: give the main thread breathing room proportional to actual
        // inference duration so slow Android devices stay responsive and cool.
        const minLoopMs =
          this.executionProvider === 'webgpu'
            ? mobile
              ? 160
              : 100
            : mobile
            ? 350
            : 220;
        const coolDownMs = mobile ? Math.min(400, Math.round(this.lastInferenceMs * 0.25)) : 16;
        const delay = Math.max(coolDownMs, minLoopMs - elapsed);
        this.scheduleNextTick(delay);
      }
    }
  }

  private emitState(
    systemState: SystemState,
    cameraState: CameraHealthState,
    reason: string,
    tracks: TracksPacket['tracks'],
    detectionsCount: number,
    fps: number,
    isHealthy: boolean,
    cameraOffline: boolean,
    detectionFailed = false
  ): void {
    const nowSec = Date.now() / 1000;
    const { counts, occupancy, crowd, alerts } = this.analytics.update(tracks, nowSec, {
      cameraOffline,
      detectionFailed,
    });

    const packet: LiveStatePacket = {
      schema_version: 1,
      timestamp: nowSec,
      session_id: this.sessionId ?? 'browser-idle',
      frame_id: this.frameSeq,
      system_state: systemState,
      camera_state: cameraState,
      performance: {
        processing_fps: Math.round(fps * 10) / 10,
        inference_latency_ms: Math.round(this.lastInferenceMs * 10) / 10,
        frame_age_ms: 0,
      },
      vision: {
        person_detection: detectionFailed ? 'ERROR' : 'OK',
        face_detection: 'OK',
        tracking: 'OK',
      },
      counts,
      occupancy,
      crowd,
      alerts,
      status_reason: reason,
      is_healthy: isHealthy,
      is_frozen: false,
      detections_count: detectionsCount,
      tracks_count: tracks.length,
      faces_count: 0,
      queue_people: 0,
    };

    if (this.sessionId && systemState === 'LIVE') {
      localBrowserHistory.recordPacket(packet);
    }

    this.callbacks.onLiveState?.(packet);
  }

  private emitSnapshot(): void {
    this.callbacks.onSnapshotChange?.(this.getSnapshot());
  }
}
