/**
 * Edge snapping: bounded scan of the elements visible in the viewport, then a sorted-list
 * nearest-edge lookup.
 *
 * Bounds: the walk stops after `maxCandidates` elements and only elements intersecting the
 * viewport contribute edges; viewport-sized shells (html/body wrappers) are skipped because
 * their edges are noise, not alignment targets. The host subtree is excluded so Redline's own
 * UI can never become a snap target.
 */
import type { GuideAxis } from './types';

/** Snap distance in CSS px. */
export const SNAP_THRESHOLD = 8;

/** Sorted viewport-coord edge positions per axis ('h' → horizontal lines snap to top/bottom). */
export interface SnapEdges {
  h: number[];
  v: number[];
}

export interface EdgeScanOptions {
  /** Our shadow host — itself and anything containing/contained-by it is excluded. */
  host: Element | null;
  vw: number;
  vh: number;
  /** Stop walking the DOM after this many elements (default 2500). */
  maxCandidates?: number;
  /** Elements to ignore beyond the host (e.g. other fixed overlays). */
  skip?: (el: Element) => boolean;
}

export function collectSnapEdges({ host, vw, vh, maxCandidates = 2500, skip }: EdgeScanOptions): SnapEdges {
  const h: number[] = [];
  const v: number[] = [];
  const all = document.body?.getElementsByTagName('*') ?? [];
  let walked = 0;
  for (const el of all) {
    if (walked++ >= maxCandidates) break;
    // Exclude our own UI: in a real shadow root only `el === host` matches (shadow children
    // are not enumerated); `contains` additionally covers non-shadow test mounts.
    if (el === host || (host && host.contains(el)) || skip?.(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
    if (r.width >= vw - 2 && r.height >= vh - 2) continue;
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ visibilityProperty: true })) continue;
    h.push(r.top, r.bottom);
    v.push(r.left, r.right);
  }
  h.sort((a, b) => a - b);
  v.sort((a, b) => a - b);
  return { h, v };
}

/** First index whose edge is >= `position`. */
function lowerBound(edges: number[], position: number): number {
  let lo = 0;
  let hi = edges.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (edges[mid]! < position) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Nearest edge to `position` within `threshold`, or null. */
export function nearestEdge(edges: number[], position: number, threshold = SNAP_THRESHOLD): number | null {
  let best: number | null = null;
  let bestDist = threshold;
  for (let i = lowerBound(edges, position - threshold); i < edges.length; i++) {
    const at = edges[i]!;
    const d = at - position;
    if (d > threshold) break;
    if (Math.abs(d) <= bestDist) {
      bestDist = Math.abs(d);
      best = at;
    }
  }
  return best;
}

export interface SnapResult {
  /** Viewport position after snapping (== raw when nothing was near). */
  position: number;
  /** The edge that caught, when snapped. */
  edge: number | null;
}

/** Snap one viewport-space coordinate to the nearest candidate edge. */
export function snapViewPosition(raw: number, edges: number[], threshold = SNAP_THRESHOLD): SnapResult {
  const edge = nearestEdge(edges, raw, threshold);
  return { position: edge ?? raw, edge };
}

/**
 * Cached edge scan. Snapping runs per pointermove, so the DOM walk is reused for `ttlMs`
 * while scroll/viewport are unchanged and never re-read more often than `minRebuildMs`.
 */
export class EdgeScanner {
  private cache: { t: number; sx: number; sy: number; vw: number; vh: number; edges: SnapEdges } | null = null;

  constructor(
    private host: Element | null,
    private opts: { ttlMs?: number; minRebuildMs?: number; maxCandidates?: number; now?: () => number } = {},
  ) {}

  /** Fresh-enough edge set, or null while the page just scrolled and a rebuild is throttled. */
  edges(vw: number, vh: number): SnapEdges | null {
    const now = (this.opts.now ?? performance.now).call(performance);
    const c = this.cache;
    const current =
      c !== null && c.sx === window.scrollX && c.sy === window.scrollY && c.vw === vw && c.vh === vh;
    if (c && current && now - c.t < (this.opts.ttlMs ?? 400)) return c.edges;
    if (c && now - c.t < (this.opts.minRebuildMs ?? 120)) return current ? c.edges : null;
    this.cache = {
      t: now,
      sx: window.scrollX,
      sy: window.scrollY,
      vw,
      vh,
      edges: collectSnapEdges({ host: this.host, vw, vh, maxCandidates: this.opts.maxCandidates }),
    };
    return this.cache.edges;
  }

  invalidate(): void {
    this.cache = null;
  }
}

/** Snap target candidates for `axis`: element edges plus the other placed guides' positions. */
export function snapCandidates(edges: SnapEdges | null, axis: GuideAxis, extra: number[]): number[] {
  const base = edges ? (axis === 'h' ? edges.h : edges.v) : [];
  if (extra.length === 0) return base;
  return [...base, ...extra].sort((a, b) => a - b);
}
