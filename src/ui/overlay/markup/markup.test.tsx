/**
 * MarkupRoot interactions: toggle → panel, pen/arrow drawing in document space, stroke
 * select + delete, undo/redo, Esc cascade (cancel draft → clear region → close), the host
 * marker arbitration, region selection + cancel, and suppression while the overlay owns the
 * pointer.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HostContext } from '../context';
import { MarkupRoot } from './MarkupRoot';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setScroll(x: number, y: number) {
  Object.defineProperty(window, 'scrollX', { value: x, configurable: true });
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
}
function setViewport(w: number, h: number) {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });
}

let host: HTMLDivElement;
let mount: HTMLDivElement;
let root: Root;
let onArm: () => void;

function mountMarkup(props: Partial<Parameters<typeof MarkupRoot>[0]> = {}) {
  mount = document.createElement('div');
  host.appendChild(mount);
  root = createRoot(mount);
  onArm = vi.fn<() => void>();
  act(() => {
    root.render(
      <HostContext.Provider value={host}>
        <MarkupRoot host={host} pageKey="localhost:3000/a" suppressed={false} onArmTool={onArm} pillCorner="br" {...props} />
      </HostContext.Provider>,
    );
  });
}

const toggle = () => mount.querySelector<HTMLElement>('[data-rl-markup-toggle]');
const panel = () => mount.querySelector<HTMLElement>('[data-rl-markup-panel]');
const strokes = () => [...mount.querySelectorAll<SVGPathElement>('[data-rl-markup-stroke]')];
const button = (label: string) =>
  [...mount.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label || b.title === label || b.textContent?.includes(label))!;
const clickBtn = (label: string) =>
  act(() => {
    button(label).dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
  });
const win = (type: string, x = 0, y = 0, init: MouseEventInit = {}) =>
  act(() => {
    window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, ...init }));
  });
const key = (k: string, init: KeyboardEventInit = {}) =>
  act(() => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...init }));
  });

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
});

describe('toggle & panel', () => {
  it('opens the panel from the small toggle and marks the host', () => {
    mountMarkup();
    expect(toggle()).toBeTruthy();
    expect(panel()).toBeNull();
    expect(host.hasAttribute('data-rl-markup-active')).toBe(false);
    act(() => toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    expect(panel()).toBeTruthy();
    expect(host.hasAttribute('data-rl-markup-active')).toBe(true);
    expect(onArm).toHaveBeenCalled();
  });

  it('Esc closes the panel and drops the marker; strokes stay passively visible', () => {
    mountMarkup();
    act(() => toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    win('pointerdown', 100, 100);
    win('pointermove', 150, 120);
    win('pointerup', 150, 120);
    expect(strokes()).toHaveLength(1);
    key('Escape');
    expect(panel()).toBeNull();
    expect(host.hasAttribute('data-rl-markup-active')).toBe(false);
    expect(strokes()).toHaveLength(1); // passive markup persists
  });
});

describe('drawing', () => {
  it('records a pen stroke in document coordinates (scroll-correct)', () => {
    setScroll(0, 500);
    mountMarkup();
    act(() => toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    win('pointerdown', 100, 100);
    win('pointermove', 130, 100);
    win('pointermove', 160, 100);
    win('pointerup', 160, 100);
    expect(strokes()).toHaveLength(1);
    const d = strokes()[0]!.getAttribute('d')!;
    expect(d).toContain('M100 600'); // clientX=100, clientY+scrollY=600
    expect(d).toContain('160 600');
  });

  it('a click without dragging commits nothing', () => {
    mountMarkup();
    act(() => toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    win('pointerdown', 100, 100);
    win('pointerup', 100, 100);
    expect(strokes()).toHaveLength(0);
  });

  it('Esc cancels an in-progress stroke', () => {
    mountMarkup();
    act(() => toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    win('pointerdown', 100, 100);
    win('pointermove', 150, 150);
    expect(mount.querySelector('[data-rl-markup-draft]')).toBeTruthy();
    key('Escape');
    win('pointerup', 150, 150);
    expect(strokes()).toHaveLength(0);
    expect(panel()).toBeTruthy(); // Esc cancelled the draft, not the panel
  });

  it('arrow tool commits start→end with a head', () => {
    mountMarkup();
    act(() => toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    clickBtn('Arrow — drag to draw');
    win('pointerdown', 100, 100);
    win('pointermove', 200, 100);
    win('pointerup', 200, 100);
    expect(strokes()).toHaveLength(1);
    const d = strokes()[0]!.getAttribute('d')!;
    expect(d.match(/M/g)?.length).toBe(2); // shaft + chevron head
  });

  it('a too-short arrow is discarded', () => {
    mountMarkup();
    act(() => toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    clickBtn('Arrow — drag to draw');
    win('pointerdown', 100, 100);
    win('pointermove', 103, 101);
    win('pointerup', 103, 101);
    expect(strokes()).toHaveLength(0);
  });
});

describe('undo / select / delete / clear', () => {
  const draw = () => {
    win('pointerdown', 100, 100);
    win('pointermove', 160, 100);
    win('pointerup', 160, 100);
  };

  it('⌘Z undoes, ⇧⌘Z redoes', () => {
    mountMarkup();
    act(() => toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    draw();
    expect(strokes()).toHaveLength(1);
    key('z', { metaKey: true });
    expect(strokes()).toHaveLength(0);
    key('Z', { metaKey: true, shiftKey: true });
    expect(strokes()).toHaveLength(1);
  });

  it('select tool picks the topmost stroke; Delete removes it', () => {
    mountMarkup();
    act(() => toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    draw();
    clickBtn('Select a markup stroke');
    win('pointerdown', 130, 102); // on the stroke (width 4 + slack)
    win('pointerup', 130, 102);
    expect(mount.querySelector('[data-rl-markup-selected]')).toBeTruthy();
    key('Delete');
    expect(strokes()).toHaveLength(0);
  });

  it('clicking empty space deselects', () => {
    mountMarkup();
    act(() => toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    draw();
    clickBtn('Select a markup stroke');
    win('pointerdown', 130, 102);
    win('pointerup', 130, 102);
    expect(mount.querySelector('[data-rl-markup-selected]')).toBeTruthy();
    win('pointerdown', 600, 600);
    win('pointerup', 600, 600);
    expect(mount.querySelector('[data-rl-markup-selected]')).toBeNull();
  });

  it('clear removes all strokes (undoable)', () => {
    mountMarkup();
    act(() => toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    draw();
    win('pointerdown', 300, 300);
    win('pointermove', 360, 300);
    win('pointerup', 360, 300);
    expect(strokes()).toHaveLength(2);
    clickBtn('Clear all markup');
    expect(strokes()).toHaveLength(0);
    key('z', { metaKey: true });
    expect(strokes()).toHaveLength(2);
  });
});

describe('region capture', () => {
  const dragRegion = () => {
    win('pointerdown', 200, 150);
    win('pointermove', 500, 350);
    win('pointerup', 500, 350);
  };

  it('drag shows live dims, release confirms a region with an action card', () => {
    mountMarkup();
    act(() => toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    clickBtn('Region shot — drag a box, download PNG');
    win('pointerdown', 200, 150);
    win('pointermove', 500, 350);
    expect(mount.querySelector('[data-rl-region-drag]')!.textContent).toContain('300×200');
    win('pointerup', 500, 350);
    expect(mount.querySelector('[data-rl-region]')).toBeTruthy();
    const card = mount.querySelector('[data-rl-region-card]')!;
    expect(card.textContent).toContain('300×200');
    expect(card.querySelector('[data-rl-region-download]')).toBeTruthy();
  });

  it('a tiny drag does not confirm a region', () => {
    mountMarkup();
    act(() => toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    clickBtn('Region shot — drag a box, download PNG');
    win('pointerdown', 200, 150);
    win('pointermove', 204, 152);
    win('pointerup', 204, 152);
    expect(mount.querySelector('[data-rl-region]')).toBeNull();
  });

  it('Esc clears a pending region before closing the panel', () => {
    mountMarkup();
    act(() => toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    clickBtn('Region shot — drag a box, download PNG');
    dragRegion();
    expect(mount.querySelector('[data-rl-region]')).toBeTruthy();
    key('Escape');
    expect(mount.querySelector('[data-rl-region]')).toBeNull();
    expect(panel()).toBeTruthy();
    key('Escape');
    expect(panel()).toBeNull();
  });

  it('the region follows content in document space across scroll', async () => {
    mountMarkup();
    act(() => toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    clickBtn('Region shot — drag a box, download PNG');
    dragRegion();
    const before = mount.querySelector<HTMLElement>('[data-rl-region]')!.style.top;
    setScroll(0, 120);
    await act(async () => {
      window.dispatchEvent(new Event('scroll'));
      await new Promise((r) => setTimeout(r, 40)); // rAF-throttled viewport tick
    });
    const after = mount.querySelector<HTMLElement>('[data-rl-region]')!.style.top;
    expect(Number.parseFloat(after)).toBeCloseTo(Number.parseFloat(before) - 120);
  });
});

describe('suppression', () => {
  it('drops keyboard ownership when an enabled tool becomes suppressed', () => {
    mountMarkup();
    act(() => toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    win('pointerdown', 100, 100);
    win('pointermove', 160, 100);
    win('pointerup', 160, 100);
    expect(strokes()).toHaveLength(1);
    act(() => root.render(<HostContext.Provider value={host}><MarkupRoot host={host} pageKey="localhost:3000/a" suppressed={true} onArmTool={onArm} pillCorner="br" /></HostContext.Provider>));
    expect(host.hasAttribute('data-rl-markup-active')).toBe(false);
    key('z', { metaKey: true });
    expect(strokes()).toHaveLength(1);
  });
  it('adds no listeners while suppressed — page input stays with the page', () => {
    mountMarkup({ suppressed: true });
    act(() => toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
    expect(panel()).toBeTruthy();
    win('pointerdown', 100, 100);
    win('pointermove', 160, 100);
    win('pointerup', 160, 100);
    expect(strokes()).toHaveLength(0); // drawing was suppressed, nothing swallowed
    expect(panel()!.textContent).toContain('finish the current mode');
  });
});
