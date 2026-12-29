/**
 * types.ts
 *
 * Type definitions for VisionQueue browser-side computer vision pipeline.
 */

export interface BrowserDetection {
  bbox: [number, number, number, number]; // [x1, y1, x2, y2] in original frame pixels
  confidence: number;
  classId: number;
}

export interface BrowserCameraDevice {
  deviceId: string;
  label: string;
}

export type BrowserPipelinePhase =
  | 'idle'
  | 'loading_model'
  | 'requesting_camera'
  | 'running'
  | 'stopping'
  | 'error';

export type ExecutionProviderName = 'webgpu' | 'wasm' | 'none';

export interface BrowserCameraSnapshot {
  phase: BrowserPipelinePhase;
  statusMessage: string;
  errorMessage: string | null;
  executionProvider: ExecutionProviderName;
  activeModel: string;
  devices: BrowserCameraDevice[];
  selectedDeviceId: string;
  isMonitoring: boolean;
  confidenceThreshold: number;
  sessionId: string | null;
  lastInferenceMs: number;
  framesProcessed: number;
}

export interface LetterboxMeta {
  scale: number;
  padLeft: number;
  padTop: number;
  origWidth: number;
  origHeight: number;
}
