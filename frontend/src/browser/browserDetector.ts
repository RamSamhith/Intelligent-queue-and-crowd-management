/**
 * browserDetector.ts
 *
 * Client-side YOLO26 ONNX Runtime Web person detector.
 * Loads VisionQueue's real end-to-end ONNX model (`yolo26n.onnx`, [1,3,640,640] -> [1,300,6])
 * using the compact WebAssembly (WASM) backend (`onnxruntime-web/wasm`) for broad
 * compatibility across Android Chrome, iOS Safari, Firefox, and desktop browsers
 * without requiring the 28 MB JSEP/WebGPU runtime artifact.
 *
 * Matches the preprocessing and postprocessing of visionqueue/detection/detector.py:
 *   - Aspect-preserving letterbox resize with gray (114, 114, 114) padding
 *   - RGB normalization to [0, 1], CHW layout, float32 batch tensor
 *   - Class 0 (person) filtering, confidence thresholding, un-letterbox & boundary clipping
 */

import * as ort from 'onnxruntime-web/wasm';
import { BrowserDetection, ExecutionProviderName, LetterboxMeta } from './types';

export interface BrowserDetectorOptions {
  modelUrl?: string;
  inputSize?: number;
  confidenceThreshold?: number;
  personClassId?: number;
}

// Precomputed uint8 -> float32 [0, 1] normalization LUT to eliminate ~1.2M
// floating-point multiplications per frame during mobile preprocessing.
const NORM_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  NORM_LUT[i] = i / 255;
}

const DEFAULT_INPUT_SIZE = 640;
const DEFAULT_CONF_THRESHOLD = 0.25;
const PERSON_CLASS_ID = 0;

export function getDefaultModelUrl(): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalized = base.endsWith('/') ? base : `${base}/`;
  return `${normalized}models/yolo26n.onnx`;
}

export function getDefaultWasmBaseUrl(): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalized = base.endsWith('/') ? base : `${base}/`;
  return `${normalized}ort/`;
}

/**
 * Pure postprocessing helper (exported for unit testing).
 * Decodes YOLO26 end-to-end output `[1, N, 6]` into original-frame detections.
 */
export function postprocessYolo26End2End(
  rawData: Float32Array | number[],
  meta: LetterboxMeta,
  confidenceThreshold: number = DEFAULT_CONF_THRESHOLD,
  personClassId: number = PERSON_CLASS_ID
): BrowserDetection[] {
  const detections: BrowserDetection[] = [];
  const stride = 6;
  const rows = Math.floor(rawData.length / stride);

  for (let i = 0; i < rows; i++) {
    const base = i * stride;
    const rx1 = rawData[base];
    const ry1 = rawData[base + 1];
    const rx2 = rawData[base + 2];
    const ry2 = rawData[base + 3];
    const conf = rawData[base + 4];
    const cls = Math.round(rawData[base + 5]);

    if (!Number.isFinite(conf) || !Number.isFinite(rx1) || !Number.isFinite(ry1) || !Number.isFinite(rx2) || !Number.isFinite(ry2)) {
      continue;
    }
    if (conf < confidenceThreshold) continue;
    if (cls !== personClassId) continue;

    const x1 = Math.max(0, Math.min(meta.origWidth, (rx1 - meta.padLeft) / meta.scale));
    const y1 = Math.max(0, Math.min(meta.origHeight, (ry1 - meta.padTop) / meta.scale));
    const x2 = Math.max(0, Math.min(meta.origWidth, (rx2 - meta.padLeft) / meta.scale));
    const y2 = Math.max(0, Math.min(meta.origHeight, (ry2 - meta.padTop) / meta.scale));

    if (x2 <= x1 || y2 <= y1) continue;

    detections.push({
      bbox: [
        Math.round(x1 * 100) / 100,
        Math.round(y1 * 100) / 100,
        Math.round(x2 * 100) / 100,
        Math.round(y2 * 100) / 100,
      ],
      confidence: Math.round(conf * 10000) / 10000,
      classId: cls,
    });
  }

  return detections;
}

const MODEL_CACHE_NAME = 'visionqueue-models-v1';

/**
 * Fetch the ONNX model using the browser Cache API when available so repeat
 * visits, reloads, and session restarts avoid re-downloading the 9.48 MB file.
 */
async function fetchModelBytesCached(
  modelUrl: string,
  onProgress?: (msg: string) => void
): Promise<ArrayBuffer> {
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(MODEL_CACHE_NAME);
      const cached = await cache.match(modelUrl);
      if (cached) {
        onProgress?.('Loaded cached AI model — initializing runtime…');
        return await cached.arrayBuffer();
      }
      const response = await fetch(modelUrl);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} while downloading ${modelUrl}`);
      }
      await cache.put(modelUrl, response.clone());
      return await response.arrayBuffer();
    } catch {
      // Fall through to plain fetch if Cache API is blocked (e.g. private mode)
    }
  }

  const response = await fetch(modelUrl);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} while downloading ${modelUrl}`);
  }
  return await response.arrayBuffer();
}

export class BrowserPersonDetector {
  private readonly modelUrl: string;
  private readonly inputSize: number;
  private confidenceThreshold: number;
  private readonly personClassId: number;

  private session: ort.InferenceSession | null = null;
  private loadPromise: Promise<ExecutionProviderName> | null = null;
  private modelBytesCache: ArrayBuffer | null = null;
  private inputName: string = 'images';
  private outputName: string = 'output0';
  private provider: ExecutionProviderName = 'none';

  // Reusable preprocessing canvas and tensor buffer
  private workCanvas: HTMLCanvasElement | null = null;
  private workCtx: CanvasRenderingContext2D | null = null;
  private tensorBuffer: Float32Array;

  constructor(options: BrowserDetectorOptions = {}) {
    this.modelUrl = options.modelUrl ?? getDefaultModelUrl();
    this.inputSize = options.inputSize ?? DEFAULT_INPUT_SIZE;
    this.confidenceThreshold = options.confidenceThreshold ?? DEFAULT_CONF_THRESHOLD;
    this.personClassId = options.personClassId ?? PERSON_CLASS_ID;
    this.tensorBuffer = new Float32Array(3 * this.inputSize * this.inputSize);
  }

  public get activeProvider(): ExecutionProviderName {
    return this.provider;
  }

  public get activeModelName(): string {
    return this.modelUrl.split('/').pop() ?? 'yolo26n.onnx';
  }

  public get isLoaded(): boolean {
    return this.session !== null;
  }

  public setConfidenceThreshold(value: number): void {
    if (Number.isFinite(value) && value >= 0.05 && value <= 0.95) {
      this.confidenceThreshold = value;
    }
  }

  public async load(onProgress?: (msg: string) => void): Promise<ExecutionProviderName> {
    if (this.session) return this.provider;
    if (this.loadPromise) return this.loadPromise;

    this.loadPromise = this.doLoad(onProgress).finally(() => {
      this.loadPromise = null;
    });
    return this.loadPromise;
  }

  private async doLoad(onProgress?: (msg: string) => void): Promise<ExecutionProviderName> {
    // Configure self-hosted WASM runtime with explicit file paths so ORT
    // never attempts to fetch missing JSEP/WebGPU WASM binaries (which caused
    // `initWasm()` to fail on Cloudflare Pages and poison subsequent retries).
    const wasmBase = getDefaultWasmBaseUrl();
    ort.env.wasm.wasmPaths = {
      mjs: `${wasmBase}ort-wasm-simd-threaded.mjs`,
      wasm: `${wasmBase}ort-wasm-simd-threaded.wasm`,
    };
    // Single-threaded WASM works everywhere (Android Chrome, iOS Safari, Firefox,
    // desktop) without requiring COOP/COEP SharedArrayBuffer headers.
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;

    if (!this.modelBytesCache) {
      onProgress?.(`Downloading ${this.activeModelName} (cached for repeat visits)…`);
      this.modelBytesCache = await fetchModelBytesCached(this.modelUrl, onProgress);
    }
    const modelBytes = this.modelBytesCache;

    onProgress?.(`Initializing ${this.activeModelName} with WebAssembly (WASM)…`);

    let session: ort.InferenceSession;
    try {
      session = await ort.InferenceSession.create(
        new Uint8Array(modelBytes),
        {
          executionProviders: ['wasm'],
          graphOptimizationLevel: 'all',
        }
      );
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(`Unable to initialize ONNX Runtime Web (${detail}).`);
    }

    this.session = session;
    this.inputName = session.inputNames[0] ?? 'images';
    this.outputName = session.outputNames[0] ?? 'output0';
    this.provider = 'wasm';

    // Free JS copy of model weights once session is compiled in runtime memory
    this.modelBytesCache = null;

    if (typeof document !== 'undefined' && !this.workCanvas) {
      this.workCanvas = document.createElement('canvas');
      this.workCanvas.width = this.inputSize;
      this.workCanvas.height = this.inputSize;
      this.workCtx = this.workCanvas.getContext('2d', { willReadFrequently: true });
    }

    return 'wasm';
  }

  public async detect(
    source: HTMLVideoElement | HTMLCanvasElement | ImageBitmap
  ): Promise<{ detections: BrowserDetection[]; inferenceMs: number }> {
    if (!this.session || !this.workCtx || !this.workCanvas) {
      throw new Error('BrowserPersonDetector is not loaded.');
    }

    const origWidth =
      source instanceof HTMLVideoElement ? source.videoWidth : source.width;
    const origHeight =
      source instanceof HTMLVideoElement ? source.videoHeight : source.height;

    if (!origWidth || !origHeight) {
      return { detections: [], inferenceMs: 0 };
    }

    const meta = this.preprocess(source, origWidth, origHeight);
    const inputTensor = new ort.Tensor('float32', this.tensorBuffer, [
      1,
      3,
      this.inputSize,
      this.inputSize,
    ]);

    const t0 = performance.now();
    let results: ort.InferenceSession.OnnxValueMapType;
    try {
      results = await this.session.run({ [this.inputName]: inputTensor });
    } finally {
      if (typeof (inputTensor as { dispose?: () => void }).dispose === 'function') {
        try {
          (inputTensor as { dispose: () => void }).dispose();
        } catch {
          // Ignore disposal errors
        }
      }
    }
    const inferenceMs = performance.now() - t0;

    const outputTensor = results[this.outputName];
    const data = outputTensor?.data as Float32Array | undefined;
    const detections = data
      ? postprocessYolo26End2End(
          data,
          meta,
          this.confidenceThreshold,
          this.personClassId
        )
      : [];

    // Explicitly dispose ONNX output tensors (critical on mobile WebGPU to avoid GPU memory leaks)
    for (const tensor of Object.values(results)) {
      if (tensor && typeof (tensor as { dispose?: () => void }).dispose === 'function') {
        try {
          (tensor as { dispose: () => void }).dispose();
        } catch {
          // Ignore disposal errors
        }
      }
    }

    return { detections, inferenceMs };
  }

  public async dispose(): Promise<void> {
    if (this.session) {
      try {
        await this.session.release();
      } catch {
        // Ignore release errors during teardown
      }
      this.session = null;
    }
    this.provider = 'none';
  }

  private preprocess(
    source: HTMLVideoElement | HTMLCanvasElement | ImageBitmap,
    origWidth: number,
    origHeight: number
  ): LetterboxMeta {
    const size = this.inputSize;
    const scale = Math.min(size / origHeight, size / origWidth);
    const newW = Math.round(origWidth * scale);
    const newH = Math.round(origHeight * scale);
    const padLeft = Math.floor((size - newW) / 2);
    const padTop = Math.floor((size - newH) / 2);

    const ctx = this.workCtx!;
    // Letterbox fill matching OpenCV (114, 114, 114)
    ctx.fillStyle = 'rgb(114, 114, 114)';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(source, 0, 0, origWidth, origHeight, padLeft, padTop, newW, newH);

    const imgData = ctx.getImageData(0, 0, size, size).data;
    const area = size * size;
    const buf = this.tensorBuffer;
    const area2 = area * 2;

    // RGBA -> RGB float32 CHW [0, 1] using precomputed LUT
    for (let i = 0; i < area; i++) {
      const p = i << 2;
      buf[i] = NORM_LUT[imgData[p]];
      buf[area + i] = NORM_LUT[imgData[p + 1]];
      buf[area2 + i] = NORM_LUT[imgData[p + 2]];
    }

    return { scale, padLeft, padTop, origWidth, origHeight };
  }
}
