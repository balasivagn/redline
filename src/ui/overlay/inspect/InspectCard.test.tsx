/**
 * InspectCard: docked-corner rendering, collapse/expand a11y, truthful computed values,
 * copy controls (clipboard + polite announcement) and framework source context.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameworkInfo } from '../../../core/schema';
import { InspectCard } from './InspectCard';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const detectFrameworkMock = vi.fn<(el: Element) => Promise<FrameworkInfo | undefined>>(() => Promise.resolve(undefined));
vi.mock('../../../core/capture', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../core/capture')>()),
  detectFramework: (el: Element) => detectFrameworkMock(el),
}));

// The card registers with the sibling-owned layout packer; the mock returns a fixed
// bottom-right style so these tests assert OUR contract (id/corner/size + style passthrough).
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

const PROPS: Record<string, string> = {
  display: 'flex',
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

function setBox(el: Element, x: number, y: number, width: number, height: number) {
  (el as HTMLElement).getBoundingClientRect = () =>
    ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON() {} }) as DOMRect;
}

function setViewport(w: number, h: number) {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });
}

let mount: HTMLDivElement;
let root: Root;
let el: HTMLElement;

function card(): HTMLElement {
  return mount.querySelector('[role="region"]') as HTMLElement;
}

function renderCard(tick = 0) {
  mount = document.createElement('div');
  document.body.appendChild(mount);
  root = createRoot(mount);
  act(() => {
    root.render(<InspectCard el={el} tick={tick} onPinInspect={onPin} onCancel={onCancel} />);
  });
}

const onPin = vi.fn();
const onCancel = vi.fn();
const writeText = vi.fn((_text: string) => Promise.resolve());

async function clickButton(label: string | RegExp) {
  const btn = [...mount.querySelectorAll('button')].find((b) => {
    const text = `${b.textContent ?? ''} ${b.getAttribute('aria-label') ?? ''}`;
    return typeof label === 'string' ? text.includes(label) : label.test(text);
  })!;
  await act(async () => {
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
    await Promise.resolve();
  });
}

beforeEach(() => {
  document.body.innerHTML = '<div id="card-a">Hello</div>';
  el = document.getElementById('card-a')!;
  setBox(el, 40, 40, 200, 100); // top-left quadrant → card docks bottom-right
  setViewport(1200, 800);
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({
    ...BOX,
    getPropertyValue: (p: string) => PROPS[p] ?? '',
  } as unknown as CSSStyleDeclaration);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  onPin.mockClear();
  onCancel.mockClear();
  writeText.mockClear();
  detectFrameworkMock.mockClear();
  panelSpy.mockClear();
});

afterEach(() => {
  act(() => root?.unmount());
  mount.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('docked layout', () => {
  it('registers with the layout packer at the corner opposite the element and applies its style', () => {
    renderCard();
    expect(panelSpy).toHaveBeenCalledWith({ id: 'inspector', corner: 'br', width: 320, maxHeight: 560 });
    const c = card();
    expect(c.style.position).toBe('fixed');
    expect(c.style.bottom).toBe('16px');
    expect(c.style.right).toBe('16px');
    expect(c.style.top).toBe('');
    expect(c.style.left).toBe('');
    expect(mount.textContent).toContain('A: div#card-a');
    expect(mount.textContent).toContain('200×100');
  });

  it('top-right is never the dock corner (reserved for guides controls)', () => {
    setBox(el, 40, 600, 200, 100); // bottom-left → opposite would be 'tr'
    renderCard();
    const opts = panelSpy.mock.calls.at(-1)?.[0] as { corner: string };
    expect(opts.corner).not.toBe('tr');
    expect(opts.corner === 'br' || opts.corner === 'tl').toBe(true);
  });
});

describe('content', () => {
  it('shows typography, swatches, radius and box-model values from computed styles', () => {
    renderCard();
    expect(mount.textContent).toContain('Syne 36/45 · 600');
    expect(mount.textContent).toContain('rgb(1, 2, 3)'); // fg
    expect(mount.textContent).toContain('rgb(255, 255, 255)'); // bg
    expect(mount.textContent).toContain('12px'); // radius
    expect(mount.textContent).toContain('176×76'); // content size
    expect(mount.textContent).toContain('10/10/10/10'); // padding
    expect(mount.textContent).toContain('20/20/20/20'); // margin
  });

  it('collapses to a chip and re-expands (aria-expanded)', () => {
    renderCard();
    const toggle = mount.querySelector('button[aria-expanded]')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    act(() => toggle.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(mount.textContent).not.toContain('Syne 36/45');
    expect(mount.textContent).toContain('A: div#card-a'); // chip still identifies the pick
    act(() => toggle.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(mount.textContent).toContain('Syne 36/45 · 600');
  });

  it('renders framework source context once the async probe resolves', async () => {
    detectFrameworkMock.mockResolvedValue({ name: 'react', component: 'PricingCard', usedAt: { file: 'src/Pricing.tsx', line: 42 } });
    renderCard();
    await act(async () => {
      await Promise.resolve();
    });
    expect(mount.textContent).toContain('<PricingCard>');
    expect(mount.textContent).toContain('src/Pricing.tsx:42');
  });

  it('shows nothing framework-related while the probe is silent', () => {
    renderCard();
    expect(mount.textContent).not.toContain('<');
  });
});

describe('actions', () => {
  it('Copy selector writes the unique selector and announces politely', async () => {
    renderCard();
    await clickButton('Copy selector');
    expect(writeText).toHaveBeenCalledWith('#card-a');
    expect(mount.querySelector('[role="status"]')?.textContent).toBe('Selector copied to clipboard');
  });

  it('Copy CSS writes a selector rule with computed declarations', async () => {
    renderCard();
    await clickButton('Copy CSS');
    const css = writeText.mock.calls[0]![0] as string;
    expect(css).toContain('#card-a {');
    expect(css).toContain('font-size: 36px;');
    expect(css).toContain('border-radius: 12px;');
    expect(mount.querySelector('[role="status"]')?.textContent).toBe('Computed CSS copied to clipboard');
  });

  it('announces a failure instead of throwing when the clipboard is unavailable', async () => {
    writeText.mockRejectedValueOnce(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    renderCard();
    await clickButton('Copy CSS');
    expect(mount.querySelector('[role="status"]')?.textContent).toBe('Copy failed — clipboard unavailable');
  });

  it('Pin inspect and release call through', async () => {
    renderCard();
    await clickButton('Pin inspect');
    expect(onPin).toHaveBeenCalledTimes(1);
    await clickButton('Release element A');
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
