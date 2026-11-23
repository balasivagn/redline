import { describe, expect, it } from 'vitest';
import {
  addStroke,
  canRedoMarkup,
  canUndoMarkup,
  clearStrokes,
  commitMarkup,
  findStroke,
  makeStroke,
  MARKUP_HISTORY_LIMIT,
  markupHistoryOf,
  redoMarkup,
  removeStroke,
  undoMarkup,
} from './history';

const s = (id: string, x = 0) => makeStroke('pen', '#fff', 2, [{ x, y: 0 }, { x: x + 10, y: 10 }], id);

describe('markup history', () => {
  it('commits strokes as single undo steps', () => {
    let h = markupHistoryOf();
    expect(canUndoMarkup(h)).toBe(false);
    h = commitMarkup(h, addStroke(h.present, s('a')));
    h = commitMarkup(h, addStroke(h.present, s('b', 20)));
    expect(h.present.map((x) => x.id)).toEqual(['a', 'b']);
    h = undoMarkup(h);
    expect(h.present.map((x) => x.id)).toEqual(['a']);
    h = undoMarkup(h);
    expect(h.present).toEqual([]);
    expect(canUndoMarkup(h)).toBe(false);
    h = redoMarkup(h);
    h = redoMarkup(h);
    expect(h.present.map((x) => x.id)).toEqual(['a', 'b']);
    expect(canRedoMarkup(h)).toBe(false);
  });

  it('a new commit clears the redo lane', () => {
    let h = commitMarkup(markupHistoryOf(), [s('a')]);
    h = undoMarkup(h);
    expect(canRedoMarkup(h)).toBe(true);
    h = commitMarkup(h, [s('c')]);
    expect(canRedoMarkup(h)).toBe(false);
    expect(h.present.map((x) => x.id)).toEqual(['c']);
  });

  it('remove and clear are undoable; remove of a missing id is a no-op', () => {
    let h = commitMarkup(markupHistoryOf(), [s('a'), s('b')]);
    const before = h.present;
    expect(removeStroke(before, 'nope')).toBe(before);
    h = commitMarkup(h, removeStroke(h.present, 'a'));
    expect(h.present.map((x) => x.id)).toEqual(['b']);
    h = commitMarkup(h, clearStrokes(h.present));
    expect(h.present).toEqual([]);
    h = undoMarkup(h);
    expect(h.present.map((x) => x.id)).toEqual(['b']);
    h = undoMarkup(h);
    expect(h.present.map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('clear on an empty list is a no-op (no phantom undo step)', () => {
    const h = markupHistoryOf();
    expect(clearStrokes(h.present)).toBe(h.present);
    expect(commitMarkup(h, clearStrokes(h.present))).toBe(h);
  });

  it('findStroke locates by id', () => {
    const a = s('a');
    expect(findStroke([a], 'a')).toBe(a);
    expect(findStroke([a], 'b')).toBeNull();
    expect(findStroke([a], null)).toBeNull();
  });

  it('history is bounded', () => {
    let h = markupHistoryOf();
    for (let i = 0; i < MARKUP_HISTORY_LIMIT + 10; i++) h = commitMarkup(h, [s(`s${i}`)]);
    expect(h.past.length).toBe(MARKUP_HISTORY_LIMIT);
  });
});
