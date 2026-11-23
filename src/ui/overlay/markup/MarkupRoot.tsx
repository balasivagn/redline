/**
 * MarkupRoot — self-contained pen/arrow markup plus standalone region-PNG download.
 *
 * Modelled on AlignmentGuides:
 * - collapsed → a small toggle; enabled → a control bar + a page-wide capture surface
 * - strokes are document-space and render through a scroll-translated SVG group, so they
 *   stay glued to content; when the tool is closed they keep rendering passively
 *   (pointer-events-none, zero listeners)
 * - while enabled the host carries `data-rl-markup-active`; the Overlay yields Esc and ⌘Z
 *   to us the same way it yields to `data-rl-guides-active`
 * - `suppressed` (Overlay is in pin/area/measure/editing or the comment-box measure flow)
 *   unmounts the capture surface without discarding tool state; arming a tool asks the
 *   Overlay to leave its own mode first
 *
 * Escape order: cancel in-progress stroke/region drag → clear pending region → deselect →
 * close the panel. Every handled key uses stopImmediatePropagation so it can never fall
 * through to the page or the comment box.
 */
import { useEffect, useRef, useState } from 'react';
import type { Rect } from '../../../core/schema';
import type { Corner } from '../../../core/settings';
import {
  findStroke,
  hitTestStroke,
  makeStroke,
  pathLength,
  strokeBounds,
  strokePathD,
  type MarkupPoint,
  type MarkupStroke,
} from '../../../core/markup';
import { eventInHost } from '../context';
import { positionBox } from '../geometry';
import { useViewportTick } from '../hooks';
import { useOverlayPanel } from '../layout/OverlayLayout';
import { deepTarget, isEditableTarget } from '../shortcuts';
import { MarkupPanel, MARKUP_COLORS, MARKUP_WIDTHS, type MarkupPanelTool } from './MarkupPanel';
import { useMarkup } from './useMarkup';
import { captureRegionShot, downloadDataUrl, regionFileName, type RegionShotResult } from './region-shot';

const MIN_ARROW_LEN = 6;
const MIN_REGION = 8;
const BLOCKED = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'pointermove'] as const;
const CURSOR_STYLE_ID = 'redline-markup-cursor';

export interface MarkupRootProps {
  /** Our shadow host. */
  host: HTMLElement;
  /** Page identity — markup is stashed/restored per key (session scope). */
  pageKey: string;
  /** Overlay is in a pointer-owning mode (pin/area/measure/editing/repin or measuring). */
  suppressed: boolean;
  /** Ask the Overlay to leave its pointer-owning mode so markup can take the surface. */
  onArmTool: () => void;
  /** Pill corner — keeps the small toggle clear of the pill. */
  pillCorner: Corner;
}

interface PenDraft {
  tool: 'pen' | 'arrow';
  /** Document-space; arrow keeps exactly [start, current]. */
  points: MarkupPoint[];
}

interface RegionDrag {
  start: { x: number; y: number }; // viewport
  rect: Rect; // viewport
}

export function MarkupRoot({ host, pageKey, suppressed, onArmTool, pillCorner }: MarkupRootProps) {
  // Workspace chrome registers with the shared packer: the expanded palette stacks near
  // the toolbar anchor, and toggle/panel never collide with it or the drawer.
  const toggleLayout = useOverlayPanel({ id: 'markup-toggle', corner: pillCorner });
  const panelLayout = useOverlayPanel({ id: 'markup-panel', corner: pillCorner });
  const markup = useMarkup(pageKey);
  const [enabled, setEnabled] = useState(false);
  const [tool, setTool] = useState<MarkupPanelTool>('pen');
  const [color, setColor] = useState<string>(MARKUP_COLORS[0]);
  const [width, setWidth] = useState<number>(MARKUP_WIDTHS[1].value);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PenDraft | null>(null);
  const [regionDrag, setRegionDrag] = useState<RegionDrag | null>(null);
  /** Confirmed region awaiting download (document-space — follows content on scroll). */
  const [regionSel, setRegionSel] = useState<Rect | null>(null);
  const [regionShot, setRegionShot] = useState<RegionShotResult | null>(null);
  const [regionBusy, setRegionBusy] = useState(false);
  const [regionError, setRegionError] = useState<string | null>(null);

  useViewportTick(); // keep doc-space strokes glued on scroll/resize

  // Ref mirrors for the single-registered window listeners.
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const colorRef = useRef(color);
  colorRef.current = color;
  const widthRef = useRef(width);
  widthRef.current = width;
  const strokesRef = useRef(markup.strokes);
  strokesRef.current = markup.strokes;
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const draftRef = useRef<PenDraft | null>(null);
  const regionDragRef = useRef<RegionDrag | null>(null);
  const regionSelRef = useRef<Rect | null>(null);
  regionSelRef.current = regionSel;
  const markupRef = useRef(markup);
  markupRef.current = markup;

  const setDraftState = (d: PenDraft | null) => {
    draftRef.current = d;
    setDraft(d);
  };
  const setRegionDragState = (d: RegionDrag | null) => {
    regionDragRef.current = d;
    setRegionDrag(d);
  };

  /** Arm a tool; the Overlay may need to leave its own pointer mode first. */
  const arm = (t: MarkupPanelTool) => {
    setTool(t);
    setSelectedId(null);
    if (t !== 'region') {
      setRegionSel(null);
      setRegionShot(null);
      setRegionError(null);
    }
    onArmTool();
  };
  const open = () => {
    setEnabled(true);
    onArmTool(); // 'pen' is armed by default — the Overlay leaves pin/area/measure for us
  };
  const close = () => {
    setEnabled(false);
    setSelectedId(null);
    setDraftState(null);
    setRegionDragState(null);
    setRegionSel(null);
    setRegionShot(null);
    setRegionError(null);
  };

  // Route change: drop transient state — the stash/restore of strokes per page key lives in
  // useMarkup; an in-flight draft, pending region or selection belongs to the old page.
  useEffect(() => {
    setSelectedId(null);
    setDraftState(null);
    setRegionDragState(null);
    setRegionSel(null);
    setRegionShot(null);
    setRegionError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageKey]);

  // Active-tool marker: Overlay yields Esc + ⌘Z while the panel is up (same arbitration as
  // data-rl-guides-active — registration order between window listeners can't do it).
  useEffect(() => {
    if (!enabled || suppressed) return;
    host.setAttribute('data-rl-markup-active', '');
    return () => host.removeAttribute('data-rl-markup-active');
  }, [enabled, host, suppressed]);

  // ─── Keyboard: Esc cascade, ⌘Z/⇧⌘Z/⌘Y, Delete/⌫ — armed while enabled ────
  useEffect(() => {
    if (!enabled || suppressed) return;
    const onKey = (e: KeyboardEvent) => {
      if (isEditableTarget(deepTarget(e))) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && !e.altKey && (k === 'z' || k === 'y')) {
        const done = k === 'y' || e.shiftKey ? markupRef.current.redo() : markupRef.current.undo();
        if (done) {
          setSelectedId(null);
          e.preventDefault();
          e.stopImmediatePropagation();
        }
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!selectedRef.current) return;
        markupRef.current.remove(selectedRef.current);
        setSelectedId(null);
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (draftRef.current) setDraftState(null);
      else if (regionDragRef.current) setRegionDragState(null);
      else if (regionSelRef.current) {
        setRegionSel(null);
        setRegionShot(null);
        setRegionError(null);
      } else if (selectedRef.current) setSelectedId(null);
      else setEnabled(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, suppressed]);

  // ─── Pointer capture surface ──────────────────────────────────────────────
  const active = enabled && !suppressed;

  useEffect(() => {
    if (!active) return;
    const docPt = (e: PointerEvent | MouseEvent): MarkupPoint => ({ x: e.clientX + window.scrollX, y: e.clientY + window.scrollY });

    const swallow = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };

    const onDown = (e: Event) => {
      if (eventInHost(e, host)) return;
      swallow(e);
      const pe = e as PointerEvent;
      if (e.type !== 'pointerdown' || pe.button !== 0) return;
      const t = toolRef.current;
      const p = docPt(pe);
      if (t === 'pen') {
        setDraftState({ tool: 'pen', points: [p] });
      } else if (t === 'arrow') {
        setDraftState({ tool: 'arrow', points: [p, p] });
      } else if (t === 'region') {
        const start = { x: pe.clientX, y: pe.clientY };
        setRegionDragState({ start, rect: { x: start.x, y: start.y, width: 0, height: 0 } });
      } else {
        // select: topmost (last drawn) stroke under the point
        const hit = [...strokesRef.current].reverse().find((s) => hitTestStroke(p, s));
        setSelectedId(hit ? hit.id : null);
      }
    };

    const onMove = (e: Event) => {
      if (eventInHost(e, host)) return;
      swallow(e);
      const pe = e as PointerEvent;
      const d = draftRef.current;
      if (d) {
        const p = docPt(pe);
        if (d.tool === 'pen') {
          const last = d.points[d.points.length - 1]!;
          if (Math.hypot(p.x - last.x, p.y - last.y) < 1.5) return;
          setDraftState({ ...d, points: [...d.points, p] });
        } else {
          setDraftState({ ...d, points: [d.points[0]!, p] });
        }
        return;
      }
      const r = regionDragRef.current;
      if (r) {
        const cur = { x: pe.clientX, y: pe.clientY };
        setRegionDragState({
          start: r.start,
          rect: {
            x: Math.min(r.start.x, cur.x),
            y: Math.min(r.start.y, cur.y),
            width: Math.abs(cur.x - r.start.x),
            height: Math.abs(cur.y - r.start.y),
          },
        });
      }
    };

    const onUp = (e: Event) => {
      if (eventInHost(e, host)) return;
      swallow(e);
      const pe = e as PointerEvent;
      if (e.type !== 'pointerup' || pe.button !== 0) return;
      const d = draftRef.current;
      if (d) {
        draftRef.current = null;
        setDraft(null);
        const pts =
          d.tool === 'pen' && d.points.length === 1 ? [d.points[0]!, { x: d.points[0]!.x + 0.4, y: d.points[0]!.y }] : d.points;
        const longEnough =
          d.tool === 'arrow' ? pts.length >= 2 && Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y) >= MIN_ARROW_LEN : pathLength(pts) >= 1.5;
        if (longEnough) markupRef.current.add(makeStroke(d.tool, colorRef.current, widthRef.current, pts));
        return;
      }
      const r = regionDragRef.current;
      if (r) {
        regionDragRef.current = null;
        setRegionDrag(null);
        if (r.rect.width >= MIN_REGION && r.rect.height >= MIN_REGION) {
          setRegionSel({ x: r.rect.x + window.scrollX, y: r.rect.y + window.scrollY, width: r.rect.width, height: r.rect.height });
          setRegionShot(null);
          setRegionError(null);
        }
      }
    };

    // click/dblclick/auxclick: stopping propagation at window-capture is enough to keep the
    // event from ever reaching the page — preventDefault here would ALSO kill the default
    // action of our own artifacts (e.g. the region-download anchor's activation).
    const onGeneric = (e: Event) => {
      if (eventInHost(e, host)) return;
      if (e.target instanceof Element && e.target.closest('[data-rl-dl]')) return;
      e.stopImmediatePropagation();
    };
    // OS-level cancel / focus loss mid-drag: drop the in-progress draft, keep committed strokes.
    const onCancel = () => {
      if (draftRef.current) setDraftState(null);
      if (regionDragRef.current) setRegionDragState(null);
    };

    const opts = { capture: true } as const;
    for (const t of BLOCKED) {
      const fn = t === 'pointerdown' || t === 'mousedown' ? onDown : t === 'pointerup' || t === 'mouseup' ? onUp : t === 'pointermove' ? onMove : onGeneric;
      window.addEventListener(t, fn, opts);
    }
    window.addEventListener('pointercancel', onCancel, true);
    window.addEventListener('blur', onCancel);
    return () => {
      for (const t of BLOCKED) {
        const fn = t === 'pointerdown' || t === 'mousedown' ? onDown : t === 'pointerup' || t === 'mouseup' ? onUp : t === 'pointermove' ? onMove : onGeneric;
        window.removeEventListener(t, fn, opts);
      }
      window.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('blur', onCancel);
      draftRef.current = null;
      regionDragRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, host]);

  // Crosshair on the page while a draw tool is armed.
  useEffect(() => {
    if (!active || tool === 'select') return;
    const style = document.createElement('style');
    style.id = CURSOR_STYLE_ID;
    style.textContent = 'html, html * { cursor: crosshair !important; }';
    document.head.appendChild(style);
    return () => style.remove();
  }, [active, tool]);

  // ─── Region download ──────────────────────────────────────────────────────
  const download = async () => {
    const region = regionSelRef.current;
    if (!region || regionBusy) return;
    setRegionBusy(true);
    setRegionError(null);
    try {
      const shot = await captureRegionShot(host, region, strokesRef.current);
      setRegionShot(shot);
      downloadDataUrl(shot.dataUrl, regionFileName(region));
    } catch (err) {
      setRegionError(err instanceof Error ? err.message : String(err));
    } finally {
      setRegionBusy(false);
    }
  };

  // ─── Render ───────────────────────────────────────────────────────────────
  const scrollX = window.scrollX;
  const scrollY = window.scrollY;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const draftStroke: MarkupStroke | null = draft
    ? { id: '__draft', tool: draft.tool, color, width, points: draft.points, createdAt: 0 }
    : null;
  const selected = findStroke(markup.strokes, selectedId);
  const regionView: Rect | null = regionSel ? { x: regionSel.x - scrollX, y: regionSel.y - scrollY, width: regionSel.width, height: regionSel.height } : null;
  const hint = suppressed
    ? 'finish the current mode to draw'
    : tool === 'pen'
      ? 'drag to draw · Esc to close'
      : tool === 'arrow'
        ? 'drag an arrow · Esc to close'
        : tool === 'region'
          ? regionSel
            ? `${Math.round(regionSel.width)}×${Math.round(regionSel.height)} region — download or drag a new one`
            : 'drag a box to capture · Esc cancels'
          : 'click a stroke to select · Delete removes it';

  const hasInk = markup.strokes.length > 0 || draftStroke !== null;

  return (
    <>
      {/* passive + live markup — never intercepts; scroll-translated document space */}
      {hasInk && (
        <svg data-rl-markup-layer="" className="pointer-events-none fixed inset-0" width="100%" height="100%" aria-hidden="true">
          <g transform={`translate(${-scrollX} ${-scrollY})`}>
            {markup.strokes.map((s) => (
              <path
                key={s.id}
                data-rl-markup-stroke={s.id}
                d={strokePathD(s)}
                fill="none"
                stroke={s.color}
                strokeWidth={s.id === selectedId ? s.width + 2.5 : s.width}
                strokeOpacity={s.id === selectedId ? 0.85 : 1}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
            {draftStroke && (
              <path
                data-rl-markup-draft=""
                d={strokePathD(draftStroke)}
                fill="none"
                stroke={draftStroke.color}
                strokeWidth={draftStroke.width}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </g>
        </svg>
      )}

      {/* selection bounds */}
      {selected && active && (
        <div
          data-rl-markup-selected=""
          className="pointer-events-none fixed rounded-sm border border-dashed border-rl-accent-2"
          style={{
            left: strokeBounds(selected).x - scrollX - 3,
            top: strokeBounds(selected).y - scrollY - 3,
            width: strokeBounds(selected).width + 6,
            height: strokeBounds(selected).height + 6,
          }}
        />
      )}

      {/* region drag + confirmed selection */}
      {regionDrag && regionDrag.rect.width > 0 && (
        <div
          data-rl-region-drag=""
          className={`pointer-events-none fixed rounded-sm border-2 border-dashed ${
            regionDrag.rect.width >= MIN_REGION && regionDrag.rect.height >= MIN_REGION ? 'border-rl-accent bg-rl-accent/10' : 'border-rl-muted'
          }`}
          style={{ left: regionDrag.rect.x, top: regionDrag.rect.y, width: regionDrag.rect.width, height: regionDrag.rect.height }}
        >
          <span className="absolute -bottom-6 left-0 rounded bg-rl-ink/90 px-1.5 py-0.5 font-mono text-[11px] text-rl-text shadow">
            {Math.round(regionDrag.rect.width)}×{Math.round(regionDrag.rect.height)}
          </span>
        </div>
      )}
      {regionView && !regionDrag && (
        <div
          data-rl-region=""
          className="pointer-events-none fixed rounded-sm border-2 border-rl-accent bg-rl-accent/5"
          style={{ left: regionView.x, top: regionView.y, width: regionView.width, height: regionView.height }}
        />
      )}

      {/* region action card */}
      {regionView && !regionDrag && active && (
        <RegionCard
          rect={regionView}
          vw={vw}
          vh={vh}
          busy={regionBusy}
          error={regionError}
          shot={regionShot}
          onDownload={() => void download()}
          onRetake={() => {
            setRegionSel(null);
            setRegionShot(null);
            setRegionError(null);
          }}
          onCancel={() => {
            setRegionSel(null);
            setRegionShot(null);
            setRegionError(null);
          }}
        />
      )}

      {enabled ? (
        <MarkupPanel
          panelRef={panelLayout.ref}
          panelStyle={panelLayout.style}
          tool={tool}
          onTool={arm}
          color={color}
          onColor={setColor}
          width={width}
          onWidth={setWidth}
          canUndo={markup.canUndo}
          canRedo={markup.canRedo}
          onUndo={() => {
            markup.undo();
            setSelectedId(null);
          }}
          onRedo={() => {
            markup.redo();
            setSelectedId(null);
          }}
          hasSelection={!!selected}
          onDeleteSelected={() => {
            if (selectedId) markup.remove(selectedId);
            setSelectedId(null);
          }}
          onClear={() => {
            markup.clear();
            setSelectedId(null);
          }}
          onClose={close}
          hint={hint}
        />
      ) : (
        <button
          type="button"
          ref={toggleLayout.ref}
          data-rl-markup-toggle=""
          aria-label="Open markup tools"
          title="Markup: draw arrows and pen strokes, capture a region"
          onClick={open}
          className="pointer-events-auto fixed rounded-md border border-rl-line bg-rl-ink/95 px-2 py-1 text-xs font-medium text-rl-text shadow-lg hover:bg-rl-ink-2"
          style={toggleLayout.style}
        >
          ✎ Markup{markup.strokes.length > 0 ? ` ${markup.strokes.length}` : ''}
        </button>
      )}
    </>
  );
}

function RegionCard(p: {
  rect: Rect;
  vw: number;
  vh: number;
  busy: boolean;
  error: string | null;
  shot: RegionShotResult | null;
  onDownload: () => void;
  onRetake: () => void;
  onCancel: () => void;
}) {
  const box = { width: 240, height: p.shot ? 190 : 92 };
  const pos = positionBox(p.rect, box, { width: p.vw, height: p.vh }, { gap: 8 });
  return (
    <div
      data-rl-region-card=""
      className="pointer-events-auto fixed flex w-[240px] flex-col gap-1.5 rounded-lg border border-rl-line bg-rl-ink/95 p-2 text-xs text-rl-text shadow-lg"
      style={{ left: pos.left, top: pos.top }}
    >
      <div className="flex items-center justify-between">
        <span className="font-mono font-medium">
          {Math.round(p.rect.width)}×{Math.round(p.rect.height)}
          {p.shot ? ` → ${p.shot.outWidth}×${p.shot.outHeight}px` : ''}
        </span>
        <button type="button" aria-label="Dismiss region" title="Dismiss (Esc)" onClick={p.onCancel} className="rounded px-1.5 py-0.5 text-rl-muted hover:bg-rl-ink-2 hover:text-rl-text">
          ✕
        </button>
      </div>
      {p.shot && (
        <img data-rl-region-preview="" src={p.shot.dataUrl} alt={`Region preview ${Math.round(p.rect.width)} by ${Math.round(p.rect.height)} pixels`} className="max-h-[110px] w-full rounded border border-rl-line object-contain bg-rl-ink-2" />
      )}
      {p.error && <div className="text-rl-warn">{p.error}</div>}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          data-rl-region-download=""
          onClick={p.onDownload}
          disabled={p.busy}
          className="flex-1 rounded-md bg-rl-accent px-2 py-1 font-medium text-white transition-colors hover:bg-rl-accent-2 disabled:opacity-50"
        >
          {p.busy ? 'Capturing…' : p.shot ? 'Download again' : 'Download PNG'}
        </button>
        <button type="button" onClick={p.onRetake} className="rounded-md px-2 py-1 text-rl-text hover:bg-rl-ink-2">
          Retake
        </button>
      </div>
    </div>
  );
}
