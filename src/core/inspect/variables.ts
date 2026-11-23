/**
 * Scoped custom-property declarations and browser-resolved values.
 * Source ranking is approximate: layer/container/animation precedence is not fully modeled.
 * A candidate is a possible supplier, never a claim of the effective declaration.
 */
import { describeElement } from '../capture';
import { compareSpecificity, type Specificity } from './selectors';
import {
  collectStyleRules,
  inlineStyleEntry,
  matchingRules,
  sourceLabel,
  DEFAULT_LIMITS,
  type Decl,
  type RuleEntry,
  type ScanLimits,
} from './rules';

export interface VarDeclaration {
  name: string;
  /** The selector that declares it (rule selectorText or 'style attribute'). */
  scope: string;
  /** Where the declaration lives relative to the element: 'element' or e.g. 'main.card'. */
  on: string;
  /** Authored text exactly as written, e.g. 'var(--accent, #333)'. */
  authored: string;
  important: boolean;
  /** 'stylesheet <file>' | 'inline <style>' | 'style attribute'. */
  source: string;
  status: 'candidate' | 'declaration' | 'invalid';
  /** 0 = declared on the element itself, 1 = parent, … */
  level: number;
  specificity: Specificity;
  inline: boolean;
  order: number;
}

export interface VarReport {
  name: string;
  /** The element's computed value for the name. '' = unset / guaranteed-invalid. */
  resolved: string;
  /** Every declaration of this name that reaches the element, nearest scope first. */
  declarations: VarDeclaration[];
}

export interface VarScan {
  vars: VarReport[];
  scannedSheets: number;
  inaccessibleSheets: number;
  truncated: boolean;
}

/** Does decl `x` beat decl `y` in author-origin cascade? importance → inline → specificity → order. */
function outranks(x: VarDeclaration, y: VarDeclaration): boolean {
  if (x.important !== y.important) return x.important;
  if (x.inline !== y.inline) return x.inline;
  const spec = compareSpecificity(x.specificity, y.specificity);
  if (spec !== 0) return spec > 0;
  return x.order > y.order;
}

function customPropsFrom(entry: RuleEntry): Decl[] {
  return entry.declarations.filter((d) => d.property.startsWith('--'));
}

/** Index of the first top-level comma inside a var() argument, or -1. */
function topLevelComma(s: string): number {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) return i;
  }
  return -1;
}

/**
 * Substitute var() references in an authored value using the computed custom properties of
 * the element the declaration sits on. Returns the substituted text, or null when the
 * value is guaranteed-invalid (unresolvable var with no usable fallback, unbalanced `var(`).
 * An empty string is a real result: `--x: ;`-style empty values are valid.
 */
export function resolveAuthoredValue(authored: string, computedOn: (name: string) => string, depth = 0): string | null {
  if (depth > 8) return null;
  let out = '';
  let i = 0;
  for (;;) {
    const start = authored.indexOf('var(', i);
    if (start === -1) return out + authored.slice(i);
    out += authored.slice(i, start);
    let j = start + 4;
    let d = 1;
    for (; j < authored.length && d > 0; j++) {
      if (authored[j] === '(') d++;
      else if (authored[j] === ')') d--;
    }
    if (d !== 0) return null; // unbalanced var(
    const inner = authored.slice(start + 4, j - 1);
    const comma = topLevelComma(inner);
    const name = (comma === -1 ? inner : inner.slice(0, comma)).trim();
    const value = name.startsWith('--') ? computedOn(name) : '';
    if (value !== '') {
      out += value;
    } else if (comma !== -1) {
      const resolved = resolveAuthoredValue(inner.slice(comma + 1).trim(), computedOn, depth + 1);
      if (resolved === null) return null;
      out += resolved;
    } else {
      return null; // guaranteed-invalid
    }
    i = j;
  }
}

/**
 * Scan stylesheets once, then walk element → ancestors collecting every `--*` declaration
 * that reaches the element. Bounded by stylesheet limits plus `maxVars` names.
 */
export function scanCssVariables(el: Element, limits: ScanLimits = DEFAULT_LIMITS, maxVars = 120): VarScan {
  const doc = el.ownerDocument ?? document;
  const { entries, scannedSheets, inaccessibleSheets, truncated } = collectStyleRules(doc, limits);
  const maxOrder = entries.length ? Math.max(...entries.map((e) => e.order)) + 1 : 0;

  const win = doc.defaultView;
  const computedOn = (node: Element, name: string): string => {
    if (!win) return '';
    try {
      return win.getComputedStyle(node).getPropertyValue(name).trim();
    } catch {
      return '';
    }
  };

  // Group declarations per name; the element's own declarations sit at level 0, so any of
  // them — whatever their specificity — beats an inherited declaration for the same name.
  const byName = new Map<string, VarDeclaration[]>();
  const namesByLevel: Map<string, { decls: VarDeclaration[]; on: Element }>[] = [];
  let trunc = truncated;

  for (let p: Element | null = el, level = 0; p; p = p.parentElement, level++) {
    const matched = matchingRules(p, entries);
    const inline = inlineStyleEntry(p, maxOrder);
    if (inline.declarations.length > 0) matched.push(inline);
    const on = level === 0 ? 'element' : describeElement(p);
    const atLevel = new Map<string, { decls: VarDeclaration[]; on: Element }>();
    for (const entry of matched) {
      for (const d of customPropsFrom(entry)) {
        const decl: VarDeclaration = {
          name: d.property,
          scope: entry.selector,
          on,
          authored: d.value,
          important: d.important,
          source: sourceLabel(entry.source),
          status: 'declaration',
          level,
          specificity: entry.specificity ?? [0, 0, 0],
          inline: entry.source.kind === 'style-attribute',
          order: entry.order,
        };
        let list = byName.get(d.property);
        if (!list) {
          if (byName.size >= maxVars) {
            trunc = true;
            continue;
          }
          list = [];
          byName.set(d.property, list);
        }
        list.push(decl);
        const at = atLevel.get(d.property);
        if (at) at.decls.push(decl);
        else atLevel.set(d.property, { decls: [decl], on: p });
      }
    }
    namesByLevel.push(atLevel);
  }

  // Decide cascade per name, nearest declaring level first. The winner's authored value is
  // resolved against ITS declaring element — guaranteed-invalid means `unset`, i.e. the name
  // inherits and the real supplier sits further up the chain.
  const decided = new Set<string>();
  for (const atLevel of namesByLevel) {
    for (const [name, { decls, on }] of atLevel) {
      if (decided.has(name)) continue;
      let winner = decls[0]!;
      for (const d of decls) if (outranks(d, winner)) winner = d;
      const resolved = resolveAuthoredValue(winner.authored, (n) => computedOn(on, n));
      if (resolved === null) {
        winner.status = 'invalid';
      } else {
        winner.status = 'candidate';
        decided.add(name);
      }
    }
  }

  const vars: VarReport[] = [];
  for (const [name, declarations] of byName) {
    vars.push({ name, resolved: computedOn(el, name), declarations });
  }
  vars.sort((x, y) => x.name.localeCompare(y.name));
  return { vars, scannedSheets, inaccessibleSheets, truncated: trunc };
}
