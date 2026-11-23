/**
 * Scoped custom-property reports: authored vs resolved, applied/overridden/invalid status,
 * inheritance across ancestors, and sheet-access disclosure.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveAuthoredValue, scanCssVariables, type VarReport } from './variables';

function addStyle(css: string): void {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
}

/** getComputedStyle resolves `--*` names from a per-element map; anything else → ''. */
function mockComputed(resolved: Map<Element, Record<string, string>>) {
  vi.spyOn(window, 'getComputedStyle').mockImplementation(
    (node: Element) =>
      ({ getPropertyValue: (p: string) => resolved.get(node)?.[p] ?? '' }) as unknown as CSSStyleDeclaration,
  );
}

const byName = (scan: { vars: VarReport[] }, name: string) => scan.vars.find((v) => v.name === name);

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

afterEach(() => {
  vi.restoreAllMocks();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe('resolveAuthoredValue', () => {
  const get = (vals: Record<string, string>) => (n: string) => vals[n] ?? '';
  it('substitutes var() chains and falls back', () => {
    expect(resolveAuthoredValue('var(--a)', get({ '--a': '4px' }))).toBe('4px');
    expect(resolveAuthoredValue('var(--a, 8px)', get({}))).toBe('8px');
    expect(resolveAuthoredValue('1px solid var(--c, #000)', get({ '--c': 'red' }))).toBe('1px solid red');
    expect(resolveAuthoredValue('var(--a, var(--b, 2em))', get({ '--b': '3px' }))).toBe('3px');
  });
  it('returns null for guaranteed-invalid values', () => {
    expect(resolveAuthoredValue('var(--missing)', get({}))).toBeNull();
    expect(resolveAuthoredValue('var(--missing, var(--also-missing))', get({}))).toBeNull();
    expect(resolveAuthoredValue('var(--a', get({ '--a': '1px' }))).toBeNull();
    expect(resolveAuthoredValue('plain', get({}))).toBe('plain');
  });
});

describe('scanCssVariables', () => {
  it('reports authored + resolved + scope + source, marking the cascade winner applied', () => {
    addStyle(':root { --brand: #123; --gap: 8px; } .card { --brand: #456; }');
    document.body.innerHTML = '<main class="wrap"><div class="card" id="x"></div></main>';
    const el = document.getElementById('x')!;
    mockComputed(new Map([[el, { '--brand': '#456', '--gap': '8px' }]]));
    const scan = scanCssVariables(el);

    const brand = byName(scan, '--brand')!;
    expect(brand.resolved).toBe('#456');
    expect(brand.declarations).toHaveLength(2);
    const applied = brand.declarations.filter((d) => d.status === 'candidate');
    expect(applied).toHaveLength(1);
    expect(applied[0]!.scope).toBe('.card');
    expect(applied[0]!.authored).toBe('#456');
    expect(applied[0]!.on).toBe('element');
    expect(brand.declarations.find((d) => d.scope === ':root')!.status).toBe('declaration');

    const gap = byName(scan, '--gap')!;
    expect(gap.declarations[0]!.scope).toBe(':root');
    expect(gap.declarations[0]!.on).toBe('html');
    expect(gap.declarations[0]!.status).toBe('candidate');
  });

  it('a nearer ancestor beats a farther one regardless of specificity (inheritance)', () => {
    addStyle('#deep.root { --t: from-root; } .mid { --t: from-mid; }');
    document.body.innerHTML = '<div id="deep" class="root"><div class="mid"><span id="x"></span></div></div>';
    const el = document.getElementById('x')!;
    mockComputed(new Map([[el, { '--t': 'from-mid' }]]));
    const t = byName(scanCssVariables(el), '--t')!;
    const applied = t.declarations.find((d) => d.status === 'candidate')!;
    expect(applied.scope).toBe('.mid');
    expect(applied.on).toBe('div.mid');
    expect(t.declarations.find((d) => d.scope === '#deep.root')!.status).toBe('declaration');
  });

  it('higher specificity wins within the same level', () => {
    addStyle('.a { --v: low; } .a.b { --v: high; }');
    document.body.innerHTML = '<div class="a b" id="x"></div>';
    const el = document.getElementById('x')!;
    mockComputed(new Map([[el, { '--v': 'high' }]]));
    const v = byName(scanCssVariables(el), '--v')!;
    expect(v.declarations.find((d) => d.authored === 'high')!.status).toBe('candidate');
    expect(v.declarations.find((d) => d.authored === 'low')!.status).toBe('declaration');
  });

  it('guaranteed-invalid declarations are marked invalid, never applied — value inherits', () => {
    addStyle('.card { --x: var(--missing); } :root { --x: 4px; }');
    document.body.innerHTML = '<div class="card" id="x"></div>';
    const el = document.getElementById('x')!;
    // el's own --x is invalid-at-computed-value-time → el inherits :root's 4px.
    mockComputed(new Map([[el, { '--x': '4px' }]]));
    const x = byName(scanCssVariables(el), '--x')!;
    expect(x.resolved).toBe('4px');
    expect(x.declarations.find((d) => d.scope === '.card')!.status).toBe('invalid');
    expect(x.declarations.find((d) => d.scope === ':root')!.status).toBe('candidate');
    expect(x.declarations.filter((d) => d.status === 'candidate')).toHaveLength(1);
  });

  it('var() fallbacks resolve and still mark the winner applied', () => {
    addStyle('.a { --x: var(--missing, 12px); }');
    document.body.innerHTML = '<div class="a" id="x"></div>';
    const el = document.getElementById('x')!;
    mockComputed(new Map([[el, { '--x': '12px' }]]));
    const x = byName(scanCssVariables(el), '--x')!;
    expect(x.declarations[0]!.status).toBe('candidate');
    expect(x.declarations[0]!.authored).toBe('var(--missing, 12px)');
  });

  it('inline style attribute declarations outrank sheet rules at the same level', () => {
    addStyle('#x { --t: sheet; }');
    document.body.innerHTML = '<div id="x" style="--t: inline"></div>';
    const el = document.getElementById('x')!;
    mockComputed(new Map([[el, { '--t': 'inline' }]]));
    const t = byName(scanCssVariables(el), '--t')!;
    const applied = t.declarations.find((d) => d.status === 'candidate')!;
    expect(applied.source).toBe('style attribute');
    expect(applied.authored).toBe('inline');
    expect(t.declarations.find((d) => d.source !== 'style attribute')!.status).toBe('declaration');
  });

  it('!important beats ordinary declarations at the same level', () => {
    addStyle('.a { --v: one !important; } #x { --v: two; }');
    document.body.innerHTML = '<div class="a" id="x"></div>';
    const el = document.getElementById('x')!;
    mockComputed(new Map([[el, { '--v': 'one' }]]));
    const v = byName(scanCssVariables(el), '--v')!;
    expect(v.declarations.find((d) => d.important)!.status).toBe('candidate');
    expect(v.declarations.find((d) => !d.important)!.status).toBe('declaration');
  });

  it('discloses inaccessible sheets instead of hiding them', () => {
    addStyle(':root { --a: 1; }');
    const hostile = {
      disabled: false,
      href: 'https://cdn.example.com/lib.css',
      get cssRules(): CSSRuleList {
        throw new DOMException('Denied', 'SecurityError');
      },
    } as unknown as CSSStyleSheet;
    const good = document.styleSheets[0]!;
    const fakeList = Object.assign([good, hostile], { item: (i: number) => [good, hostile][i] }) as unknown as StyleSheetList;
    Object.defineProperty(document, 'styleSheets', { configurable: true, value: fakeList });
    try {
      document.body.innerHTML = '<div id="x"></div>';
      const el = document.getElementById('x')!;
      mockComputed(new Map([[el, { '--a': '1' }]]));
      const scan = scanCssVariables(el);
      expect(scan.inaccessibleSheets).toBe(1);
      expect(scan.scannedSheets).toBe(1);
      expect(byName(scan, '--a')!.declarations[0]!.status).toBe('candidate');
    } finally {
      // Delete the own-property override — assigning back would freeze a stale list.
      delete (document as unknown as { styleSheets?: StyleSheetList }).styleSheets;
    }
  });
});
