import type { Rect } from '../core/schema';

/** Crop box in device pixels, clamped to the captured bitmap. */
export function computeCropBox(rect: Rect, dpr: number, bitmapW: number, bitmapH: number) {
  const sx = Math.min(Math.max(0, Math.round(rect.x * dpr)), Math.max(0, bitmapW - 1));
  const sy = Math.min(Math.max(0, Math.round(rect.y * dpr)), Math.max(0, bitmapH - 1));
  const sw = Math.max(1, Math.min(Math.round(rect.width * dpr), bitmapW - sx));
  const sh = Math.max(1, Math.min(Math.round(rect.height * dpr), bitmapH - sy));
  return { sx, sy, sw, sh };
}

export const SHOT_PADDING_CSS_PX = 60;
export const SHOT_MAX_SIDE = 1600;
export const SHOT_OUTLINE_CSS_PX = 2;
export const SHOT_OUTLINE_COLOR = '#e5484d';

export interface CropPlan {
  /** Source box in device pixels of the captured bitmap. */
  src: { sx: number; sy: number; sw: number; sh: number };
  /** The original rect inside the (unscaled) crop, device pixels. */
  outline: { x: number; y: number; width: number; height: number };
  /** Output factor (≤ 1) that brings the longest side to `maxSide`. */
  scale: number;
  /** Final image size in pixels. */
  width: number;
  height: number;
  /** Outline stroke width in final-image pixels (2 CSS px × dpr × scale, at least 1). */
  lineWidth: number;
}

/**
 * Crop-with-context geometry. `rect` is in viewport CSS px; the crop adds `padding` CSS px on
 * every side (clamped to the viewport), is taken at `dpr`, and is scaled down so the longest
 * side is ≤ `maxSide`. The original rect is reported (in crop pixels) for the outline.
 */
export function computeCropPlan(
  rect: Rect,
  dpr: number,
  bitmapW: number,
  bitmapH: number,
  opts: { padding?: number; maxSide?: number } = {},
): CropPlan {
  const padding = opts.padding ?? SHOT_PADDING_CSS_PX;
  const maxSide = opts.maxSide ?? SHOT_MAX_SIDE;
  const vw = bitmapW / dpr;
  const vh = bitmapH / dpr;
  // The element itself, kept inside the viewport.
  const ex0 = Math.min(Math.max(rect.x, 0), vw);
  const ey0 = Math.min(Math.max(rect.y, 0), vh);
  const ex1 = Math.min(Math.max(rect.x + rect.width, 0), vw);
  const ey1 = Math.min(Math.max(rect.y + rect.height, 0), vh);
  const padded = {
    x: Math.max(0, ex0 - padding),
    y: Math.max(0, ey0 - padding),
    width: Math.min(vw, ex1 + padding) - Math.max(0, ex0 - padding),
    height: Math.min(vh, ey1 + padding) - Math.max(0, ey0 - padding),
  };
  const src = computeCropBox(padded, dpr, bitmapW, bitmapH);
  const ox = Math.round(ex0 * dpr) - src.sx;
  const oy = Math.round(ey0 * dpr) - src.sy;
  const outline = {
    x: ox,
    y: oy,
    width: Math.max(1, Math.round((ex1 - ex0) * dpr)),
    height: Math.max(1, Math.round((ey1 - ey0) * dpr)),
  };
  const scale = Math.min(1, maxSide / Math.max(src.sw, src.sh));
  return {
    src,
    outline,
    scale,
    width: Math.max(1, Math.round(src.sw * scale)),
    height: Math.max(1, Math.round(src.sh * scale)),
    lineWidth: Math.max(1, SHOT_OUTLINE_CSS_PX * dpr * scale),
  };
}

import type { ShotGuide } from '../core/messages';

/** Guide in output-image pixels, ready to draw. */
export interface DrawnGuide {
  kind: 'line' | 'rect' | 'label';
  x1: number; y1: number; x2: number; y2: number;
  text?: string;
}

/**
 * Map viewport-CSS-px guides onto the final crop image. `toDevice` converts CSS px → bitmap px
 * (the *measured* scale, not an assumed dpr); the plan then maps bitmap → output pixels.
 */
export function cropGuides(
  guides: ShotGuide[],
  toDevice: (cssPx: number) => number,
  plan: CropPlan,
): DrawnGuide[] {
  const mx = (v: number) => (toDevice(v) - plan.src.sx) * plan.scale;
  const my = (v: number) => (toDevice(v) - plan.src.sy) * plan.scale;
  const out: DrawnGuide[] = [];
  for (const g of guides) {
    if (g.kind === 'line') out.push({ kind: 'line', x1: mx(g.x1), y1: my(g.y1), x2: mx(g.x2), y2: my(g.y2) });
    else if (g.kind === 'rect') out.push({ kind: 'rect', x1: mx(g.x), y1: my(g.y), x2: mx(g.x + g.width), y2: my(g.y + g.height) });
    else out.push({ kind: 'label', x1: mx(g.x), y1: my(g.y), x2: 0, y2: 0, text: g.text });
  }
  return out;
}

const GUIDE_COLOR = SHOT_OUTLINE_COLOR;
const GUIDE_LABEL_BG = 'rgba(20, 21, 26, 0.92)';

export function drawGuides(ctx: OffscreenCanvasRenderingContext2D, guides: DrawnGuide[], plan: CropPlan): void {
  const lineWidth = plan.lineWidth;
  const fontPx = Math.max(9, Math.round(12 * plan.scale));
  for (const g of guides) {
    if (g.kind === 'line') {
      ctx.strokeStyle = GUIDE_COLOR;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      ctx.moveTo(g.x1, g.y1);
      ctx.lineTo(g.x2, g.y2);
      ctx.stroke();
    } else if (g.kind === 'rect') {
      const half = lineWidth / 2;
      ctx.strokeStyle = GUIDE_COLOR;
      ctx.lineWidth = lineWidth;
      ctx.strokeRect(g.x1 - half, g.y1 - half, g.x2 - g.x1 + lineWidth, g.y2 - g.y1 + lineWidth);
    }
  }
  for (const g of guides) {
    if (g.kind !== 'label' || !g.text) continue;
    ctx.font = `600 ${fontPx}px ui-monospace, Menlo, monospace`;
    const w = ctx.measureText(g.text).width;
    const padX = 5;
    const boxH = fontPx + 8;
    const bx = g.x1 - w / 2 - padX;
    const by = g.y1 - boxH + fontPx / 2;
    ctx.fillStyle = GUIDE_LABEL_BG;
    ctx.beginPath();
    ctx.roundRect(bx, by, w + padX * 2, boxH, 3);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(g.text, g.x1 - w / 2, by + boxH / 2);
  }
}

/**
 * Crop a captured PNG data URL around `rect` (viewport CSS px) with 60 px of context, outline the
 * original rect in red, optionally burn measurement guides in, and cap the longest side at
 * 1600 px. Runs in the service worker. `opts.viewport` lets us derive the true CSS→bitmap scale
 * from the actual bitmap instead of trusting the reported dpr (matters under browser zoom).
 */
export async function cropDataUrl(
  dataUrl: string,
  rect: Rect,
  dpr: number,
  opts: { guides?: ShotGuide[]; viewport?: { width: number; height: number } } = {},
): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  try {
    // True CSS→bitmap scale: actual image width ÷ layout viewport width, when given.
    const scale = opts.viewport && opts.viewport.width > 0 ? bitmap.width / opts.viewport.width : dpr;
    const plan = computeCropPlan(rect, scale, bitmap.width, bitmap.height);
    const { sx, sy, sw, sh } = plan.src;
    const canvas = new OffscreenCanvas(plan.width, plan.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create a canvas for the screenshot.');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, plan.width, plan.height);
    if (opts.guides?.length) drawGuides(ctx, cropGuides(opts.guides, (v) => v * scale, plan), plan);
    // Outline just outside the element so its own edge stays visible.
    const half = plan.lineWidth / 2;
    ctx.strokeStyle = SHOT_OUTLINE_COLOR;
    ctx.lineWidth = plan.lineWidth;
    ctx.strokeRect(
      plan.outline.x * plan.scale - half,
      plan.outline.y * plan.scale - half,
      plan.outline.width * plan.scale + plan.lineWidth,
      plan.outline.height * plan.scale + plan.lineWidth,
    );
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return { blob, width: plan.width, height: plan.height };
  } finally {
    bitmap.close();
  }
}

const QUOTA_RE = /MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND|quota/i;

/**
 * Serialises captureVisibleTab calls (≈2/s quota): spaces them out and retries once on quota
 * errors. When `expectedTabId` is passed to the returned function, the requester's tab identity
 * is bound to the capture: it is verified immediately before the capture runs (the queue wait is
 * exactly when a user can switch tabs — captureVisibleTab grabs whatever tab is then active) and
 * again right after, rejecting the bitmap as ambiguous if the active tab changed mid-capture.
 */
export function createCaptureQueue(opts: {
  capture: (windowId: number) => Promise<string>;
  /** Resolves true when `tabId` is still the active tab of `windowId`. */
  verifyActiveTab?: (tabId: number, windowId: number) => Promise<boolean>;
  minGapMs?: number;
  retryDelayMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}) {
  const gap = opts.minGapMs ?? 550;
  const retryDelay = opts.retryDelayMs ?? 1100;
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const verify = opts.verifyActiveTab;
  let last = -Infinity;
  let chain: Promise<unknown> = Promise.resolve();

  async function once(windowId: number, expectedTabId?: number): Promise<string> {
    const wait = last + gap - now();
    if (wait > 0) await sleep(wait);
    if (expectedTabId !== undefined && verify && !(await verify(expectedTabId, windowId))) {
      throw new Error('the tab is no longer active');
    }
    last = now();
    let dataUrl: string;
    try {
      dataUrl = await opts.capture(windowId);
    } finally {
      last = now();
    }
    if (expectedTabId !== undefined && verify && !(await verify(expectedTabId, windowId))) {
      throw new Error('the active tab changed during the capture — screenshot rejected');
    }
    return dataUrl;
  }

  return function capture(windowId: number, expectedTabId?: number): Promise<string> {
    const run = chain.then(async () => {
      try {
        return await once(windowId, expectedTabId);
      } catch (e) {
        if (!QUOTA_RE.test(e instanceof Error ? e.message : String(e))) throw e;
        await sleep(retryDelay);
        return once(windowId, expectedTabId);
      }
    });
    chain = run.catch(() => undefined);
    return run;
  };
}

export function createVisibleTabCapturer() {
  return createCaptureQueue({
    capture: (windowId) => chrome.tabs.captureVisibleTab(windowId, { format: 'png' }),
    verifyActiveTab: async (tabId, windowId) => {
      try {
        const tab = await chrome.tabs.get(tabId);
        return tab.windowId === windowId && tab.active === true;
      } catch {
        return false; // the requesting tab is gone
      }
    },
  });
}
