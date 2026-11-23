/**
 * Stylesheet scanning: matched rules carry their declarations, scope and source;
 * cross-origin sheets are counted for disclosure, not dropped silently.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectStyleRules, scanMatchingRules, sourceLabel } from './rules';
import { splitSelectorList, specificityOf, compareSpecificity } from './selectors';

function addStyle(css: string): HTMLStyleElement {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
  return style;
}

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

afterEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe('specificityOf / splitSelectorList', () => {
  it('ranks ids above classes above elements', () => {
    expect(specificityOf('#a')).toEqual([1, 0, 0]);
    expect(specificityOf('.card .title')).toEqual([0, 2, 0]);
    expect(specificityOf('div > span.x')).toEqual([0, 1, 2]);
    expect(specificityOf(':where(.a, #b) div')).toEqual([0, 0, 1]);
    expect(specificityOf(':is(.a, #b) div')).toEqual([1, 0, 1]);
    expect(specificityOf('a::before')).toEqual([0, 0, 2]);
    expect(specificityOf('[data-x="1"].a')).toEqual([0, 2, 0]);
    expect(compareSpecificity(specificityOf('.a #b'), specificityOf('.a .b .c'))).toBeGreaterThan(0);
  });

  it('splits selector lists on top-level commas only', () => {
    expect(splitSelectorList('.a, .b')).toEqual(['.a', '.b']);
    expect(splitSelectorList(':is(.a, .b) .c, .d')).toEqual([':is(.a, .b) .c', '.d']);
    expect(splitSelectorList('[data-x="a,b"], .c')).toEqual(['[data-x="a,b"]', '.c']);
  });
});

describe('scanMatchingRules', () => {
  it('returns only rules whose selector matches, with readable declarations', () => {
    addStyle('.card { padding: 1px 2px; --brand: #123; } .other { color: red; } div > .card { margin: 0; }');
    document.body.innerHTML = '<div><main class="card" id="x"></main></div>';
    const el = document.getElementById('x')!;
    const scan = scanMatchingRules(el);
    expect(scan.inaccessibleSheets).toBe(0);
    const sels = scan.rules.map((r) => r.selector);
    expect(sels).toContain('.card');
    expect(sels).toContain('div > .card');
    expect(sels).not.toContain('.other');
    const card = scan.rules.find((r) => r.selector === '.card')!;
    // Asymmetric shorthand enumerates as valid longhands (CSSOM behaviour) — every side kept.
    expect(card.declarations).toContainEqual({ property: 'padding-top', value: '1px', important: false });
    expect(card.declarations).toContainEqual({ property: 'padding-right', value: '2px', important: false });
    expect(card.declarations).toContainEqual({ property: '--brand', value: '#123', important: false });
    expect(card.matchedPart).toBe('.card');
    expect(card.specificity).toEqual([0, 1, 0]);
  });

  it('keeps asymmetric multi-value declarations valid — every side, verbatim', () => {
    addStyle('.a { border-width: 1px 2px 3px 4px; margin: 8px 16px; gap: 4px 8px !important; }');
    document.body.innerHTML = '<div class="a" id="x"></div>';
    const scan = scanMatchingRules(document.getElementById('x')!);
    const decls = scan.rules[0]!.declarations;
    // CSSOM expands box shorthands to longhands; each asymmetric side must survive intact.
    expect(decls).toContainEqual({ property: 'border-top-width', value: '1px', important: false });
    expect(decls).toContainEqual({ property: 'border-right-width', value: '2px', important: false });
    expect(decls).toContainEqual({ property: 'border-bottom-width', value: '3px', important: false });
    expect(decls).toContainEqual({ property: 'border-left-width', value: '4px', important: false });
    expect(decls).toContainEqual({ property: 'margin-top', value: '8px', important: false });
    expect(decls).toContainEqual({ property: 'margin-right', value: '16px', important: false });
    expect(decls).toContainEqual({ property: 'gap', value: '4px 8px', important: true });
  });

  it('matches one part of a selector list and records which part hit', () => {
    addStyle('.a, .b > .c, #x { outline: 0; }');
    document.body.innerHTML = '<div class="b"><span class="c" id="n"></span></div>';
    const el = document.getElementById('n')!;
    const scan = scanMatchingRules(el);
    expect(scan.rules).toHaveLength(1);
    expect(scan.rules[0]!.matchedPart).toBe('.b > .c');
    expect(scan.rules[0]!.specificity).toEqual([0, 2, 0]);
  });

  it('includes the element style attribute as a source', () => {
    document.body.innerHTML = '<div id="x" style="--pad: 4px; color: red"></div>';
    const scan = scanMatchingRules(document.getElementById('x')!);
    const inline = scan.rules.find((r) => r.source.kind === 'style-attribute')!;
    expect(inline).toBeTruthy();
    expect(inline.declarations).toContainEqual({ property: '--pad', value: '4px', important: false });
    expect(sourceLabel(inline.source)).toBe('style attribute');
  });

  it('traverses grouping rules: matching @media and @supports are read, non-matching @media skipped', () => {
    addStyle(`@media (min-width: 1px) { .m1 { color: red; } }
@media (min-width: 99999999px) { .m2 { color: red; } }
@supports (display: grid) { .s { display: grid; } }`);
    document.body.innerHTML = '<div class="m1 m2 s" id="x"></div>';
    const scan = scanMatchingRules(document.getElementById('x')!);
    const sels = scan.rules.map((r) => r.selector);
    expect(sels).toContain('.m1');
    expect(sels).toContain('.s');
    expect(sels).not.toContain('.m2'); // viewport can't match — skipped, not merely flagged
    const m1 = scan.rules.find((r) => r.selector === '.m1')!;
    expect(m1.conditions.join(' ')).toContain('@media');
  });

  it('honours @scope roots: scoped rules match only inside the root', () => {
    addStyle('@scope (.scoperoot) { .inner { color: pink; } }');
    document.body.innerHTML = '<div class="scoperoot"><span class="inner" id="in"></span></div><span class="inner" id="out"></span>';
    const inside = scanMatchingRules(document.getElementById('in')!);
    const outside = scanMatchingRules(document.getElementById('out')!);
    expect(inside.rules.map((r) => r.selector)).toContain('.inner');
    expect(outside.rules.map((r) => r.selector)).not.toContain('.inner');
    expect(inside.rules[0]!.conditions.join(' ')).toContain('@scope');
  });

  it('counts cross-origin stylesheets that refuse cssRules access', () => {
    addStyle('.a { color: red; }');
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
      const { entries, scannedSheets, inaccessibleSheets } = collectStyleRules(document);
      expect(scannedSheets).toBe(1);
      expect(inaccessibleSheets).toBe(1);
      expect(entries.length).toBeGreaterThan(0); // readable sheet still scanned
      document.body.innerHTML = '<div class="a" id="x"></div>';
      expect(scanMatchingRules(document.getElementById('x')!).inaccessibleSheets).toBe(1);
    } finally {
      // Delete the own-property override — assigning realSheets back would freeze a stale list.
      delete (document as unknown as { styleSheets?: StyleSheetList }).styleSheets;
    }
  });

  it('sourceLabel shortens external hrefs and names inline sheets', () => {
    expect(sourceLabel({ kind: 'stylesheet', href: 'https://x.com/assets/app.css?v=1' })).toBe('app.css');
    expect(sourceLabel({ kind: 'inline-style' })).toBe('inline <style>');
    expect(sourceLabel({ kind: 'style-attribute' })).toBe('style attribute');
  });

  it('marks a bounded scan as truncated rather than failing', () => {
    addStyle('.a { color: red; } .b { color: blue; } .c { color: green; }');
    const { truncated, entries } = collectStyleRules(document, { maxSheets: 64, maxRules: 2 });
    expect(truncated).toBe(true);
    expect(entries.length).toBe(2);
  });
});
