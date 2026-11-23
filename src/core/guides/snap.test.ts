import { afterEach, describe, expect, it } from 'vitest';
import { collectSnapEdges, EdgeScanner, nearestEdge, snapCandidates, snapViewPosition, SNAP_THRESHOLD } from './snap';

function setBox(el: Element, x: number, y: number, width: number, height: number) {
  (el as HTMLElement).getBoundingClientRect = () =>
    ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON() {} }) as DOMRect;
}

function setScroll(x: number, y: number) {
  Object.defineProperty(window, 'scrollX', { value: x, configurable: true });
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
}

afterEach(() => {
  document.body.innerHTML = '';
  setScroll(0, 0);
});

describe('nearestEdge', () => {
  const edges = [100, 200, 205, 400];

  it('returns the closest edge within the threshold', () => {
    expect(nearestEdge(edges, 98)).toBe(100);
    expect(nearestEdge(edges, 203)).toBe(205); // 205 (d=2) beats 200 (d=3)
    expect(nearestEdge(edges, 207)).toBe(205);
  });

  it('returns null outside the threshold', () => {
    expect(nearestEdge(edges, 150)).toBeNull();
    expect(nearestEdge(edges, 100 + SNAP_THRESHOLD + 1)).toBeNull();
  });

  it('includes edges exactly at the threshold', () => {
    expect(nearestEdge(edges, 100 + SNAP_THRESHOLD)).toBe(100);
  });
});

describe('snapViewPosition', () => {
  it('snaps and reports the catching edge', () => {
    expect(snapViewPosition(103, [100])).toEqual({ position: 100, edge: 100 });
    expect(snapViewPosition(150, [100])).toEqual({ position: 150, edge: null });
  });
});

describe('collectSnapEdges', () => {
  const opts = { host: null as Element | null, vw: 800, vh: 600 };

  it('collects top/bottom/left/right of visible elements, sorted', () => {
    document.body.innerHTML = '<div id="a"></div><div id="b"></div>';
    setBox(document.getElementById('a')!, 10, 20, 100, 50);
    setBox(document.getElementById('b')!, 300, 200, 50, 30);
    const { h, v } = collectSnapEdges(opts);
    expect(h).toEqual([20, 70, 200, 230]);
    expect(v).toEqual([10, 110, 300, 350]);
  });

  it('skips off-viewport, tiny and viewport-sized elements', () => {
    document.body.innerHTML = '<div id="off"></div><div id="tiny"></div><div id="shell"></div><div id="ok"></div>';
    setBox(document.getElementById('off')!, 0, -500, 100, 100); // above viewport
    setBox(document.getElementById('tiny')!, 10, 10, 0, 0);
    setBox(document.getElementById('shell')!, 0, 0, 800, 600); // viewport-sized shell
    setBox(document.getElementById('ok')!, 50, 60, 30, 30);
    const { h, v } = collectSnapEdges(opts);
    expect(h).toEqual([60, 90]);
    expect(v).toEqual([50, 80]);
  });

  it('excludes the host element', () => {
    document.body.innerHTML = '<div id="host"></div><div id="page"></div>';
    const host = document.getElementById('host')!;
    setBox(host, 5, 5, 40, 40);
    setBox(document.getElementById('page')!, 100, 100, 40, 40);
    const { h } = collectSnapEdges({ ...opts, host });
    expect(h).toEqual([100, 140]);
  });

  it('stops scanning at maxCandidates', () => {
    document.body.innerHTML = Array.from({ length: 10 }, (_, i) => `<div id="e${i}"></div>`).join('');
    for (let i = 0; i < 10; i++) setBox(document.getElementById(`e${i}`)!, i * 10, i * 10, 5, 5);
    const { h } = collectSnapEdges({ ...opts, maxCandidates: 4 });
    expect(h.length).toBeLessThanOrEqual(8); // ≤4 elements × 2 edges
  });
});

describe('snapCandidates', () => {
  it('merges element edges with guide positions, sorted', () => {
    expect(snapCandidates({ h: [300, 100], v: [] }, 'h', [200])).toEqual([100, 200, 300]);
    expect(snapCandidates(null, 'v', [50, 10])).toEqual([10, 50]);
  });
});

describe('EdgeScanner', () => {
  it('caches while scroll/viewport are unchanged, refreshes on scroll', () => {
    document.body.innerHTML = '<div id="a"></div>';
    const el = document.getElementById('a')!;
    setBox(el, 10, 20, 100, 50);
    let now = 1000;
    const scanner = new EdgeScanner(null, { now: () => now });
    const first = scanner.edges(800, 600)!;
    now += 50;
    expect(scanner.edges(800, 600)).toBe(first); // cached
    // Scroll changes invalidate the cache but throttle an immediate rebuild → null.
    setScroll(0, 100);
    expect(scanner.edges(800, 600)).toBeNull();
    now += 200; // past minRebuildMs
    const rebuilt = scanner.edges(800, 600)!;
    expect(rebuilt).not.toBe(first);
    expect(rebuilt.h).toEqual([20, 70]);
  });
});
