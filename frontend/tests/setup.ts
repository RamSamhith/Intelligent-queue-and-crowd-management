/**
 * setup.ts
 *
 * Vitest environment setup.
 */

import '@testing-library/jest-dom';

// Polyfill createImageBitmap for jsdom environment if missing
if (typeof window !== 'undefined' && !window.createImageBitmap) {
  window.createImageBitmap = async () => {
    return {
      width: 640,
      height: 480,
      close: () => {},
    } as unknown as ImageBitmap;
  };
}

// Polyfill ResizeObserver
if (typeof window !== 'undefined' && !window.ResizeObserver) {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// Polyfill window.matchMedia
if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
}

// Polyfill Canvas 2D context for jsdom
if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = function (contextType: string) {
    if (contextType === '2d') {
      return {
        canvas: null as unknown as HTMLCanvasElement,
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        fillRect: () => {},
        strokeRect: () => {},
        drawImage: () => {},
        measureText: () => ({ width: 40 }),
        fillText: () => {},
        beginPath: () => {},
        closePath: () => {},
        stroke: () => {},
        fill: () => {},
        arc: () => {},
      } as unknown as CanvasRenderingContext2D;
    }
    return null;
  } as unknown as typeof HTMLCanvasElement.prototype.getContext;
}
