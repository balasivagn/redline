import { useCallback, useEffect, useRef, useState } from 'react';
import type { Rect } from '../../../core/schema';
import type { Measurement } from '../../../core/measure/schema';
import { measurementBounds, pageToViewport, unionRect } from '../../../core/measure/geometry';
import { guidesForMeasurement } from '../../../core/measure/guides';
import { liveMeasureState, liveStateEqual, targetsMatchSnapshot } from '../../../core/measure/capture';
import { rpc } from '../../../core/rpc';
import { captureShot } from '../annotation';

const SHOT_PAD = 48;

/** Viewport rect covering a measurement's document-space bounds, padded. */
export function measurementShotRect(m: Measurement): Rect {
  const scroll = { x: window.scrollX, y: window.scrollY };
  const u = unionRect(measurementBounds(m).map((r) => pageToViewport(r, scroll)));
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const x = Math.max(0, u.x - SHOT_PAD);
  const y = Math.max(0, u.y - SHOT_PAD);
  return {
    x,
    y,
    width: Math.min(vw, u.x + u.width + SHOT_PAD) - x,
    height: Math.min(vh, u.y + u.height + SHOT_PAD) - y,
  };
}

/** The capture-result fields a shot promise may merge into a measurement (never observed/desired). */
export function shotResultFields(next: Measurement): Pick<Measurement, 'shot' | 'note'> {
  return { shot: next.shot, note: next.note };
}

/**
 * Capture an annotated screenshot for a measurement. Coherent capture transaction: live view +
 * target state is snapshotted before the async capture and compared after — scroll, resize, zoom,
 * node replacement or geometry drift during the await all flag the shot (retry once → 'moved').
 * Stored targets that no longer match live DOM/identity mark the shot 'historical' rather than
 * silently overlaying guides on different content. Returns an updated measurement — either with
 * `shot` set, or `note` explaining the numeric-only evidence.
 */
export async function captureMeasureShot(host: HTMLElement, m: Measurement): Promise<Measurement> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const before = liveMeasureState(m);
    const href = location.href;
    const staleEvidence = m.source === 'dom' && !targetsMatchSnapshot(m);
    try {
      const res = await captureShot(host, measurementShotRect(m), { width: window.innerWidth, height: window.innerHeight }, guidesForMeasurement(m, before.scroll));
      if (!res) return { ...m, note: 'screenshot: measurement is off-screen (numeric evidence only)' };
      // A navigation mid-capture means the pixels belong to another page — count it as moved.
      const moved = location.href !== href || !liveStateEqual(before, liveMeasureState(m));
      const shot = { shotId: res.shotId, width: res.width, height: res.height, ...(res.path ? { path: res.path } : {}), status: 'ok' as const };
      if (!moved)
        return staleEvidence
          ? { ...m, shot, note: 'targets changed since measurement — screenshot flagged historical' }
          : { ...m, shot, note: undefined };
      if (attempt === 1)
        return {
          ...m,
          shot: { ...shot, status: 'moved' as const },
          note: 'page geometry moved during capture — screenshot kept, flagged',
        };
      await new Promise((r) => setTimeout(r, 250));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (attempt === 1) return { ...m, note: `screenshot failed: ${msg} (numeric evidence only)` };
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  return m;
}

export interface MeasurementsApi {
  list: Measurement[];
  /** Ordered ids for chip labels (M1, M2…). Labels are stable per page: ids register once. */
  indexOf: (id: string) => number;
  add: (m: Measurement) => void;
  update: (id: string, patch: Partial<Measurement>) => void;
  remove: (id: string) => void;
  /** Register ids for labelling without pinning (e.g. measurements loaded from a saved finding). */
  remember: (ids: string[]) => void;
  /** Explicit clear: empties the current page AND deletes its persisted list. A route change
   *  resets in-memory page state without going through here — the stored list survives. */
  clear: () => void;
  /**
   * Ownership transfer: drop ids that were persisted onto a saved annotation. Removes them
   * from the live list AND marks them released so a later undo can't resurrect them — undoing
   * a released id would duplicate evidence the annotation now owns. Re-adding the same id
   * (detach back onto the page) un-releases it.
   */
  release: (ids: string[]) => void;
  /** Undo the last add/remove/clear on this page. Returns false when nothing is undoable. */
  undo: () => boolean;
}

const UNDO_LIMIT = 50;

/**
 * Page-pinned measurements (evidence pins on the page until attached to a finding), persisted
 * per page through measure/list + measure/save so standalone pins survive reload/navigation.
 *
 * Lifecycle: on `pageKey` change the hook resets to the new page's persisted list — an in-memory
 * reset, never a delete. No storage write happens before that page's initial load resolves; a
 * stale load (route changed mid-flight) or a failed load can never overwrite the local list.
 * Saves are serialized on one queue; each carries the page key and list snapshot captured at
 * mutation time, so a save for route A still lands on A after navigating to B.
 */
export function useMeasurements(pageKey: string): MeasurementsApi {
  const [list, setList] = useState<Measurement[]>([]);
  const listRef = useRef<Measurement[]>([]);
  const orderRef = useRef<string[]>([]);
  const pageKeyRef = useRef(pageKey);
  pageKeyRef.current = pageKey;
  /** Bumped per page-key change — a stale load must not write into the new page. */
  const genRef = useRef(0);
  /** The pageKey whose initial measure/list resolved (null → read-only, never write). */
  const loadedKeyRef = useRef<string | null>(null);
  /** Ids removed while a load was in flight — merged-out so the load can't resurrect them. */
  const removedRef = useRef<Set<string>>(new Set());
  /** Ids transferred to a saved annotation — undo must never resurrect them. */
  const releasedRef = useRef<Set<string>>(new Set());
  const undoRef = useRef<Measurement[][]>([]);
  const saveQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  /** Whether the current page's list is loaded and writable (keyed, so the render→effect gap can't write). */
  const writable = () => loadedKeyRef.current === pageKeyRef.current;

  const persist = useCallback(() => {
    if (loadedKeyRef.current !== pageKeyRef.current) return; // never write before the page's list has loaded
    const key = pageKeyRef.current;
    const snapshot = listRef.current;
    saveQueueRef.current = saveQueueRef.current
      .catch(() => undefined)
      .then(() => rpc('measure/save', { pageKey: key, measurements: snapshot }))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const gen = ++genRef.current;
    loadedKeyRef.current = null;
    removedRef.current = new Set();
    releasedRef.current = new Set();
    undoRef.current = [];
    listRef.current = [];
    orderRef.current = [];
    setList([]);
    let cancelled = false;
    Promise.resolve(rpc('measure/list', { pageKey }))
      .then((stored) => {
        if (cancelled || gen !== genRef.current || pageKeyRef.current !== pageKey) return;
        // Merge rather than replace: pins added/removed while the load was in flight win.
        const local = listRef.current;
        const localIds = new Set(local.map((m) => m.id));
        const merged = [...(stored ?? []).filter((m) => !localIds.has(m.id) && !removedRef.current.has(m.id)), ...local];
        for (const m of merged) if (!orderRef.current.includes(m.id)) orderRef.current.push(m.id);
        listRef.current = merged;
        loadedKeyRef.current = pageKey;
        setList(merged);
        // Write back only if local mutations during the load changed the list.
        if (merged.length !== (stored ?? []).length || merged.some((m, i) => m.id !== stored?.[i]?.id)) persist();
      })
      .catch(() => {
        // Load failed → stay unloaded: the hook never writes, so stored pins can't be clobbered.
      });
    return () => {
      cancelled = true;
    };
  }, [pageKey, persist]);

  const pushUndo = () => {
    undoRef.current.push(listRef.current);
    if (undoRef.current.length > UNDO_LIMIT) undoRef.current.shift();
  };

  const remember = useCallback((ids: string[]) => {
    for (const id of ids) if (!orderRef.current.includes(id)) orderRef.current.push(id);
  }, []);

  const add = useCallback(
    (m: Measurement) => {
      remember([m.id]);
      if (listRef.current.some((x) => x.id === m.id)) return;
      pushUndo();
      removedRef.current.delete(m.id);
      releasedRef.current.delete(m.id); // re-added (e.g. detached back) — undoable again
      listRef.current = [...listRef.current, m];
      setList(listRef.current);
      persist();
    },
    [remember, persist],
  );

  const update = useCallback(
    (id: string, patch: Partial<Measurement>) => {
      if (!listRef.current.some((m) => m.id === id)) return;
      listRef.current = listRef.current.map((m) => (m.id === id ? ({ ...m, ...patch } as Measurement) : m));
      setList(listRef.current);
      persist();
    },
    [persist],
  );

  const remove = useCallback(
    (id: string) => {
      if (!listRef.current.some((m) => m.id === id)) return;
      pushUndo();
      // orderRef keeps the id: labels (M1, M2…) stay stable across attach/detach and are never reused.
      if (!writable()) removedRef.current.add(id);
      listRef.current = listRef.current.filter((m) => m.id !== id);
      setList(listRef.current);
      persist();
    },
    [persist],
  );

  const clear = useCallback(() => {
    if (listRef.current.length === 0) return;
    pushUndo();
    if (!writable()) for (const m of listRef.current) removedRef.current.add(m.id);
    listRef.current = [];
    setList([]);
    persist(); // explicit clear persists the empty list (the record is removed)
  }, [persist]);

  const release = useCallback(
    (ids: string[]) => {
      const wanted = new Set(ids);
      for (const id of ids) releasedRef.current.add(id);
      const next = listRef.current.filter((m) => !wanted.has(m.id));
      if (next.length === listRef.current.length) return;
      listRef.current = next;
      setList(next);
      persist();
    },
    [persist],
  );

  const undo = useCallback(() => {
    const prev = undoRef.current.pop();
    if (!prev) return false;
    // A popped snapshot must not resurrect evidence that transferred to a saved annotation.
    const restored = releasedRef.current.size ? prev.filter((m) => !releasedRef.current.has(m.id)) : prev;
    if (!writable()) {
      for (const m of listRef.current) if (!restored.some((x) => x.id === m.id)) removedRef.current.add(m.id);
      for (const m of restored) removedRef.current.delete(m.id);
    }
    listRef.current = restored;
    setList(restored);
    persist();
    return true;
  }, [persist]);

  const indexOf = useCallback((id: string) => orderRef.current.indexOf(id), []);
  return { list, indexOf, add, update, remove, remember, clear, release, undo };
}
