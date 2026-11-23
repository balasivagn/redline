/**
 * New inspector parity features: color format cycling (alpha kept, raw fallback),
 * on-demand stylesheet scans (tokens + matched rules), per-declaration copy,
 * JSON export, and flex/grid gap-band facts.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InspectCard } from './InspectCard';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../../../core/capture', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../core/capture')>()),
  detectFramework: () => Promise.resolve(undefined),
}));

// Sibling-owned layout packer — stubbed so these tests don't depend on provider wiring.
vi.mock('../layout/OverlayLayout', () => ({
  useOverlayPanel: () => ({ ref: { current: null }, style: { position: 'fixed' as const, bottom: '16px', right: '16px' } }),
}));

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
  display: 'block',
  'font-family': '"Syne", Inter, sans-serif',
  'font-size': '36px',
  'font-weight': '600',
  'font-style': 'normal',
  'line-height': '45px',
  'letter-spacing': 'normal',
  color: 'rgb(10, 20, 30)',
  'background-color': 'rgba(10, 20, 30, 0.5)',
  'border-radius': '12px',
  'border-width': '2px',
  'border-style': 'solid',
  'border-color': 'rgb(9, 9, 9)',
};

/** Computed-style mock: standard props everywhere + per-element custom props. */
function mockStyles(vars: Map<Element, Record<string, string>> = new Map(), extra: Record<string, string> = {}) {
  const props = { ...PROPS, ...extra };
  vi.spyOn(window, 'getComputedStyle').mockImplementation(
    (node: Element) =>
      ({
        ...BOX,
        getPropertyValue: (p: string) => (p.startsWith('--') ? (vars.get(node)?.[p] ?? '') : (props[p] ?? '')),
      }) as unknown as CSSStyleDeclaration,
  );
}

function setBox(el: Element, x: number, y: number, width: number, height: number) {
  (el as HTMLElement).getBoundingClientRect = () =>
    ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON() {} }) as DOMRect;
}

function addStyle(css: string) {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
}

let mount: HTMLDivElement;
let root: Root;
let el: HTMLElement;
const writeText = vi.fn((_text: string) => Promise.resolve());

function renderCard(tick = 0) {
  mount = document.createElement('div');
  document.body.appendChild(mount);
  root = createRoot(mount);
  act(() => {
    root.render(<InspectCard el={el} tick={tick} onPinInspect={() => {}} onCancel={() => {}} />);
  });
}

async function clickButton(label: string | RegExp) {
  const btn = [...mount.querySelectorAll('button')].find((b) => {
    const text = `${b.textContent ?? ''} ${b.getAttribute('aria-label') ?? ''}`;
    return typeof label === 'string' ? text.includes(label) : label.test(text);
  })!;
  expect(btn, `button ${label}`).toBeTruthy();
  await act(async () => {
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
    await Promise.resolve();
  });
}

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '<div id="card-a">Hello</div>';
  el = document.getElementById('card-a')!;
  setBox(el, 40, 40, 200, 100);
  Object.defineProperty(window, 'innerWidth', { value: 1200, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  mockStyles();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  writeText.mockClear();
});

afterEach(() => {
  act(() => root?.unmount());
  mount.remove();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('color format cycling', () => {
  it('cycles rgb → hex → hsl and back, keeping alpha', async () => {
    renderCard();
    // initial format is rgb — the bg swatch carries alpha 0.5
    expect(mount.textContent).toContain('rgba(10, 20, 30, 0.5)');
    await clickButton(/bg color format rgb/);
    expect(mount.textContent).toContain('#0a141e80'); // alpha as hex
    await clickButton(/bg color format hex/);
    expect(mount.textContent).toMatch(/hsla\(210, [\d.]+%, [\d.]+%, 0\.5\)/);
    await clickButton(/bg color format hsl/);
    expect(mount.textContent).toContain('rgba(10, 20, 30, 0.5)');
  });

  it('copies the currently shown color value', async () => {
    renderCard();
    await clickButton('Copy fg color');
    expect(writeText).toHaveBeenCalledWith('rgb(10, 20, 30)');
    await clickButton(/fg color format rgb/); // → hex
    await clickButton('Copy fg color');
    expect(writeText).toHaveBeenLastCalledWith('#0a141e');
  });

  it('keeps the raw value when the computed color is unconvertible', async () => {
    mockStyles(new Map(), { color: 'oklch(0.7 0.1 250)' });
    renderCard();
    await clickButton(/fg color format rgb/);
    expect(mount.textContent).toContain('oklch(0.7 0.1 250)');
  });
});

describe('on-demand stylesheet sections', () => {
  it('does not scan until a section is opened', () => {
    addStyle(':root { --brand: #123; }');
    renderCard();
    expect(mount.textContent).not.toContain('--brand');
    expect(mount.textContent).toContain('CSS variables');
    expect(mount.textContent).toContain('Matched rules');
  });

  it('tokens section lists authored, resolved, scope and applied status', async () => {
    addStyle(':root { --brand: #123; } .card { --brand: #456; padding: 1px 2px; }');
    el.className = 'card';
    mockStyles(new Map([[el, { '--brand': '#456' }]]));
    renderCard();
    await clickButton('CSS variables');
    expect(mount.textContent).toContain('--brand');
    expect(mount.textContent).toContain('#456'); // resolved
    expect(mount.textContent).toContain('.card: #456'); // applied scope + authored
    expect(mount.textContent).toContain(':root: #123'); // overridden decl still disclosed
  });

  it('matched rules section shows readable declarations that copy individually', async () => {
    addStyle('.card { padding: 1px 2px; color: rgb(1, 2, 3); }');
    el.className = 'card';
    renderCard();
    await clickButton('Matched rules');
    expect(mount.textContent).toContain('.card');
    // CSSOM enumerates the shorthand as longhands — the per-side values stay intact.
    expect(mount.textContent).toContain('padding-top: 1px;');
    expect(mount.textContent).toContain('padding-right: 2px;');
    await clickButton('padding-top: 1px;');
    expect(writeText).toHaveBeenCalledWith('padding-top: 1px;');
  });

  it('discloses cross-origin stylesheets that refuse access', async () => {
    const hostile = {
      disabled: false,
      href: 'https://cdn.example.com/lib.css',
      get cssRules(): CSSRuleList {
        throw new DOMException('Denied', 'SecurityError');
      },
    } as unknown as CSSStyleSheet;
    const fakeList = Object.assign([hostile], { item: (i: number) => [hostile][i] }) as unknown as StyleSheetList;
    Object.defineProperty(document, 'styleSheets', { configurable: true, value: fakeList });
    try {
      renderCard();
      await clickButton('Matched rules');
      expect(mount.textContent).toContain("1 cross-origin stylesheet couldn't be read");
    } finally {
      // Delete the own-property override — assigning back would freeze a stale list.
      delete (document as unknown as { styleSheets?: StyleSheetList }).styleSheets;
    }
  });
});

describe('Copy JSON export', () => {
  it('exports a redline/inspect/v1 document with vars, rules and access disclosure', async () => {
    addStyle('.card { --brand: #456; }');
    el.className = 'card';
    mockStyles(new Map([[el, { '--brand': '#456' }]]));
    renderCard();
    await clickButton('Copy JSON');
    const doc = JSON.parse(writeText.mock.calls[0]![0] as string);
    expect(doc.schema).toBe('redline/inspect/v1');
    expect(doc.element.selector).toBe('#card-a');
    expect(doc.computed.color).toBe('rgb(10, 20, 30)');
    expect(doc.box.padding.top).toBe(10);
    expect(doc.variables[0].name).toBe('--brand');
    expect(doc.variables[0].declarations[0].status).toBe('candidate');
    expect(doc.rules[0].selector).toBe('.card');
    expect(doc.stylesheetAccess.inaccessibleSheets).toBe(0);
    expect(mount.querySelector('[role="status"]')?.textContent).toBe('Inspection JSON copied to clipboard');
  });
});

describe('flex/grid spacing facts', () => {
  it('shows the layout line and draws measured gap bands for flex children', () => {
    document.body.innerHTML = '<div id="card-a"><i id="c1"></i><i id="c2"></i></div>';
    el = document.getElementById('card-a')!;
    setBox(el, 40, 40, 200, 100);
    setBox(document.getElementById('c1')!, 40, 40, 40, 20);
    setBox(document.getElementById('c2')!, 96, 40, 40, 20);
    mockStyles(new Map(), { display: 'flex', 'flex-direction': 'row', 'row-gap': 'normal', 'column-gap': '16px' });
    renderCard();
    expect(mount.textContent).toContain('layout flex row · gap normal/16px · 2 children');
    expect(mount.querySelectorAll('[data-rl-gap-band]')).toHaveLength(1);
  });
});
