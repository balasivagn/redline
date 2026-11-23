/**
 * AlignmentGuides — per-page H/V alignment guides with viewport rulers, edge snapping,
 * parallel-guide distances, undo/redo and a self-contained control bar.
 *
 * Interaction model (while enabled + visible):
 * - click the page surface → place guide(s) at the snapped position
 * - drag a guide line (pointer capture) → move it, with snapping; release commits
 * - drag out of a ruler → create a guide
 * - click a guide → select; Delete/⌫ or the 🗑 button removes it; right-click removes it too
 * - ⌘/Ctrl+Z and ⇧⌘Z/Ctrl+Y → undo/redo; Esc → deselect only (never eats the mode exit)
 * - pointer between parallel guides → their spacing; on a selected guide → both neighbours
 *
 * Guides are document-space (positions = page CSS px), so they stay glued to content on
 * scroll. While disabled, placed guides still render as passive, non-interactive lines —
 * zero listeners, zero pointer interception.
 *
 * Persistence: nothing is written before this page's initial load resolves — a save fired
 * early would persist a list that doesn't yet include the stored guides and silently clobber
 * them. Edits made while the load is in flight are merged with the stored result (stored
 * guides survive unless explicitly removed; local adds/moves always win) and written back
 * once. A failed load marks the tool 'error' and suppresses writes for that page entirely —
 * stored data stays untouched and the tool keeps working unpersisted.
 *
 * Keyboard ownership: while the panel is enabled the host carries `data-rl-guides-active`,
 * which the Overlay checks to yield its own ⌘Z measurement-undo (both live on the same
 * window listener and registration order can't arbitrate them). Hidden guides (👁 off) keep
 * the marker and the keyboard: undo/redo still work like the panel's own buttons, but Delete
 * and Esc are inert because hiding clears the selection — nothing acts on what can't be seen.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { fmtPx } from '../../../core/measure/geometry';
import {
  addGuide,
  canRedo,
  canUndo,
  clearGuides,
  commit,
  commitDrag,
  EdgeScanner,
  findGuide,
  gapAt,
  gapsAround,
  historyOf,
  parseGuides,
  redo,
  removeGuide,
  serializeGuides,
  setGuidePosition,
  snapCandidates,
  snapViewPosition,
  undo,
  type AlignmentGuide,
  type GuideAxis,
  type GuideGap,
  type GuidesHistory,
  type GuidesPersistence,
  type SerializedGuides,
} from '../../../core/guides';
import { newId } from '../../../core/schema';
import type { Corner } from '../../../core/settings';
import { deepTarget, isEditableTarget } from '../shortcuts';
import { useViewportTick } from '../hooks';
import { useOverlayPanel } from '../layout/OverlayLayout';
import { GuidesPanel, type GuideLoadStatus, type GuidePlacement } from './GuidesPanel';
import { Rulers, RULER_SIZE } from './Rulers';

export type { GuideLoadStatus };

const HIT = 10; // hit-strip thickness around a guide line, CSS px
const DRAG_THRESHOLD = 3; // pointer travel that turns a press into a move

export interface AlignmentGuidesProps {
  /** Page identity; guides + history reset and re-load when it changes (SPA-safe). */
  pageKey: string;
  /** Our shadow host — excluded from snap-edge scanning. */
  host: HTMLElement;
  /** Optional per-page storage adapter (background is the only writer; wire it to
   *  `settings/set` or a dedicated RPC). Omit and drive `onChange`/`initialState` instead. */
  persistence?: GuidesPersistence;
  suppressed?: boolean;
  onArmTool?: () => void;
  /** The toolbar's corner — expanded workspace chrome prefers it so it packs near the anchor. */
  pillCorner?: Corner;
  /** Seed blob used when persistence is absent or until `load` resolves. */
  initialState?: SerializedGuides | null;
  /** Called with the serializable blob after every committed change. */
  onChange?: (state: SerializedGuides) => void;
}

interface Drag {
  id: string;
  axis: GuideAxis;
  /** Position at pointerdown (used to detect no-op drags). */
  from: number;
  /** The guide list before this interaction began — pushed to `past` on commit. */
  preDrag: AlignmentGuide[];
  /** Created via ruler drag: an unmoved release cancels it. */
  isNew: boolean;
  moved: boolean;
  sx: number;
  sy: number;
  edge: number | null;
}

const axesFor = (p: GuidePlacement): GuideAxis[] => (p === 'both' ? ['h', 'v'] : [p]);

export function AlignmentGuides({ pageKey, host, persistence, initialState, onChange, suppressed = false, onArmTool, pillCorner = 'tr' }: AlignmentGuidesProps) {
  // Workspace chrome registers with the shared packer: the expanded palette belongs near
  // the toolbar anchor rather than owning an independent corner, and it never collides.
  const toggleLayout = useOverlayPanel({ id: 'guides-toggle', corner: pillCorner });
  const panelLayout = useOverlayPanel({ id: 'guides-panel', corner: pillCorner });
  const [enabled, setEnabled] = useState(false);
  const [visible, setVisible] = useState(true);
  const [placement, setPlacement] = useState<GuidePlacement>('both');
  const [snapOn, setSnapOn] = useState(true);
  const [showGaps, setShowGaps] = useState(true);
  const [history, setHistory] = useState<GuidesHistory>(() => historyOf(initialState?.guides ?? []));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [overSurface, setOverSurface] = useState(false);
  const [loadStatus, setLoadStatus] = useState<GuideLoadStatus>('idle');
  const [saveFailed, setSaveFailed] = useState(false);

  const tick = useViewportTick(); // keep lines glued to document positions on scroll/resize
  const guides = history.present;

  // Ref mirrors so the single-registered window listeners never see stale state.
  const historyRef = useRef(history);
  historyRef.current = history;
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const placementRef = useRef(placement);
  placementRef.current = placement;
  const snapOnRef = useRef(snapOn);
  snapOnRef.current = snapOn;
  const persistenceRef = useRef(persistence);
  persistenceRef.current = persistence;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const pageKeyRef = useRef(pageKey);
  pageKeyRef.current = pageKey;
  const editRevisionRef = useRef(0);
  const dragRef = useRef<Drag | null>(null);
  const scannerRef = useRef<EdgeScanner | null>(null);
  if (!scannerRef.current) scannerRef.current = new EdgeScanner(host);
  /** The pageKey whose initial load resolved — the only key it's safe to write for. */
  const loadedKeyRef = useRef<string | null>(null);
  /** Ids removed while a load was in flight — the merge must not resurrect them. */
  const pendingRemovedRef = useRef<Set<string>>(new Set());
  const loadStatusRef = useRef<GuideLoadStatus>('idle');
  const setStatus = (s: GuideLoadStatus) => {
    loadStatusRef.current = s;
    setLoadStatus(s);
  };

  // ─── Persistence ──────────────────────────────────────────────────────────

  /**
   * Storage is writable only once this page's initial load resolved — or when no adapter is
   * wired at all. While loading (and forever after a failed load) a write would persist a
   * list that's missing the stored guides and silently clobber them.
   */
  const writable = () => !persistenceRef.current || loadedKeyRef.current === pageKeyRef.current;

  /** Fire onChange + adapter save for the current page; a rejected save is flagged, not thrown. */
  const writeBlob = (list: AlignmentGuide[], vis: boolean) => {
    const blob = serializeGuides(list, vis);
    try {
      onChangeRef.current?.(blob);
    } catch {
      /* integrator callback must not break the tool */
    }
    const save = persistenceRef.current?.save;
    if (!save) return;
    try {
      void Promise.resolve(save(pageKeyRef.current, blob)).then(
        () => setSaveFailed(false),
        () => setSaveFailed(true),
      );
    } catch {
      setSaveFailed(true);
    }
  };

  const persist = (list: AlignmentGuide[], vis: boolean) => {
    editRevisionRef.current++;
    if (!writable()) return; // deferred until the load resolves (or forever, if it failed)
    writeBlob(list, vis);
  };

  // Load (or seed) whenever the page changes. History resets — undo must not cross pages.
  useEffect(() => {
    let alive = true;
    const adapter = persistenceRef.current;
    // Reset for the new page — history and pending ops never cross pages.
    const seed = initialState ?? null;
    const base = historyOf(seed?.guides ?? []);
    historyRef.current = base;
    setHistory(base);
    setVisible(seed?.visible ?? true);
    visibleRef.current = seed?.visible ?? true;
    setSelectedId(null);
    dragRef.current = null;
    loadedKeyRef.current = null;
    pendingRemovedRef.current = new Set();
    setSaveFailed(false);
    const revision = editRevisionRef.current;

    if (!adapter) {
      setStatus('idle');
      return () => {
        alive = false;
      };
    }
    setStatus('loading');
    Promise.resolve()
      .then(() => adapter.load(pageKey))
      .then((raw) => {
        if (!alive) return;
        const stored = parseGuides(raw);
        loadedKeyRef.current = pageKey;
        setStatus('ready');
        if (revision === editRevisionRef.current) {
          // Clean window: adopt the stored snapshot (empty storage keeps the seed).
          if (!stored) return;
          const h = historyOf(stored.guides);
          historyRef.current = h;
          setHistory(h);
          setVisible(stored.visible);
          visibleRef.current = stored.visible;
          return;
        }
        // Edits raced the load: merge instead of replace. Stored guides survive unless the
        // user removed them during the window; local adds/moves always win. The merged list
        // becomes the new undo baseline and is written back once — the deferred write.
        const local = historyRef.current.present;
        const localIds = new Set(local.map((g) => g.id));
        const merged = stored
          ? [...stored.guides.filter((g) => !localIds.has(g.id) && !pendingRemovedRef.current.has(g.id)), ...local]
          : local;
        const h = historyOf(merged);
        historyRef.current = h;
        setHistory(h);
        if (selectedRef.current && !findGuide(merged, selectedRef.current)) setSelectedId(null);
        writeBlob(merged, visibleRef.current);
      })
      .catch(() => {
        // Failed load → 'error', loadedKey stays null: writes stay suppressed so a blind
        // save can never clobber what's actually stored.
        if (alive) setStatus('error');
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageKey]);

  // ─── History mutators ─────────────────────────────────────────────────────

  /** Commit a change: update state + persist. */
  const setHist = (h: GuidesHistory) => {
    if (loadStatusRef.current === 'loading') {
      // Track removals so the pending load's merge can't resurrect them (undo re-adding an id
      // clears it again — the local copy wins by id anyway).
      const nextIds = new Set(h.present.map((g) => g.id));
      for (const g of historyRef.current.present) if (!nextIds.has(g.id)) pendingRemovedRef.current.add(g.id);
      for (const g of h.present) pendingRemovedRef.current.delete(g.id);
    }
    historyRef.current = h;
    setHistory(h);
    persist(h.present, visibleRef.current);
  };

  /** Commit when `next` actually differs (same reference = no-op). */
  const commitNext = (next: AlignmentGuide[]) => {
    const h = historyRef.current;
    if (next === h.present) return;
    setHist(commit(h, next));
  };

  /** Live (uncommitted) list mutation — used mid-drag; nothing is persisted yet. */
  const setLive = (list: AlignmentGuide[]) => {
    const h = { ...historyRef.current, present: list };
    historyRef.current = h;
    setHistory(h);
  };

  const applyHistory = (fn: (h: GuidesHistory) => GuidesHistory) => {
    const h2 = fn(historyRef.current);
    if (h2 === historyRef.current) return;
    if (selectedRef.current && !findGuide(h2.present, selectedRef.current)) setSelectedId(null);
    setHist(h2);
  };

  // ─── Coordinates & snapping ───────────────────────────────────────────────

  const docExtent = (axis: GuideAxis): number => {
    const el = document.documentElement;
    const s = axis === 'h' ? el?.scrollHeight : el?.scrollWidth;
    return s && s > 0 ? s : Number.POSITIVE_INFINITY;
  };

  const clampPos = (axis: GuideAxis, docPos: number) => Math.min(Math.max(0, docPos), docExtent(axis));

  /** Snap a viewport-space coordinate: element edges + the other guides' positions. */
  const snapFor = (axis: GuideAxis, rawView: number, skipId?: string) => {
    if (!snapOnRef.current) return { position: rawView, edge: null };
    const edges = scannerRef.current?.edges(window.innerWidth, window.innerHeight) ?? null;
    const extra = historyRef.current.present
      .filter((g) => g.axis === axis && g.id !== skipId)
      .map((g) => g.position - (axis === 'h' ? window.scrollY : window.scrollX));
    return snapViewPosition(rawView, snapCandidates(edges, axis, extra));
  };

  const viewToDoc = (axis: GuideAxis, viewPos: number) => viewPos + (axis === 'h' ? window.scrollY : window.scrollX);

  const addAt = (axis: GuideAxis, docPos: number) => {
    commitNext(addGuide(historyRef.current.present, axis, clampPos(axis, docPos)));
  };

  const deleteSelected = () => {
    const sel = selectedRef.current;
    if (!sel) return;
    commitNext(removeGuide(historyRef.current.present, sel));
    setSelectedId(null);
  };

  const setVisibleAndPersist = (on: boolean) => {
    setVisible(on);
    visibleRef.current = on;
    if (!on) {
      setSelectedId(null); // hidden guides can't be selected or deleted
      const d = dragRef.current; // hiding mid-drag abandons it — restore the pre-drag list
      if (d) {
        dragRef.current = null;
        const h = { ...historyRef.current, present: d.preDrag };
        historyRef.current = h;
        setHistory(h);
      }
    }
    persist(historyRef.current.present, on);
  };

  // ─── Drag lifecycle ───────────────────────────────────────────────────────

  const beginDrag = (e: ReactPointerEvent, d: Omit<Drag, 'sx' | 'sy' | 'moved' | 'edge'>) => {
    try {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {
      /* environments without pointer capture still get the window listeners */
    }
    dragRef.current = { ...d, sx: e.clientX, sy: e.clientY, moved: false, edge: null };
  };

  const onGuideDown = (e: ReactPointerEvent, g: AlignmentGuide) => {
    if (e.button !== 0 || !visibleRef.current) return;
    e.stopPropagation();
    setSelectedId(g.id);
    beginDrag(e, { id: g.id, axis: g.axis, from: g.position, preDrag: historyRef.current.present, isNew: false });
  };

  /** Ruler drag-out: create the guide live, then let the shared drag path place it. */
  const onRulerCreate = (axis: GuideAxis, e: ReactPointerEvent) => {
    if (e.button !== 0 || !visibleRef.current) return;
    e.stopPropagation();
    const rawView = axis === 'h' ? e.clientY : e.clientX;
    const docPos = clampPos(axis, snapFor(axis, rawView).position + (axis === 'h' ? window.scrollY : window.scrollX));
    const id = newId('gd');
    const pre = historyRef.current.present;
    setLive([...pre, { id, axis, position: docPos }]);
    setSelectedId(id);
    beginDrag(e, { id, axis, from: docPos, preDrag: pre, isNew: true });
  };

  // Active-tool marker: while the guides panel is enabled this tool owns ⌘Z/⌫/Esc on the
  // page. The Overlay's measurement undo lives on the same window listener and can't be
  // ordered against ours — it must check `host[data-rl-guides-active]` and yield. The marker
  // stays while guides are merely hidden (undo still works, matching the panel's buttons);
  // only collapsing the panel or unmounting removes it.
  useEffect(() => {
    if (!enabled || suppressed) return;
    host.setAttribute('data-rl-guides-active', '');
    return () => host.removeAttribute('data-rl-guides-active');
  }, [enabled, host, suppressed]);

  const interactive = enabled && visible && !suppressed;

  // Pointer tracking + drag handling — only while interactive; hidden guides add zero
  // listeners (a hide mid-drag also cancels the drag via the cleanup).
  useEffect(() => {
    if (!interactive) return;

    const onMove = (e: Event) => {
      const pe = e as PointerEvent;
      setPointer({ x: pe.clientX, y: pe.clientY });
      const d = dragRef.current;
      if (!d) return;
      if (!d.moved) {
        if (Math.hypot(pe.clientX - d.sx, pe.clientY - d.sy) < DRAG_THRESHOLD) return;
        d.moved = true;
      }
      const rawView = d.axis === 'h' ? pe.clientY : pe.clientX;
      const snapped = snapFor(d.axis, rawView, d.id);
      const docPos = clampPos(d.axis, snapped.position + (d.axis === 'h' ? window.scrollY : window.scrollX));
      setLive(setGuidePosition(historyRef.current.present, d.id, docPos));
      d.edge = snapped.edge;
    };

    const endDrag = (ok: boolean) => {
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = null;
      if (!ok || !d.moved) {
        setLive(d.preDrag); // cancel, or a ruler-create released without moving
        if (d.isNew) setSelectedId(null);
        return;
      }
      setHist(commitDrag(historyRef.current, d.preDrag));
    };

    const onUp = (e: Event) => {
      if ((e as PointerEvent).button === 0) endDrag(true);
    };
    const onCancel = () => endDrag(false);
    const onOut = (e: Event) => {
      if (!(e as PointerEvent).relatedTarget) setPointer(null);
    };

    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    window.addEventListener('pointerout', onOut, true);
    window.addEventListener('blur', onCancel);
    return () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('pointerout', onOut, true);
      window.removeEventListener('blur', onCancel);
      dragRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interactive]);

  // Keyboard: undo/redo, delete selected, deselect. Never armed while typing. Armed while the
  // panel is enabled — hidden guides keep undo/redo (the panel buttons stay live too) but
  // Delete/Esc are inert because hiding drops the selection.
  useEffect(() => {
    if (!enabled || suppressed) return;
    const onKey = (e: KeyboardEvent) => {
      if (isEditableTarget(deepTarget(e))) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && !e.altKey && (k === 'z' || k === 'y')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        applyHistory(k === 'y' || e.shiftKey ? redo : undo);
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!selectedRef.current) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        deleteSelected();
        return;
      }
      if (e.key === 'Escape') {
        if (selectedRef.current) setSelectedId(null);
        else setEnabled(false);
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, suppressed]);

  // ─── Placement (click on the capture surface) ─────────────────────────────

  const onSurfaceClick = (e: ReactMouseEvent) => {
    if (e.button !== 0 || !visibleRef.current) return;
    e.stopPropagation();
    let next = historyRef.current.present;
    const before = next;
    for (const axis of axesFor(placementRef.current)) {
      const rawView = axis === 'h' ? e.clientY : e.clientX;
      const snapped = snapFor(axis, rawView);
      next = addGuide(next, axis, clampPos(axis, snapped.position + (axis === 'h' ? window.scrollY : window.scrollX)));
    }
    if (next !== before) commitNext(next);
  };

  // ─── Derived visuals ──────────────────────────────────────────────────────

  const scrollX = window.scrollX;
  const scrollY = window.scrollY;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const preview = useMemo(() => {
    if (!enabled || suppressed || !visible || !overSurface || !pointer || dragRef.current) return null;
    const out: { axis: GuideAxis; view: number; snapped: boolean }[] = [];
    for (const axis of axesFor(placement)) {
      const raw = axis === 'h' ? pointer.y : pointer.x;
      const r = snapFor(axis, raw);
      out.push({ axis, view: r.position, snapped: r.edge !== null });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, suppressed, visible, overSurface, pointer, placement, snapOn, guides, tick]);

  const gaps = useMemo<GuideGap[]>(() => {
    if (!enabled || suppressed || !visible || !showGaps) return [];
    const anchor = (dragRef.current && findGuide(guides, dragRef.current.id)) || findGuide(guides, selectedId);
    if (anchor) return gapsAround(guides, anchor);
    if (!overSurface || !pointer) return [];
    const out: GuideGap[] = [];
    const gh = gapAt(guides, 'h', pointer.y + scrollY);
    const gv = gapAt(guides, 'v', pointer.x + scrollX);
    if (gh) out.push(gh);
    if (gv) out.push(gv);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, suppressed, visible, showGaps, guides, selectedId, overSurface, pointer, tick]);

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <>
      {/* capture surface — sits under strips/rulers, only while interactive */}
      {interactive && (
        <div
          data-rl-guides-surface=""
          className="pointer-events-auto fixed inset-0 cursor-crosshair"
          onPointerEnter={() => setOverSurface(true)}
          onPointerLeave={() => setOverSurface(false)}
          onClick={onSurfaceClick}
        />
      )}

      {/* guides: interactive strips while enabled, passive reference lines otherwise */}
      {visible &&
        guides.map((g) => {
          const view = g.axis === 'h' ? g.position - scrollY : g.position - scrollX;
          const sel = g.id === selectedId;
          if (!interactive) {
            return (
              <div
                key={g.id}
                data-rl-guide={g.id}
                className="pointer-events-none fixed"
                style={
                  g.axis === 'h'
                    ? { left: 0, right: 0, top: view, height: 1, background: 'var(--color-rl-accent)' }
                    : { top: 0, bottom: 0, left: view, width: 1, background: 'var(--color-rl-accent)' }
                }
              />
            );
          }
          return (
            <div
              key={g.id}
              data-rl-guide={g.id}
              data-rl-guide-hit=""
              className={`pointer-events-auto fixed ${g.axis === 'h' ? 'cursor-ns-resize' : 'cursor-ew-resize'}`}
              style={
                g.axis === 'h'
                  ? { left: 0, right: 0, top: view - HIT / 2, height: HIT }
                  : { top: 0, bottom: 0, left: view - HIT / 2, width: HIT }
              }
              onPointerDown={(e) => onGuideDown(e, g)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                commitNext(removeGuide(historyRef.current.present, g.id));
                if (selectedRef.current === g.id) setSelectedId(null);
              }}
            >
              <div
                className="pointer-events-none absolute"
                style={
                  g.axis === 'h'
                    ? { left: 0, right: 0, top: HIT / 2 - (sel ? 1 : 0.5), height: sel ? 2 : 1, background: sel ? 'var(--color-rl-accent-2)' : 'var(--color-rl-accent)' }
                    : { top: 0, bottom: 0, left: HIT / 2 - (sel ? 1 : 0.5), width: sel ? 2 : 1, background: sel ? 'var(--color-rl-accent-2)' : 'var(--color-rl-accent)' }
                }
              />
              <div
                className={`pointer-events-none absolute rounded px-1 font-mono text-[10px] leading-4 shadow ${
                  sel ? 'bg-rl-accent text-white' : 'bg-rl-ink/85 text-rl-muted'
                }`}
                style={g.axis === 'h' ? { left: RULER_SIZE + 6, top: HIT / 2 - 8 } : { top: RULER_SIZE + 6, left: HIT / 2 - 8 }}
              >
                {fmtPx(g.position)}
              </div>
            </div>
          );
        })}

      {/* placement preview (snapped position = what a click would place) */}
      {preview?.map((p) => (
        <div
          key={p.axis}
          data-rl-guide-preview={p.axis}
          className="pointer-events-none fixed"
          style={
            p.axis === 'h'
              ? { left: 0, right: 0, top: p.view, borderTop: `1px dashed var(--color-rl-accent-2)`, opacity: p.snapped ? 1 : 0.55 }
              : { top: 0, bottom: 0, left: p.view, borderLeft: `1px dashed var(--color-rl-accent-2)`, opacity: p.snapped ? 1 : 0.55 }
          }
        />
      ))}

      {/* parallel-guide distances */}
      {gaps.length > 0 && (
        <>
          <svg className="pointer-events-none fixed inset-0" width="100%" height="100%" aria-hidden="true">
            {gaps.map((gap, i) => {
              const along = gap.axis === 'h' ? (pointer?.x ?? vw / 2) : (pointer?.y ?? vh / 2);
              const a = gap.from - (gap.axis === 'h' ? scrollY : scrollX);
              const b = gap.to - (gap.axis === 'h' ? scrollY : scrollX);
              const T = 4; // end-tick half length
              return gap.axis === 'h' ? (
                <g key={i} stroke="var(--color-rl-warn)" strokeWidth={1}>
                  <line x1={along} y1={a} x2={along} y2={b} />
                  <line x1={along - T} y1={a} x2={along + T} y2={a} />
                  <line x1={along - T} y1={b} x2={along + T} y2={b} />
                </g>
              ) : (
                <g key={i} stroke="var(--color-rl-warn)" strokeWidth={1}>
                  <line x1={a} y1={along} x2={b} y2={along} />
                  <line x1={a} y1={along - T} x2={a} y2={along + T} />
                  <line x1={b} y1={along - T} x2={b} y2={along + T} />
                </g>
              );
            })}
          </svg>
          {gaps.map((gap, i) => {
            const along = gap.axis === 'h' ? (pointer?.x ?? vw / 2) : (pointer?.y ?? vh / 2);
            const mid = (gap.from + gap.to) / 2 - (gap.axis === 'h' ? scrollY : scrollX);
            return (
              <div
                key={i}
                data-rl-gap-label=""
                className="pointer-events-none fixed -translate-x-1/2 -translate-y-1/2 rounded bg-rl-ink/90 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-rl-text shadow"
                style={gap.axis === 'h' ? { left: along + 14, top: mid } : { left: along, top: mid - 14 }}
              >
                {fmtPx(gap.distance)}
              </div>
            );
          })}
        </>
      )}

      {interactive && <Rulers pointer={pointer} onCreate={onRulerCreate} />}

      {enabled && !suppressed ? (
        <GuidesPanel
          panelRef={panelLayout.ref}
          panelStyle={panelLayout.style}
          placement={placement}
          onPlacement={setPlacement}
          snapOn={snapOn}
          onSnapOn={setSnapOn}
          showGaps={showGaps}
          onShowGaps={setShowGaps}
          visible={visible}
          onVisible={setVisibleAndPersist}
          canUndo={canUndo(history)}
          canRedo={canRedo(history)}
          onUndo={() => applyHistory(undo)}
          onRedo={() => applyHistory(redo)}
          selected={findGuide(guides, selectedId)}
          onDeleteSelected={deleteSelected}
          onClear={() => commitNext(clearGuides(historyRef.current.present))}
          onAdd={(axis, pos) => addAt(axis, pos)}
          onClose={() => setEnabled(false)}
          loadStatus={loadStatus}
          saveFailed={saveFailed}
        />
      ) : (
        <button
          type="button"
          ref={toggleLayout.ref}
          style={toggleLayout.style}
          data-rl-guides-toggle=""
          data-rl-guides-load={loadStatus}
          aria-label="Open guides"
          className="pointer-events-auto fixed rounded-md border border-rl-line bg-rl-ink/95 px-2 py-1 text-xs font-medium text-rl-text shadow-lg hover:bg-rl-ink-2"
          onClick={() => { onArmTool?.(); setEnabled(true); }}
        >
          ◱ Guides{guides.length > 0 ? ` ${guides.length}` : ''}
        </button>
      )}
    </>
  );
}
