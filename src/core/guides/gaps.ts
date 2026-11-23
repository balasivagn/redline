/**
 * Distances between parallel guides. Positions are document CSS px; a gap is the spacing
 * between two same-axis neighbours. Used to render dimension lines between a guide and its
 * neighbours (selected/dragged) and through the pointer when it sits inside a gap.
 */
import { guidesOnAxis } from './state';
import type { AlignmentGuide, GuideAxis } from './types';

export interface GuideGap {
  axis: GuideAxis;
  /** Lower-position guide's coordinate. */
  from: number;
  /** Higher-position guide's coordinate. */
  to: number;
  /** to − from (always >= 0). */
  distance: number;
}

/** Closest same-axis guides on each side of `position` (document space). */
export function neighbors(
  guides: AlignmentGuide[],
  axis: GuideAxis,
  position: number,
  skipId?: string,
): { before: AlignmentGuide | null; after: AlignmentGuide | null } {
  let before: AlignmentGuide | null = null;
  let after: AlignmentGuide | null = null;
  for (const g of guides) {
    if (g.axis !== axis || g.id === skipId) continue;
    if (g.position < position && (!before || g.position > before.position)) before = g;
    if (g.position > position && (!after || g.position < after.position)) after = g;
  }
  return { before, after };
}

const mkGap = (axis: GuideAxis, from: number, to: number): GuideGap => ({ axis, from, to, distance: to - from });

/** The gap enclosing a document position, when it sits strictly between two same-axis guides. */
export function gapAt(guides: AlignmentGuide[], axis: GuideAxis, position: number, skipId?: string): GuideGap | null {
  const { before, after } = neighbors(guides, axis, position, skipId);
  return before && after ? mkGap(axis, before.position, after.position) : null;
}

/** Gaps on both sides of one guide (its spacing to each neighbour). */
export function gapsAround(guides: AlignmentGuide[], guide: AlignmentGuide): GuideGap[] {
  const { before, after } = neighbors(guides, guide.axis, guide.position, guide.id);
  const out: GuideGap[] = [];
  if (before) out.push(mkGap(guide.axis, before.position, guide.position));
  if (after) out.push(mkGap(guide.axis, guide.position, after.position));
  return out;
}

/** Every consecutive gap on an axis (for a "show all distances" style readout). */
export function allGaps(guides: AlignmentGuide[], axis: GuideAxis): GuideGap[] {
  const sorted = guidesOnAxis(guides, axis);
  const out: GuideGap[] = [];
  for (let i = 1; i < sorted.length; i++) out.push(mkGap(axis, sorted[i - 1]!.position, sorted[i]!.position));
  return out;
}
