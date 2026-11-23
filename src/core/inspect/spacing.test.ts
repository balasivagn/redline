/** Flex/grid spacing facts: declared gaps + measured adjacent-sibling gap bands. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureLayoutFacts, measureGapBands } from './spacing';
import type { Rect } from '../schema';

function mockDisplay(display: string, rowGap = 'normal', columnGap = 'normal', direction = 'row') {
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({
    getPropertyValue: (p: string) =>
      ({ display, 'row-gap': rowGap, 'column-gap': columnGap, 'flex-direction': direction })[p] ?? '',
  } as unknown as CSSStyleDeclaration);
}

function setRect(el: Element, r: Rect) {
  (el as HTMLElement).getBoundingClientRect = () =>
    ({ ...r, left: r.x, top: r.y, right: r.x + r.width, bottom: r.y + r.height, toJSON() {} }) as DOMRect;
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('measureGapBands', () => {
  it('measures the whitespace band between facing siblings only', () => {
    // two children in a row with 16px between them
    const bands = measureGapBands([
      { x: 0, y: 0, width: 40, height: 20 },
      { x: 56, y: 0, width: 40, height: 20 },
    ]);
    expect(bands).toEqual([{ axis: 'x', rect: { x: 40, y: 0, width: 16, height: 20 }, value: 16 }]);
  });

  it('reports no band where a third child occupies the gap', () => {
    // a --gap-- b horizontally, but c fills the whole gap region
    const bands = measureGapBands([
      { x: 0, y: 0, width: 40, height: 20 },
      { x: 56, y: 0, width: 40, height: 20 },
      { x: 40, y: 0, width: 16, height: 20 }, // covers the band
    ]);
    expect(bands).toHaveLength(0);
  });

  it('measures vertical gaps the same way and keeps asymmetric gap sizes', () => {
    // grid: two rows with different gaps
    const bands = measureGapBands([
      { x: 0, y: 0, width: 30, height: 10 },
      { x: 0, y: 22, width: 30, height: 10 }, // 12 below first
      { x: 0, y: 40, width: 30, height: 10 }, // 8 below second
    ]);
    const ys = bands.filter((b) => b.axis === 'y').map((b) => b.value);
    expect(ys).toContain(12);
    expect(ys).toContain(8);
    // No band across the full span — the middle child occupies it.
    expect(ys).not.toContain(30);
  });
});

describe('captureLayoutFacts', () => {
  it('returns null for non-flex/grid display', () => {
    mockDisplay('block');
    document.body.innerHTML = '<div id="x"><i></i><i></i></div>';
    expect(captureLayoutFacts(document.getElementById('x')!)).toBeNull();
  });

  it('captures flex facts: direction, declared gaps, measured bands', () => {
    mockDisplay('flex', '8px', '16px', 'row');
    document.body.innerHTML = '<div id="x"><i id="c1"></i><i id="c2"></i><i id="c3"></i></div>';
    const el = document.getElementById('x')!;
    setRect(document.getElementById('c1')!, { x: 0, y: 0, width: 40, height: 20 });
    setRect(document.getElementById('c2')!, { x: 56, y: 0, width: 40, height: 20 });
    setRect(document.getElementById('c3')!, { x: 112, y: 0, width: 40, height: 20 });
    const facts = captureLayoutFacts(el)!;
    expect(facts.kind).toBe('flex');
    expect(facts.direction).toBe('row');
    expect(facts.rowGap).toBe('8px');
    expect(facts.columnGap).toBe('16px');
    expect(facts.children).toBe(3);
    expect(facts.bands).toHaveLength(2);
    expect(facts.bands.every((b) => b.value === 16 && b.axis === 'x')).toBe(true);
  });

  it('captures grid facts without a direction and skips zero-size children', () => {
    mockDisplay('grid');
    document.body.innerHTML = '<div id="x"><i id="c1"></i><i id="c2" style="display:none"></i><i id="c3"></i></div>';
    setRect(document.getElementById('c1')!, { x: 0, y: 0, width: 40, height: 20 });
    setRect(document.getElementById('c2')!, { x: 0, y: 0, width: 0, height: 0 });
    setRect(document.getElementById('c3')!, { x: 0, y: 30, width: 40, height: 20 });
    const facts = captureLayoutFacts(document.getElementById('x')!)!;
    expect(facts.kind).toBe('grid');
    expect(facts.direction).toBeUndefined();
    expect(facts.children).toBe(2);
    expect(facts.bands).toEqual([{ axis: 'y', rect: { x: 0, y: 20, width: 40, height: 10 }, value: 10 }]);
  });
});
