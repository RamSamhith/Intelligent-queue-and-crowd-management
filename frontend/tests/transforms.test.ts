import { describe, it, expect } from 'vitest';
import {
  calculateContainFit,
  transformBBoxToCanvas,
  isPointInBBox,
} from '../src/rendering/transforms';

describe('transforms and contain-fit', () => {
  it('correctly calculates contain-fit for 4:3 source into 16:9 container (letterbox pillars)', () => {
    // 640x480 (4:3) into 1920x1080 (16:9)
    const fit = calculateContainFit(640, 480, 1920, 1080, 1);
    expect(fit.scale).toBe(1080 / 480); // 2.25
    expect(fit.dispH).toBe(1080);
    expect(fit.dispW).toBe(640 * 2.25); // 1440
    expect(fit.offY).toBe(0);
    expect(fit.offX).toBe((1920 - 1440) / 2); // 240px pillar on left & right
    expect(fit.canvasWidth).toBe(1920);
    expect(fit.canvasHeight).toBe(1080);
  });

  it('correctly calculates contain-fit for 16:9 source into 4:3 container (letterbox bars)', () => {
    // 1920x1080 (16:9) into 800x600 (4:3)
    const fit = calculateContainFit(1920, 1080, 800, 600, 1);
    expect(fit.scale).toBe(800 / 1920); // 0.416666...
    expect(fit.dispW).toBe(800);
    expect(fit.dispH).toBe(1080 * (800 / 1920)); // 450
    expect(fit.offX).toBe(0);
    expect(fit.offY).toBe((600 - 450) / 2); // 75px bar on top & bottom
  });

  it('handles arbitrary dimensions and zero dimensions safely', () => {
    const zeroFit = calculateContainFit(0, 0, 800, 600, 1);
    expect(zeroFit.scale).toBe(1);
    expect(zeroFit.canvasWidth).toBe(0);

    const arbFit = calculateContainFit(1000, 500, 750, 600, 1);
    expect(arbFit.scale).toBe(750 / 1000); // 0.75
    expect(arbFit.dispW).toBe(750);
    expect(arbFit.dispH).toBe(375);
  });

  it('scales internal canvas dimensions and boxes with DPR (devicePixelRatio)', () => {
    // 640x480 into 800x600 with DPR = 2
    const fit = calculateContainFit(640, 480, 800, 600, 2);
    expect(fit.dpr).toBe(2);
    expect(fit.canvasWidth).toBe(1600);
    expect(fit.canvasHeight).toBe(1200);

    // Box at [100, 100, 200, 200]
    const rendered = transformBBoxToCanvas([100, 100, 200, 200], fit);
    // scale = 600/480 = 1.25. dispW = 640*1.25 = 800. offX = 0, offY = 0.
    // X = (100 * 1.25 + 0) * 2 = 250
    // Y = (100 * 1.25 + 0) * 2 = 250
    // W = 100 * 1.25 * 2 = 250
    // H = 100 * 1.25 * 2 = 250
    expect(rendered.x).toBe(250);
    expect(rendered.y).toBe(250);
    expect(rendered.width).toBe(250);
    expect(rendered.height).toBe(250);
  });

  it('supports mid-session dimension changes seamlessly', () => {
    // Initial 640x480
    const fit1 = calculateContainFit(640, 480, 1000, 1000, 1);
    // Camera switches mid-stream to 1280x720
    const fit2 = calculateContainFit(1280, 720, 1000, 1000, 1);

    expect(fit1.scale).toBe(1000 / 640);
    expect(fit2.scale).toBe(1000 / 1280);

    const box = [100, 100, 300, 300] as [number, number, number, number];
    const r1 = transformBBoxToCanvas(box, fit1);
    const r2 = transformBBoxToCanvas(box, fit2);

    expect(r1.width).not.toBe(r2.width);
  });

  it('accurately hit-tests point inside source bounding box', () => {
    const fit = calculateContainFit(640, 480, 640, 480, 1);
    const bbox = [50, 50, 150, 150] as [number, number, number, number];

    // Inside
    expect(isPointInBBox(100, 100, bbox, fit)).toBe(true);
    // Outside left
    expect(isPointInBBox(40, 100, bbox, fit)).toBe(false);
    // Outside bottom
    expect(isPointInBBox(100, 160, bbox, fit)).toBe(false);
  });
});
