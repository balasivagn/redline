/**
 * Overlay panel packing — pure geometry for the shared measured-panel layout.
 *
 * The main toolbar is the anchor: it packs first at its corner and everyone else avoids
 * it. Each panel asks for a preferred corner; panels sharing a corner stack inward along
 * the vertical axis with a fixed minimum separation. A panel that cannot fit at its
 * preference relocates along a deterministic fallback order (same row, same column,
 * diagonal), and on a constrained viewport its height is reduced — never hidden behind
 * another panel.
 *
 * Everything here is a pure function of measured sizes; DOM measuring and observation
 * live in OverlayLayout.tsx.
 */
import type { Corner } from '../../../core/settings';
import type { Size } from '../geometry';

/** One registered panel: preferred corner plus its measured (or declared) size. */
export interface PackPanel {
  /** Stable registration id ('toolbar', 'guides-panel', 'inspector', …). */
  id: string;
  /** Preferred viewport corner. */
  corner: Corner;
  /** Border-box width in CSS px. */
  width: number;
  /** Border-box height in CSS px. */
  height: number;
  /** Declared height cap — the granted room never exceeds this. */
  maxHeight?: number;
  /**
   * The primary anchor (the main toolbar/pill). Anchors pack first, always at their own
   * corner, and are never relocated — every other panel avoids them.
   */
  anchor?: boolean;
}

export interface PackOptions {
  /** Viewport size in CSS px. */
  viewport: Size;
  /** Viewport inset on every side (layout contract: 16). */
  inset?: number;
  /** Minimum separation between any two extension panels (layout contract: 12). */
  gap?: number;
  /**
   * Right-edge reservation for the open list drawer — the available area ends this far
   * from the viewport's right edge, so right-anchored panels sit left of the drawer.
   */
  drawerWidth?: number;
}

export interface PanelPlacement {
  /** The corner the panel was actually packed at (its preference whenever it fit). */
  corner: Corner;
  left: number;
  top: number;
  /** Effective packed width after clamping to the available area. */
  width: number;
  /** Effective packed height after clamping to the granted room. */
  height: number;
  /**
   * Room granted at the slot — apply as max-height so a panel may still grow until the
   * next repack. Always ≤ the declared cap (and ≤ what actually fits).
   */
  maxHeight: number;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Tolerance for sub-pixel geometry — half a CSS px can never read as a collision. */
const EPS = 0.5;

const flipX = (c: Corner): Corner => `${c[0]}${c[1] === 'l' ? 'r' : 'l'}` as Corner;
const flipY = (c: Corner): Corner => `${c[0] === 't' ? 'b' : 't'}${c[1]}` as Corner;

/**
 * Deterministic fallback order for a preferred corner: the corner itself, then its
 * horizontal mirror (same row), vertical mirror (same column), then the diagonal.
 */
export function cornerCandidates(corner: Corner): Corner[] {
  return [corner, flipX(corner), flipY(corner), flipY(flipX(corner))];
}

/** Positive-area intersection. */
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inflate = (r: Box, g: number): Box => ({ x: r.x - g, y: r.y - g, w: r.w + 2 * g, h: r.h + 2 * g });
/** Do `r` and the column [x, x+w) share horizontal space? */
const columnOverlap = (r: Box, x: number, w: number) => r.x < x + w && x < r.x + r.w;

/**
 * Pack `panels` into the viewport. Input order is registration order and acts as the
 * priority: earlier panels keep their slots, `anchor` panels sort ahead of everyone.
 * Returns a placement per panel id; never drops a panel.
 */
export function packPanels(panels: PackPanel[], opts: PackOptions): Map<string, PanelPlacement> {
  const inset = opts.inset ?? 16;
  const gap = opts.gap ?? 12;
  const drawer = Math.max(0, opts.drawerWidth ?? 0);
  const avail = {
    left: inset,
    top: inset,
    right: Math.max(inset, opts.viewport.width - inset - drawer),
    bottom: Math.max(inset, opts.viewport.height - inset),
  };
  const availW = Math.max(0, avail.right - avail.left);
  const availH = Math.max(0, avail.bottom - avail.top);

  const out = new Map<string, PanelPlacement>();
  const occupied: Box[] = [];
  const stacks: Record<Corner, Box[]> = { tl: [], tr: [], bl: [], br: [] };

  /**
   * The next free slot at a corner: hugging the corner edge, stacked `gap` past whatever
   * already sits there. `start` is the stacking coordinate — the y of the panel's top edge
   * for top corners, its bottom edge for bottom corners.
   */
  const slot = (c: Corner, w: number): { x: number; start: number } => {
    const x = c.endsWith('l') ? avail.left : avail.right - w;
    const s = stacks[c]!;
    const start =
      s.length === 0
        ? c.startsWith('t')
          ? avail.top
          : avail.bottom
        : c.startsWith('t')
          ? Math.max(...s.map((r) => r.y + r.h)) + gap
          : Math.min(...s.map((r) => r.y)) - gap;
    return { x, start };
  };

  /**
   * Vertical room a slot has before it runs into the next occupied edge in its growth
   * direction (or the available-area bound). Horizontal neighbours are handled by `fits`.
   */
  const roomAt = (c: Corner, x: number, w: number, start: number): number => {
    if (c.startsWith('t')) {
      let bound = avail.bottom;
      for (const o of occupied) if (o.y >= start && columnOverlap(o, x, w)) bound = Math.min(bound, o.y - gap);
      return bound - start;
    }
    let bound = avail.top;
    for (const o of occupied) if (o.y + o.h <= start && columnOverlap(o, x, w)) bound = Math.max(bound, o.y + o.h + gap);
    return start - bound;
  };

  const rectFor = (c: Corner, x: number, w: number, start: number, h: number): Box => ({
    x,
    y: c.startsWith('t') ? start : start - h,
    w,
    h,
  });

  /** Inside the available area and separated from every occupied rect by `gap`. */
  const fits = (r: Box): boolean =>
    r.x >= avail.left - EPS &&
    r.y >= avail.top - EPS &&
    r.x + r.w <= avail.right + EPS &&
    r.y + r.h <= avail.bottom + EPS &&
    !occupied.some((o) => overlaps(r, inflate(o, gap)));

  const commit = (p: PackPanel, c: Corner, r: Box, maxHeight: number) => {
    occupied.push(r);
    stacks[c]!.push(r);
    out.set(p.id, { corner: c, left: r.x, top: r.y, width: r.w, height: r.h, maxHeight });
  };

  for (const p of [...panels].sort((a, b) => Number(!!b.anchor) - Number(!!a.anchor))) {
    const w = Math.min(Math.max(0, p.width), availW);
    const h0 = Math.min(Math.max(0, p.height), p.maxHeight ?? Infinity);
    const cap = p.maxHeight ?? Infinity;

    if (p.anchor) {
      // The anchor always wins its own corner — it is what the others route around.
      const s = slot(p.corner, w);
      commit(p, p.corner, rectFor(p.corner, s.x, w, s.start, Math.min(h0, availH)), Math.min(cap, availH));
      continue;
    }

    // First choice wins: a slot that takes the panel at its natural height.
    let placed = false;
    for (const c of cornerCandidates(p.corner)) {
      const s = slot(c, w);
      const room = roomAt(c, s.x, w, s.start);
      if (h0 > room + EPS) continue;
      const r = rectFor(c, s.x, w, s.start, h0);
      if (!fits(r)) continue;
      commit(p, c, r, Math.min(cap, room));
      placed = true;
      break;
    }
    if (placed) continue;

    // Nothing fits at natural height: grant the tallest room left and clamp to it. A
    // constrained viewport may shrink the panel — it must not be hidden behind another.
    let best: { c: Corner; x: number; start: number; room: number } | null = null;
    for (const c of cornerCandidates(p.corner)) {
      const s = slot(c, w);
      const room = roomAt(c, s.x, w, s.start);
      if (!best || room > best.room) best = { c, x: s.x, start: s.start, room };
    }
    if (best && best.room > 0) {
      const h = Math.min(h0, best.room);
      commit(p, best.c, rectFor(best.c, best.x, w, best.start, h), Math.min(cap, best.room));
      continue;
    }
    // Degenerate viewport (no free room anywhere): keep the panel on-screen at its
    // preferred corner and let it overlap — unreachable space is worse than crowding.
    const s = slot(p.corner, w);
    const h = Math.min(h0, availH);
    commit(p, p.corner, rectFor(p.corner, s.x, w, s.start, h), Math.min(cap, availH));
  }

  return out;
}
