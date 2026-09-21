/**
 * transforms.ts
 *
 * Exact contain-fit coordinate transformations for Canvas 2D observation view.
 * Handles arbitrary source frame aspect ratios (4:3, 16:9, etc.), DPR scaling,
 * letterbox offsets, and hit testing.
 */

export interface ContainFitResult {
  scale: number;
  dispW: number;
  dispH: number;
  offX: number;
  offY: number;
  dpr: number;
  canvasWidth: number;
  canvasHeight: number;
}

export interface RenderedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Calculates letterboxed contain-fit metrics for canvas rendering.
 */
export function calculateContainFit(
  srcW: number,
  srcH: number,
  cssW: number,
  cssH: number,
  dpr: number = 1
): ContainFitResult {
  if (srcW <= 0 || srcH <= 0 || cssW <= 0 || cssH <= 0) {
    return {
      scale: 1,
      dispW: 0,
      dispH: 0,
      offX: 0,
      offY: 0,
      dpr: Math.max(1, dpr),
      canvasWidth: 0,
      canvasHeight: 0,
    };
  }

  const effectiveDpr = Math.max(1, dpr);
  const scale = Math.min(cssW / srcW, cssH / srcH);
  const dispW = srcW * scale;
  const dispH = srcH * scale;
  const offX = (cssW - dispW) / 2;
  const offY = (cssH - dispH) / 2;

  const canvasWidth = Math.round(cssW * effectiveDpr);
  const canvasHeight = Math.round(cssH * effectiveDpr);

  return {
    scale,
    dispW,
    dispH,
    offX,
    offY,
    dpr: effectiveDpr,
    canvasWidth,
    canvasHeight,
  };
}

/**
 * Transforms source frame pixel bbox [x1, y1, x2, y2] to internal canvas pixel coordinates.
 */
export function transformBBoxToCanvas(
  bbox: [number, number, number, number],
  fit: ContainFitResult
): RenderedBox {
  const [x1, y1, x2, y2] = bbox;
  const { scale, offX, offY, dpr } = fit;

  const x = (x1 * scale + offX) * dpr;
  const y = (y1 * scale + offY) * dpr;
  const width = (x2 - x1) * scale * dpr;
  const height = (y2 - y1) * scale * dpr;

  return { x, y, width, height };
}

/**
 * Tests if CSS pixel coordinates (e.g. from mouse event) fall inside a source bbox [x1, y1, x2, y2].
 */
export function isPointInBBox(
  cssX: number,
  cssY: number,
  bbox: [number, number, number, number],
  fit: ContainFitResult
): boolean {
  const { scale, offX, offY } = fit;
  if (scale <= 0) return false;

  const srcX = (cssX - offX) / scale;
  const srcY = (cssY - offY) / scale;

  const [x1, y1, x2, y2] = bbox;
  return srcX >= x1 && srcX <= x2 && srcY >= y1 && srcY <= y2;
}
