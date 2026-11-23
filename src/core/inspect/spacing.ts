/**
 * Flex/grid spacing facts for the picked element: the declared gaps from computed style
 * plus *measured* inter-child gaps as viewport-space bands (the same truth standard as the
 * measurement layer — child border rects, facing edges, no inference). Bands are only
 * emitted between siblings that actually face each other with nothing in between, so a
 * wrapped row or an absolute-positioned child can't fabricate a gap.
 */
import type { Rect } from '../schema';

export interface GapBand {
  axis: 'x' | 'y';
  /** Viewport-space rect of the measured whitespace between two adjacent children. */
  rect: Rect;
  /** Measured gap in CSS px (the band's extent along its axis). */
  value: number;
}

export interface LayoutFacts {
  kind: 'flex' | 'grid';
  /** flex-direction (flex only), e.g. 'row' / 'column'. */
  direction?: string;
  /** Computed row-gap / column-gap as reported (may be 'normal'). */
  rowGap: string;
  columnGap: string;
  /** Number of element children measured (visible, laid out). */
  children: number;
  /** Whether some children were skipped by the cap. */
  truncated: boolean;
  bands: GapBand[];
}

const MIN_GAP = 0.5;
const MAX_CHILDREN = 48;
const MAX_BANDS = 60;

interface ChildRect extends Rect {
  right: number;
  bottom: number;
}

/** Rects intersect when each spans the other's range on both axes (with a small epsilon). */
function intersects(a: Rect, b: Rect, eps = 0.5): boolean {
  return a.x < b.x + b.width - eps && a.x + a.width > b.x + eps && a.y < b.y + b.height - eps && a.y + a.height > b.y + eps;
}

/**
 * The measured gap bands between adjacent siblings: for each facing pair on an axis, the
 * band counts only if no third child's rect intrudes into it — that makes the gap real
 * whitespace rather than "some other element lives there".
 */
export function measureGapBands(children: Rect[], maxBands = MAX_BANDS): GapBand[] {
  const rs: ChildRect[] = children.map((r) => ({ ...r, right: r.x + r.width, bottom: r.y + r.height }));
  const bands: GapBand[] = [];
  for (let i = 0; i < rs.length; i++) {
    for (let j = 0; j < rs.length; j++) {
      if (i === j) continue;
      const a = rs[i]!;
      const b = rs[j]!;
      // b to the right of a, rows overlapping → horizontal band.
      if (b.x - a.right >= MIN_GAP) {
        const top = Math.max(a.y, b.y);
        const bottom = Math.min(a.bottom, b.bottom);
        if (bottom - top >= MIN_GAP) {
          const band: Rect = { x: a.right, y: top, width: b.x - a.right, height: bottom - top };
          if (!rs.some((c, k) => k !== i && k !== j && intersects(c, band))) {
            bands.push({ axis: 'x', rect: band, value: band.width });
          }
        }
      }
      // b below a, columns overlapping → vertical band.
      if (b.y - a.bottom >= MIN_GAP) {
        const left = Math.max(a.x, b.x);
        const right = Math.min(a.right, b.right);
        if (right - left >= MIN_GAP) {
          const band: Rect = { x: left, y: a.bottom, width: right - left, height: b.y - a.bottom };
          if (!rs.some((c, k) => k !== i && k !== j && intersects(c, band))) {
            bands.push({ axis: 'y', rect: band, value: band.height });
          }
        }
      }
      if (bands.length >= maxBands) return dedupeBands(bands);
    }
  }
  return dedupeBands(bands);
}

/** Drop bands that duplicate another band's rect (siblings sharing the same gutter). */
function dedupeBands(bands: GapBand[], eps = 0.5): GapBand[] {
  const out: GapBand[] = [];
  for (const b of bands) {
    const dup = out.some(
      (o) =>
        o.axis === b.axis &&
        Math.abs(o.rect.x - b.rect.x) <= eps &&
        Math.abs(o.rect.y - b.rect.y) <= eps &&
        Math.abs(o.rect.width - b.rect.width) <= eps &&
        Math.abs(o.rect.height - b.rect.height) <= eps,
    );
    if (!dup) out.push(b);
  }
  return out;
}

/**
 * Facts when the element lays out children with flex or grid; null otherwise.
 * Declared gaps come from computed style; measured bands come from child rects.
 */
export function captureLayoutFacts(el: Element, maxChildren = MAX_CHILDREN): LayoutFacts | null {
  const win = el.ownerDocument.defaultView;
  if (!win) return null;
  let display = '';
  let rowGap = '';
  let columnGap = '';
  let direction = '';
  try {
    const cs = win.getComputedStyle(el);
    display = cs.getPropertyValue('display').trim();
    rowGap = cs.getPropertyValue('row-gap').trim();
    columnGap = cs.getPropertyValue('column-gap').trim();
    direction = cs.getPropertyValue('flex-direction').trim();
  } catch {
    return null;
  }
  const kind: 'flex' | 'grid' | null = display.includes('flex') ? 'flex' : display.includes('grid') ? 'grid' : null;
  if (!kind) return null;

  const rects: Rect[] = [];
  const kids = el.children;
  const n = Math.min(kids.length, maxChildren);
  for (let i = 0; i < n; i++) {
    const r = kids[i]!.getBoundingClientRect();
    if (r.width <= 0 && r.height <= 0) continue; // display:none / collapsed children measure nothing
    rects.push({ x: r.left, y: r.top, width: r.width, height: r.height });
  }
  return {
    kind,
    ...(kind === 'flex' && direction ? { direction } : {}),
    rowGap: rowGap || 'normal',
    columnGap: columnGap || 'normal',
    children: rects.length,
    truncated: kids.length > maxChildren,
    bands: measureGapBands(rects),
  };
}
