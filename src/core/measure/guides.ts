/**
 * Turn a Measurement into drawing primitives (viewport CSS px). The same shapes drive the
 * in-page SVG guides and the server-side PNG burn-in, so what is pinned is what is exported.
 *
 * `scroll` is the coordinate converter: pass the current scroll for live overlay drawing, or
 * `m.capture.scroll` when rasterising a shot taken at measurement time.
 */
import type { Rect } from '../schema';
import { edgeCoord, fmtPx, fmtSignedPx, pagePointToViewport, pageToViewport } from './geometry';
import { valueLabel } from './format';
import type { Axis, Edge, Measurement } from './schema';

export type ShotGuide =
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'rect'; x: number; y: number; width: number; height: number }
  | { kind: 'label'; x: number; y: number; text: string };

const TICK = 5; // half-length of end ticks, CSS px
const LABEL_DY = 8;

function edgeLine(r: Rect, edge: Edge, overhang = 0): { x1: number; y1: number; x2: number; y2: number } {
  const c = edgeCoord(r, edge);
  if (edge === 'left' || edge === 'right' || edge === 'centerX') {
    return { x1: c, y1: r.y - overhang, x2: c, y2: r.y + r.height + overhang };
  }
  return { x1: r.x - overhang, y1: c, x2: r.x + r.width + overhang, y2: c };
}

/** Shared coordinate along `axis` at which to draw the connector between two rects. */
function spanMid(a: Rect, b: Rect, axis: Axis): number {
  const a0 = axis === 'x' ? a.x : a.y;
  const a1 = a0 + (axis === 'x' ? a.width : a.height);
  const b0 = axis === 'x' ? b.x : b.y;
  const b1 = b0 + (axis === 'x' ? b.width : b.height);
  const lo = Math.max(a0, b0);
  const hi = Math.min(a1, b1);
  return hi >= lo ? (lo + hi) / 2 : (Math.min(a1, b1) + Math.max(a0, b0)) / 2;
}

function hTick(x: number, y: number): { x1: number; y1: number; x2: number; y2: number } {
  return { x1: x, y1: y - TICK, x2: x, y2: y + TICK };
}
function vTick(x: number, y: number): { x1: number; y1: number; x2: number; y2: number } {
  return { x1: x - TICK, y1: y, x2: x + TICK, y2: y };
}

/** Guides for one measurement, in viewport coordinates. */
export function guidesForMeasurement(m: Measurement, scroll: { x: number; y: number }): ShotGuide[] {
  const out: ShotGuide[] = [];
  const label = valueLabel(m);
  const toV = (r: Rect) => pageToViewport(r, scroll);

  switch (m.kind) {
    case 'inspect': {
      const r = toV(m.target.pageRect);
      out.push({ kind: 'rect', ...r });
      out.push({ kind: 'label', x: r.x + r.width / 2, y: r.y - LABEL_DY, text: label });
      return out;
    }
    case 'gap': {
      const a = toV(m.from.target.pageRect);
      const b = toV(m.to.target.pageRect);
      const c1 = edgeCoord(a, m.from.edge);
      const c2 = edgeCoord(b, m.to.edge);
      const mid = spanMid(a, b, m.axis === 'x' ? 'y' : 'x');
      const line =
        m.axis === 'x' ? { x1: c1, y1: mid, x2: c2, y2: mid } : { x1: mid, y1: c1, x2: mid, y2: c2 };
      out.push({ kind: 'line', ...line });
      if (m.axis === 'x') {
        out.push({ kind: 'line', ...hTick(c1, mid) }, { kind: 'line', ...hTick(c2, mid) });
        out.push({ kind: 'label', x: (c1 + c2) / 2, y: mid - LABEL_DY, text: label });
      } else {
        out.push({ kind: 'line', ...vTick(c1, mid) }, { kind: 'line', ...vTick(c2, mid) });
        out.push({ kind: 'label', x: mid + 8, y: (c1 + c2) / 2, text: label });
      }
      return out;
    }
    case 'offset': {
      const a = toV(m.a.target.pageRect);
      const b = toV(m.b.target.pageRect);
      const l1 = edgeLine(a, m.a.edge);
      const l2 = edgeLine(b, m.b.edge);
      out.push({ kind: 'line', ...l1 }, { kind: 'line', ...l2 });
      const c1 = edgeCoord(a, m.a.edge);
      const c2 = edgeCoord(b, m.b.edge);
      const mid = spanMid(a, b, m.axis === 'x' ? 'y' : 'x');
      if (m.axis === 'x') {
        out.push({ kind: 'line', x1: c1, y1: mid, x2: c2, y2: mid });
        out.push({ kind: 'line', ...hTick(c1, mid) }, { kind: 'line', ...hTick(c2, mid) });
        out.push({ kind: 'label', x: (c1 + c2) / 2, y: mid - LABEL_DY, text: label });
      } else {
        out.push({ kind: 'line', x1: mid, y1: c1, x2: mid, y2: c2 });
        out.push({ kind: 'line', ...vTick(c1, mid) }, { kind: 'line', ...vTick(c2, mid) });
        out.push({ kind: 'label', x: mid + 8, y: (c1 + c2) / 2, text: label });
      }
      return out;
    }
    case 'manual-points': {
      const p1 = pagePointToViewport(m.points[0], scroll);
      const p2 = pagePointToViewport(m.points[1], scroll);
      out.push({ kind: 'line', x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      out.push({ kind: 'label', x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 - LABEL_DY, text: label });
      return out;
    }
    case 'manual-rect': {
      const r = toV(m.rect);
      out.push({ kind: 'rect', ...r });
      out.push({ kind: 'label', x: r.x + r.width / 2, y: r.y + r.height + LABEL_DY + 8, text: label });
      return out;
    }
  }
}

/** Where to float the pinned measurement's chip (top-left of its bounds, viewport coords). */
export function chipAnchor(m: Measurement, scroll: { x: number; y: number }): { x: number; y: number } {
  const bounds = guidesForMeasurement(m, scroll)
    .map((g) => ('kind' in g && g.kind === 'label' ? null : g))
    .filter(Boolean);
  let x1 = Infinity;
  let y1 = Infinity;
  for (const g of bounds) {
    if (!g) continue;
    if (g.kind === 'rect') {
      x1 = Math.min(x1, g.x);
      y1 = Math.min(y1, g.y);
    } else if (g.kind === 'line') {
      x1 = Math.min(x1, g.x1, g.x2);
      y1 = Math.min(y1, g.y1, g.y2);
    }
  }
  if (!Number.isFinite(x1)) {
    const b = measurementAnchor(m);
    return pagePointToViewport({ x: b.x, y: b.y }, scroll);
  }
  return { x: x1, y: y1 };
}

/** Fallback anchor point (document coords) — the first geometry point of the measurement. */
function measurementAnchor(m: Measurement): { x: number; y: number } {
  switch (m.kind) {
    case 'inspect':
      return { x: m.target.pageRect.x, y: m.target.pageRect.y };
    case 'gap':
      return { x: m.from.target.pageRect.x, y: m.from.target.pageRect.y };
    case 'offset':
      return { x: m.a.target.pageRect.x, y: m.a.target.pageRect.y };
    case 'manual-points':
      return m.points[0];
    case 'manual-rect':
      return { x: m.rect.x, y: m.rect.y };
  }
}

export { fmtPx, fmtSignedPx };
