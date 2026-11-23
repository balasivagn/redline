/**
 * DOM capture for measurements. Everything here freezes facts at call time into the
 * `redline/measure/v1` structures — nothing reads live geometry later.
 */
import { newId, type Rect } from '../schema';
import { uniqueSelector } from '../anchor';
import { describeElement } from '../capture';
import { collapseWhitespace } from '../anchor/stable';
import { gapBetween, offsetBetween, pointDeltas } from './geometry';
import type {
  BoxModel,
  Edge,
  GapMeasurement,
  InspectMeasurement,
  ManualPointsMeasurement,
  ManualRectMeasurement,
  MeasureContext,
  MeasureSurface,
  MeasureTarget,
  Measurement,
  OffsetMeasurement,
  Point,
} from './schema';

const TEXT_HINT_LEN = 60;

const px = (v: string): number => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

/** Explicit box-model facts, CSS px. Content size is derived (border box − padding − border). */
export function captureBoxModel(el: Element): BoxModel {
  const win = el.ownerDocument.defaultView;
  const r = el.getBoundingClientRect();
  const zero = { top: 0, right: 0, bottom: 0, left: 0 };
  if (!win) return { content: { width: r.width, height: r.height }, padding: zero, border: zero, margin: zero };
  const cs = win.getComputedStyle(el);
  const padding = {
    top: px(cs.paddingTop),
    right: px(cs.paddingRight),
    bottom: px(cs.paddingBottom),
    left: px(cs.paddingLeft),
  };
  const border = {
    top: px(cs.borderTopWidth),
    right: px(cs.borderRightWidth),
    bottom: px(cs.borderBottomWidth),
    left: px(cs.borderLeftWidth),
  };
  const margin = {
    top: px(cs.marginTop),
    right: px(cs.marginRight),
    bottom: px(cs.marginBottom),
    left: px(cs.marginLeft),
  };
  // getBoundingClientRect is in *visual* space (transforms applied); padding/border above are
  // layout-space CSS px. Subtracting them from a transformed rect invents dimensions, so prefer
  // the used `width`/`height` values, which stay in layout space under any transform. The used
  // width is the content box under content-box sizing and the border box under border-box.
  const borderBoxSizing = cs.boxSizing === 'border-box';
  const padX = padding.left + padding.right + border.left + border.right;
  const padY = padding.top + padding.bottom + border.top + border.bottom;
  const cw = parseFloat(cs.width);
  const ch = parseFloat(cs.height);
  return {
    content: {
      width: Math.max(0, Number.isFinite(cw) ? (borderBoxSizing ? cw - padX : cw) : r.width - padX),
      height: Math.max(0, Number.isFinite(ch) ? (borderBoxSizing ? ch - padY : ch) : r.height - padY),
    },
    padding,
    border,
    margin,
  };
}

/** Freeze a target: identity + border box in both viewport and document coordinates. */
export function captureTarget(el: Element): MeasureTarget {
  const r = el.getBoundingClientRect();
  const text = collapseWhitespace(el.textContent ?? '').slice(0, TEXT_HINT_LEN);
  return {
    selector: uniqueSelector(el),
    describe: describeElement(el),
    ...(text ? { text } : {}),
    rect: { x: r.left, y: r.top, width: r.width, height: r.height },
    pageRect: {
      x: r.left + window.scrollX,
      y: r.top + window.scrollY,
      width: r.width,
      height: r.height,
    },
  };
}

export function captureContext(): MeasureContext {
  return {
    capturedAt: new Date().toISOString(),
    url: window.location.href,
    viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1 },
    scroll: { x: window.scrollX, y: window.scrollY },
  };
}

function base<S extends 'dom' | 'manual'>(source: S) {
  return { schema: 'redline/measure/v1' as const, id: newId('meas'), source, capture: captureContext() };
}

/** Surface context under a manual measurement (what it was drawn over — never an "edge"). */
export function captureSurface(el: Element | null | undefined): MeasureSurface | undefined {
  if (!el) return undefined;
  try {
    return { selector: uniqueSelector(el), describe: describeElement(el) };
  } catch {
    return undefined;
  }
}

/** Re-derive a live document-space rect for staleness checks (pre/post screenshot). */
export function livePageRect(el: Element): Rect {
  const r = el.getBoundingClientRect();
  return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height };
}

export function rectsDiffer(a: Rect, b: Rect, eps = 1): boolean {
  return (
    Math.abs(a.x - b.x) > eps ||
    Math.abs(a.y - b.y) > eps ||
    Math.abs(a.width - b.width) > eps ||
    Math.abs(a.height - b.height) > eps
  );
}

export function buildInspect(el: Element): InspectMeasurement {
  return { ...base('dom'), kind: 'inspect', target: captureTarget(el), boxModel: captureBoxModel(el) };
}

/** Gap between explicit edges. `a`/`b` are the elements in pick order; edges chosen by the user. */
export function buildGap(a: MeasureTarget, aEdge: Edge, b: MeasureTarget, bEdge: Edge): GapMeasurement {
  const observed = gapBetween({ rect: a.pageRect, edge: aEdge }, { rect: b.pageRect, edge: bEdge });
  return { ...base('dom'), kind: 'gap', axis: edgeAxisOf(aEdge), from: { target: a, edge: aEdge }, to: { target: b, edge: bEdge }, observed };
}

/** Signed alignment offset `b.<edge> − a.<edge>`; `b` is the second picked element. */
export function buildOffset(a: MeasureTarget, aEdge: Edge, b: MeasureTarget, bEdge: Edge): OffsetMeasurement {
  const observed = offsetBetween({ rect: a.pageRect, edge: aEdge }, { rect: b.pageRect, edge: bEdge });
  return { ...base('dom'), kind: 'offset', axis: edgeAxisOf(aEdge), a: { target: a, edge: aEdge }, b: { target: b, edge: bEdge }, observed };
}

function edgeAxisOf(e: Edge): 'x' | 'y' {
  return e === 'left' || e === 'right' || e === 'centerX' ? 'x' : 'y';
}

export function buildManualPoints(p1: Point, p2: Point, surface?: MeasureSurface): ManualPointsMeasurement {
  return { ...base('manual'), kind: 'manual-points', points: [p1, p2], ...(surface ? { surface } : {}), observed: pointDeltas(p1, p2) };
}

export function buildManualRect(rect: Rect, surface?: MeasureSurface): ManualRectMeasurement {
  return { ...base('manual'), kind: 'manual-rect', rect, ...(surface ? { surface } : {}), observed: { width: rect.width, height: rect.height } };
}

/** The stored targets of a measurement, in order. Manual kinds have none. */
export function targetsOf(m: Measurement): MeasureTarget[] {
  if (m.kind === 'inspect') return [m.target];
  if (m.kind === 'gap') return [m.from.target, m.to.target];
  if (m.kind === 'offset') return [m.a.target, m.b.target];
  return [];
}

/** The DOM elements a measurement's targets resolve to today, or null when any is gone. */
export function resolveTargets(m: Measurement, doc: Document = document): Element[] | null {
  const targets = targetsOf(m);
  if (targets.length === 0) return m.source === 'manual' ? [] : null;
  const out: Element[] = [];
  for (const t of targets) {
    let el: Element | null = null;
    try {
      const found = doc.querySelectorAll(t.selector);
      el = found.length === 1 ? found[0]! : null;
    } catch {
      el = null;
    }
    if (!el) return null;
    out.push(el);
  }
  return out;
}

/**
 * Does `el` still look like the captured target? Selector match alone is not identity — a
 * different node can reuse the selector (list slots, re-render). Compare the stored describing
 * label and text hint too; both are part of the frozen evidence.
 */
export function targetIdentityOk(el: Element, t: MeasureTarget): boolean {
  try {
    if (describeElement(el) !== t.describe) return false;
  } catch {
    return false;
  }
  if (t.text !== undefined) {
    const live = collapseWhitespace(el.textContent ?? '').slice(0, TEXT_HINT_LEN);
    if (live !== t.text) return false;
  }
  return true;
}

/**
 * Compare stored targets against live geometry and identity. Returns true when every target
 * resolves to a node that still looks like the captured one and sits within `eps` px of its
 * captured position. Manual measurements are always stable (endpoints are the evidence).
 */
export function targetsMatchSnapshot(m: Measurement, eps = 0.5): boolean {
  const els = resolveTargets(m);
  if (els === null) return false;
  const targets = targetsOf(m);
  return els.every((el, i) => {
    const t = targets[i]!;
    return targetIdentityOk(el, t) && !rectsDiffer(t.pageRect, livePageRect(el), eps);
  });
}

/** Everything that must stay constant across an async screenshot for evidence to be coherent. */
export interface LiveMeasureState {
  scroll: { x: number; y: number };
  viewport: { width: number; height: number; dpr: number };
  /** Resolved nodes — compared by reference so node replacement mid-capture is caught. */
  elements: Element[] | null;
  rects: Rect[] | null;
}

/** Snapshot of live view + target state, taken immediately before an async capture. */
export function liveMeasureState(m: Measurement): LiveMeasureState {
  const elements = resolveTargets(m);
  return {
    scroll: { x: window.scrollX, y: window.scrollY },
    viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1 },
    elements,
    rects: elements ? elements.map(livePageRect) : null,
  };
}

/** Did the page (scroll/viewport/scale) or the resolved targets change between two states? */
export function liveStateEqual(a: LiveMeasureState, b: LiveMeasureState, eps = 0.5): boolean {
  const av = a.viewport;
  const bv = b.viewport;
  if (av.width !== bv.width || av.height !== bv.height || av.dpr !== bv.dpr) return false;
  if (Math.abs(a.scroll.x - b.scroll.x) > eps || Math.abs(a.scroll.y - b.scroll.y) > eps) return false;
  if (a.elements === null || b.elements === null) return a.elements === b.elements;
  if (a.elements.length !== b.elements.length || !a.rects || !b.rects) return false;
  for (let i = 0; i < a.elements.length; i++) {
    const el = a.elements[i]!;
    if (el !== b.elements[i] || !el.isConnected) return false;
    if (rectsDiffer(a.rects[i]!, b.rects[i]!, eps)) return false;
  }
  return true;
}
