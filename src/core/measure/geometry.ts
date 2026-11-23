/**
 * Measurement math — pure, no DOM. All inputs are CSS px in the same coordinate space
 * (callers consistently use document coordinates; viewport results equal document minus scroll).
 */
import type { Rect } from '../schema';
import type { Axis, Edge, Measurement, Point } from './schema';

/** Coordinate of a named edge of a rect (centres are edge midpoints). */
export function edgeCoord(r: Rect, edge: Edge): number {
  switch (edge) {
    case 'left':
      return r.x;
    case 'right':
      return r.x + r.width;
    case 'top':
      return r.y;
    case 'bottom':
      return r.y + r.height;
    case 'centerX':
      return r.x + r.width / 2;
    case 'centerY':
      return r.y + r.height / 2;
  }
}

export function edgeAxis(edge: Edge): Axis {
  return edge === 'left' || edge === 'right' || edge === 'centerX' ? 'x' : 'y';
}

/** Gap between two explicitly named edges on the same axis: `to.<edge> − from.<edge>`, signed. */
export function gapBetween(from: { rect: Rect; edge: Edge }, to: { rect: Rect; edge: Edge }): number {
  if (edgeAxis(from.edge) !== edgeAxis(to.edge)) throw new Error('gap edges must share an axis');
  return edgeCoord(to.rect, to.edge) - edgeCoord(from.rect, from.edge);
}

/** Signed alignment offset: `b.<edge> − a.<edge>` on a shared axis. */
export function offsetBetween(a: { rect: Rect; edge: Edge }, b: { rect: Rect; edge: Edge }): number {
  if (edgeAxis(a.edge) !== edgeAxis(b.edge)) throw new Error('offset edges must share an axis');
  return edgeCoord(b.rect, b.edge) - edgeCoord(a.rect, a.edge);
}

/** Deltas between two manual points: `p2 − p1` per axis plus the straight-line distance. */
export function pointDeltas(p1: Point, p2: Point): { dx: number; dy: number; distance: number } {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  return { dx, dy, distance: Math.hypot(dx, dy) };
}

/** Smallest rect containing all inputs. Empty input → zero rect. */
export function unionRect(rects: Rect[]): Rect {
  if (rects.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const r of rects) {
    x1 = Math.min(x1, r.x);
    y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.width);
    y2 = Math.max(y2, r.y + r.height);
  }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

export function translateRect(r: Rect, dx: number, dy: number): Rect {
  return { x: r.x + dx, y: r.y + dy, width: r.width, height: r.height };
}

/** Document → viewport. */
export function pageToViewport(r: Rect, scroll: { x: number; y: number }): Rect {
  return translateRect(r, -scroll.x, -scroll.y);
}

export function pagePointToViewport(p: Point, scroll: { x: number; y: number }): Point {
  return { x: p.x - scroll.x, y: p.y - scroll.y };
}

/** All document-space rects a measurement's geometry occupies (for shot coverage). */
export function measurementBounds(m: Measurement): Rect[] {
  switch (m.kind) {
    case 'inspect':
      return [m.target.pageRect];
    case 'gap':
      return [m.from.target.pageRect, m.to.target.pageRect];
    case 'offset':
      return [m.a.target.pageRect, m.b.target.pageRect];
    case 'manual-points': {
      const [p1, p2] = m.points;
      return [{ x: Math.min(p1.x, p2.x), y: Math.min(p1.y, p2.y), width: Math.abs(p2.x - p1.x), height: Math.abs(p2.y - p1.y) }];
    }
    case 'manual-rect':
      return [m.rect];
  }
}

const TRIM = /(\.\d*?)0+$/;
/** CSS px for display: integers stay integers, fractions keep real precision ("8.5", "-3.25"). */
export function fmtPx(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const fixed = n.toFixed(2);
  const trimmed = fixed.includes('.') ? fixed.replace(TRIM, '$1').replace(/\.$/, '') : fixed;
  return trimmed === '-0' ? '0' : trimmed;
}

/** Signed CSS px: "+8", "-3.5", "0". */
export function fmtSignedPx(n: number): string {
  return n > 0 ? `+${fmtPx(n)}` : fmtPx(n);
}

/** Absolute CSS px with unit, e.g. "28 px" / "8.5 px". */
export function fmtValue(n: number): string {
  return `${fmtPx(n)} px`;
}
