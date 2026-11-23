/**
 * Inspector integration in MeasureLayer: Enter picks the highlighted element (A, then B, or
 * pins the inspect on A), submode chips expose aria-pressed, picks/pins announce politely,
 * the A inspector docks at a viewport corner (never over a would-be B, never top-right where
 * the guides controls live), and real layout shifts (MO/RO, host-excluded) refresh the
 * preview — no layout polling.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Measurement } from '../../../core/measure/schema';
import { DEFAULT_SETTINGS } from '../../../core/settings';
import { HostContext } from '../context';
import { MeasureLayer } from './MeasureLayer';
import { Overlay } from '../Overlay';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rpcMock = vi.fn<(...args: unknown[]) => Promise<unknown>>(() => Promise.resolve(null));
vi.mock('../../../core/rpc', () => ({ rpc: (...args: unknown[]) => rpcMock(...args), onRedlineEvent: vi.fn(() => () => {}) }));

function setBox(el: Element, x: number, y: number, width: number, height: number) {
  (el as HTMLElement).getBoundingClientRect = () =>
    ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON() {} }) as DOMRect;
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

function mountLayer(onPin: (m: Measurement) => void = () => {}) {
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
const keydown = (key: string) =>
  act(() => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
const clickUi = (label: string | RegExp) =>
  act(() => {
    const btn = [...mount.querySelectorAll('button')].find((b) => {
      const text = `${b.textContent ?? ''} ${b.getAttribute('aria-label') ?? ''}`;
      return typeof label === 'string' ? text.includes(label) : label.test(text);
    })!;
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
  });
const liveText = () => mount.querySelector('[data-rl-live]')?.textContent ?? null;
const inspector = () => mount.querySelector('[role="region"]') as HTMLElement | null;
/** Flush MutationObserver delivery + the rAF the layout tick schedules behind it. */
const flushLayoutTick = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 60));
  });

beforeEach(() => {
  document.body.innerHTML = '';
  host = document.createElement('div');
  document.body.appendChild(host);
  Object.defineProperty(window, 'scrollX', { value: 0, configurable: true });
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
  setViewport(1200, 800);
});

afterEach(() => {
  act(() => root?.unmount());
  host.remove();
  document.body.innerHTML = '';
  (document as { elementsFromPoint?: unknown }).elementsFromPoint = undefined;
});

describe('submode toggles are accessible', () => {
  it('exposes aria-pressed on each chip and flips it on switch', () => {
    mountLayer();
    const chip = (label: string) => [...mount.querySelectorAll('button[aria-pressed]')].find((b) => b.textContent === label)!;
    expect(chip('Elements').getAttribute('aria-pressed')).toBe('true');
    expect(chip('Rect').getAttribute('aria-pressed')).toBe('false');
    clickUi('Rect');
    expect(chip('Rect').getAttribute('aria-pressed')).toBe('true');
    expect(chip('Elements').getAttribute('aria-pressed')).toBe('false');
    expect(liveText()).toBe('Rect mode');
  });
});

describe('Enter picks the highlighted element', () => {
  it('Enter picks A and announces it; Enter again on the same element pins the inspect', () => {
    document.body.innerHTML = '<div id="a"></div>';
    setBox(byId('a'), 100, 100, 50, 30);
    mockPick(() => [byId('a')]);
    const pins: Measurement[] = [];
    mountLayer((m) => pins.push(m));
    pageEvent('pointermove', 110, 110); // hover a
    keydown('Enter');
    expect(liveText()).toBe('A picked: div#a');
    expect(inspector()).toBeTruthy();
    keydown('Enter'); // Enter on A = the card's primary action
    expect(pins).toHaveLength(1);
    expect(pins[0]!.kind).toBe('inspect');
    expect(liveText()).toBe('Pinned inspect: div#a');
  });

  it('Enter on a second element opens the chooser; Enter a third time pins', () => {
    document.body.innerHTML = '<div id="a"></div><div id="b"></div>';
    setBox(byId('a'), 100, 10, 100, 20);
    setBox(byId('b'), 300, 10, 50, 20);
    mockPick((x) => (x < 250 ? [byId('a')] : [byId('b')]));
    const pins: Measurement[] = [];
    mountLayer((m) => pins.push(m));
    pageEvent('pointermove', 150, 15);
    keydown('Enter'); // pick A
    pageEvent('pointermove', 320, 15); // hover b
    keydown('Enter'); // pick B → chooser
    expect(liveText()).toBe('B picked: div#b');
    expect(mount.textContent).toContain('B: div#b');
    keydown('Enter'); // pin the suggested relation
    expect(pins).toHaveLength(1);
    if (pins[0]!.kind !== 'gap') throw new Error(`expected gap, got ${pins[0]!.kind}`);
    expect(liveText()).toBe('Pinned 1 measurement');
  });

  it('Enter does nothing when nothing is highlighted', () => {
    const pins: Measurement[] = [];
    mountLayer((m) => pins.push(m));
    keydown('Enter');
    expect(pins).toHaveLength(0);
    expect(inspector()).toBeNull();
  });
});

describe('docked A inspector', () => {
  it('docks at a viewport corner instead of floating over the pick — B stays clickable', () => {
    document.body.innerHTML = '<div id="a"></div>';
    setBox(byId('a'), 100, 100, 50, 30); // top-left quadrant → card docks bottom-right
    mockPick(() => [byId('a')]);
    mountLayer();
    pageEvent('pointermove', 110, 110);
    keydown('Enter');
    const c = inspector()!;
    expect(c.style.bottom).toBe('16px'); // layout contract inset (was 12 before the design pass)
    expect(c.style.right).toBe('16px');
    // Inspector content: typography line + box-model summary + copy/pin controls.
    expect(mount.textContent).toContain('content');
    expect(mount.textContent).toContain('Copy CSS');
    expect(mount.textContent).toContain('Pin inspect');
  });

  it('collapses to a chip via the aria-expanded toggle', () => {
    document.body.innerHTML = '<div id="a"></div>';
    setBox(byId('a'), 100, 100, 50, 30);
    mockPick(() => [byId('a')]);
    mountLayer();
    pageEvent('pointermove', 110, 110);
    keydown('Enter');
    clickUi('Collapse inspector');
    expect(mount.textContent).not.toContain('Copy CSS');
    expect(inspector()).toBeTruthy(); // still docked, still identifies A
  });

  it('Esc / release clears the pick and announces it', () => {
    document.body.innerHTML = '<div id="a"></div>';
    setBox(byId('a'), 100, 100, 50, 30);
    mockPick(() => [byId('a')]);
    mountLayer();
    pageEvent('pointermove', 110, 110);
    keydown('Enter');
    clickUi('Release element A');
    expect(inspector()).toBeNull();
    expect(liveText()).toBe('Selection cleared');
  });
});

describe('layout-shift refresh (bounded observers, no polling)', () => {
  it('re-captures the inspector when the page DOM shifts outside our host', async () => {
    document.body.innerHTML = '<div id="a"></div>';
    const a = byId('a');
    setBox(a, 100, 100, 50, 30);
    mockPick(() => [a]);
    mountLayer();
    pageEvent('pointermove', 110, 110);
    keydown('Enter');
    expect(mount.textContent).toContain('50×30');
    setBox(a, 100, 100, 80, 30); // the element resizes
    act(() => {
      document.body.appendChild(document.createElement('main')); // mutation outside the host
    });
    await flushLayoutTick();
    expect(mount.textContent).toContain('80×30');
  });

  it('ignores mutations inside our own shadow host — no self-triggered loop', async () => {
    document.body.innerHTML = '<div id="a"></div>';
    const a = byId('a');
    setBox(a, 100, 100, 50, 30);
    mockPick(() => [a]);
    mountLayer();
    pageEvent('pointermove', 110, 110);
    keydown('Enter');
    expect(mount.textContent).toContain('50×30');
    setBox(a, 100, 100, 80, 30); // size changes but nothing outside the host mutates
    act(() => {
      host.appendChild(document.createElement('div')); // our own chrome — excluded
    });
    await flushLayoutTick();
    expect(mount.textContent).not.toContain('80×30');
  });
});

describe('alignment guides mount', () => {
  it('exposes the guides toggle at the overlay level — passive guides survive mode switches', async () => {
    // AlignmentGuides lives on the Overlay now (not inside MeasureLayer), so guides stay
    // mounted across pin/area/measure mode switches.
    rpcMock.mockImplementation((method: unknown) =>
      method === 'settings/get' ? Promise.resolve(DEFAULT_SETTINGS) : method === 'ann/list' ? Promise.resolve([]) : Promise.resolve(null),
    );
    mount = document.createElement('div');
    host.appendChild(mount);
    root = createRoot(mount);
    await act(async () => {
      root.render(<Overlay host={host} onClose={() => {}} />);
    });
    const toggle = mount.querySelector('[data-rl-guides-toggle]');
    expect(toggle).toBeTruthy();
    expect(toggle?.textContent).toContain('Guides');
  });
});
