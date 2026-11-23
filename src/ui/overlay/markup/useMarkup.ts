/**
 * Markup state — session-scoped per page key. Strokes and their undo history live only in
 * memory (no storage contract exists for markup): a reload clears them, and undo history
 * never crosses pages. Stashing per key means an in-session A→B→A navigation keeps each
 * route's own drawings.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addStroke,
  canRedoMarkup,
  canUndoMarkup,
  clearStrokes,
  commitMarkup,
  markupHistoryOf,
  redoMarkup,
  removeStroke,
  undoMarkup,
  type MarkupHistory,
  type MarkupStroke,
} from '../../../core/markup';

export interface MarkupApi {
  strokes: MarkupStroke[];
  canUndo: boolean;
  canRedo: boolean;
  /** Commit a finished stroke (one undo step). */
  add: (s: MarkupStroke) => void;
  remove: (id: string) => void;
  clear: () => void;
  /** Returns false when nothing is undoable/redoable. */
  undo: () => boolean;
  redo: () => boolean;
}

export function useMarkup(pageKey: string): MarkupApi {
  /** pageKey → history, for in-session route round-trips. */
  const storeRef = useRef(new Map<string, MarkupHistory>());
  const [hist, setHist] = useState<MarkupHistory>(() => markupHistoryOf());
  const histRef = useRef(hist);
  histRef.current = hist;
  const keyRef = useRef(pageKey);

  useEffect(() => {
    if (keyRef.current === pageKey) return;
    storeRef.current.set(keyRef.current, histRef.current); // stash outgoing page
    keyRef.current = pageKey;
    const next = storeRef.current.get(pageKey) ?? markupHistoryOf();
    histRef.current = next;
    setHist(next);
  }, [pageKey]);

  const apply = useCallback((next: MarkupHistory) => {
    if (next === histRef.current) return false;
    histRef.current = next;
    setHist(next);
    return true;
  }, []);

  const add = useCallback((s: MarkupStroke) => apply(commitMarkup(histRef.current, addStroke(histRef.current.present, s))), [apply]);
  const remove = useCallback((id: string) => apply(commitMarkup(histRef.current, removeStroke(histRef.current.present, id))), [apply]);
  const clear = useCallback(() => apply(commitMarkup(histRef.current, clearStrokes(histRef.current.present))), [apply]);
  const undo = useCallback(() => apply(undoMarkup(histRef.current)), [apply]);
  const redo = useCallback(() => apply(redoMarkup(histRef.current)), [apply]);

  return { strokes: hist.present, canUndo: canUndoMarkup(hist), canRedo: canRedoMarkup(hist), add, remove, clear, undo, redo };
}
