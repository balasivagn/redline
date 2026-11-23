/**
 * Region-shot compositing: canvas ops for crop + per-stroke color/width/geometry, and the
 * document→image coordinate mapping including scroll.
 */
import { describe, expect, it } from 'vitest';
import { makeStroke } from '../../../core/markup';
import { captureRegionShot, compositeRegion, drawStrokeOn, regionFileName } from './region-shot';
import type { RegionCrop } from '../../../core/markup';
import type { Rect } from '../../../core/schema';

/** Recording 2D context — enough of the API for drawStrokeOn/compositeRegion. */
function fakeCtx() {
  const calls: unknown[][] = [];
  const rec = (name: string) => (...args: unknown[]) => calls.push([name, ...args]);
  const ctx = {
    calls,
    strokeStyle: '',
    lineWidth: 0,
    lineCap: '',
    lineJoin: '',
    beginPath: rec('beginPath'),
    moveTo: rec('moveTo'),
    lineTo: rec('lineTo'),
    quadraticCurveTo: rec('quadraticCurveTo'),
    stroke: rec('stroke'),
    drawImage: rec('drawImage'),
  };
  return ctx as unknown as CanvasRenderingContext2D & { calls: unknown[][] };
}

const IDENTITY_CROP: RegionCrop = {
  crop: { x: 0, y: 0, width: 400, height: 300 },
  outWidth: 400,
  outHeight: 300,
  mapX: (v) => v,
  mapY: (v) => v,
  pxPerCss: 1,
  deviceScale: 1,
};

describe('capture view coherence', () => {
  for (const property of ['scrollY', 'innerWidth', 'devicePixelRatio'] as const) {
    it(`rejects ${property} drift before compositing stale coordinates`, async () => {
      const prior = window[property];
      try {
        await expect(captureRegionShot(document.createElement('div'), { x: 10, y: 10, width: 100, height: 100 }, [], {
          capture: async () => {
            Object.defineProperty(window, property, { configurable: true, value: prior + 1 });
            return { shotId: 's', width: 100, height: 100 };
          },
        })).rejects.toThrow('page view changed');
      } finally {
        Object.defineProperty(window, property, { configurable: true, value: prior });
      }
    });
  }
});

describe('drawStrokeOn', () => {
  it('honours per-stroke color and scaled width', () => {
    const ctx = fakeCtx();
    const s = makeStroke('pen', '#30a46c', 4, [{ x: 0, y: 0 }, { x: 10, y: 10 }], 'a');
    drawStrokeOn(ctx, s, (p) => p, 2);
    expect(ctx.strokeStyle).toBe('#30a46c');
    expect(ctx.lineWidth).toBe(8);
  });

  it('smooths pen freehand with quadratics, arrows stay straight', () => {
    const ctx = fakeCtx();
    const pen = makeStroke('pen', '#fff', 2, [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }], 'p');
    drawStrokeOn(ctx, pen, (p) => p, 1);
    expect(ctx.calls.some((c) => c[0] === 'quadraticCurveTo')).toBe(true);

    const ctx2 = fakeCtx();
    const arrow = makeStroke('arrow', '#fff', 2, [{ x: 0, y: 0 }, { x: 50, y: 0 }], 'a');
    drawStrokeOn(ctx2, arrow, (p) => p, 1);
    expect(ctx2.calls.every((c) => c[0] !== 'quadraticCurveTo')).toBe(true);
    // shaft + head chevron = two stroked subpaths
    expect(ctx2.calls.filter((c) => c[0] === 'stroke')).toHaveLength(2);
  });
});

describe('compositeRegion', () => {
  it('cuts the region crop from the image, then draws intersecting strokes only', () => {
    const ctx = fakeCtx();
    const img = {} as CanvasImageSource;
    const region: Rect = { x: 100, y: 100, width: 50, height: 50 };
    const inside = makeStroke('pen', '#e5484d', 2, [{ x: 110, y: 110 }, { x: 120, y: 120 }], 'in');
    const outside = makeStroke('pen', '#fff', 2, [{ x: 900, y: 900 }, { x: 950, y: 950 }], 'out');
    compositeRegion(ctx, img, IDENTITY_CROP, [inside, outside], { x: 0, y: 0 }, region);
    expect(ctx.calls[0]![0]).toBe('drawImage');
    expect(ctx.strokeStyle).toBe('#e5484d'); // only the intersecting stroke drew
    expect(ctx.calls.filter((c) => c[0] === 'stroke')).toHaveLength(1);
  });

  it('converts document coords to image px through scroll + crop mapping', () => {
    const ctx = fakeCtx();
    const img = {} as CanvasImageSource;
    // crop whose image px are 2× css with a 10px origin offset
    const rc: RegionCrop = { ...IDENTITY_CROP, mapX: (v) => v * 2 - 10, mapY: (v) => v * 2 - 10, pxPerCss: 2 };
    const s = makeStroke('arrow', '#fff', 3, [{ x: 60, y: 60 }, { x: 80, y: 60 }], 'a');
    compositeRegion(ctx, img, rc, [s], { x: 50, y: 40 }, { x: 40, y: 40, width: 100, height: 100 });
    const move = ctx.calls.find((c) => c[0] === 'moveTo')!;
    // doc (60,60) → viewport (10,20) → image (10,30)
    expect(move[1]).toBeCloseTo(10);
    expect(move[2]).toBeCloseTo(30);
    expect(ctx.lineWidth).toBe(6);
  });
});

describe('regionFileName', () => {
  it('names the file with css dims and a timestamp', () => {
    const n = regionFileName({ x: 0, y: 0, width: 320.4, height: 200.6 }, new Date('2026-11-05T12:34:56Z'));
    expect(n).toMatch(/^redline-region-320x201-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.png$/);
  });
});
