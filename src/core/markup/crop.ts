/**
 * Region-download geometry. `shot/capture` returns the requested viewport rect padded with
 * 60 px of context, outlined in red, and possibly downscaled to a 1600 px cap — all in device
 * pixels. To composite markup truthfully and deliver exactly the dragged region we must map
 * viewport CSS px → output-image px, which means recovering the same crop plan the service
 * worker used.
 *
 * The unknown is the CSS→bitmap scale (`bitmap.width / viewport.width`): it usually equals
 * `devicePixelRatio` but drifts under browser zoom (which is why the background measures it
 * instead of trusting the reported dpr). We recover it by recomputing the plan for candidate
 * bitmap widths near `viewport.width × dpr` and keeping the one whose predicted output size
 * matches the actual PNG.
 */
import type { Rect } from '../schema';
import { computeCropPlan, type CropPlan } from '../../background/screenshots';

export interface Viewport {
  width: number;
  height: number;
}

export interface RegionCrop {
  /** Region box inside the captured PNG (image px, fractional), excluding the outline stroke. */
  crop: Rect;
  /** Final PNG pixel size after cutting `crop` out. */
  outWidth: number;
  outHeight: number;
  /** Viewport CSS px → final PNG px (x axis). */
  mapX: (cssPx: number) => number;
  /** Viewport CSS px → final PNG px (y axis). */
  mapY: (cssPx: number) => number;
  /** Final PNG px per CSS px — multiply stroke widths by this. */
  pxPerCss: number;
  /** Recovered CSS→bitmap scale (≈ devicePixelRatio, exact under zoom). */
  deviceScale: number;
}

/** Build the mapping for a known CSS→bitmap scale and crop plan. */
function mappingFor(rect: Rect, scale: number, plan: CropPlan): RegionCrop {
  const half = plan.lineWidth / 2;
  const ox = plan.outline.x * plan.scale;
  const oy = plan.outline.y * plan.scale;
  // The outline stroke straddles the element edge ([x-half, x+w+half]); the interior starts
  // at +half, so cutting there removes the stroke and yields exactly the selected region.
  const crop: Rect = {
    x: ox + half,
    y: oy + half,
    width: Math.max(1, plan.outline.width * plan.scale - plan.lineWidth),
    height: Math.max(1, plan.outline.height * plan.scale - plan.lineWidth),
  };
  const toOutX = (v: number) => (v * scale - plan.src.sx) * plan.scale;
  const toOutY = (v: number) => (v * scale - plan.src.sy) * plan.scale;
  return {
    crop,
    outWidth: Math.max(1, Math.round(crop.width)),
    outHeight: Math.max(1, Math.round(crop.height)),
    mapX: (v) => toOutX(v) - crop.x,
    mapY: (v) => toOutY(v) - crop.y,
    pxPerCss: scale * plan.scale,
    deviceScale: scale,
  };
}

/** Mapping for a guessed scale — used when no candidate matches the actual PNG dims. */
export function regionCropForScale(rect: Rect, viewport: Viewport, scale: number): RegionCrop {
  const bitmapW = Math.max(1, Math.round(viewport.width * scale));
  const bitmapH = Math.max(1, Math.round(viewport.height * scale));
  return mappingFor(rect, scale, computeCropPlan(rect, scale, bitmapW, bitmapH));
}

/**
 * Recover the crop plan matching an actual capture of `imgW × imgH` px. The true CSS→bitmap
 * scale can deviate far from `devicePixelRatio` under browser zoom, so this scans every
 * plausible integer bitmap width (0.25×–5× the layout viewport) plus small height rounding —
 * pure math, microseconds per candidate — and keeps the match whose scale is closest to the
 * dpr guess. Returns null when nothing matches (caller falls back to `regionCropForScale`).
 */
export function findRegionCrop(rect: Rect, viewport: Viewport, imgW: number, imgH: number, dprGuess: number): RegionCrop | null {
  const lo = Math.max(1, Math.round(viewport.width * 0.25));
  const hi = Math.round(viewport.width * 5);
  let best: { score: number; rc: RegionCrop } | null = null;
  for (let bitmapW = lo; bitmapW <= hi; bitmapW++) {
    const scale = bitmapW / viewport.width;
    const bh = Math.max(1, Math.round(viewport.height * scale));
    for (let dh = -2; dh <= 2; dh++) {
      const plan = computeCropPlan(rect, scale, bitmapW, bh + dh);
      if (plan.width !== imgW || plan.height !== imgH) continue;
      const score = Math.abs(scale - dprGuess);
      if (!best || score < best.score) best = { score, rc: mappingFor(rect, scale, plan) };
    }
  }
  return best?.rc ?? null;
}
