/**
 * Inspector panel chrome (design-pass): bounded flex panel with a persistent header,
 * an independently scrolling detail body and a persistent action footer; long technical
 * values wrap instead of truncating; every capture/copy action survives the restructure.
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

// Sibling-owned layout packer — capture the registration contract, return fixed style.
const panelSpy = vi.hoisted(() =>
  vi.fn((_opts: { id: string; corner: string; width: number; maxHeight?: number }) => ({
    ref: { current: null },
    style: { position: 'fixed' as const, bottom: '16px', right: '16px' },
  })),
);
vi.mock('../layout/OverlayLayout', () => ({ useOverlayPanel: panelSpy }));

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

const LONG_FONT = '"A Very Long Foundry Sans Extended", "Another Extremely Long Fallback Stack Name", ui-sans-serif, system-ui, sans-serif';

const PROPS: Record<string, string> = {
  display: 'flex',
  'font-family': LONG_FONT,
  'font-size': '36px',
  'font-weight': '600',
  'font-style': 'normal',
  'line-height': '45px',
  'letter-spacing': 'normal',
  color: 'rgb(10, 20, 30)',
  'background-color': 'rgb(255, 255, 255)',
  'border-radius': '12px',
  'border-width': '2px',
  'border-style': 'solid',
  'border-color': 'rgb(9, 9, 9)',
};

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
const onPin = vi.fn();
const onCancel = vi.fn();

function renderCard(tick = 0) {
  mount = document.createElement('div');
  document.body.appendChild(mount);
  root = createRoot(mount);
  act(() => {
    root.render(<InspectCard el={el} tick={tick} onPinInspect={onPin} onCancel={onCancel} />);
  });
}

function card(): HTMLElement {
  return mount.querySelector('[data-rl-inspector]') as HTMLElement;
}

function region(name: 'header' | 'body' | 'actions'): HTMLElement {
  const node = card().querySelector(`[data-rl-inspector-${name}]`);
  expect(node, `data-rl-inspector-${name}`).toBeTruthy();
  return node as HTMLElement;
}

async function clickButton(label: string | RegExp, scope: ParentNode = mount) {
  const btn = [...scope.querySelectorAll('button')].find((b) => {
    const text = `${b.textContent ?? ''} ${b.getAttribute('aria-label') ?? ''}`;
    return typeof label === 'string' ? text.includes(label) : label.test(text);
  })!;
  expect(btn, `button ${label}`).toBeTruthy();
  await act(async () => {
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
    await Promise.resolve();
  });
  return btn;
}

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '<div id="card-a" class="feature-flags pricing-tier-enterprise--annual-plan">Hello</div>';
  el = document.getElementById('card-a')!;
  setBox(el, 40, 40, 200, 100);
  Object.defineProperty(window, 'innerWidth', { value: 1200, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  mockStyles();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  writeText.mockClear();
  onPin.mockClear();
  onCancel.mockClear();
  panelSpy.mockClear();
});

afterEach(() => {
  act(() => root?.unmount());
  mount.remove();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('panel structure', () => {
  it('is a bounded rl-panel registered with the layout packer as inspector/320/560', () => {
    renderCard();
    const c = card();
    expect(c.className).toContain('rl-panel');
    expect(c.className).toContain('flex-col');
    expect(c.className).toContain('max-h-[560px]');
    expect(panelSpy).toHaveBeenCalledWith({ id: 'inspector', corner: 'br', width: 320, maxHeight: 560 });
    // The packer-returned style lands on the fixed root.
    expect(c.style.position).toBe('fixed');
    expect(c.style.bottom).toBe('16px');
    expect(c.style.right).toBe('16px');
  });

  it('has persistent header, independently scrolling body and persistent action footer', () => {
    renderCard();
    const c = card();
    const header = region('header');
    const body = region('body');
    const actions = region('actions');
    // Header and footer are direct siblings of the scroll region, never inside it.
    expect(header.parentElement).toBe(c);
    expect(body.parentElement).toBe(c);
    expect(actions.parentElement).toBe(c);
    expect(body.className).toContain('overflow-y-auto');
    expect(body.className).toContain('min-h-0');
    expect(actions.className).not.toContain('overflow-y-auto');
    expect(header.contains(body)).toBe(false);
    expect(actions.contains(body)).toBe(false);
  });

  it('keeps every action in the footer, outside the scroll region, as real buttons', async () => {
    renderCard();
    const body = region('body');
    const actions = region('actions');
    for (const label of ['Pin inspect', 'Copy CSS', 'Copy selector', 'Copy JSON']) {
      const btn = await clickButton(label, actions);
      expect(btn.tagName).toBe('BUTTON');
      expect(body.contains(btn)).toBe(false);
    }
    expect(actions.textContent).toContain('click another element to measure A→B');
  });

  it('collapse hides body and footer but keeps the identifying header chip', async () => {
    renderCard();
    await clickButton(/Collapse inspector/);
    expect(region('header')).toBeTruthy();
    expect(card().querySelector('[data-rl-inspector-body]')).toBeNull();
    expect(card().querySelector('[data-rl-inspector-actions]')).toBeNull();
    expect(mount.textContent).toContain('A: div#card-a');
    await clickButton(/Expand inspector/);
    expect(region('body')).toBeTruthy();
    expect(region('actions')).toBeTruthy();
  });
});

describe('long values wrap instead of truncating', () => {
  it('header pick summary wraps (overflow-wrap) and keeps the full selector on title', () => {
    renderCard();
    const summary = region('header').querySelector('span[title]')!;
    expect(summary.getAttribute('title')).toContain('#card-a');
    expect(summary.className).not.toContain('truncate');
    expect(summary.className).toContain('overflow-wrap');
    expect(summary.textContent).toContain('200×100');
  });

  it('typography line shows the full font stack and wraps', () => {
    renderCard();
    const typo = [...region('body').querySelectorAll('div')].find((d) => d.getAttribute('title')?.startsWith('font-family:'))!;
    expect(typo.textContent).toContain('A Very Long Foundry Sans Extended');
    expect(typo.className).not.toContain('truncate');
    expect(typo.className).toContain('break-words');
  });

  it('custom-property rows wrap long resolved values and declaration rows never truncate', async () => {
    const LONG_VALUE = 'color-mix(in srgb, oklch(0.7 0.1 250 / 0.5) 40%, transparent) calc(100% - 2.5rem)';
    addStyle(`:root { --brand-long-token-name: ${LONG_VALUE}; }`);
    el.className = 'feature-flags';
    mockStyles(new Map([[el, { '--brand-long-token-name': LONG_VALUE }]]));
    renderCard();
    await clickButton('CSS variables');
    const resolved = [...region('body').querySelectorAll('span')].find((s) => s.textContent === LONG_VALUE)!;
    expect(resolved).toBeTruthy();
    expect(resolved.className).not.toContain('truncate');
    expect(resolved.className).toContain('overflow-wrap');
    // The var row button itself must not truncate either.
    const row = resolved.closest('button')!;
    expect(row.className).not.toContain('truncate');
    expect(row.className).toContain('flex-wrap');
  });

  it('matched-rule selector line and declaration rows wrap, never truncate', async () => {
    addStyle('.feature-flags { margin-inline: calc(100% - 2.5rem) padding-box border-box content-box; }');
    renderCard();
    await clickButton('Matched rules');
    const ruleHead = [...region('body').querySelectorAll('div')].find((d) => d.textContent?.includes('.feature-flags'))!;
    expect(ruleHead.className).not.toContain('truncate');
    const decl = [...region('body').querySelectorAll('button')].find((b) => b.textContent?.includes('margin-inline'))!;
    expect(decl.className).not.toContain('truncate');
    expect(decl.className).toContain('overflow-wrap');
    expect(decl.textContent).toContain('margin-inline');
  });
});

describe('preserved actions', () => {
  it('pin, release and all three copy actions still work from the footer', async () => {
    renderCard();
    const actions = region('actions');
    await clickButton('Pin inspect', actions);
    expect(onPin).toHaveBeenCalledTimes(1);
    await clickButton('Copy selector', actions);
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('#card-a'));
    await clickButton('Copy CSS', actions);
    expect(writeText.mock.calls.at(-1)?.[0]).toContain('font-size: 36px;');
    await clickButton('Copy JSON', actions);
    const doc = JSON.parse(writeText.mock.calls.at(-1)?.[0] as string);
    expect(doc.schema).toBe('redline/inspect/v1');
    expect(mount.querySelector('[role="status"]')?.textContent).toBe('Inspection JSON copied to clipboard');
    await clickButton('Release element A');
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('section disclosures and per-declaration copy still work inside the scroll body', async () => {
    addStyle('.feature-flags { padding-top: 3px; }');
    renderCard();
    await clickButton('Matched rules');
    await clickButton(/padding-top: 3px/);
    expect(writeText).toHaveBeenCalledWith('padding-top: 3px;');
    // Toggling closed removes the scanned rows but keeps the section label.
    await clickButton('Matched rules');
    expect(mount.textContent).not.toContain('padding-top: 3px;');
    expect(mount.textContent).toContain('Matched rules');
  });
});
