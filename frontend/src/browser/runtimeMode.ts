/**
 * runtimeMode.ts
 *
 * Determines whether the frontend connects to a local FastAPI backend
 * ('backend' mode) or runs the VisionQueue CV pipeline directly inside the
 * visitor's browser using ONNX Runtime Web and getUserMedia ('browser' mode).
 *
 * - Default in local development (`npm run dev`): 'backend' (preserves `python run.py` workflow).
 * - Public GitHub Pages / static builds set `VITE_RUNTIME_MODE=browser`.
 */

export type RuntimeMode = 'backend' | 'browser';

export function getRuntimeMode(): RuntimeMode {
  const configured = (import.meta.env.VITE_RUNTIME_MODE ?? '').toLowerCase().trim();
  if (configured === 'browser') return 'browser';
  if (configured === 'backend') return 'backend';

  // Auto-detect static hosting (e.g. GitHub Pages, Netlify, Cloudflare Pages)
  // when no explicit mode is injected.
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (
      host.endsWith('.github.io') ||
      host.endsWith('.pages.dev') ||
      host.endsWith('.netlify.app') ||
      host.endsWith('.vercel.app')
    ) {
      return 'browser';
    }
  }

  return 'backend';
}

export function isBrowserMode(): boolean {
  return getRuntimeMode() === 'browser';
}
