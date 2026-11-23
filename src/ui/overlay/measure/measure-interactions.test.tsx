/**
 * Interaction regressions for MeasureLayer: pointer tracking must survive event swallowing
 * (stopImmediatePropagation used to kill the separately-registered tracker), clicks re-pick
 * when the page shifted under a stationary pointer while still honoring ↑/↓ navigation,
 * pointercancel/blur must not leave ghost drags, the second pick pre-checks the dominant
 * relation with live guides, and hover/point previews draw before any commit.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Measurement } from '../../../core/measure/schema';
import { HostContext } from '../context';
import { MeasureLayer } from './MeasureLayer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../../../core/rpc', () => ({ rpc: vi.fn(), onRedlineEvent: vi.fn(() => () => {}) }));

function setBox(el: Element, x: number, y: number, width: number, height: number) {
  (el as HTMLElement).getBoundingClientRect = () =>
    ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON() {} }) as DOMRect;
}

function setScroll(x: number, y: number) {
  Object.defineProperty(window, 'scrollX', { value: x, configurable: true });
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
}

function setViewport(w: number, h: number) {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });
}

function mockPick(fn: (x: number, y: number) => Element[]) {
  (document as { elementsFromPoint?: (x: number, y: number) => Element[] }).elementsFromPoint = fn;
}

const byId = (id: string) => document.getElementById(id)!;

let host: HTMLDivElement;
let mount: HTMLDivElement;
let root: Root;

function mountLayer(onPin: (m: Measurement) => void) {
  mount = document.createElement('div');
  host.appendChild(mount);
  root = createRoot(mount);
  act(() => {
    root.render(
      <HostContext.Provider value={host}>
        <MeasureLayer onPin={onPin} />
      </HostContext.Provider>,
    );
  });
}

const pageEvent = (type: string, x: number, y: number, button = 0) =>
  act(() => {
    document.body.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button }));
  });
const clickPage = (x: number, y: number) => pageEvent('click', x, y);
const keydown = (key: string) =>
  act(() => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
const clickUi = (label: string) =>
  act(() => {
    const btn = [...mount.querySelectorAll('button')].find((b) => b.textContent?.includes(label))!;
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
  });
const checkedLabels = () =>
  [...mount.querySelectorAll('button[aria-pressed="true"]')]
    .map((b) => (b.textContent ?? '').replace('✓', '').replace('closest', ''))
    .filter((t) => t.includes('=')); // submode chips also carry aria-pressed — keep only candidate rows
/** Label text of the row marked "closest" (the live-drawn default relation). */
const suggestedLabel = () =>
  mount.querySelector('[data-rl-suggested]')?.closest('button')?.textContent?.replace('✓', '').replace('closest', '') ?? null;

beforeEach(() => {
  document.body.innerHTML = '';
  host = document.createElement('div');
  document.body.appendChild(host);
  setScroll(0, 0);
  setViewport(1200, 800);
});

afterEach(() => {
  act(() => root?.unmount());
  host.remove();
  document.body.innerHTML = '';
  (document as { elementsFromPoint?: unknown }).elementsFromPoint = undefined;
});

describe('pointer tracking under event swallowing', () => {
  it('ArrowDown picks the child under the last pointer position, not (0,0)', () => {
    document.body.innerHTML = '<div id="x"><div id="k1"></div><div id="k2"></div></div>';
    const x = byId('x');
    setBox(x, 0, 0, 200, 40);
    setBox(byId('k1'), 0, 0, 60, 40);
    setBox(byId('k2'), 100, 0, 60, 40);
    mountLayer(() => {});
    // The children are not hit-testable (e.g. pointer-events:none) — only the parent is.
    mockPick(() => [x]);
    pageEvent('pointermove', 125, 20); // pointer sits over k2's area
    keydown('ArrowDown');
    // Regression: the swallowed trackPointer left lastPointer at (0,0) → k1 was chosen.
    expect(mount.textContent).toContain('div#k2');
    expect(mount.textContent).not.toContain('div#k1');
  });
});

describe('click-time pick vs remembered hover', () => {
  it('re-picks when the page shifted under a stationary pointer', () => {
    document.body.innerHTML = '<div id="a"></div><div id="b"></div>';
    setBox(byId('a'), 0, 0, 50, 30);
    setBox(byId('b'), 0, 0, 50, 30); // b slides under the same point after a moves away
    mockPick(() => [byId('a')]);
    mountLayer(() => {});
    pageEvent('pointermove', 15, 15); // hover = a
    mockPick(() => [byId('b')]); // DOM shifted; no pointermove fires for that
    clickPage(15, 15);
    // Regression: the stale hover picked the detached/moved-away a.
    expect(mount.textContent).toContain('A: div#b');
  });

  it('still honors an ↑-navigated hover when the element under the pointer is unchanged', () => {
    document.body.innerHTML = '<div id="wrap"><div id="inner"></div></div>';
    setBox(byId('wrap'), 0, 0, 100, 50);
    setBox(byId('inner'), 10, 10, 40, 30);
    mockPick(() => [byId('inner')]);
    mountLayer(() => {});
    pageEvent('pointermove', 20, 20); // hover = inner
    keydown('ArrowUp'); // hover = wrap
    clickPage(20, 20);
    expect(mount.textContent).toContain('A: div#wrap');
  });
});

describe('pointer lifecycle for manual rect', () => {
  it('pointercancel aborts the drag — preview clears and no commit follows', () => {
    const pins: Measurement[] = [];
    mountLayer((m) => pins.push(m));
    clickUi('Rect');
    pageEvent('pointerdown', 10, 10);
    pageEvent('pointermove', 60, 85);
    expect(mount.querySelector('.border-dashed')).toBeTruthy();
    pageEvent('pointercancel', 60, 85);
    expect(mount.querySelector('.border-dashed')).toBeNull();
    pageEvent('pointermove', 200, 200); // must not resurrect the drag
    expect(mount.querySelector('.border-dashed')).toBeNull();
    pageEvent('pointerup', 200, 200); // nor may a stray pointerup commit a ghost rect
    expect(pins).toHaveLength(0);
  });

  it('releasing a non-primary button mid-drag does not commit the rect', () => {
    const pins: Measurement[] = [];
    mountLayer((m) => pins.push(m));
    clickUi('Rect');
    pageEvent('pointerdown', 10, 10);
    pageEvent('pointermove', 60, 85);
    pageEvent('pointerup', 60, 85, 2); // right button released first
    expect(pins).toHaveLength(0);
    expect(mount.querySelector('.border-dashed')).toBeTruthy(); // still dragging
    pageEvent('pointerup', 60, 85, 0);
    expect(pins).toHaveLength(1);
    expect(pins[0]!.kind).toBe('manual-rect');
  });

  it('swallows contextmenu so the page menu cannot open mid-measure', () => {
    mountLayer(() => {});
    const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    act(() => {
      document.body.dispatchEvent(e);
    });
    expect(e.defaultPrevented).toBe(true);
  });
});

describe('two-element measurement is useful immediately', () => {
  function pair(html: string, boxes: Record<string, [number, number, number, number]>) {
    document.body.innerHTML = html;
    for (const [id, [x, y, w, h]] of Object.entries(boxes)) setBox(byId(id), x, y, w, h);
  }

  it('picking B suggests the dominant horizontal gap and draws it live', () => {
    pair('<div id="a"></div><div id="b"></div>', { a: [100, 10, 100, 20], b: [300, 10, 50, 20] });
    mockPick((x) => (x < 250 ? [byId('a')] : [byId('b')]));
    const pins: Measurement[] = [];
    mountLayer((m) => pins.push(m));
    clickPage(150, 15); // A
    clickPage(320, 15); // B
    // The dominant relation is drawn + pinnable with zero extra clicks — before the fix the
    // chooser opened empty, no guides, and Pin was disabled.
    expect(suggestedLabel()).toBe('gap x: B.left − A.right = 100');
    expect(mount.querySelector('svg line')).toBeTruthy(); // live guide already on screen
    clickUi('Pin 1 measurement');
    expect(pins).toHaveLength(1);
    const m = pins[0]!;
    if (m.kind !== 'gap') throw new Error(`expected gap, got ${m.kind}`);
    expect(m.observed).toBe(100);
    expect(m.from.edge).toBe('right');
    expect(m.to.edge).toBe('left');
  });

  it('picks the vertical gap when that is the dominant separation', () => {
    pair('<div id="a"></div><div id="b"></div>', { a: [10, 100, 40, 40], b: [10, 300, 40, 40] });
    mockPick((_x, y) => (y < 200 ? [byId('a')] : [byId('b')]));
    const pins: Measurement[] = [];
    mountLayer((m) => pins.push(m));
    clickPage(20, 110);
    clickPage(20, 310);
    expect(suggestedLabel()).toBe('gap y: B.top − A.bottom = 160');
    clickUi('Pin 1 measurement');
    const m = pins[0]!;
    if (m.kind !== 'gap') throw new Error(`expected gap, got ${m.kind}`);
    expect(m.observed).toBe(160);
  });

  it('falls back to the tightest offset when the elements overlap on both axes', () => {
    pair('<div id="a"></div><div id="b"></div>', { a: [100, 100, 100, 100], b: [110, 103, 100, 100] });
    mockPick(() => [byId('a')]);
    const pins: Measurement[] = [];
    mountLayer((m) => pins.push(m));
    clickPage(120, 120);
    mockPick(() => [byId('b')]);
    clickPage(120, 120);
    expect(suggestedLabel()).toBe('offset y: B.top − A.top = +3');
    clickUi('Pin 1 measurement');
    const m = pins[0]!;
    if (m.kind !== 'offset') throw new Error(`expected offset, got ${m.kind}`);
    expect(m.observed).toBe(3);
  });

  it('previews the would-be relation while hovering B — before the second click', () => {
    pair('<div id="a"></div><div id="b"></div>', { a: [100, 10, 100, 20], b: [300, 10, 50, 20] });
    mockPick((x) => (x < 250 ? [byId('a')] : [byId('b')]));
    mountLayer(() => {});
    clickPage(150, 15); // pick A
    pageEvent('pointermove', 320, 15); // hover B — no click
    // A dimmed preview of the distance a click would pin, drawn before committing.
    const label = [...mount.querySelectorAll('div')].find((d) => d.textContent === '100');
    expect(label).toBeTruthy();
    expect(mount.textContent).not.toContain('B: div#b'); // chooser not open yet
  });

  it('clicking a different element with the chooser open re-picks B', () => {
    pair('<div id="a"></div><div id="b"></div><div id="c"></div>', {
      a: [100, 10, 100, 20],
      b: [300, 10, 50, 20],
      c: [500, 10, 50, 20],
    });
    mockPick((x) => (x < 250 ? [byId('a')] : x < 450 ? [byId('b')] : [byId('c')]));
    const pins: Measurement[] = [];
    mountLayer((m) => pins.push(m));
    clickPage(150, 15);
    clickPage(320, 15);
    expect(mount.textContent).toContain('B: div#b');
    clickPage(520, 15); // re-pick B → c
    expect(mount.textContent).toContain('B: div#c');
    expect(suggestedLabel()).toBe('gap x: B.left − A.right = 300');
    clickUi('Pin 1 measurement');
    const m = pins[0]!;
    if (m.kind !== 'gap') throw new Error(`expected gap, got ${m.kind}`);
    expect(m.observed).toBe(300);
    expect(m.to.target.describe).toBe('div#c');
  });

  it('an explicit check replaces the suggestion as the pin target', () => {
    pair('<div id="a"></div><div id="b"></div>', { a: [100, 10, 100, 20], b: [300, 10, 50, 20] });
    mockPick((x) => (x < 250 ? [byId('a')] : [byId('b')]));
    const pins: Measurement[] = [];
    mountLayer((m) => pins.push(m));
    clickPage(150, 15);
    clickPage(320, 15);
    clickUi('offset x: B.left − A.left = +200');
    expect(checkedLabels()).toEqual(['offset x: B.left − A.left = +200']);
    clickUi('Pin 1 measurement');
    const m = pins[0]!;
    if (m.kind !== 'offset') throw new Error(`expected offset, got ${m.kind}`);
    expect(m.observed).toBe(200);
  });

  it('Enter pins the checked relation without touching the card', () => {
    pair('<div id="a"></div><div id="b"></div>', { a: [100, 10, 100, 20], b: [300, 10, 50, 20] });
    mockPick((x) => (x < 250 ? [byId('a')] : [byId('b')]));
    const pins: Measurement[] = [];
    mountLayer((m) => pins.push(m));
    clickPage(150, 15);
    clickPage(320, 15);
    keydown('Enter');
    expect(pins).toHaveLength(1);
    const m = pins[0]!;
    if (m.kind !== 'gap') throw new Error(`expected gap, got ${m.kind}`);
    expect(m.observed).toBe(100);
  });
});

describe('point-pair live preview', () => {
  it('draws the delta line from the first click to the pointer', () => {
    mountLayer(() => {});
    clickUi('Point pair');
    clickPage(100, 100);
    pageEvent('pointermove', 160, 130);
    const label = [...mount.querySelectorAll('div')].find((d) => d.textContent?.startsWith('Δx 60'));
    expect(label?.textContent).toBe('Δx 60 · Δy 30 · 67.08');
  });
});

describe('box-model visual inspection', () => {
  it('draws margin/padding bands with per-side values on hover', () => {
    document.body.innerHTML = '<div id="t"></div>';
    const el = byId('t');
    setBox(el, 100, 100, 200, 100);
    mockPick(() => [el]);
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      boxSizing: 'content-box',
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
    } as CSSStyleDeclaration);
    mountLayer(() => {});
    pageEvent('pointermove', 150, 150);
    expect(mount.querySelector('[data-rl-band="margin-top"]')).toBeTruthy();
    expect(mount.querySelector('[data-rl-band="margin-bottom"]')).toBeTruthy();
    expect(mount.querySelector('[data-rl-band="padding-top"]')).toBeTruthy();
    expect(mount.querySelector('[data-rl-band="content"]')).toBeTruthy();
    const marginTop = mount.querySelector('[data-rl-band="margin-top"]') as HTMLElement;
    expect(marginTop.style.top).toBe('80px'); // border box 100 − margin 20
    expect(marginTop.style.height).toBe('20px');
    expect(marginTop.textContent).toBe('20');
    const paddingTop = mount.querySelector('[data-rl-band="padding-top"]') as HTMLElement;
    expect(paddingTop.style.top).toBe('102px'); // border box 100 + border 2
    expect(paddingTop.style.height).toBe('10px');
    vi.restoreAllMocks();
  });
});
