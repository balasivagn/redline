/**
 * AlignmentGuides interactions: collapsed → enabled toggle, click/ruler/numeric placement,
 * drag with pointer capture, selection + delete, undo/redo, show/hide zero-interference,
 * persistence adapter calls and per-page reload.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SerializedGuides } from '../../../core/guides';
import { HostContext } from '../context';
import { AlignmentGuides } from './AlignmentGuides';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

let host: HTMLDivElement;
let mount: HTMLDivElement;
let root: Root;

function mountGuides(props: Partial<Parameters<typeof AlignmentGuides>[0]> = {}) {
  mount = document.createElement('div');
  host.appendChild(mount);
  root = createRoot(mount);
  act(() => {
    root.render(
      <HostContext.Provider value={host}>
        <AlignmentGuides pageKey="localhost:3000/a" host={host} {...props} />
      </HostContext.Provider>,
    );
  });
}

const surface = () => mount.querySelector<HTMLElement>('[data-rl-guides-surface]');
const guideEls = () => [...mount.querySelectorAll<HTMLElement>('[data-rl-guide]')];
const guide = (i = 0) => guideEls()[i]!;
const guideLabel = (i = 0) => guide(i).textContent;
const button = (label: string) =>
  [...mount.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label || b.textContent?.includes(label))!;
const clickBtn = (label: string) => act(() => button(label).dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
const uiEvent = (el: Element, type: string, x = 0, y = 0, init: MouseEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, ...init }));
  });
const winEvent = (type: string, x = 0, y = 0, init: MouseEventInit = {}) =>
  act(() => {
    window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, ...init }));
  });
const keydown = (key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }));
  });
/** Hover helpers: pointerover synthesizes React's pointerEnter, pointermove drives tracking. */
const hoverSurface = (x: number, y: number) => {
  uiEvent(surface()!, 'pointerover', x, y);
  uiEvent(surface()!, 'pointermove', x, y);
};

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

describe('toggle & placement', () => {
  it('starts collapsed with no surface and expands into the panel', () => {
    mountGuides();
    expect(mount.querySelector('[data-rl-guides-toggle]')).toBeTruthy();
    expect(surface()).toBeNull();
    expect(mount.querySelector('[data-rl-guides-panel]')).toBeNull();
    clickBtn('Open guides');
    expect(mount.querySelector('[data-rl-guides-panel]')).toBeTruthy();
    expect(surface()).toBeTruthy();
    expect(mount.querySelector('[data-rl-ruler="top"]')).toBeTruthy();
    expect(mount.querySelector('[data-rl-ruler="left"]')).toBeTruthy();
  });

  it('click places both axes by default, honouring snap; placement mode limits the axis', () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="edge"></div>');
    setBox(document.getElementById('edge')!, 400, 300, 50, 50);
    mountGuides();
    clickBtn('Open guides');
    hoverSurface(402, 305);
    expect(mount.querySelectorAll('[data-rl-guide-preview]').length).toBe(2);
    uiEvent(surface()!, 'click', 402, 305);
    // snapped: 305 → 300 (top edge), 402 → 400 (left edge)
    expect(guideEls()).toHaveLength(2);
    expect(guideLabel(0)).toBe('300'); // h guide at doc y
    expect(guideLabel(1)).toBe('400'); // v guide at doc x

    clickBtn('Place horizontal guides');
    uiEvent(surface()!, 'click', 700, 500);
    expect(guideEls()).toHaveLength(3);
    expect(guideLabel(2)).toBe('500');
  });

  it('numeric input places a guide at an exact document position', () => {
    mountGuides();
    clickBtn('Open guides');
    const input = mount.querySelector<HTMLInputElement>('input[aria-label="Vertical guide position"]')!;
    // Bypass React's value tracker (prototype setter) so the 'input' event registers a change.
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      setValue.call(input, '432');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(guideEls()).toHaveLength(1);
    expect(guideLabel(0)).toBe('432');
    expect(input.value).toBe('');
  });
});

describe('drag, select, delete', () => {
  it('drag moves a guide and committing once; undo restores the start position', () => {
    mountGuides();
    clickBtn('Open guides');
    uiEvent(surface()!, 'click', 500, 200); // 'both' → h@200 + v@500
    clickBtn('Place horizontal guides');
    uiEvent(surface()!, 'click', 500, 400); // h@400
    expect(guideEls()).toHaveLength(3);

    const strip = guideEls().find((el) => el.textContent === '200')!;
    uiEvent(strip, 'pointerdown', 600, 200);
    winEvent('pointermove', 600, 240);
    winEvent('pointerup', 600, 240);
    expect(guideEls().some((el) => el.textContent === '240')).toBe(true);

    clickBtn('Undo');
    expect(guideEls().some((el) => el.textContent === '200')).toBe(true);
    clickBtn('Redo');
    expect(guideEls().some((el) => el.textContent === '240')).toBe(true);
  });

  it('click selects; Delete removes the selected guide', () => {
    mountGuides();
    clickBtn('Open guides');
    uiEvent(surface()!, 'click', 500, 300);
    const strip = guide(0);
    uiEvent(strip, 'pointerdown', 500, 300);
    winEvent('pointerup', 500, 300); // no move → click = select
    expect(mount.textContent).toContain('sel y 300');
    keydown('Delete');
    expect(guideEls()).toHaveLength(1); // only the v guide remains
  });

  it('right-click deletes a guide outright', () => {
    mountGuides();
    clickBtn('Open guides');
    uiEvent(surface()!, 'click', 500, 300);
    uiEvent(guide(0), 'contextmenu', 500, 300, { button: 2 });
    expect(guideEls()).toHaveLength(1);
  });

  it('Escape deselects without consuming the mode-level Esc when nothing is selected', () => {
    mountGuides();
    clickBtn('Open guides');
    uiEvent(surface()!, 'click', 500, 300);
    uiEvent(guide(0), 'pointerdown', 500, 300);
    winEvent('pointerup', 500, 300);
    const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => document.body.dispatchEvent(e));
    expect(e.defaultPrevented).toBe(true); // consumed while a selection existed
    expect(mount.textContent).not.toContain('sel ');
    const e2 = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => document.body.dispatchEvent(e2));
    expect(e2.defaultPrevented).toBe(true); // second Escape closes the guides panel
    expect(host.hasAttribute('data-rl-guides-active')).toBe(false);
  });
});

describe('parallel distances', () => {
  it('shows the gap between two parallel guides while the pointer is between them', () => {
    mountGuides();
    clickBtn('Open guides');
    clickBtn('Place vertical guides');
    uiEvent(surface()!, 'click', 200, 400);
    uiEvent(surface()!, 'click', 500, 400);
    hoverSurface(350, 400);
    const label = mount.querySelector('[data-rl-gap-label]');
    expect(label?.textContent).toBe('300');
  });
});

describe('show/hide', () => {
  it('hiding removes every listener surface: no strips, no surface, no rulers', () => {
    mountGuides();
    clickBtn('Open guides');
    uiEvent(surface()!, 'click', 500, 300);
    expect(guideEls()).toHaveLength(2);
    clickBtn('Hide guides');
    expect(guideEls()).toHaveLength(0);
    expect(surface()).toBeNull();
    expect(mount.querySelector('[data-rl-ruler="top"]')).toBeNull();
    // Page sees an unobstructed click — nothing intercepts while hidden.
    let pageClicks = 0;
    document.body.addEventListener('click', () => pageClicks++);
    uiEvent(document.body, 'click', 100, 100);
    expect(pageClicks).toBe(1);
    clickBtn('Show guides');
    expect(guideEls()).toHaveLength(2);
  });
});

describe('persistence adapter', () => {
  it('exposes the load state and applies stored guides when the window is clean', async () => {
    let resolve!: (value: SerializedGuides) => void;
    const load = new Promise<SerializedGuides>((done) => { resolve = done; });
    mountGuides({ persistence: { load: () => load, save: vi.fn() } });
    expect(mount.querySelector('[data-rl-guides-load]')!.getAttribute('data-rl-guides-load')).toBe('loading');
    await act(async () => {
      resolve({ schema: 'redline/guides/v1', guides: [{ id: 's1', axis: 'h', position: 222 }], visible: true });
      await load;
    });
    expect(mount.querySelector('[data-rl-guides-load]')!.getAttribute('data-rl-guides-load')).toBe('ready');
    expect(guideEls()).toHaveLength(1);
    expect(guide(0).style.top).toBe('222px');
  });

  it('merges edits made during a delayed load — stored guides are never lost', async () => {
    let resolve!: (value: SerializedGuides) => void;
    const load = new Promise<SerializedGuides>((done) => { resolve = done; });
    const save = vi.fn();
    mountGuides({ persistence: { load: () => load, save } });
    clickBtn('Open guides');
    uiEvent(surface()!, 'click', 500, 300); // 2 local guides while the load is in flight
    expect(save).not.toHaveBeenCalled(); // writes gated — a blind save would clobber s1
    await act(async () => {
      resolve({ schema: 'redline/guides/v1', guides: [{ id: 's1', axis: 'h', position: 111 }], visible: true });
      await load;
    });
    expect(guideEls()).toHaveLength(3); // stored s1 merged in, both local adds kept
    expect(save).toHaveBeenCalledTimes(1); // one deferred write of the merged list
    const blob = save.mock.lastCall![1] as SerializedGuides;
    expect(blob.guides).toHaveLength(3);
    expect(blob.guides.map((g) => g.id)).toContain('s1');
  });

  it('a removal during the load window wins over the stored copy', async () => {
    let resolve!: (value: SerializedGuides) => void;
    const load = new Promise<SerializedGuides>((done) => { resolve = done; });
    const save = vi.fn();
    const stored: SerializedGuides = { schema: 'redline/guides/v1', guides: [{ id: 's1', axis: 'h', position: 111 }], visible: true };
    mountGuides({ persistence: { load: () => load, save }, initialState: stored });
    clickBtn('Open guides');
    uiEvent(guide(0), 'contextmenu', 500, 111, { button: 2 }); // delete the seeded guide pre-load
    expect(guideEls()).toHaveLength(0);
    await act(async () => {
      resolve(stored);
      await load;
    });
    expect(guideEls()).toHaveLength(0); // the deletion survives — no resurrection
    const blob = save.mock.lastCall![1] as SerializedGuides;
    expect(blob.guides).toHaveLength(0);
  });

  it('a failed load is flagged and never writes — stored data cannot be clobbered', async () => {
    let reject!: (e: unknown) => void;
    const load = new Promise<SerializedGuides>((_done, rej) => { reject = rej; });
    const save = vi.fn();
    mountGuides({ persistence: { load: () => load, save } });
    await act(async () => {
      reject(new Error('rpc down'));
      await load.catch(() => {});
    });
    expect(mount.querySelector('[data-rl-guides-load]')!.getAttribute('data-rl-guides-load')).toBe('error');
    clickBtn('Open guides');
    expect(mount.textContent).toContain('saved guides unavailable');
    uiEvent(surface()!, 'click', 500, 300);
    expect(guideEls()).toHaveLength(2); // the tool keeps working unpersisted
    expect(save).not.toHaveBeenCalled(); // and never risks a blind write
  });

  it('a rejected save is flagged on the panel, never thrown', async () => {
    const save = vi.fn(() => Promise.reject(new Error('set failed')));
    mountGuides({ persistence: { load: async () => null, save } });
    await act(async () => {});
    clickBtn('Open guides');
    await act(async () => {
      surface()!.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 500, clientY: 300, button: 0 }));
    });
    expect(save).toHaveBeenCalled();
    expect(mount.querySelector('[data-rl-guides-save-error]')).toBeTruthy();
    expect(mount.textContent).toContain('save failed');
  });

  it('does not replace locally placed guides with a late stored snapshot', async () => {
    let resolve!: (value: SerializedGuides) => void;
    const load = new Promise<SerializedGuides>((done) => { resolve = done; });
    mountGuides({ persistence: { load: () => load, save: vi.fn() } });
    clickBtn('Open guides');
    uiEvent(surface()!, 'click', 500, 300);
    expect(guideEls()).toHaveLength(2);
    await act(async () => {
      resolve({ schema: 'redline/guides/v1', guides: [], visible: true });
      await load;
    });
    expect(guideEls()).toHaveLength(2);
  });

  it('loads stored guides for the page and saves committed changes', async () => {
    const saved: SerializedGuides = { schema: 'redline/guides/v1', guides: [{ id: 'g1', axis: 'h', position: 111 }], visible: true };
    const persistence = { load: vi.fn(async () => saved), save: vi.fn() };
    mountGuides({ persistence });
    await act(async () => {});
    expect(persistence.load).toHaveBeenCalledWith('localhost:3000/a');
    expect(guide(0).style.top).toBe('111px'); // passive line at the loaded document position

    clickBtn('Open guides');
    uiEvent(surface()!, 'click', 500, 300);
    expect(persistence.save).toHaveBeenCalled();
    const blob = persistence.save.mock.lastCall![1] as SerializedGuides;
    expect(blob.schema).toBe('redline/guides/v1');
    // 'both' placement added two guides on top of the loaded one, saved in a single commit.
    expect(blob.guides).toHaveLength(3);
    expect(blob.guides[0]).toEqual(saved.guides[0]);
  });

  it('resets state and reloads on pageKey change', async () => {
    const load = vi.fn(async () => null);
    mountGuides({ persistence: { load, save: vi.fn() } });
    clickBtn('Open guides');
    uiEvent(surface()!, 'click', 500, 300);
    expect(guideEls()).toHaveLength(2);
    await act(async () => {
      root.render(
        <HostContext.Provider value={host}>
          <AlignmentGuides pageKey="localhost:3000/b" host={host} persistence={{ load, save: vi.fn() }} />
        </HostContext.Provider>,
      );
    });
    expect(load).toHaveBeenCalledWith('localhost:3000/b');
    expect(guideEls()).toHaveLength(0);
  });
});

describe('active-tool marker & hidden keyboard', () => {
  it('data-rl-guides-active marks the host exactly while the panel is enabled', () => {
    mountGuides();
    expect(host.hasAttribute('data-rl-guides-active')).toBe(false);
    clickBtn('Open guides');
    expect(host.hasAttribute('data-rl-guides-active')).toBe(true);
    clickBtn('Close guides');
    expect(host.hasAttribute('data-rl-guides-active')).toBe(false);
  });

  it('⌘Z stays owned by guides while hidden (panel-button parity); Delete/Esc are inert', () => {
    mountGuides();
    clickBtn('Open guides');
    uiEvent(surface()!, 'click', 500, 300);
    expect(guideEls()).toHaveLength(2);
    clickBtn('Hide guides');
    expect(guideEls()).toHaveLength(0);
    expect(host.hasAttribute('data-rl-guides-active')).toBe(true); // still the armed tool

    // Nothing is selectable while hidden, so Delete falls through unconsumed.
    const del = new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true });
    act(() => document.body.dispatchEvent(del));
    expect(del.defaultPrevented).toBe(false);
    keydown('z', { metaKey: true });
    clickBtn('Show guides');
    expect(guideEls()).toHaveLength(0); // the hidden ⌘Z undid the placement
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => document.body.dispatchEvent(esc));
    expect(esc.defaultPrevented).toBe(true);
    expect(host.hasAttribute('data-rl-guides-active')).toBe(false);
  });
});
