/**
 * Computed-style capture + pure helpers for the picked-element inspector.
 * Everything displayed/copied is a truthful computed value — nothing is inferred.
 */
import type { Rect } from '../../../core/schema';
import type { BoxModel } from '../../../core/measure/schema';
import type { Corner } from '../../../core/settings';
import { describeElement } from '../../../core/capture';
import { uniqueSelector } from '../../../core/anchor';
import { captureBoxModel } from '../../../core/measure/capture';
import { fmtPx } from '../../../core/measure/geometry';
import { captureLayoutFacts, type LayoutFacts } from '../../../core/inspect/spacing';
import type { RuleScan } from '../../../core/inspect/rules';
import type { VarScan } from '../../../core/inspect/variables';
import type { Size } from '../geometry';

export interface ElementInspect {
  /** Short human label, e.g. "div.card.card--pro". */
  describe: string;
  /** Unique CSS selector (same generator as measurement evidence). */
  selector: string;
  /** Border box in viewport CSS px at capture time. */
  rect: Rect;
  layoutWidth?: string;
  layoutHeight?: string;
  boxSizing?: string;
  display: string;
  fontFamily: string;
  fontSize: string;
  fontWeight: string;
  fontStyle: string;
  lineHeight: string;
  letterSpacing: string;
  /** Computed text color, e.g. "rgb(23, 24, 27)". */
  color: string;
  /** Computed background-color; may be transparent (see `backdrop`). */
  backgroundColor: string;
  /** First ancestor with a painted background, when the element's own is transparent. */
  backdrop: { describe: string; color: string } | null;
  /** Computed border-radius shorthand, e.g. "8px" or "8px 12px". */
  borderRadius: string;
  /** Computed border shorthands as reported (per-side values stay per-side). */
  borderWidth: string;
  borderStyle: string;
  borderColor: string;
  box: BoxModel;
  /** Flex/grid spacing facts (declared gaps + measured child gap bands); null otherwise. */
  layout: LayoutFacts | null;
}

/** True for 'transparent', rgba()/hsla() with alpha 0, and modern `… / 0` syntax. */
export function isTransparentColor(value: string): boolean {
  const s = value.trim().toLowerCase();
  if (!s || s === 'transparent') return true;
  if (s.startsWith('rgba') || s.startsWith('hsla')) return /,\s*0(?:\.0+)?\s*\)$/.test(s);
  return /\/\s*0(?:\.0+)?\s*\)$/.test(s);
}

/** First ancestor that actually paints a background (what shows through a transparent bg). */
function nearestBackdrop(el: Element): { describe: string; color: string } | null {
  const win = el.ownerDocument.defaultView;
  if (!win) return null;
  for (let p = el.parentElement; p; p = p.parentElement) {
    let color = '';
    try {
      color = win.getComputedStyle(p).getPropertyValue('background-color').trim();
    } catch {
      return null;
    }
    if (color && !isTransparentColor(color)) return { describe: describeElement(p), color };
  }
  return null;
}

/** Snapshot the element's computed look. Throws nothing for detached nodes — callers check. */
export function captureInspect(el: Element): ElementInspect {
  const win = el.ownerDocument.defaultView;
  const cs = win ? win.getComputedStyle(el) : null;
  const get = (prop: string) => {
    try {
      return cs ? cs.getPropertyValue(prop).trim() : '';
    } catch {
      return '';
    }
  };
  const r = el.getBoundingClientRect();
  const backgroundColor = get('background-color');
  return {
    describe: describeElement(el),
    selector: uniqueSelector(el),
    rect: { x: r.left, y: r.top, width: r.width, height: r.height },
    layoutWidth: get('width'),
    layoutHeight: get('height'),
    boxSizing: get('box-sizing'),
    display: get('display') || 'inline',
    fontFamily: get('font-family'),
    fontSize: get('font-size'),
    fontWeight: get('font-weight'),
    fontStyle: get('font-style'),
    lineHeight: get('line-height'),
    letterSpacing: get('letter-spacing'),
    color: get('color'),
    backgroundColor,
    backdrop: isTransparentColor(backgroundColor) ? nearestBackdrop(el) : null,
    borderRadius: get('border-radius'),
    borderWidth: get('border-width'),
    borderStyle: get('border-style'),
    borderColor: get('border-color'),
    box: captureBoxModel(el),
    layout: cs ? captureLayoutFacts(el) : null,
  };
}

/** "8/16/8/16" — top/right/bottom/left, matching the measurement headline format. */
export function edgesLine(e: { top: number; right: number; bottom: number; left: number }): string {
  return `${fmtPx(e.top)}/${fmtPx(e.right)}/${fmtPx(e.bottom)}/${fmtPx(e.left)}`;
}

/** Compact box-model summary line (same shape the hover label uses). */
export function boxModelLine(bm: BoxModel): string {
  return `pad ${edgesLine(bm.padding)} · border ${edgesLine(bm.border)} · margin ${edgesLine(bm.margin)}`;
}

/** First family name only: "Syne, Inter, sans-serif" → "Syne". */
export function primaryFamily(fontFamily: string): string {
  return (fontFamily.split(',')[0] ?? fontFamily).trim().replace(/^['"]+|['"]+$/g, '');
}

const stripPx = (v: string) => (v.endsWith('px') ? v.slice(0, -2) : v);

/** "Syne 36/45 · 600" — family size/line-height weight (line-height "normal" stays). */
export function typographyLine(x: ElementInspect): string {
  const fam = primaryFamily(x.fontFamily) || x.fontFamily || '?';
  const lh = x.lineHeight === 'normal' ? 'normal' : stripPx(x.lineHeight);
  return `${fam} ${stripPx(x.fontSize)}/${lh} · ${x.fontWeight}`;
}

/**
 * The viewport corner to dock the inspector at: the quadrant opposite the element's centre.
 * The card sits as far from A (and anything adjacent, like a would-be B) as a corner allows.
 * 'tr' is reserved — the guides toggle/panel lives there and the submode bar owns top-centre —
 * so an A in the bottom-left quadrant falls through to the next-farthest corner instead.
 */
export function dockCornerFor(a: Rect, vp: Size): Corner {
  const cx = a.x + a.width / 2;
  const cy = a.y + a.height / 2;
  const opposite = `${cy < vp.height / 2 ? 'b' : 't'}${cx < vp.width / 2 ? 'r' : 'l'}` as Corner;
  if (opposite !== 'tr') return opposite;
  return Math.hypot(vp.width - cx, vp.height - cy) > Math.hypot(cx, cy) ? 'br' : 'tl';
}

/** Minimal CSS shorthand: collapses TRBL numbers the way CSS serialisation does. */
export function edgeShorthand(e: { top: number; right: number; bottom: number; left: number }): string {
  const v = (n: number) => `${fmtPx(n)}px`;
  const t = v(e.top);
  const r = v(e.right);
  const b = v(e.bottom);
  const l = v(e.left);
  if (l === r && b === t && r === t) return t;
  if (l === r && b === t) return `${t} ${r}`;
  if (l === r) return `${t} ${r} ${b}`;
  return `${t} ${r} ${b} ${l}`;
}

/** The box values as a copyable CSS declaration block — exact computed numbers. */
export function cssForInspect(x: ElementInspect): string {
  const decl = (k: string, v: string) => `  ${k}: ${v};`;
  const lines = [
    decl('display', x.display),
    decl('box-sizing', x.boxSizing || 'content-box'),
    decl('width', x.layoutWidth || `${fmtPx(x.box.content.width)}px`),
    decl('height', x.layoutHeight || `${fmtPx(x.box.content.height)}px`),
    decl('margin', edgeShorthand(x.box.margin)),
    decl('padding', edgeShorthand(x.box.padding)),
  ];
  if (x.borderWidth && x.borderStyle && x.borderStyle !== 'none') {
    lines.push(decl('border-width', x.borderWidth), decl('border-style', x.borderStyle));
    if (x.borderColor) lines.push(decl('border-color', x.borderColor));
  }
  if (x.borderRadius && x.borderRadius !== '0px') lines.push(decl('border-radius', x.borderRadius));
  lines.push(
    decl('background-color', x.backgroundColor || 'transparent'),
    decl('color', x.color),
    decl('font-family', x.fontFamily),
    decl('font-size', x.fontSize),
    decl('font-weight', x.fontWeight),
    decl('font-style', x.fontStyle || 'normal'),
    decl('line-height', x.lineHeight || 'normal'),
    decl('letter-spacing', x.letterSpacing || 'normal'),
  );
  return `/* ${x.describe} — ${fmtPx(x.rect.width)}×${fmtPx(x.rect.height)} */\n${x.selector} {\n${lines.join('\n')}\n}`;
}

export const INSPECT_SCHEMA = 'redline/inspect/v1' as const;

export interface InspectJsonExtras {
  /** On-demand custom-property scan (declared tokens with scope + applied status). */
  variables?: VarScan | null;
  /** On-demand matching-rules scan (readable stylesheet declarations). */
  rules?: RuleScan | null;
}

/**
 * The full inspection as a JSON document for agents. Everything in it is a captured fact:
 * computed values verbatim, measured bands in viewport px, declarations with their authored
 * text and cascade status. Stylesheet access counts are disclosed rather than hidden.
 */
export function inspectJson(x: ElementInspect, extras?: InspectJsonExtras): string {
  const doc = {
    schema: INSPECT_SCHEMA,
    capturedAt: new Date().toISOString(),
    url: typeof window === 'undefined' ? '' : window.location.href,
    element: { describe: x.describe, selector: x.selector, rect: x.rect },
    computed: {
      display: x.display,
      boxSizing: x.boxSizing ?? '',
      width: x.layoutWidth ?? '',
      height: x.layoutHeight ?? '',
      margin: edgeShorthand(x.box.margin),
      padding: edgeShorthand(x.box.padding),
      borderWidth: x.borderWidth,
      borderStyle: x.borderStyle,
      borderColor: x.borderColor,
      borderRadius: x.borderRadius,
      backgroundColor: x.backgroundColor,
      color: x.color,
      fontFamily: x.fontFamily,
      fontSize: x.fontSize,
      fontWeight: x.fontWeight,
      fontStyle: x.fontStyle,
      lineHeight: x.lineHeight,
      letterSpacing: x.letterSpacing,
    },
    box: x.box,
    ...(x.backdrop ? { backdrop: x.backdrop } : {}),
    ...(x.layout ? { layout: x.layout } : {}),
    ...(extras?.variables
      ? {
          variables: extras.variables.vars.map((v) => ({
            name: v.name,
            resolved: v.resolved,
            declarations: v.declarations.map((d) => ({
              scope: d.scope,
              on: d.on,
              authored: d.authored,
              important: d.important,
              source: d.source,
              status: d.status,
            })),
          })),
          variableSourceAccuracy: 'candidate sources; layer/container/animation precedence is not fully modeled',
        }
      : {}),
    ...(extras?.rules
      ? {
          rules: extras.rules.rules.map((r) => ({
            selector: r.selector,
            matched: r.matchedPart ?? r.selector,
            conditions: r.conditions,
            source: r.source.href ?? r.source.kind,
            declarations: r.declarations,
          })),
        }
      : {}),
    ...(extras?.variables || extras?.rules
      ? {
          stylesheetAccess: {
            scannedSheets: (extras.variables ?? extras.rules)!.scannedSheets,
            inaccessibleSheets: (extras.variables ?? extras.rules)!.inaccessibleSheets,
            truncated: (extras.variables ?? extras.rules)!.truncated,
          },
        }
      : {}),
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}
