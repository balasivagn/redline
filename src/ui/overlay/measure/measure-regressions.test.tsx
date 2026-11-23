/**
 * Regression coverage for the review findings: coherent capture transactions, document-space
 * manual endpoints, atomic pair freezing, identity validation, stable labels, transformed
 * box-model facts. happy-dom + controlled geometry + a mocked screenshot transport.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Measurement } from '../../../core/measure/schema';
import { buildGap, buildInspect, buildManualPoints, captureBoxModel, captureTarget, liveMeasureState, liveStateEqual, targetsMatchSnapshot } from '../../../core/measure/capture';
import { HostContext } from '../context';
import { MeasureLayer } from './MeasureLayer';
import { captureMeasureShot, useMeasurements, type MeasurementsApi } from './useMeasurements';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const captureShotMock = vi.fn();
vi.mock('../annotation', async (orig) => ({
  ...(await orig<typeof import('../annotation')>()),
  captureShot: (...args: unknown[]) => captureShotMock(...args),
}));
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

const clickPage = (x: number, y: number) =>
  act(() => {
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y, button: 0 }));
  });
const pointer = (type: string, x: number, y: number) =>
  act(() => {
    document.body.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 }));
  });
const clickUi = (label: string) =>
  act(() => {
    const btn = [...mount.querySelectorAll('button')].find((b) => b.textContent?.includes(label))!;
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
  });

beforeEach(() => {
  document.body.innerHTML = '';
  host = document.createElement('div');
  document.body.appendChild(host);
  setScroll(0, 0);
  setViewport(1200, 800);
  captureShotMock.mockReset();
});

afterEach(() => {
  act(() => root?.unmount());
  host.remove();
  document.body.innerHTML = '';
  (document as { elementsFromPoint?: unknown }).elementsFromPoint = undefined;
});

describe('manual endpoints freeze document coordinates per event (scroll between clicks)', () => {
  it('records p1 and p2 in document space — scrolling between clicks yields dy=50', () => {
    const pins: Measurement[] = [];
    mountLayer((m) => pins.push(m));
    clickUi('Point pair');
    clickPage(100, 100);
    setScroll(0, 50);
    clickPage(100, 100);
    expect(pins).toHaveLength(1);
    const m = pins[0]!;
    expect(m.kind).toBe('manual-points');
    if (m.kind !== 'manual-points') return;
    expect(m.points[0]).toEqual({ x: 100, y: 100 });
    expect(m.points[1]).toEqual({ x: 100, y: 150 });
    expect(m.observed.dy).toBe(50);
    expect(m.source).toBe('manual');
  });

  it('rect drag keeps the start in document space when scrolling mid-drag', () => {
    const pins: Measurement[] = [];
    mountLayer((m) => pins.push(m));
    clickUi('Rect');
    pointer('pointerdown', 10, 10);
    setScroll(0, 25);
    pointer('pointermove', 60, 85);
    pointer('pointerup', 60, 85);
    expect(pins).toHaveLength(1);
    const m = pins[0]!;
    if (m.kind !== 'manual-rect') throw new Error(`expected manual-rect, got ${m.kind}`);
    expect(m.rect).toEqual({ x: 10, y: 10, width: 50, height: 100 });
    expect(m.observed).toEqual({ width: 50, height: 100 });
  });
});

describe('element pair geometry is frozen atomically at the measurement action', () => {
  it('A is re-captured at B-pick and at pin — a moved A produces the current gap', () => {
    document.body.innerHTML = '<div id="a"></div><div id="b"></div>';
    const a = document.getElementById('a')!;
    const b = document.getElementById('b')!;
    setBox(a, 100, 10, 100, 20); // a.right = 200
    setBox(b, 300, 10, 50, 20); // b.left = 300 → gap 100 at pick time
    const pins: Measurement[] = [];
    mountLayer((m) => pins.push(m));

    (document as { elementsFromPoint?: (x: number, y: number) => Element[] }).elementsFromPoint = () => [a];
    clickPage(150, 15); // pick A
    setBox(a, 150, 10, 100, 20); // A moves: a.right = 250 → true gap 50
    (document as { elementsFromPoint?: (x: number, y: number) => Element[] }).elementsFromPoint = () => [b];
    clickPage(320, 15); // pick B → chooser

    // Chooser shows the live value, not the stale pick-time one.
    clickUi('gap x: B.left − A.right = 50');
    clickUi('Pin 1 measurement');
    expect(pins).toHaveLength(1);
    const m = pins[0]!;
    if (m.kind !== 'gap') throw new Error(`expected gap, got ${m.kind}`);
    expect(m.observed).toBe(50);
    expect(m.from.target.pageRect.x).toBe(150);
    expect(m.to.target.pageRect.x).toBe(300);
  });
});

describe('capture transactions detect movement and identity changes', () => {
  it('targetsMatchSnapshot rejects a different element reusing the selector+rect', () => {
    document.body.innerHTML = '<div id="t">Original</div>';
    let el = document.getElementById('t')!;
    setBox(el, 10, 10, 100, 20);
    const m = buildInspect(el);
    document.body.innerHTML = '<div id="t">Different item</div>';
    el = document.getElementById('t')!;
    setBox(el, 10, 10, 100, 20);
    expect(targetsMatchSnapshot(m)).toBe(false);
  });

  it('targetsMatchSnapshot accepts the same element at the same rect, rejects a moved one', () => {
    document.body.innerHTML = '<div id="t">Same</div>';
    const el = document.getElementById('t')!;
    setBox(el, 10, 10, 100, 20);
    const m = buildInspect(el);
    expect(targetsMatchSnapshot(m)).toBe(true);
    setBox(el, 40, 10, 100, 20);
    expect(targetsMatchSnapshot(m)).toBe(false);
  });

  it('liveStateEqual catches scroll, viewport, DPR, node replacement and rect drift', () => {
    document.body.innerHTML = '<div id="t">x</div>';
    const el = document.getElementById('t')!;
    setBox(el, 10, 10, 100, 20);
    const m = buildInspect(el);
    const s0 = liveMeasureState(m);
    expect(liveStateEqual(s0, liveMeasureState(m))).toBe(true);

    setScroll(0, 50);
    expect(liveStateEqual(s0, liveMeasureState(m))).toBe(false);
    setScroll(0, 0);

    setViewport(900, 800);
    expect(liveStateEqual(s0, liveMeasureState(m))).toBe(false);
    setViewport(1200, 800);

    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
    expect(liveStateEqual(s0, liveMeasureState(m))).toBe(false);
    Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true });

    document.body.innerHTML = '<div id="t">x</div>';
    setBox(document.getElementById('t')!, 10, 10, 100, 20);
    expect(liveStateEqual(s0, liveMeasureState(m))).toBe(false); // new node

    setBox(document.getElementById('t')!, 11.5, 10, 100, 20);
    expect(liveStateEqual(s0, liveMeasureState(m))).toBe(false); // >0.5px drift
  });
});

describe('captureMeasureShot', () => {
  const shotOk = () => Promise.resolve({ shotId: 's1', width: 100, height: 80, path: 'shots/x.png' });

  it('flags scroll/viewport movement during capture (retries once → moved)', async () => {
    const m = buildManualPoints({ x: 10, y: 10 }, { x: 30, y: 40 });
    captureShotMock.mockImplementation(async () => {
      setScroll(0, (window.scrollY || 0) + 10); // page keeps scrolling every attempt
      return shotOk();
    });
    const next = await captureMeasureShot(host, m);
    expect(next.shot?.status).toBe('moved');
    expect(next.note).toContain('moved');
    expect(captureShotMock).toHaveBeenCalledTimes(2);
  });

  it('returns ok when view+targets hold steady across the capture', async () => {
    const m = buildManualPoints({ x: 10, y: 10 }, { x: 30, y: 40 });
    captureShotMock.mockImplementation(async () => shotOk());
    const next = await captureMeasureShot(host, m);
    expect(next.shot?.status).toBe('ok');
    expect(next.note).toBeUndefined();
  });

  it('marks stale DOM evidence as historical instead of silently shooting it', async () => {
    document.body.innerHTML = '<div id="t">Same</div>';
    const el = document.getElementById('t')!;
    setBox(el, 10, 10, 100, 20);
    const m = buildInspect(el);
    setBox(el, 60, 10, 100, 20); // moved since measurement
    captureShotMock.mockImplementation(async () => shotOk());
    const next = await captureMeasureShot(host, m);
    expect(next.shot?.status).toBe('ok');
    expect(next.note).toContain('historical');
  });

  it('numeric-only note when the target is off-screen', async () => {
    const m = buildManualPoints({ x: 10, y: 10 }, { x: 30, y: 40 });
    captureShotMock.mockResolvedValue(null);
    const next = await captureMeasureShot(host, m);
    expect(next.shot).toBeUndefined();
    expect(next.note).toContain('off-screen');
  });
});

describe('box model under transforms (finding: transformed elements)', () => {
  it('reports the CSS content box from used width, not visual bounds minus padding', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    setBox(el, 0, 0, 248, 104); // visual: scale(2) applied to a 124px border box
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      boxSizing: 'content-box',
      width: '100px',
      height: '50px',
      paddingTop: '10px',
      paddingRight: '10px',
      paddingBottom: '10px',
      paddingLeft: '10px',
      borderTopWidth: '2px',
      borderRightWidth: '2px',
      borderBottomWidth: '2px',
      borderLeftWidth: '2px',
      marginTop: '0px',
      marginRight: '0px',
      marginBottom: '0px',
      marginLeft: '0px',
    } as CSSStyleDeclaration);
    const bm = captureBoxModel(el);
    expect(bm.content).toEqual({ width: 100, height: 50 }); // CSS fact, not 224/84
    vi.restoreAllMocks();
  });

  it('subtracts padding+border from used width under border-box sizing', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    setBox(el, 0, 0, 124, 54);
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      boxSizing: 'border-box',
      width: '124px',
      height: '54px',
      paddingTop: '10px',
      paddingRight: '10px',
      paddingBottom: '10px',
      paddingLeft: '10px',
      borderTopWidth: '2px',
      borderRightWidth: '2px',
      borderBottomWidth: '2px',
      borderLeftWidth: '2px',
      marginTop: '0px',
      marginRight: '0px',
      marginBottom: '0px',
      marginLeft: '0px',
    } as CSSStyleDeclaration);
    const bm = captureBoxModel(el);
    expect(bm.content).toEqual({ width: 100, height: 30 });
    vi.restoreAllMocks();
  });
});

describe('measurement store labels and dedupe', () => {
  function probe(): { api: () => MeasurementsApi } {
    let api: MeasurementsApi | null = null;
    function Probe() {
      api = useMeasurements('test-page');
      return null;
    }
    mount = document.createElement('div');
    host.appendChild(mount);
    root = createRoot(mount);
    act(() => {
      root.render(<Probe />);
    });
    return { api: () => api! };
  }

  it('add dedupes; labels stay stable across remove/attach cycles; remember registers ids', () => {
    const { api } = probe();
    const m1 = buildManualPoints({ x: 0, y: 0 }, { x: 1, y: 1 });
    const m2 = buildManualPoints({ x: 0, y: 0 }, { x: 2, y: 2 });
    act(() => api().add(m1));
    act(() => api().add(m1)); // duplicate — e.g. detach of an already-restored pin
    expect(api().list).toHaveLength(1);
    act(() => api().add(m2));
    expect(api().indexOf(m1.id)).toBe(0);
    expect(api().indexOf(m2.id)).toBe(1);

    // Attach (remove from session) then detach (re-add): label must not change or duplicate.
    act(() => api().remove(m1.id));
    expect(api().indexOf(m1.id)).toBe(0); // label survives
    act(() => api().add(m1));
    expect(api().list).toHaveLength(2);
    expect(api().indexOf(m1.id)).toBe(0);
    expect(api().indexOf(m2.id)).toBe(1);

    // Loaded-from-annotation ids register for labels without becoming session pins.
    act(() => api().remember(['meas_loaded', 'meas_loaded', 'meas_z']));
    expect(api().indexOf('meas_loaded')).toBe(2);
    expect(api().indexOf('meas_z')).toBe(3);
    expect(api().list).toHaveLength(2);
  });
});
