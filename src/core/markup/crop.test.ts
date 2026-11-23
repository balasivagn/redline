/**
 * Region-crop mapping: recovering the background's crop plan (bitmap scale, padding, outline,
 * downscale) from the returned PNG dims, and mapping viewport CSS px onto the final image.
 */
import { describe, expect, it } from 'vitest';
import { computeCropPlan } from '../../background/screenshots';
import { findRegionCrop, regionCropForScale } from './crop';

const VIEW = { width: 1200, height: 800 };
const RECT = { x: 100, y: 100, width: 400, height: 300 };

/** Produce the PNG dims the background would emit for a capture at `scale`. */
function captureDims(rect: typeof RECT, scale: number, view = VIEW) {
  const bw = Math.round(view.width * scale);
  const bh = Math.round(view.height * scale);
  const plan = computeCropPlan(rect, scale, bw, bh);
  return { w: plan.width, h: plan.height, bw, bh, plan };
}

describe('findRegionCrop', () => {
  it('recovers the device scale and maps region edges to PNG edges', () => {
    const { w, h } = captureDims(RECT, 2);
    const rc = findRegionCrop(RECT, VIEW, w, h, 2)!;
    expect(rc).not.toBeNull();
    expect(rc.deviceScale).toBeCloseTo(2);
    // the crop is the outline's interior: the region edge sits a half-stroke outside it
    expect(rc.mapX(RECT.x)).toBeLessThanOrEqual(0);
    expect(rc.mapY(RECT.y)).toBeLessThanOrEqual(0);
    expect(rc.outWidth).toBeGreaterThan(700);
    expect(rc.outWidth).toBeLessThanOrEqual(800);
    // a point at the region's visual centre lands at the crop's centre
    expect(rc.mapX(RECT.x + RECT.width / 2)).toBeCloseTo(rc.outWidth / 2, -1);
    expect(rc.mapY(RECT.y + RECT.height / 2)).toBeCloseTo(rc.outHeight / 2, -1);
  });

  it('recovers a scale that differs from the reported dpr (zoom mismatch)', () => {
    const { w, h } = captureDims(RECT, 3); // bitmap is 3× while dpr reports 2
    const rc = findRegionCrop(RECT, VIEW, w, h, 2)!;
    expect(rc).not.toBeNull();
    expect(rc.deviceScale).toBeCloseTo(3);
  });

  it('handles downscaled (maxSide-capped) captures', () => {
    const big = { x: 40, y: 40, width: 1400, height: 900 };
    const view = { width: 1600, height: 1000 };
    const { w, h } = captureDims(big, 2, view);
    const rc = findRegionCrop(big, view, w, h, 2)!;
    expect(rc).not.toBeNull();
    expect(rc.deviceScale).toBeCloseTo(2);
    // region centre still maps to output centre
    expect(rc.mapX(big.x + big.width / 2)).toBeCloseTo(rc.outWidth / 2, -1);
    expect(rc.mapY(big.y + big.height / 2)).toBeCloseTo(rc.outHeight / 2, -1);
  });

  it('returns null for dims no plan can produce', () => {
    expect(findRegionCrop(RECT, VIEW, 5, 7, 2)).toBeNull();
    expect(findRegionCrop(RECT, VIEW, 5000, 5000, 2)).toBeNull();
  });

  it('clamps regions that run off the viewport', () => {
    const off = { x: 1100, y: 700, width: 400, height: 300 }; // right/bottom clipped at 1200×800
    const { w, h } = captureDims(off, 2);
    const rc = findRegionCrop(off, VIEW, w, h, 2)!;
    expect(rc).not.toBeNull();
    // only the visible 100×100 remains — the output is that part, not the whole drag
    expect(rc.outWidth).toBeLessThan(300);
    expect(rc.outHeight).toBeLessThan(300);
  });
});

describe('regionCropForScale', () => {
  it('produces a consistent mapping for a known scale', () => {
    const rc = regionCropForScale(RECT, VIEW, 2);
    expect(rc.deviceScale).toBe(2);
    expect(rc.mapX(RECT.x)).toBeLessThan(0); // inside-outline offset
    expect(rc.mapX(RECT.x + RECT.width)).toBeGreaterThan(rc.outWidth);
    expect(rc.mapY(RECT.y + RECT.height)).toBeGreaterThan(rc.outHeight);
  });
});
