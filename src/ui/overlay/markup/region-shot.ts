/**
 * Standalone region PNG: reuse the shared `captureShot` host-hide transaction (serialized per
 * host, so concurrent captures can't photograph our UI) and the background's tab-guarded
 * captureVisibleTab queue, then cut the selected region out of the returned context crop and
 * composite markup on top at full color/width fidelity.
 *
 * Markup must be burned in client-side: the whole host is hidden during capture so the live
 * SVG never reaches the bitmap, and ShotGuide primitives can't express per-stroke colors,
 * widths or freehand paths anyway.
 */
import { rpc } from '../../../core/rpc';
import type { Rect } from '../../../core/schema';
import type { MarkupPoint, MarkupStroke } from '../../../core/markup';
import { findRegionCrop, regionCropForScale, strokeIntersectsRect, strokeSubpaths, type RegionCrop, type Viewport } from '../../../core/markup';
import { captureShot } from '../annotation';

export interface RegionShotResult {
  /** data: URL of the final composited PNG (exact region + markup). */
  dataUrl: string;
  /** Selected region size in CSS px. */
  width: number;
  height: number;
  /** Output PNG size in device px. */
  outWidth: number;
  outHeight: number;
}

export interface RegionShotDeps {
  capture: typeof captureShot;
  get: (shotId: string) => Promise<{ dataUrl: string } | null>;
  loadImage: (dataUrl: string) => Promise<HTMLImageElement>;
}

const defaultDeps: RegionShotDeps = {
  capture: captureShot,
  get: (shotId) => rpc('shot/get', { shotId }),
  loadImage: (dataUrl) =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('could not read the capture'));
      img.src = dataUrl;
    }),
};

/** Canvas stroke for one markup stroke. `toImg` maps document px → output-PNG px. */
export function drawStrokeOn(
  ctx: CanvasRenderingContext2D,
  stroke: MarkupStroke,
  toImg: (p: MarkupPoint) => MarkupPoint,
  pxPerCss: number,
): void {
  ctx.strokeStyle = stroke.color;
  ctx.lineWidth = Math.max(0.5, stroke.width * pxPerCss);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const sub of strokeSubpaths(stroke)) {
    if (sub.length < 2) continue;
    const pts = sub.map(toImg);
    ctx.beginPath();
    ctx.moveTo(pts[0]!.x, pts[0]!.y);
    if (stroke.tool === 'pen' && pts.length >= 3) {
      // Same midpoint-quadratic smoothing as pointsPathD so the PNG matches the on-page SVG.
      for (let i = 1; i < pts.length - 1; i++) {
        ctx.quadraticCurveTo(pts[i]!.x, pts[i]!.y, (pts[i]!.x + pts[i + 1]!.x) / 2, (pts[i]!.y + pts[i + 1]!.y) / 2);
      }
      ctx.lineTo(pts[pts.length - 1]!.x, pts[pts.length - 1]!.y);
    } else {
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y);
    }
    ctx.stroke();
  }
}

/**
 * Draw the source image's region box onto `ctx`, then every markup stroke intersecting the
 * region (document coords → image px via `rc` + the scroll frozen at capture time).
 */
export function compositeRegion(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  rc: RegionCrop,
  strokes: MarkupStroke[],
  scroll: { x: number; y: number },
  region: Rect,
): void {
  ctx.drawImage(img, rc.crop.x, rc.crop.y, rc.crop.width, rc.crop.height, 0, 0, rc.outWidth, rc.outHeight);
  const toImg = (p: MarkupPoint): MarkupPoint => ({ x: rc.mapX(p.x - scroll.x), y: rc.mapY(p.y - scroll.y) });
  for (const s of strokes) if (strokeIntersectsRect(s, region)) drawStrokeOn(ctx, s, toImg, rc.pxPerCss);
}

/**
 * Capture `region` (document coords) as a PNG with markup burned in. Throws on failure —
 * off-screen region, missing shot, navigation mid-capture, or a canvas-less environment.
 */
export async function captureRegionShot(
  host: HTMLElement,
  region: Rect,
  strokes: MarkupStroke[],
  deps: Partial<RegionShotDeps> = {},
): Promise<RegionShotResult> {
  const d = { ...defaultDeps, ...deps };
  const scroll = { x: window.scrollX, y: window.scrollY };
  const viewport: Viewport = { width: window.innerWidth, height: window.innerHeight };
  const href = location.href;
  const dpr = window.devicePixelRatio || 1;
  const checkView = () => {
    if (location.href !== href || window.scrollX !== scroll.x || window.scrollY !== scroll.y ||
        window.innerWidth !== viewport.width || window.innerHeight !== viewport.height ||
        (window.devicePixelRatio || 1) !== dpr) throw new Error('the page view changed during capture — try again');
  };
  const viewRect: Rect = { x: region.x - scroll.x, y: region.y - scroll.y, width: region.width, height: region.height };

  const res = await d.capture(host, viewRect, viewport, undefined, true);
  checkView();
  if (!res) throw new Error('region is off-screen');
  const got = res.dataUrl ? { dataUrl: res.dataUrl } : await d.get(res.shotId);
  if (!got) throw new Error('the capture was lost');
  const img = await d.loadImage(got.dataUrl);
  checkView();
  // Pixels captured after an in-page navigation don't belong to this region's page.
  if (location.href !== href) throw new Error('the page navigated during capture — try again');

  const rc =
    findRegionCrop(viewRect, viewport, img.naturalWidth || res.width, img.naturalHeight || res.height, dpr) ??
    regionCropForScale(viewRect, viewport, dpr);

  const canvas = document.createElement('canvas');
  canvas.width = rc.outWidth;
  canvas.height = rc.outHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas is not available here');
  compositeRegion(ctx, img, rc, strokes, scroll, region);

  return { dataUrl: canvas.toDataURL('image/png'), width: region.width, height: region.height, outWidth: rc.outWidth, outHeight: rc.outHeight };
}

/**
 * Trigger a browser download of a PNG data URL. The `data-rl-dl` marker keeps the overlay's
 * click swallower from touching the anchor's activation.
 */
export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  a.setAttribute('data-rl-dl', '');
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function regionFileName(region: Rect, when = new Date()): string {
  const w = Math.round(region.width);
  const h = Math.round(region.height);
  const ts = when.toISOString().replace(/[:.]/g, '-').replace('T', '-').slice(0, 19);
  return `redline-region-${w}x${h}-${ts}.png`;
}
