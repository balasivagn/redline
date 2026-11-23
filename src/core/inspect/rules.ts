/**
 * Bounded, read-only walk of document.styleSheets for the inspector.
 *
 * Rules are collected once into a flat immutable list (`collectStyleRules`) so callers can
 * match them against the element AND its ancestors without re-reading the CSSOM per node.
 * Cross-origin sheets throw on access — they are counted and disclosed, never skipped
 * silently. Grouping rules (@media/@supports/@layer/@scope/@container) are traversed;
 * cheap conditions are evaluated, the rest are carried through as display context.
 */
import { splitSelectorList, specificityOf, type Specificity } from './selectors';

export interface RuleSource {
  kind: 'stylesheet' | 'inline-style' | 'style-attribute';
  /** Stylesheet URL when it has one (external <link>, imported). Undefined for inline <style>. */
  href?: string;
}

export interface Decl {
  property: string;
  value: string;
  important: boolean;
}

export interface RuleEntry {
  /** Full selectorText (for a nested rule, the resolved form). */
  selector: string;
  source: RuleSource;
  /** Flattened document order across all scanned sheets — later wins at equal precedence. */
  order: number;
  /** Enclosing conditions, outermost first: '@media …', '@supports …', '@scope …', '@layer …'. */
  conditions: string[];
  /** When set, the rule only applies inside an ancestor matching one of these selectors (@scope). */
  scopeRoots: string[];
  declarations: Decl[];
  /** Specificity of the selector part that matched — filled per element by `matchingRules`. */
  specificity?: Specificity;
  /** The comma-part of `selector` that matched — filled by `matchingRules`. */
  matchedPart?: string;
}

export interface RuleScan {
  rules: RuleEntry[];
  scannedSheets: number;
  inaccessibleSheets: number;
  truncated: boolean;
}

export interface ScanLimits {
  maxSheets: number;
  maxRules: number;
}

export const DEFAULT_LIMITS: ScanLimits = { maxSheets: 64, maxRules: 4000 };

interface CollectState {
  out: RuleEntry[];
  order: number;
  scanned: number;
  inaccessible: number;
  truncated: boolean;
}

/** True when the rule is a style rule (has selector text + a declaration block). */
function isStyleRule(rule: CSSRule): rule is CSSStyleRule {
  return typeof (rule as CSSStyleRule).selectorText === 'string' && !!(rule as CSSStyleRule).style;
}

function readDeclarations(style: CSSStyleDeclaration, max = 200): Decl[] {
  const out: Decl[] = [];
  const n = Math.min(style.length, max);
  for (let i = 0; i < n; i++) {
    const property = style.item(i);
    if (!property) continue;
    out.push({
      property,
      value: style.getPropertyValue(property).trim(),
      important: style.getPropertyPriority(property) === 'important',
    });
  }
  return out;
}

/** Evaluate a @media condition in the element's document; undefined = can't tell → include. */
function mediaApplies(mediaText: string, doc: Document): boolean | undefined {
  try {
    const mm = doc.defaultView?.matchMedia;
    if (!mm) return undefined;
    return mm.call(doc.defaultView, mediaText).matches;
  } catch {
    return undefined;
  }
}

function supportsApplies(conditionText: string): boolean | undefined {
  try {
    if (typeof CSS === 'undefined' || !CSS.supports) return undefined;
    return CSS.supports(conditionText);
  } catch {
    return undefined;
  }
}

/**
 * Expand a nested selector against its parent selector list: `&` becomes `:is(parent)`,
 * a part without `&` becomes a descendant (`parent child`). Only used for matching —
 * the authored selector text is kept for display.
 */
function expandNested(child: string, parent: string): string {
  const out: string[] = [];
  for (const p of splitSelectorList(parent)) {
    for (const c of splitSelectorList(child)) {
      out.push(c.includes('&') ? c.replace(/&/g, `:is(${p})`) : `${p} ${c}`);
    }
  }
  return out.join(', ');
}

function walkRules(
  rules: CSSRuleList,
  source: RuleSource,
  conditions: string[],
  scopeRoots: string[],
  parentSelector: string | null,
  state: CollectState,
  limits: ScanLimits,
  doc: Document,
): void {
  for (let i = 0; i < rules.length; i++) {
    if (state.out.length >= limits.maxRules) {
      state.truncated = true;
      return;
    }
    const rule = rules[i]!;
    if (isStyleRule(rule)) {
      const selector = parentSelector ? expandNested(rule.selectorText, parentSelector) : rule.selectorText;
      state.out.push({
        selector,
        source,
        order: state.order++,
        conditions,
        scopeRoots,
        declarations: readDeclarations(rule.style),
      });
      // CSS nesting: rules inside a style rule apply relative to its selector.
      const nested = (rule as CSSStyleRule).cssRules;
      if (nested && nested.length > 0) {
        walkRules(nested, source, conditions, scopeRoots, selector, state, limits, doc);
      }
      continue;
    }
    const children = (rule as CSSGroupingRule).cssRules;
    if (!children || children.length === 0) continue;
    const type = cssRuleTypeName(rule);
    const media = (rule as CSSMediaRule).media;
    if (media && typeof media.mediaText === 'string') {
      const applies = mediaApplies(media.mediaText, doc);
      if (applies === false) continue; // definitively not matching this viewport
      walkRules(children, source, [...conditions, `@media ${media.mediaText}`], scopeRoots, null, state, limits, doc);
      continue;
    }
    // @scope: inner rules only apply inside the scoping root — record it so matching can
    // require an ancestor match rather than treating the rule as global.
    if (type === 'scope') {
      const start = (rule as { start?: string }).start;
      const roots = start ? [...scopeRoots, start] : scopeRoots;
      walkRules(children, source, [...conditions, `@scope ${start ?? ''}`.trim()], roots, null, state, limits, doc);
      continue;
    }
    const conditionText = (rule as CSSSupportsRule).conditionText;
    if (typeof conditionText === 'string' && conditionText) {
      if (type === 'supports') {
        const applies = supportsApplies(conditionText);
        if (applies === false) continue;
      }
      walkRules(children, source, [...conditions, `@${type || 'rule'} ${conditionText}`], scopeRoots, null, state, limits, doc);
      continue;
    }
    // @layer and anything else with nested rules but no readable condition.
    walkRules(children, source, type ? [...conditions, `@${type}`] : conditions, scopeRoots, null, state, limits, doc);
  }
}

/** Lowercase rule-type label without relying on CSSRule numeric constants (impls vary). */
function cssRuleTypeName(rule: CSSRule): string {
  const ctor = (rule as object).constructor?.name ?? '';
  const m = /^CSS(.*?)Rule$/.exec(ctor);
  if (m && m[1]) return m[1].toLowerCase();
  switch (rule.type) {
    case 4:
      return 'media';
    case 12:
      return 'supports';
    case 16:
      return 'layer';
    case 17:
      return 'container';
    case 13:
      return 'scope';
    default:
      return '';
  }
}

/**
 * Flatten every readable author stylesheet rule in `doc`. Cross-origin sheets throw a
 * SecurityError on `cssRules` — counted in `inaccessible` so callers can disclose them.
 * Bounded by `limits`; `truncated` marks a partial scan rather than failing.
 */
export function collectStyleRules(doc: Document, limits: ScanLimits = DEFAULT_LIMITS): {
  entries: RuleEntry[];
  scannedSheets: number;
  inaccessibleSheets: number;
  truncated: boolean;
} {
  const state: CollectState = { out: [], order: 0, scanned: 0, inaccessible: 0, truncated: false };
  const sheets = doc.styleSheets;
  const n = Math.min(sheets.length, limits.maxSheets);
  if (sheets.length > limits.maxSheets) state.truncated = true;
  for (let i = 0; i < n; i++) {
    const sheet = sheets[i]!;
    if (sheet.disabled) continue;
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      state.inaccessible++;
      continue;
    }
    state.scanned++;
    const href = sheet.href ?? undefined;
    walkRules(rules, href ? { kind: 'stylesheet', href } : { kind: 'inline-style' }, [], [], null, state, limits, doc);
    if (state.truncated) break;
  }
  return { entries: state.out, scannedSheets: state.scanned, inaccessibleSheets: state.inaccessible, truncated: state.truncated };
}

/** The element's inline `style` attribute as a highest-precedence pseudo-rule. */
export function inlineStyleEntry(el: Element, order: number): RuleEntry {
  const html = el as HTMLElement;
  return {
    selector: 'style attribute',
    source: { kind: 'style-attribute' },
    order,
    conditions: [],
    scopeRoots: [],
    declarations: html.style ? readDeclarations(html.style) : [],
  };
}

/** `el.matches` with pseudo-elements stripped as a fallback (matches() can't take ::before). */
export function safeMatches(el: Element, selector: string): boolean {
  try {
    return el.matches(selector);
  } catch {
    try {
      return el.matches(selector.replace(/::[a-zA-Z-]+(\([^)]*\))?/g, ''));
    } catch {
      return false;
    }
  }
}

/** Does any ancestor (or the element itself) match one of these selectors? @scope support. */
export function selfOrAncestorMatches(el: Element, selectors: string[]): boolean {
  for (let p: Element | null = el; p; p = p.parentElement) {
    for (const sel of selectors) {
      if (safeMatches(p, sel)) return true;
    }
  }
  return false;
}

/**
 * Filter collected entries to the ones whose selector actually matches `el` (and whose
 * @scope root, when any, encloses it). Fills `matchedPart`/`specificity` on copies so the
 * caller can compare competing declarations.
 */
export function matchingRules(el: Element, entries: RuleEntry[]): RuleEntry[] {
  const out: RuleEntry[] = [];
  for (const entry of entries) {
    if (entry.scopeRoots.length > 0 && !selfOrAncestorMatches(el, entry.scopeRoots)) continue;
    for (const part of splitSelectorList(entry.selector)) {
      if (safeMatches(el, part)) {
        out.push({ ...entry, matchedPart: part, specificity: specificityOf(part) });
        break;
      }
    }
  }
  return out;
}

/** Everything the inspector shows for "which rules style this element": matched rules + counts. */
export function scanMatchingRules(el: Element, limits: ScanLimits = DEFAULT_LIMITS): RuleScan {
  const doc = el.ownerDocument ?? document;
  const { entries, scannedSheets, inaccessibleSheets, truncated } = collectStyleRules(doc, limits);
  const rules = matchingRules(el, entries);
  const inline = inlineStyleEntry(el, entries.length ? Math.max(...entries.map((e) => e.order)) + 1 : 0);
  if (inline.declarations.length > 0) rules.push({ ...inline, matchedPart: 'style attribute', specificity: [Infinity, 0, 0] });
  return { rules, scannedSheets, inaccessibleSheets, truncated };
}

/** Short label for a rule's origin: file name or "inline <style>" / "style attribute". */
export function sourceLabel(source: RuleSource): string {
  if (source.kind === 'style-attribute') return 'style attribute';
  if (source.kind === 'inline-style' || !source.href) return 'inline <style>';
  try {
    const path = new URL(source.href).pathname;
    return path.split('/').filter(Boolean).pop() ?? source.href;
  } catch {
    return source.href;
  }
}
