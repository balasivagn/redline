import { describe, expect, it } from 'vitest';
import {
  addGuide,
  canRedo,
  canUndo,
  clearGuides,
  commit,
  commitDrag,
  findGuide,
  guidesOnAxis,
  historyOf,
  HISTORY_LIMIT,
  redo,
  removeGuide,
  setGuidePosition,
  undo,
  type GuidesHistory,
} from './state';
import type { AlignmentGuide } from './types';

const g = (id: string, axis: 'h' | 'v', position: number): AlignmentGuide => ({ id, axis, position });

describe('list ops', () => {
  it('adds, moves and removes guides immutably', () => {
    const base = [g('a', 'h', 10)];
    const added = addGuide(base, 'v', 40, 'b');
    expect(base).toHaveLength(1);
    expect(added[1]).toEqual({ id: 'b', axis: 'v', position: 40 });
    const moved = setGuidePosition(added, 'b', 55.5);
    expect(findGuide(moved, 'b')?.position).toBe(55.5);
    expect(findGuide(added, 'b')?.position).toBe(40); // original untouched
    expect(removeGuide(moved, 'a')).toHaveLength(1);
  });

  it('guidesOnAxis filters and sorts by position', () => {
    const list = [g('a', 'v', 90), g('b', 'h', 30), g('c', 'v', 10)];
    expect(guidesOnAxis(list, 'v').map((x) => x.id)).toEqual(['c', 'a']);
  });

  it('clearGuides returns the same reference when already empty', () => {
    const empty: AlignmentGuide[] = [];
    expect(clearGuides(empty)).toBe(empty);
    expect(clearGuides([g('a', 'h', 1)])).toEqual([]);
  });
});

describe('undo/redo history', () => {
  const put = (h: GuidesHistory, next: AlignmentGuide[]) => commit(h, next);

  it('commit pushes present to past and clears future', () => {
    let h = historyOf([]);
    h = put(h, [g('a', 'h', 10)]);
    h = put(h, [g('a', 'h', 10), g('b', 'v', 20)]);
    expect(canUndo(h)).toBe(true);
    expect(canRedo(h)).toBe(false);
    expect(h.present).toHaveLength(2);
  });

  it('undo restores, redo replays', () => {
    let h = historyOf([]);
    h = put(h, [g('a', 'h', 10)]);
    h = undo(h);
    expect(h.present).toEqual([]);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present).toEqual([g('a', 'h', 10)]);
    expect(canUndo(h)).toBe(true);
  });

  it('a new commit clears the redo lane', () => {
    let h = historyOf([]);
    h = put(h, [g('a', 'h', 1)]);
    h = undo(h);
    h = put(h, [g('b', 'v', 2)]);
    expect(canRedo(h)).toBe(false);
  });

  it('undo/redo through deletes and clears', () => {
    let h = historyOf([g('a', 'h', 1), g('b', 'v', 2)]);
    h = put(h, removeGuide(h.present, 'a'));
    h = put(h, clearGuides(h.present));
    h = undo(h); // restores the single-delete state
    expect(h.present).toEqual([g('b', 'v', 2)]);
    h = undo(h); // restores both
    expect(h.present).toEqual([g('a', 'h', 1), g('b', 'v', 2)]);
    h = redo(h);
    h = redo(h);
    expect(h.present).toEqual([]);
  });

  it('commitDrag pushes the pre-drag list, keeping the live-mutated present', () => {
    const pre = [g('a', 'h', 10)];
    let h = historyOf(pre);
    // simulate a drag: present mutated live without committing
    const live = setGuidePosition(h.present, 'a', 77);
    h = { ...h, present: live };
    h = commitDrag(h, pre);
    expect(h.present[0]!.position).toBe(77);
    h = undo(h);
    expect(h.present).toEqual(pre);
  });

  it('bounds history at HISTORY_LIMIT', () => {
    let h = historyOf([]);
    for (let i = 0; i < HISTORY_LIMIT + 10; i++) h = put(h, [g('g', 'h', i)]);
    expect(h.past).toHaveLength(HISTORY_LIMIT);
  });
});
