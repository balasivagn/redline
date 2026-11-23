/**
 * Markup list ops + bounded undo/redo. Whole-list snapshots like the guides store — stroke
 * lists stay small, and snapshots make add/remove/clear uniformly reversible. Drawing mutates
 * a live draft outside history; only the finished stroke commits, so one stroke = one undo step.
 */
import { newId } from '../schema';
import type { MarkupPoint, MarkupStroke, MarkupTool } from './types';

export const MARKUP_HISTORY_LIMIT = 100;

export interface MarkupHistory {
  past: MarkupStroke[][];
  present: MarkupStroke[];
  future: MarkupStroke[][];
}

export function markupHistoryOf(strokes: MarkupStroke[] = []): MarkupHistory {
  return { past: [], present: strokes, future: [] };
}

export const canUndoMarkup = (h: MarkupHistory): boolean => h.past.length > 0;
export const canRedoMarkup = (h: MarkupHistory): boolean => h.future.length > 0;

/** Commit a replacement list: `present` becomes undoable, the redo lane clears. */
export function commitMarkup(h: MarkupHistory, next: MarkupStroke[]): MarkupHistory {
  if (next === h.present) return h;
  const past = h.past.length >= MARKUP_HISTORY_LIMIT ? [...h.past.slice(1), h.present] : [...h.past, h.present];
  return { past, present: next, future: [] };
}

export function undoMarkup(h: MarkupHistory): MarkupHistory {
  const prev = h.past[h.past.length - 1];
  if (prev === undefined) return h;
  return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] };
}

export function redoMarkup(h: MarkupHistory): MarkupHistory {
  const next = h.future[0];
  if (next === undefined) return h;
  return { past: [...h.past, h.present], present: next, future: h.future.slice(1) };
}

// ─── List ops (pure — wrap the result in `commitMarkup` to make it undoable) ──

export function makeStroke(tool: MarkupTool, color: string, width: number, points: MarkupPoint[], id = newId('mk')): MarkupStroke {
  return { id, tool, color, width, points, createdAt: Date.now() };
}

export function addStroke(strokes: MarkupStroke[], s: MarkupStroke): MarkupStroke[] {
  return [...strokes, s];
}

export function removeStroke(strokes: MarkupStroke[], id: string): MarkupStroke[] {
  return strokes.some((s) => s.id === id) ? strokes.filter((s) => s.id !== id) : strokes;
}

export function clearStrokes(strokes: MarkupStroke[]): MarkupStroke[] {
  return strokes.length === 0 ? strokes : [];
}

export function findStroke(strokes: MarkupStroke[], id: string | null | undefined): MarkupStroke | null {
  return strokes.find((s) => s.id === id) ?? null;
}
