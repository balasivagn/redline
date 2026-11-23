/** Pure inspector logic: truthful computed-value capture, dock-corner choice, CSS copy text. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  boxModelLine,
  captureInspect,
  cssForInspect,
  dockCornerFor,
  edgeShorthand,
  edgesLine,
  isTransparentColor,
  primaryFamily,
  typographyLine,
} from './inspect';

function setBox(el: Element, x: number, y: number, width: number, height: number) {
  (el as HTMLElement).getBoundingClientRect = () =>
    ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON() {} }) as DOMRect;
}

const BOX = {
  boxSizing: 'border-box',
  width: '200px',
  height: '100px',
  paddingTop: '10px',
  paddingRight: '10px',
  paddingBottom: '10px',
  paddingLeft: '10px',
  borderTopWidth: '2px',
  borderRightWidth: '2px',
  borderBottomWidth: '2px',
  borderLeftWidth: '2px',
  marginTop: '20px',
  marginRight: '20px',
  marginBottom: '20px',
  marginLeft: '20px',
};

const PROPS: Record<string, string> = {
  display: 'flex',
  width: '200px',
  height: '100px',
  'box-sizing': 'border-box',
  'font-family': '"Syne", Inter, sans-serif',
  'font-size': '36px',
  'font-weight': '600',
  'font-style': 'normal',
  'line-height': '45px',
  'letter-spacing': 'normal',
  color: 'rgb(1, 2, 3)',
  'background-color': 'rgb(255, 255, 255)',
  'border-radius': '12px',
  'border-width': '2px',
  'border-style': 'solid',
  'border-color': 'rgb(9, 9, 9)',
};

function mockStyles(props: Record<string, string> = PROPS, box = BOX) {
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({
    ...box,
    getPropertyValue: (p: string) => props[p] ?? '',
  } as unknown as CSSStyleDeclaration);
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('isTransparentColor', () => {
  it('recognises every transparent spelling, keeps opaque colours', () => {
    for (const v of ['transparent', 'rgba(0, 0, 0, 0)', 'rgba(0,0,0,0)', 'hsla(0, 0%, 0%, 0)', 'rgb(0 0 0 / 0)', 'color(srgb 1 1 1 / 0)', ''])
      expect(isTransparentColor(v)).toBe(true);
    for (const v of ['rgb(0, 0, 0)', 'rgba(0, 0, 0, 0.5)', '#ffffff', 'rgb(10 20 30 / 0.4)']) expect(isTransparentColor(v)).toBe(false);
  });
});

describe('shorthand and label formatting', () => {
  it('edgeShorthand collapses CSS-style', () => {
    expect(edgeShorthand({ top: 8, right: 8, bottom: 8, left: 8 })).toBe('8px');
    expect(edgeShorthand({ top: 8, right: 16, bottom: 8, left: 16 })).toBe('8px 16px');
    expect(edgeShorthand({ top: 8, right: 16, bottom: 4, left: 16 })).toBe('8px 16px 4px');
    expect(edgeShorthand({ top: 8, right: 16, bottom: 4, left: 2 })).toBe('8px 16px 4px 2px');
    expect(edgeShorthand({ top: 0, right: 0, bottom: 0, left: 0 })).toBe('0px');
  });

  it('edgesLine keeps TRBL order and fractional precision', () => {
    expect(edgesLine({ top: 8, right: 16.5, bottom: 8, left: 16.5 })).toBe('8/16.5/8/16.5');
  });

  it('boxModelLine matches the measurement headline format', () => {
    const bm = {
      content: { width: 0, height: 0 },
      padding: { top: 10, right: 10, bottom: 10, left: 10 },
      border: { top: 2, right: 2, bottom: 2, left: 2 },
      margin: { top: 20, right: 20, bottom: 20, left: 20 },
    };
    expect(boxModelLine(bm)).toBe('pad 10/10/10/10 · border 2/2/2/2 · margin 20/20/20/20');
  });

  it('typographyLine uses the primary family and unitless size/lh', () => {
    expect(primaryFamily('"Syne", Inter, sans-serif')).toBe('Syne');
    mockStyles();
    document.body.innerHTML = '<div id="x"></div>';
    const x = captureInspect(document.getElementById('x')!);
    expect(typographyLine(x)).toBe('Syne 36/45 · 600');
  });
});

describe('dockCornerFor', () => {
  const vp = { width: 1200, height: 800 };
  it('docks opposite the element quadrant — never on top of it or its neighbours', () => {
    expect(dockCornerFor({ x: 10, y: 10, width: 50, height: 30 }, vp)).toBe('br'); // A top-left → bottom-right
    expect(dockCornerFor({ x: 900, y: 10, width: 50, height: 30 }, vp)).toBe('bl'); // A top-right → bottom-left
    expect(dockCornerFor({ x: 900, y: 600, width: 50, height: 30 }, vp)).toBe('tl'); // A bottom-right → top-left
  });
  it('never picks top-right — the guides controls live there', () => {
    // A in bottom-left would map to 'tr'; the reservation pushes it to the next-farthest corner.
    expect(dockCornerFor({ x: 10, y: 600, width: 50, height: 30 }, vp)).toBe('br');
    // Deep into the bottom-left quadrant the comparison flips: 'tl' is the farther free corner.
    expect(dockCornerFor({ x: 500, y: 700, width: 50, height: 30 }, vp)).toBe('tl');
    expect(dockCornerFor({ x: 60, y: 500, width: 40, height: 40 }, vp)).toBe('br');
    // A in the top-left quadrant already maps to 'br' — reservation is a no-op there.
    expect(dockCornerFor({ x: 10, y: 300, width: 50, height: 30 }, vp)).toBe('br');
  });
});

describe('captureInspect', () => {
  it('captures truthful computed values: typography, colours, radius, border, box model', () => {
    mockStyles();
    document.body.innerHTML = '<div id="x">hi</div>';
    const el = document.getElementById('x')!;
    setBox(el, 100, 100, 200, 100);
    const x = captureInspect(el);
    expect(x.describe).toBe('div#x');
    expect(x.selector).toBe('#x');
    expect(x.rect).toEqual({ x: 100, y: 100, width: 200, height: 100 });
    expect(x.display).toBe('flex');
    expect(x.fontFamily).toBe('"Syne", Inter, sans-serif');
    expect(x.fontSize).toBe('36px');
    expect(x.fontWeight).toBe('600');
    expect(x.lineHeight).toBe('45px');
    expect(x.color).toBe('rgb(1, 2, 3)');
    expect(x.backgroundColor).toBe('rgb(255, 255, 255)');
    expect(x.backdrop).toBeNull(); // own bg is opaque — no walk-up needed
    expect(x.borderRadius).toBe('12px');
    expect(x.borderWidth).toBe('2px');
    expect(x.box.padding.top).toBe(10);
    expect(x.box.margin.left).toBe(20);
    // content = used 200×100 border-box − padding 20 − border 4
    expect(x.box.content).toEqual({ width: 176, height: 76 });
  });

  it('reports the nearest painted ancestor when the element bg is transparent', () => {
    document.body.innerHTML = '<section id="p"><div id="x"></div></section>';
    const parent = document.getElementById('p')!;
    const el = document.getElementById('x')!;
    vi.spyOn(window, 'getComputedStyle').mockImplementation((node: Element) => {
      const props: Record<string, string> =
        node === parent
          ? { 'background-color': 'rgb(30, 30, 40)' }
          : { ...PROPS, 'background-color': 'rgba(0, 0, 0, 0)' };
      return { ...BOX, getPropertyValue: (p: string) => props[p] ?? '' } as unknown as CSSStyleDeclaration;
    });
    const x = captureInspect(el);
    expect(x.backdrop).toEqual({ describe: 'section#p', color: 'rgb(30, 30, 40)' });
  });
});

describe('cssForInspect', () => {
  it('copies layout dimensions, asymmetric borders and borderless radius independently', () => {
    mockStyles({ ...PROPS, width: '100px', height: '50px', 'box-sizing': 'content-box', 'border-style': 'solid dashed', 'border-width': '1px 2px', 'border-radius': '16px' });
    document.body.innerHTML = '<div id="x"></div>';
    const el = document.getElementById('x')!;
    setBox(el, 0, 0, 248, 148);
    const captured = captureInspect(el);
    const css = cssForInspect(captured);
    expect(css).toContain('width: 100px;');
    expect(css).toContain('height: 50px;');
    expect(css).toContain('box-sizing: content-box;');
    expect(css).toContain('border-width: 1px 2px;');
    expect(css).toContain('border-style: solid dashed;');
    expect(css).not.toContain('border:');
    expect(cssForInspect({ ...captured, borderStyle: 'none' })).toContain('border-radius: 16px;');
  });
  it('emits a selector rule with the exact computed declarations', () => {
    mockStyles();
    document.body.innerHTML = '<div id="x"></div>';
    const el = document.getElementById('x')!;
    setBox(el, 100, 100, 200, 100);
    const css = cssForInspect(captureInspect(el));
    expect(css).toContain('#x {');
    expect(css).toContain('display: flex;');
    expect(css).toContain('width: 200px;');
    expect(css).toContain('margin: 20px;');
    expect(css).toContain('padding: 10px;');
    expect(css).toContain('border-width: 2px;');
    expect(css).toContain('border-style: solid;');
    expect(css).toContain('border-color: rgb(9, 9, 9);');
    expect(css).toContain('border-radius: 12px;');
    expect(css).toContain('background-color: rgb(255, 255, 255);');
    expect(css).toContain('color: rgb(1, 2, 3);');
    expect(css).toContain('font-family: "Syne", Inter, sans-serif;');
    expect(css).toContain('font-size: 36px;');
    expect(css).toContain('line-height: 45px;');
  });

  it('omits border/border-radius when there is no painted border', () => {
    mockStyles({ ...PROPS, 'border-style': 'none', 'border-width': '0px', 'border-radius': '0px' });
    document.body.innerHTML = '<div id="x"></div>';
    const css = cssForInspect(captureInspect(document.getElementById('x')!));
    expect(css).not.toContain('border:');
    expect(css).not.toContain('border-radius');
  });
});
