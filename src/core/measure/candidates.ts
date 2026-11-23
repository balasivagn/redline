/**
 * Candidate relations for a picked element pair (A = first pick, B = second).
 * The user explicitly chooses which edges/axis to keep — nothing is auto-selected.
 *
 * Span semantics (decided from the two rects on each axis, never from the sign of the
 * edge delta alone): the spans are either separated, partially overlapping, or nested.
 * Only a separated pair has a real gap — the whitespace between the two facing edges.
 * A partially overlapping pair has no gap: the facing-edge direction measures the overlap
 * depth and reads "overlap"; the other direction measures the union box and reads "span".
 * A nested axis has no gap either — it offers inset candidates instead, the padding-like
 * band between the outer and inner edge on each side.
 *
 * The stored value keeps the documented sign (`to.<edge> − from.<edge>` for gaps,
 * `b.<edge> − a.<edge>` for offsets/insets), so a reversed pick order stores a negative
 * value for what is physically a positive gap, span, or inset. Labels therefore describe
 * each relation in the direction that reads positive (`A.left − B.right = 28` when B sits
 * left of A), while the pinned evidence keeps its signed observed value.
 */
import { gapBetween, offsetBetween, fmtPx, fmtSignedPx } from './geometry';
import type { Rect } from '../schema';
import type { Axis, Edge, MeasureTarget } from './schema';

export interface GapCandidate {
  kind: 'gap';
  axis: 'x' | 'y';
  from: { edge: Edge };
  to: { edge: Edge };
  /** Signed value right now (page coordinates). */
  value: number;
  label: string;
}

export interface OffsetCandidate {
  kind: 'offset';
  axis: 'x' | 'y';
  aEdge: Edge;
  bEdge: Edge;
  /** Signed value the pinned measurement records (`b.<bEdge> − a.<aEdge>`). */
  value: number;
  label: string;
}

export type RelationCandidate = GapCandidate | OffsetCandidate;

const offsetLabel = (aEdge: Edge, bEdge: Edge, v: number): string => `B.${bEdge} − A.${aEdge} = ${fmtSignedPx(v)}`;

/**
 * Gap-candidate label — the relation's magnitude written in the direction that reads
 * positive (`A.right − B.left` when that is the positive reading), so a reversed pick
 * still displays the true distance rather than a negative "overlap".
 */
const gapLabel = (noun: 'gap' | 'span' | 'overlap', axis: Axis, fromEdge: Edge, toEdge: Edge, v: number): string => {
  const eq = v >= 0 ? `B.${toEdge} − A.${fromEdge}` : `A.${fromEdge} − B.${toEdge}`;
  return `${noun} ${axis}: ${eq} = ${fmtPx(Math.abs(v))}`;
};

/**
 * Inset label — a positive magnitude on one side of the inner element, written in the
 * direction that reads positive: inner − outer on the near side, outer − inner on the
 * far side (e.g. `inset right: A.right − B.right = 50` when B is inside A).
 */
const insetLabel = (side: Edge, inner: 'A' | 'B', outer: 'A' | 'B', v: number): string => {
  const near = side === 'left' || side === 'top';
  const ref = near ? `${inner}.${side} − ${outer}.${side}` : `${outer}.${side} − ${inner}.${side}`;
  return `inset ${side}: ${ref} = ${fmtPx(v)}`;
};

const SIDES: Record<Axis, { near: Edge; far: Edge; center: Edge }> = {
  x: { near: 'left', far: 'right', center: 'centerX' },
  y: { near: 'top', far: 'bottom', center: 'centerY' },
};

/** [start, end] span of a rect on an axis. */
const span = (r: Rect, axis: Axis): readonly [number, number] =>
  axis === 'x' ? [r.x, r.x + r.width] : [r.y, r.y + r.height];

const pushOffset = (out: RelationCandidate[], axis: Axis, edge: Edge, ar: Rect, br: Rect, label = ''): void => {
  const value = offsetBetween({ rect: ar, edge }, { rect: br, edge });
  out.push({ kind: 'offset', axis, aEdge: edge, bEdge: edge, value, label: label || `offset ${axis}: ${offsetLabel(edge, edge, value)}` });
};

function pushAxisCandidates(out: RelationCandidate[], axis: Axis, ar: Rect, br: Rect): void {
  const { near, far, center } = SIDES[axis];
  const [a0, a1] = span(ar, axis);
  const [b0, b1] = span(br, axis);
  const bInsideA = b0 >= a0 && b1 <= a1;
  const aInsideB = a0 >= b0 && a1 <= b1;

  if (bInsideA || aInsideB) {
    // Nested on this axis: no gap exists — offer the two side insets (same-edge offsets
    // between outer and inner) plus the centre alignment. Equal spans nest both ways;
    // B is reported as the inner element.
    const [inner, outer, i0, i1, o0, o1] = bInsideA
      ? (['B', 'A', b0, b1, a0, a1] as const)
      : (['A', 'B', a0, a1, b0, b1] as const);
    pushOffset(out, axis, near, ar, br, insetLabel(near, inner, outer, i0 - o0));
    pushOffset(out, axis, far, ar, br, insetLabel(far, inner, outer, o1 - i1));
    pushOffset(out, axis, center, ar, br);
    return;
  }

  // The facing direction is the edge pair that borders the space between the spans:
  // far→near when A sits first, near→far when B sits first. It is a real gap when the
  // spans are separated and an overlap depth when they cross; the opposite direction
  // measures the union span either way — neither is inferred from the delta's sign.
  const separated = a1 <= b0 || b1 <= a0;
  const facingFrom = a0 <= b0 ? far : near;
  for (const [fromEdge, toEdge] of [
    [far, near],
    [near, far],
  ] as const) {
    const value = gapBetween({ rect: ar, edge: fromEdge }, { rect: br, edge: toEdge });
    const noun = fromEdge === facingFrom ? (separated ? 'gap' : 'overlap') : 'span';
    out.push({ kind: 'gap', axis, from: { edge: fromEdge }, to: { edge: toEdge }, value, label: gapLabel(noun, axis, fromEdge, toEdge, value) });
  }
  for (const edge of [near, far, center] as const) pushOffset(out, axis, edge, ar, br);
}

/** All candidate relations between A and B, grouped as horizontal then vertical. */
export function relationCandidates(a: MeasureTarget, b: MeasureTarget): RelationCandidate[] {
  const out: RelationCandidate[] = [];
  pushAxisCandidates(out, 'x', a.pageRect, b.pageRect);
  pushAxisCandidates(out, 'y', a.pageRect, b.pageRect);
  return out;
}
