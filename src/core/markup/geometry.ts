/**
 * Pure markup geometry: arrow heads, render subpaths, smoothed SVG path data, hit-testing
 * and bounds. Everything here is document-space CSS px — callers convert to viewport or
 * image space with their own offsets/scales.
 */
import type { Rect } from '../schema';
import type { MarkupPoint, MarkupStroke } from './types';

/** Arrowhead length in CSS px for a stroke width. */
export function arrowHeadLen(width: number): number {
  return Math.max(9, width * 3.2);
}

/**
 * The two wing-tip points of an arrow from `a` to `b`. The head is an open chevron —
 * [wing1, tip=b, wing2] stroked with the same width — matching what the SVG and the PNG
 * compositor both draw.
 */
export function arrowWings(a: MarkupPoint, b: MarkupPoint, width: number): [MarkupPoint, MarkupPoint] {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  const headLen = Math.min(arrowHeadLen(width), len * 0.6);
  const spread = headLen * 0.5; // half-width at the base of the head
  const bx = b.x - ux * headLen;
  const by = b.y - uy * headLen;
  const px = -uy;
  const py = ux;
  return [
    { x: bx + px * spread, y: by + py * spread },
    { x: bx - px * spread, y: by - py * spread },
  ];
}

/**
 * Drawable subpaths of a stroke. `pen`: the freehand polyline. `arrow`: the shaft plus the
 * head chevron. This single source drives the passive SVG, the selection hit-test and the
 * PNG compositor — the three can never disagree about the shape.
 */
export function strokeSubpaths(stroke: Pick<MarkupStroke, 'tool' | 'points' | 'width'>): MarkupPoint[][] {
  const pts = stroke.points;
  if (stroke.tool === 'arrow') {
    const a = pts[0];
    const b = pts[pts.length - 1];
    if (!a || !b) return [];
    const [w1, w2] = arrowWings(a, b, stroke.width);
    return [
      [a, b],
      [w1, b, w2],
    ];
  }
  return pts.length >= 2 ? [pts] : [];
}

/** Total length of a point chain. */
export function pathLength(pts: MarkupPoint[]): number {
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
  return d;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * SVG path data for one point chain. `smooth` renders a midpoint-quadratic curve (pen
 * freehand); otherwise a plain polyline (arrow shaft / head). Endpoints are preserved.
 */
export function pointsPathD(pts: MarkupPoint[], smooth = false): string {
  if (pts.length === 0) return '';
  const p0 = pts[0]!;
  if (pts.length < 3 || !smooth) {
    return `M${r2(p0.x)} ${r2(p0.y)}${pts.slice(1).map((p) => `L${r2(p.x)} ${r2(p.y)}`).join('')}`;
  }
  // Midpoint smoothing: anchors at each midpoint, original points as quadratic controls.
  let d = `M${r2(p0.x)} ${r2(p0.y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i]!;
    const n = pts[i + 1]!;
    d += `Q${r2(p.x)} ${r2(p.y)} ${r2((p.x + n.x) / 2)} ${r2((p.y + n.y) / 2)}`;
  }
  const last = pts[pts.length - 1]!;
  return `${d}L${r2(last.x)} ${r2(last.y)}`;
}

/** Combined SVG path data for every subpath of a stroke. */
export function strokePathD(stroke: Pick<MarkupStroke, 'tool' | 'points' | 'width'>): string {
  return strokeSubpaths(stroke)
    .map((pts) => pointsPathD(pts, stroke.tool === 'pen'))
    .join('');
}

/** Distance from a point to a segment. */
export function pointSegDist(p: MarkupPoint, a: MarkupPoint, b: MarkupPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Minimum distance from a point to any subpath segment of the stroke. */
export function distToStroke(p: MarkupPoint, stroke: Pick<MarkupStroke, 'tool' | 'points' | 'width'>): number {
  let best = Infinity;
  for (const sub of strokeSubpaths(stroke)) {
    for (let i = 1; i < sub.length; i++) best = Math.min(best, pointSegDist(p, sub[i - 1]!, sub[i]!));
    if (sub.length === 1) best = Math.min(best, Math.hypot(p.x - sub[0]!.x, p.y - sub[0]!.y));
  }
  return best;
}

/** Click hit-test: within half the stroke width plus a small slack. */
export function hitTestStroke(p: MarkupPoint, stroke: MarkupStroke, slack = 4): boolean {
  return distToStroke(p, stroke) <= stroke.width / 2 + slack;
}

/** Document-space bounds of a stroke, padded by half its width (+ head slack for arrows). */
export function strokeBounds(stroke: MarkupStroke): Rect {
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const p of stroke.points) {
    x1 = Math.min(x1, p.x);
    y1 = Math.min(y1, p.y);
    x2 = Math.max(x2, p.x);
    y2 = Math.max(y2, p.y);
  }
  if (!Number.isFinite(x1)) return { x: 0, y: 0, width: 0, height: 0 };
  const pad = stroke.width / 2 + (stroke.tool === 'arrow' ? arrowHeadLen(stroke.width) : 1);
  return { x: x1 - pad, y: y1 - pad, width: x2 - x1 + pad * 2, height: y2 - y1 + pad * 2 };
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/** Does the stroke (bounds, padded) intersect a document-space rect? */
export function strokeIntersectsRect(stroke: MarkupStroke, rect: Rect): boolean {
  return rectsOverlap(strokeBounds(stroke), rect);
}
