/**
 * Guide list ops + bounded undo/redo.
 *
 * Undo history stores whole-list snapshots: guide lists stay small (tens, not thousands), and
 * snapshots make every op — add, move-commit, delete, clear — uniformly reversible without
 * per-op inverse bookkeeping. Dragging mutates `present` live; the pre-drag list is pushed
 * only when the drag commits, so one drag = one undo step.
 */
import { newId } from '../schema';
import type { AlignmentGuide, GuideAxis } from './types';

export const HISTORY_LIMIT = 100;

export interface GuidesHistory {
  past: AlignmentGuide[][];
  present: AlignmentGuide[];
  future: AlignmentGuide[][];
}

export function historyOf(guides: AlignmentGuide[] = []): GuidesHistory {
  return { past: [], present: guides, future: [] };
}

export const canUndo = (h: GuidesHistory): boolean => h.past.length > 0;
export const canRedo = (h: GuidesHistory): boolean => h.future.length > 0;

/**
 * Commit a replacement list: `present` becomes undoable, the redo lane clears.
 * Pass the same reference to no-op.
 */
export function commit(h: GuidesHistory, next: AlignmentGuide[]): GuidesHistory {
  if (next === h.present) return h;
  const past = h.past.length >= HISTORY_LIMIT ? [...h.past.slice(1), h.present] : [...h.past, h.present];
  return { past, present: next, future: [] };
}

/**
 * Commit where `present` was already mutated live (mid-drag). `preDrag` is the list as it was
 * before the interaction began — that is what undo should restore.
 */
export function commitDrag(h: GuidesHistory, preDrag: AlignmentGuide[]): GuidesHistory {
  const past = h.past.length >= HISTORY_LIMIT ? [...h.past.slice(1), preDrag] : [...h.past, preDrag];
  return { past, present: h.present, future: [] };
}

export function undo(h: GuidesHistory): GuidesHistory {
  const prev = h.past[h.past.length - 1];
  if (prev === undefined) return h;
  return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] };
}

export function redo(h: GuidesHistory): GuidesHistory {
  const next = h.future[0];
  if (next === undefined) return h;
  return { past: [...h.past, h.present], present: next, future: h.future.slice(1) };
}

// ─── List ops (pure — wrap the result in `commit` to make it undoable) ────────

export function addGuide(guides: AlignmentGuide[], axis: GuideAxis, position: number, id = newId('gd')): AlignmentGuide[] {
  return [...guides, { id, axis, position }];
}

export function setGuidePosition(guides: AlignmentGuide[], id: string, position: number): AlignmentGuide[] {
  return guides.map((g) => (g.id === id ? { ...g, position } : g));
}

export function removeGuide(guides: AlignmentGuide[], id: string): AlignmentGuide[] {
  return guides.filter((g) => g.id !== id);
}

export function clearGuides(guides: AlignmentGuide[]): AlignmentGuide[] {
  return guides.length === 0 ? guides : [];
}

export function findGuide(guides: AlignmentGuide[], id: string | null | undefined): AlignmentGuide | null {
  return guides.find((g) => g.id === id) ?? null;
}

/** Guides on one axis sorted by position. */
export function guidesOnAxis(guides: AlignmentGuide[], axis: GuideAxis): AlignmentGuide[] {
  return guides.filter((g) => g.axis === axis).sort((a, b) => a.position - b.position);
}
