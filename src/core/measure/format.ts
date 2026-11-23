/** Human-readable rendering of measurements (UI labels and Markdown export). */
import { fmtPx, fmtSignedPx } from './geometry';
import type { Axis, Edge, GapMeasurement, Measurement, MeasureTarget, OffsetMeasurement } from './schema';

const NEAR: Record<Axis, Edge> = { x: 'left', y: 'top' };
const FAR: Record<Axis, Edge> = { x: 'right', y: 'bottom' };

/** [start, end] span of a rect on an axis. */
const axisSpan = (r: { x: number; y: number; width: number; height: number }, axis: Axis): readonly [number, number] =>
  axis === 'x' ? [r.x, r.x + r.width] : [r.y, r.y + r.height];

/**
 * What a pinned gap measurement's signed edge delta actually measures, decided by the
 * frozen target spans and the named edges — never by the sign of `observed` alone. A
 * reversed pick order stores a negative value for a real whitespace gap, and a real
 * overlap can read positive, so the sign alone cannot classify the relation:
 * - 'gap': separated spans and the named edges face each other → whitespace distance.
 * - 'overlap': crossing spans and the named edges bound the shared band → overlap depth.
 * - 'span': non-facing edges → a plain edge-to-edge distance (union span or other delta).
 * - 'delta': nested spans → no gap exists; the value is a signed edge difference.
 */
type GapSemantics = 'gap' | 'overlap' | 'span' | 'delta';

function gapSemantics(m: GapMeasurement): GapSemantics {
  const [a0, a1] = axisSpan(m.from.target.pageRect, m.axis);
  const [b0, b1] = axisSpan(m.to.target.pageRect, m.axis);
  if ((b0 >= a0 && b1 <= a1) || (a0 >= b0 && a1 <= b1)) return 'delta';
  const facing =
    a0 <= b0
      ? m.from.edge === FAR[m.axis] && m.to.edge === NEAR[m.axis]
      : m.from.edge === NEAR[m.axis] && m.to.edge === FAR[m.axis];
  if (a1 <= b0 || b1 <= a0) return facing ? 'gap' : 'span';
  return facing ? 'overlap' : 'span';
}

function insetSide(m: OffsetMeasurement): Edge | null {
  if (m.a.edge !== m.b.edge || (m.a.edge !== NEAR[m.axis] && m.a.edge !== FAR[m.axis])) return null;
  const [a0, a1] = axisSpan(m.a.target.pageRect, m.axis);
  const [b0, b1] = axisSpan(m.b.target.pageRect, m.axis);
  if (a0 === b0 && a1 === b1) return null;
  return ((a0 <= b0 && a1 >= b1) || (b0 <= a0 && b1 >= a1)) ? m.a.edge : null;
}

/** Value shown on guide labels and in pinned cards. */
export function valueLabel(m: Measurement): string {
  switch (m.kind) {
    case 'inspect':
      return `${fmtPx(m.target.pageRect.width)}×${fmtPx(m.target.pageRect.height)}`;
    case 'gap': {
      const s = gapSemantics(m);
      if (s === 'overlap') return `overlap ${fmtPx(Math.abs(m.observed))}`;
      if (s === 'delta') return fmtSignedPx(m.observed);
      return fmtPx(Math.abs(m.observed));
    }
    case 'offset':
      return insetSide(m) ? fmtPx(Math.abs(m.observed)) : fmtSignedPx(m.observed);
    case 'manual-points':
      return `Δx ${fmtPx(m.observed.dx)} · Δy ${fmtPx(m.observed.dy)} · ${fmtPx(m.observed.distance)}`;
    case 'manual-rect':
      return `${fmtPx(m.observed.width)}×${fmtPx(m.observed.height)}`;
  }
}

const tgt = (name: 'A' | 'B', t: MeasureTarget) => `${name}.${t.describe}`;

const edgeRef = (name: 'A' | 'B', t: MeasureTarget, e: Edge) => `${name}.${e}`;

/**
 * One-line semantic statement of the measurement, e.g. "gap x: B.left − A.right = 28 px".
 * Distances use positive-reading equations; raw signed observations remain intact in JSON.
 * Alignment offsets retain direction, while contained same-edge offsets read as insets.
 */
export function headline(m: Measurement): string {
  switch (m.kind) {
    case 'inspect': {
      const t = m.target;
      const bm = m.boxModel;
      const sides = (e: { top: number; right: number; bottom: number; left: number }) =>
        `${fmtPx(e.top)}/${fmtPx(e.right)}/${fmtPx(e.bottom)}/${fmtPx(e.left)}`;
      return `inspect ${t.describe}: border ${fmtPx(t.pageRect.width)}×${fmtPx(t.pageRect.height)} · content ${fmtPx(bm.content.width)}×${fmtPx(bm.content.height)} · pad ${sides(bm.padding)} · border ${sides(bm.border)} · margin ${sides(bm.margin)}`;
    }
    case 'gap': {
      const kind = gapSemantics(m);
      const positive = kind !== 'delta' && m.observed < 0;
      const a = edgeRef('A', m.from.target, m.from.edge);
      const b = edgeRef('B', m.to.target, m.to.edge);
      return `${kind} ${m.axis}: ${positive ? `${a} − ${b}` : `${b} − ${a}`} = ${fmtPx(positive ? -m.observed : m.observed)} px`;
    }
    case 'offset': {
      const side = insetSide(m);
      if (side) {
        const a = edgeRef('A', m.a.target, m.a.edge);
        const b = edgeRef('B', m.b.target, m.b.edge);
        return `inset ${side}: ${m.observed < 0 ? `${a} − ${b}` : `${b} − ${a}`} = ${fmtPx(Math.abs(m.observed))} px`;
      }
      return `offset ${m.axis}: ${edgeRef('B', m.b.target, m.b.edge)} − ${edgeRef('A', m.a.target, m.a.edge)} = ${fmtSignedPx(m.observed)} px`;
    }
    case 'manual-points': {
      const [p1, p2] = m.points;
      return `manual points: (${fmtPx(p1.x)}, ${fmtPx(p1.y)}) → (${fmtPx(p2.x)}, ${fmtPx(p2.y)}) · Δx ${fmtPx(m.observed.dx)} · Δy ${fmtPx(m.observed.dy)} · dist ${fmtPx(m.observed.distance)} px`;
    }
    case 'manual-rect':
      return `manual rect: ${fmtPx(m.observed.width)}×${fmtPx(m.observed.height)} px at (${fmtPx(m.rect.x)}, ${fmtPx(m.rect.y)})`;
  }
}

/** Target identity lines — enough for an agent to find the elements without the screenshot. */
export function targetLines(m: Measurement): string[] {
  const t = (label: 'A' | 'B', x: MeasureTarget) => {
    const txt = x.text ? ` "${x.text}"` : '';
    return `${label}: \`${x.describe}\`${txt} — ${x.selector}`;
  };
  switch (m.kind) {
    case 'inspect':
      return [t('A', m.target)];
    case 'gap':
      return [t('A', m.from.target), t('B', m.to.target)];
    case 'offset':
      return [t('A', m.a.target), t('B', m.b.target)];
    case 'manual-points':
    case 'manual-rect':
      return m.surface ? [`surface: \`${m.surface.describe}\` — ${m.surface.selector}`] : [];
  }
}

/** Capture context line (evidence provenance). */
export function contextLine(m: Measurement): string {
  const c = m.capture;
  const d = new Date(c.capturedAt);
  const pad = (n: number) => String(n).padStart(2, '0');
  const when = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `captured ${when} · scroll (${fmtPx(c.scroll.x)}, ${fmtPx(c.scroll.y)}) · viewport ${fmtPx(c.viewport.width)}×${fmtPx(c.viewport.height)} @${fmtPx(c.viewport.dpr)}x · CSS px`;
}

/** Full Markdown bullet list for one measurement. `shotRef` is the rendered path for m.shot. */
export function measurementLines(m: Measurement, shotRef?: string): string[] {
  const lines = [`${m.source === 'manual' ? 'measure (manual): ' : 'measure: '}${headline(m)}`];
  lines.push(...targetLines(m));
  if (m.desired !== undefined) lines.push(`desired: ${fmtPx(m.desired)} px (entered)`);
  if (m.note) lines.push(`note: ${m.note}`);
  if (m.shot) {
    const state = m.shot.status === 'ok' ? '' : ` — ${m.shot.status}${m.shot.note ? `: ${m.shot.note}` : ''}`;
    lines.push(`screenshot: ${shotRef ?? '(not exported)'}${state}`);
  }
  lines.push(contextLine(m));
  return lines;
}
