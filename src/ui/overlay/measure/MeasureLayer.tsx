import { useEffect, useMemo, useRef, useState } from 'react';
import { describeElement } from '../../../core/capture';
import { captureBoxModel, captureSurface, captureTarget, buildGap, buildInspect, buildManualPoints, buildManualRect, buildOffset } from '../../../core/measure/capture';
import { relationCandidates, type RelationCandidate } from '../../../core/measure/candidates';
import { fmtPx } from '../../../core/measure/geometry';
import { guidesForMeasurement } from '../../../core/measure/guides';
import type { Measurement, MeasureTarget, BoxModel, Point } from '../../../core/measure/schema';
import type { Rect } from '../../../core/schema';
import type { Corner } from '../../../core/settings';
import { eventInHost, useHost } from '../context';
import { useOverlayPanel } from '../layout/OverlayLayout';
import { isBigEnough, normalizeRect, positionBox, toRect } from '../geometry';
import { containingElement, parentOf, childToward, pickAt } from '../pick';
import { isEditableTarget, deepTarget } from '../shortcuts';
import { useViewportTick } from '../hooks';
import { boxModelLine } from '../inspect/inspect';
import { InspectCard } from '../inspect/InspectCard';
import { useLayoutTick } from '../inspect/useLayoutTick';
import { MeasureGuides } from './MeasureGuides';

export type MeasureSubmode = 'elements' | 'points' | 'rect';

interface Props {
  /**
   * Called with a completed, frozen measurement. `attach` is true when the measurement was
   * taken from inside a finding (comment box measure flow).
   */
  onPin: (m: Measurement) => void;
  /** Register an Esc handler: returns true when it consumed the key (pending selection). */
  registerEscape?: (fn: () => boolean) => void;
  /** Hint text suffix for the top bar. */
  hint?: string;
  /** Preferred corner for the submode bar (the Overlay keeps it away from the toolbar). */
  barCorner?: Corner;
}

const CURSOR_STYLE_ID = 'redline-measure-cursor';

interface PickA {
  el: Element;
  target: MeasureTarget;
}

interface PairChooser {
  a: PickA;
  b: PickA;
  candidates: RelationCandidate[];
  checked: Set<number>;
  /** The closest relation — drawn live and pinned when nothing else is checked. */
  suggested: number | null;
}

function docPoint(p: Point): Point {
  return { x: p.x + window.scrollX, y: p.y + window.scrollY };
}

/** Viewport point for a document-space point under the *current* scroll. */
function vpPoint(p: Point): Point {
  return { x: p.x - window.scrollX, y: p.y - window.scrollY };
}

/**
 * Which candidate to pre-check when a pair is picked — the plain "distance between them"
 * a user almost always wants first (Raval shows this and nothing else). Each axis carries
 * two directional gap candidates: the forward pair (A's max-side edge → B's min-side edge)
 * reads positive when B sits after A; the reversed pair reads negative for the same reason.
 * When the rects overlap on both axes there is no gap, so the tightest alignment offset wins.
 */
function defaultCandidateIndex(candidates: RelationCandidate[]): number | null {
  const gapSep = (axis: 'x' | 'y') => {
    let sep = 0;
    let pick = -1;
    candidates.forEach((c, i) => {
      if (c.kind !== 'gap' || c.axis !== axis) return;
      const s = c.from.edge === 'right' || c.from.edge === 'bottom' ? c.value : -c.value;
      if (s > sep) {
        sep = s;
        pick = i;
      }
    });
    return { sep, pick };
  };
  const sx = gapSep('x');
  const sy = gapSep('y');
  if (sx.sep > 0 && sx.sep >= sy.sep) return sx.pick;
  if (sy.sep > 0) return sy.pick;
  let best = Infinity;
  let pick = -1;
  candidates.forEach((c, i) => {
    if (c.kind !== 'offset') return;
    const v = Math.abs(c.value);
    if (v < best) {
      best = v;
      pick = i;
    }
  });
  return pick >= 0 ? pick : null;
}

/** Build a measurement for one candidate edge pair against live targets. */
function measurementFor(c: RelationCandidate, a: MeasureTarget, b: MeasureTarget): Measurement {
  return c.kind === 'gap' ? buildGap(a, c.from.edge, b, c.to.edge) : buildOffset(a, c.aEdge, b, c.bEdge);
}

/** Chooser opened on the second pick suggests the dominant relation — visible immediately. */
function openChooser(a: PickA, b: PickA): PairChooser {
  const candidates = relationCandidates(a.target, b.target);
  return { a, b, candidates, checked: new Set(), suggested: defaultCandidateIndex(candidates) };
}

/**
 * What Pin would commit: the explicit checks, or the suggested relation when the user
 * checked nothing (the immediate "distance between them" case).
 */
function effectiveSelection(ch: PairChooser): number[] {
  if (ch.checked.size > 0) return [...ch.checked];
  return ch.suggested === null ? [] : [ch.suggested];
}

/**
 * Measure mode: hover inspects (size + box model bands), two clicks pick an element pair —
 * the dominant gap is drawn live before the click and suggested in the chooser (pinned when
 * nothing else is checked), with explicit edge/axis controls kept for anything else; drag
 * draws a manual rect, two clicks in Points mode record a manual point pair (with a live
 * preview line). All page events are swallowed while active.
 */
export function MeasureLayer({ onPin, registerEscape, hint, barCorner = 'tl' }: Props) {
  const host = useHost();
  // The submode bar is a registered panel — packed clear of the toolbar and drawer.
  const barLayout = useOverlayPanel({ id: 'measure-bar', corner: barCorner });
  const [submode, setSubmode] = useState<MeasureSubmode>('elements');
  const [hover, setHover] = useState<Element | null>(null);
  const [selA, setSelA] = useState<PickA | null>(null);
  const [chooser, setChooser] = useState<PairChooser | null>(null);
  const [point, setPoint] = useState<Point | null>(null);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [drag, setDrag] = useState<Rect | null>(null);
  /** Polite announcements for screen readers (pick/pin transitions, copyable via role=status). */
  const [live, setLive] = useState('');

  const hoverRef = useRef<Element | null>(null);
  const rawRef = useRef<Element | null>(null);
  const stackRef = useRef<Element[]>([]);
  const selARef = useRef<PickA | null>(null);
  const chooserRef = useRef<PairChooser | null>(null);
  const pointRef = useRef<Point | null>(null);
  const dragStartRef = useRef<Point | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const submodeRef = useRef(submode);
  const onPinRef = useRef(onPin);
  const pinChosenRef = useRef<() => void>(() => {});
  const pinInspectRef = useRef<() => void>(() => {});
  const tick = useViewportTick(); // keep hover/guide positions glued on scroll/resize
  // Real layout shifts (element resizes + DOM mutations outside our host) also refresh the
  // preview/targets — no polling, no reread per frame, and our own UI can't loop it.
  const layoutTick = useLayoutTick(host, [selA?.el ?? null, chooser?.a.el ?? null, chooser?.b.el ?? null], submode === 'elements');
  submodeRef.current = submode;
  selARef.current = selA;
  chooserRef.current = chooser;
  pointRef.current = point;
  onPinRef.current = onPin;

  const setHoverEl = (el: Element | null) => {
    hoverRef.current = el;
    setHover(el);
  };

  const clearPending = () => {
    setSelA(null);
    setChooser(null);
    setPoint(null);
    setCursor(null);
    setDrag(null);
    dragStartRef.current = null;
  };

  /** User-facing cancel (card ✕ / Cancel buttons) — same teardown plus an announcement. */
  const cancelPending = () => {
    clearPending();
    setLive('Selection cleared');
  };

  // Esc: cancel pending selection first; unconsumed Esc exits the mode (Overlay handles it).
  useEffect(() => {
    registerEscape?.(() => {
      if (chooserRef.current || selARef.current || pointRef.current || dragStartRef.current) {
        clearPending();
        setLive('Selection cleared');
        return true;
      }
      return false;
    });
    return () => registerEscape?.(() => false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const style = document.createElement('style');
    style.id = CURSOR_STYLE_ID;
    style.textContent = 'html, html * { cursor: crosshair !important; }';
    document.head.appendChild(style);
    return () => {
      style.remove();
      document.getElementById(CURSOR_STYLE_ID)?.remove();
    };
  }, []);

  useEffect(() => {
    const swallow = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };

    const onMove = (e: Event) => {
      const pe = e as PointerEvent;
      if (eventInHost(e, host)) return;
      const focused = host?.shadowRoot?.activeElement;
      if (focused instanceof HTMLElement && !isEditableTarget(focused)) focused.blur();
      swallow(e);
      // Track the pointer inside the swallowing handler itself — a second listener on the
      // same target never runs because stopImmediatePropagation kills it first.
      pointerRef.current = { x: pe.clientX, y: pe.clientY };
      const sm = submodeRef.current;
      if (sm === 'elements') {
        const raw = pickAt(pe.clientX, pe.clientY, host);
        if (raw !== rawRef.current) {
          rawRef.current = raw;
          stackRef.current = [];
          setHoverEl(raw);
        }
      } else if (sm === 'rect' && dragStartRef.current) {
        // Drag start is document-space (frozen at pointerdown) — scroll mid-drag stays correct.
        setDrag(normalizeRect(dragStartRef.current, docPoint({ x: pe.clientX, y: pe.clientY })));
      } else if (sm === 'points' && pointRef.current) {
        setCursor({ x: pe.clientX, y: pe.clientY });
      }
    };

    const onDown = (e: Event) => {
      const pe = e as PointerEvent;
      if (eventInHost(e, host)) return;
      swallow(e);
      pointerRef.current = { x: pe.clientX, y: pe.clientY };
      if (submodeRef.current === 'rect' && pe.button === 0 && !dragStartRef.current) {
        dragStartRef.current = docPoint({ x: pe.clientX, y: pe.clientY });
        setDrag({ x: dragStartRef.current.x, y: dragStartRef.current.y, width: 0, height: 0 });
      }
    };

    const onUp = (e: Event) => {
      const pe = e as PointerEvent;
      if (eventInHost(e, host)) return;
      swallow(e);
      if (submodeRef.current === 'rect' && pe.button === 0 && dragStartRef.current) {
        // `rect` is already document coordinates (both endpoints frozen at their event times).
        const rect = normalizeRect(dragStartRef.current, docPoint({ x: pe.clientX, y: pe.clientY }));
        dragStartRef.current = null;
        setDrag(null);
        if (isBigEnough(rect)) {
          const tl = vpPoint(rect);
          const start = pickAt(tl.x + 1, tl.y + 1, host);
          const surface = captureSurface(containingElement(start, { ...rect, x: tl.x, y: tl.y }));
          onPinRef.current(buildManualRect(rect, surface));
        }
      }
    };

    // A cancelled pointer (touch scroll, window blur, OS gesture) must not leave a live drag
    // behind — the next pointerup would otherwise commit a ghost rect.
    const cancelDrag = (e: Event) => {
      if (eventInHost(e, host)) return;
      if (dragStartRef.current) {
        dragStartRef.current = null;
        setDrag(null);
      }
    };

    /**
     * What a page click picks. The remembered hover is honored only while the element under
     * the pointer is still the one it was derived from — that keeps an ↑/↓-navigated
     * ancestor/descendant selectable. If the page shifted under a stationary pointer
     * (scroll, layout change, DOM mutation — none of which fire pointermove), the click
     * point is re-picked so we never select a stale ghost.
     */
    const pickForClick = (x: number, y: number): Element | null => {
      const atPoint = pickAt(x, y, host);
      if (atPoint === rawRef.current) {
        const h = hoverRef.current;
        if (h && h.isConnected) return h;
      }
      rawRef.current = atPoint;
      stackRef.current = [];
      setHoverEl(atPoint);
      return atPoint && atPoint.isConnected ? atPoint : null;
    };

    /**
     * Pick an element in elements submode — shared by click and Enter. Clicking the picked A
     * releases it; clicking A while the chooser is open drops B; anything else becomes B and
     * opens the relation chooser (with A re-frozen at the same moment).
     */
    const pickElement = (el: Element) => {
      const a = selARef.current;
      const ch = chooserRef.current;
      if (ch) {
        if (el === ch.a.el) {
          setChooser(null);
          setLive('B released — pick another element or pin the inspect');
          return;
        }
        if (!ch.a.el.isConnected) {
          clearPending();
          setLive('Selection cleared — element left the page');
          return;
        }
        const a2 = { el: ch.a.el, target: captureTarget(ch.a.el) };
        const b = { el, target: captureTarget(el) };
        setSelA(a2);
        setChooser(openChooser(a2, b));
        setLive(`B picked: ${b.target.describe}`);
        return;
      }
      if (!a) {
        const target = captureTarget(el);
        setSelA({ el, target });
        setLive(`A picked: ${target.describe}`);
        return;
      }
      if (el === a.el) {
        setSelA(null); // clicking the picked element again releases it
        setLive('A released');
        return;
      }
      if (!a.el.isConnected) {
        clearPending();
        setLive('Selection cleared — element left the page');
        return; // A vanished — force a fresh pick rather than measuring a ghost
      }
      // Re-freeze A at B-pick time: both targets now share one coherent moment.
      const a2 = { el: a.el, target: captureTarget(a.el) };
      const b = { el, target: captureTarget(el) };
      setSelA(a2);
      setChooser(openChooser(a2, b));
      setLive(`B picked: ${b.target.describe}`);
    };

    const onClick = (e: Event) => {
      const me = e as MouseEvent;
      if (eventInHost(e, host)) return;
      swallow(e);
      if (me.button !== 0) return;
      const sm = submodeRef.current;

      if (sm === 'elements') {
        const el = pickForClick(me.clientX, me.clientY);
        if (el) pickElement(el);
        return;
      }

      if (sm === 'points') {
        // Freeze each endpoint in document coordinates at its own event time, so scrolling
        // between the two clicks can't skew the recorded delta.
        const p = docPoint({ x: me.clientX, y: me.clientY });
        if (!pointRef.current) {
          setPoint(p);
          setCursor({ x: me.clientX, y: me.clientY });
          return;
        }
        const p1 = pointRef.current;
        const v1 = vpPoint(p1);
        const surface = captureSurface(pickAt(v1.x, v1.y, host));
        onPinRef.current(buildManualPoints(p1, p, surface));
        setPoint(null);
        setCursor(null);
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (submodeRef.current !== 'elements') return;
      if (e.key === 'Enter') {
        // Inside our own UI the buttons take Enter natively.
        if (eventInHost(e, host) || isEditableTarget(deepTarget(e))) return;
        // Chooser open: Enter pins whatever it has checked.
        if (chooserRef.current) {
          e.preventDefault();
          e.stopPropagation();
          pinChosenRef.current();
          return;
        }
        // Otherwise Enter picks the highlighted (hovered/arrow-navigated) element as the
        // target — pick A, pick B, or pin the inspect when A is already the target.
        const h = hoverRef.current;
        if (!h || !h.isConnected) return;
        e.preventDefault();
        e.stopPropagation();
        const a = selARef.current;
        if (a && h === a.el) pinInspectRef.current();
        else pickElement(h);
        return;
      }
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (isEditableTarget(deepTarget(e))) return;
      const cur = hoverRef.current;
      if (!cur) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'ArrowUp') {
        const p = parentOf(cur);
        if (p) {
          stackRef.current.push(cur);
          setHoverEl(p);
        }
      } else {
        const below = stackRef.current.pop() ?? childToward(cur, pointerRef.current.x, pointerRef.current.y);
        if (below) setHoverEl(below);
      }
    };

    const swallowOnly = (e: Event) => {
      if (eventInHost(e, host)) return;
      swallow(e);
    };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', cancelDrag, true);
    window.addEventListener('blur', cancelDrag);
    window.addEventListener('click', onClick, true);
    // contextmenu included: a right-click during measure must not open the page's menu.
    for (const t of ['mousedown', 'mouseup', 'dblclick', 'auxclick', 'contextmenu'] as const) window.addEventListener(t, swallowOnly, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', cancelDrag, true);
      window.removeEventListener('blur', cancelDrag);
      window.removeEventListener('click', onClick, true);
      for (const t of ['mousedown', 'mouseup', 'dblclick', 'auxclick', 'contextmenu'] as const) window.removeEventListener(t, swallowOnly, true);
      window.removeEventListener('keydown', onKey, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host]);

  const pinInspect = () => {
    const a = selARef.current;
    if (!a || !a.el.isConnected) {
      clearPending();
      setLive('Selection cleared — element left the page');
      return;
    }
    onPinRef.current(buildInspect(a.el));
    clearPending();
    setLive(`Pinned inspect: ${a.target.describe}`);
  };
  pinInspectRef.current = pinInspect;

  // Pin is the explicit measurement action: re-freeze BOTH targets in the same tick so the
  // saved pair can't mix geometry from different moments (A picked earlier, B pinned later).
  const pinChosen = () => {
    const ch = chooserRef.current;
    if (!ch) return;
    if (!ch.a.el.isConnected || !ch.b.el.isConnected) {
      clearPending();
      setLive('Selection cleared — element left the page');
      return;
    }
    const aT = captureTarget(ch.a.el);
    const bT = captureTarget(ch.b.el);
    let pinned = 0;
    for (const i of effectiveSelection(ch)) {
      const c = ch.candidates[i];
      if (!c) continue;
      onPinRef.current(measurementFor(c, aT, bT));
      pinned++;
    }
    clearPending();
    setLive(pinned > 0 ? `Pinned ${pinned} measurement${pinned === 1 ? '' : 's'}` : 'Nothing selected to pin');
  };
  pinChosenRef.current = pinChosen;

  const toggleCandidate = (i: number) => {
    setChooser((ch) => {
      if (!ch) return ch;
      const checked = new Set(ch.checked);
      if (checked.has(i)) checked.delete(i);
      else checked.add(i);
      return { ...ch, checked };
    });
  };

  const scroll = { x: window.scrollX, y: window.scrollY };
  // Re-freeze targets each tick so the preview tracks live geometry (incl. nested scroll);
  // edge pairs on candidates are positional, so stored candidates stay valid for edges.
  const liveTargets = useMemo(() => {
    const ch = chooser;
    if (!ch) return null;
    return {
      a: ch.a.el.isConnected ? captureTarget(ch.a.el) : ch.a.target,
      b: ch.b.el.isConnected ? captureTarget(ch.b.el) : ch.b.target,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chooser, tick, layoutTick]);

  const previewGuides = useMemo(() => {
    const ch = chooser;
    if (!ch || !liveTargets) return [];
    const out: import('../../../core/measure/guides').ShotGuide[] = [];
    for (const i of effectiveSelection(ch)) {
      const c = ch.candidates[i];
      if (!c) continue;
      out.push(...guidesForMeasurement(measurementFor(c, liveTargets.a, liveTargets.b), scroll));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chooser, liveTargets, tick, layoutTick]);

  // A is picked and the pointer is over something else: draw the relation a click would
  // measure, live, so the distance is visible before committing (what Raval never previews).
  const hoverTargets = useMemo(() => {
    if (submode !== 'elements' || !selA || chooser || !hover) return null;
    if (hover === selA.el || !hover.isConnected || !selA.el.isConnected) return null;
    return { a: captureTarget(selA.el), b: captureTarget(hover) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submode, selA, chooser, hover, tick, layoutTick]);

  const hoverGuides = useMemo(() => {
    if (!hoverTargets) return [];
    const candidates = relationCandidates(hoverTargets.a, hoverTargets.b);
    const idx = defaultCandidateIndex(candidates);
    const c = idx === null ? null : candidates[idx];
    if (!c) return [];
    return guidesForMeasurement(measurementFor(c, hoverTargets.a, hoverTargets.b), scroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hoverTargets, tick, layoutTick]);

  // First point down: a live line to the pointer until the second click lands.
  const pointGuides = useMemo(() => {
    if (submode !== 'points' || !point || !cursor) return [];
    return guidesForMeasurement(buildManualPoints(point, docPoint(cursor)), scroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submode, point, cursor, tick]);

  const aRect = selA && selA.el.isConnected ? toRect(selA.el.getBoundingClientRect()) : null;
  const bRect = chooser && chooser.b.el.isConnected ? toRect(chooser.b.el.getBoundingClientRect()) : null;

  return (
    <>
      {/* Submode bar */}
      <div
        ref={barLayout.ref}
        style={barLayout.style}
        data-rl-measure-bar=""
        className="rl-panel pointer-events-auto fixed flex items-center gap-1 p-1 text-xs"
      >
        <SubmodeChip active={submode === 'elements'} onClick={() => { clearPending(); setSubmode('elements'); setLive('Elements mode'); }} label="Elements" />
        <SubmodeChip active={submode === 'points'} onClick={() => { clearPending(); setSubmode('points'); setLive('Point pair mode'); }} label="Point pair" />
        <SubmodeChip active={submode === 'rect'} onClick={() => { clearPending(); setSubmode('rect'); setLive('Rect mode'); }} label="Rect" />
        <span className="px-2 text-rl-muted">
          {submode === 'elements' &&
            (chooser ? 'adjust relations · Enter to pin' : selA ? 'hover B to preview · click/Enter to measure' : 'hover to inspect · click/Enter to pick A')}
          {submode === 'points' && (point ? 'move to preview · click second point' : 'click first point')}
          {submode === 'rect' && 'drag a region'}
          {hint ? ` ${hint}` : ''}
          {' · Esc'}
        </span>
      </div>

      {/* Polite announcements: picks, pins, releases — no visual chrome. */}
      <div role="status" aria-live="polite" className="sr-only" data-rl-live="">
        {live}
      </div>

      {/* Hover inspect (elements submode, nothing chosen yet) */}
      {submode === 'elements' && hover && hover.isConnected && !chooser && <InspectHover el={hover} tick={layoutTick} />}

      {/* Live relation preview while hovering a candidate B */}
      {hoverGuides.length > 0 && <MeasureGuides guides={hoverGuides} dimmed />}

      {/* Live first-point → pointer preview */}
      {pointGuides.length > 0 && <MeasureGuides guides={pointGuides} dimmed />}

      {/* Selected A outline */}
      {aRect && (
        <div className="pointer-events-none fixed rounded-sm border-2 border-rl-accent" style={{ left: aRect.x, top: aRect.y, width: aRect.width, height: aRect.height }}>
          <span className="absolute -top-2.5 -left-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-rl-accent text-[11px] font-semibold text-white">A</span>
        </div>
      )}
      {bRect && (
        <div className="pointer-events-none fixed rounded-sm border-2 border-rl-accent-2" style={{ left: bRect.x, top: bRect.y, width: bRect.width, height: bRect.height }}>
          <span className="absolute -top-2.5 -left-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-rl-accent-2 text-[11px] font-semibold text-white">B</span>
        </div>
      )}

      {/* First manual point marker (stored document-space → viewport for display) */}
      {point && (
        <div className="pointer-events-none fixed h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-rl-accent shadow" style={{ left: point.x - scroll.x, top: point.y - scroll.y }} />
      )}

      {/* Manual rect preview (document-space → viewport) */}
      {drag && (
        <div className="pointer-events-none fixed rounded-sm border-2 border-dashed border-rl-accent bg-rl-accent/10" style={{ left: drag.x - scroll.x, top: drag.y - scroll.y, width: drag.width, height: drag.height }}>
          <span className="absolute -bottom-6 left-0 rounded bg-rl-ink px-1.5 py-0.5 font-mono text-[11px] text-rl-text">
            {fmtPx(drag.width)}×{fmtPx(drag.height)}
          </span>
        </div>
      )}

      {/* Preview guides for checked candidates */}
      {previewGuides.length > 0 && <MeasureGuides guides={previewGuides} />}

      {/* Element A inspector — docked at a viewport corner so it can't cover a would-be B */}
      {selA && !chooser && aRect && (
        <InspectCard el={selA.el} tick={layoutTick} onPinInspect={pinInspect} onCancel={cancelPending} />
      )}

      {/* Pair chooser — candidates recomputed from live targets so values aren't stale */}
      {chooser && liveTargets && <ChooserCard chooser={chooser} candidates={relationCandidates(liveTargets.a, liveTargets.b)} onToggle={toggleCandidate} onPin={pinChosen} onCancel={cancelPending} />}

      {/* Alignment guides — mounted inside the measure layer so its controls (inside our
          shadow host) are never mistaken for page picks; persistence rides the guides RPCs. */}
    </>
  );
}

function SubmodeChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-md px-2 py-1 font-medium transition-colors ${active ? 'bg-rl-accent text-white' : 'text-rl-text hover:bg-rl-ink-2'}`}
    >
      {label}
    </button>
  );
}

/* Box-model band fills, devtools-style: margin hatched (outside), padding tinted (inside). */
const MARGIN_BG =
  'repeating-linear-gradient(45deg, color-mix(in srgb, var(--color-rl-warn) 26%, transparent) 0 4px, color-mix(in srgb, var(--color-rl-warn) 8%, transparent) 4px 8px)';
const PADDING_BG = 'color-mix(in srgb, var(--color-rl-ok) 22%, transparent)';
const CONTENT_BG = 'color-mix(in srgb, var(--color-rl-muted) 14%, transparent)';

/** One rect band of the box model; shows its side value when there is room for text. */
function Band({ name, x, y, w, h, bg, value }: { name: string; x: number; y: number; w: number; h: number; bg: string; value?: number }) {
  if (w < 0.5 || h < 0.5) return null;
  return (
    <div
      data-rl-band={name}
      className="pointer-events-none fixed flex items-center justify-center overflow-hidden"
      style={{ left: x, top: y, width: w, height: h, background: bg }}
    >
      {value !== undefined && w >= 16 && h >= 11 && (
        <span className="font-mono text-[9px] leading-none text-rl-text" style={{ textShadow: '0 0 3px rgba(0,0,0,0.85)' }}>
          {fmtPx(value)}
        </span>
      )}
    </div>
  );
}

/**
 * Margin/padding drawn as space around the element, the way devtools shows it.
 * `sx`/`sy` scale layout-space box values to the visual rect under CSS transforms.
 */
function BoxModelBands({ rect, bm, sx, sy }: { rect: Rect; bm: BoxModel; sx: number; sy: number }) {
  const m = bm.margin; // negative margins take no space; clamp them out of the drawing
  const mt = Math.max(0, m.top) * sy;
  const mr = Math.max(0, m.right) * sx;
  const mb = Math.max(0, m.bottom) * sy;
  const ml = Math.max(0, m.left) * sx;
  const p = bm.padding;
  const b = bm.border;
  const bt = b.top * sy;
  const bb = b.bottom * sy;
  const bl = b.left * sx;
  const br = b.right * sx;
  const pt = p.top * sy;
  const pb = p.bottom * sy;
  const pl = p.left * sx;
  const pr = p.right * sx;
  const padH = rect.height - bt - bb - pt - pb;
  return (
    <>
      {/* margin ring (hatched) */}
      <Band name="margin-top" x={rect.x - ml} y={rect.y - mt} w={rect.width + ml + mr} h={mt} bg={MARGIN_BG} value={m.top >= 1 ? m.top : undefined} />
      <Band name="margin-bottom" x={rect.x - ml} y={rect.y + rect.height} w={rect.width + ml + mr} h={mb} bg={MARGIN_BG} value={m.bottom >= 1 ? m.bottom : undefined} />
      <Band name="margin-left" x={rect.x - ml} y={rect.y} w={ml} h={rect.height} bg={MARGIN_BG} value={m.left >= 1 ? m.left : undefined} />
      <Band name="margin-right" x={rect.x + rect.width} y={rect.y} w={mr} h={rect.height} bg={MARGIN_BG} value={m.right >= 1 ? m.right : undefined} />
      {/* padding ring (tinted), inset by the border widths */}
      <Band name="padding-top" x={rect.x + bl} y={rect.y + bt} w={rect.width - bl - br} h={pt} bg={PADDING_BG} value={p.top >= 1 ? p.top : undefined} />
      <Band name="padding-bottom" x={rect.x + bl} y={rect.y + rect.height - bb - pb} w={rect.width - bl - br} h={pb} bg={PADDING_BG} value={p.bottom >= 1 ? p.bottom : undefined} />
      <Band name="padding-left" x={rect.x + bl} y={rect.y + bt + pt} w={pl} h={padH} bg={PADDING_BG} value={p.left >= 1 ? p.left : undefined} />
      <Band name="padding-right" x={rect.x + rect.width - br - pr} y={rect.y + bt + pt} w={pr} h={padH} bg={PADDING_BG} value={p.right >= 1 ? p.right : undefined} />
      {/* content box */}
      <Band
        name="content"
        x={rect.x + bl + pl}
        y={rect.y + bt + pt}
        w={rect.width - bl - br - pl - pr}
        h={padH}
        bg={CONTENT_BG}
      />
    </>
  );
}

function InspectHover({ el, tick }: { el: Element; tick: number }) {
  const rect = toRect(el.getBoundingClientRect());
  const [bm, setBm] = useState<BoxModel | null>(null);
  const label = useMemo(() => {
    try {
      return describeElement(el);
    } catch {
      return el.tagName.toLowerCase();
    }
  }, [el]);
  useEffect(() => {
    try {
      setBm(captureBoxModel(el));
    } catch {
      setBm(null);
    }
    // tick: re-capture when the page shifts under a stationary hover.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [el, tick]);
  // getBoundingClientRect is visual space, box values are layout space — a CSS transform
  // makes them differ. offsetWidth/Height are layout space, so their ratio is the scale.
  const sx = el instanceof HTMLElement && el.offsetWidth > 0 ? rect.width / el.offsetWidth : 1;
  const sy = el instanceof HTMLElement && el.offsetHeight > 0 ? rect.height / el.offsetHeight : 1;
  const vp = { width: window.innerWidth, height: window.innerHeight };
  const pos = positionBox(rect, { width: 300, height: 56 }, vp, { gap: 6 });
  return (
    <>
      {bm && <BoxModelBands rect={rect} bm={bm} sx={sx} sy={sy} />}
      <div className="pointer-events-none fixed rounded-sm border-2 border-rl-accent/70 bg-rl-accent/5" style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }} />
      <div className="pointer-events-none fixed max-w-[340px] rounded-md bg-rl-ink px-2 py-1 text-xs text-rl-text shadow-lg" style={{ left: pos.left, top: pos.top }}>
        <div className="truncate font-mono">
          {label} <span className="text-rl-muted">{fmtPx(rect.width)}×{fmtPx(rect.height)}</span>
        </div>
        {bm && (
          <div className="truncate text-rl-muted">
            content {fmtPx(bm.content.width)}×{fmtPx(bm.content.height)} · {boxModelLine(bm)}
          </div>
        )}
      </div>
    </>
  );
}

function ChooserCard({ chooser, candidates, onToggle, onPin, onCancel }: { chooser: PairChooser; candidates: RelationCandidate[]; onToggle: (i: number) => void; onPin: () => void; onCancel: () => void }) {
  const bRect = toRect(chooser.b.el.getBoundingClientRect());
  const vp = { width: window.innerWidth, height: window.innerHeight };
  const pos = positionBox(bRect, { width: 320, height: 300 }, vp, { gap: 8 });
  const groups: [string, number[]][] = [
    ['Horizontal', candidates.map((c, i) => (c.axis === 'x' ? i : -1)).filter((i) => i >= 0)],
    ['Vertical', candidates.map((c, i) => (c.axis === 'y' ? i : -1)).filter((i) => i >= 0)],
  ];
  const pinCount = chooser.checked.size > 0 ? chooser.checked.size : chooser.suggested === null ? 0 : 1;
  return (
    <div className="pointer-events-auto fixed w-[320px] rounded-lg border border-rl-line bg-rl-ink p-2.5 text-xs text-rl-text shadow-xl" style={{ left: pos.left, top: pos.top }} onKeyDown={(e) => {
      if (e.key !== 'Enter' || (e.target instanceof HTMLButtonElement && e.target.textContent?.trim() === 'Cancel')) return;
      e.preventDefault();
      e.stopPropagation();
      if (pinCount) onPin();
    }}>
      <div className="mb-1.5 flex items-baseline gap-1 font-mono text-rl-muted">
        <span className="truncate">A: {chooser.a.target.describe}</span>
        <span>·</span>
        <span className="truncate">B: {chooser.b.target.describe}</span>
      </div>
      <div className="mb-2 text-rl-muted">
        {chooser.checked.size === 0 ? 'Closest relation is drawn live — pin it, or check others:' : 'Relations to pin:'}
      </div>
      <div className="max-h-56 space-y-1 overflow-y-auto">
        {groups.map(([name, idxs]) => (
          <div key={name}>
            <div className="mt-1 mb-0.5 text-[10px] font-semibold tracking-wide text-rl-muted uppercase">{name}</div>
            {idxs.map((i) => {
              const c = candidates[i]!;
              const on = chooser.checked.has(i);
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => onToggle(i)}
                  aria-pressed={on}
                  className={`flex w-full items-center gap-2 rounded-md px-2 py-1 text-left font-mono transition-colors ${on ? 'bg-rl-accent/15 text-rl-text' : 'text-rl-muted hover:bg-rl-ink-2'}`}
                >
                  <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border ${on ? 'border-rl-accent bg-rl-accent text-white' : 'border-rl-line'}`}>
                    {on ? '✓' : ''}
                  </span>
                  <span className="truncate">{c.label}</span>
                  {i === chooser.suggested && (
                    <span data-rl-suggested className="ml-auto shrink-0 rounded-sm border border-rl-accent/50 px-1 text-[10px] leading-4 text-rl-accent-2">
                      closest
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={onPin}
          disabled={pinCount === 0}
          className="rounded-md bg-rl-accent px-2.5 py-1 font-medium text-white hover:bg-rl-accent-2 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Pin {pinCount > 0 ? pinCount : ''} measurement{pinCount === 1 ? '' : 's'}
        </button>
        <button type="button" onClick={onCancel} className="rounded-md px-2 py-1 text-rl-muted hover:bg-rl-ink-2">
          Cancel
        </button>
      </div>
    </div>
  );
}
