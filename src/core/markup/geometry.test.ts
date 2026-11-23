import { describe, expect, it } from 'vitest';
import {
  arrowHeadLen,
  arrowWings,
  distToStroke,
  hitTestStroke,
  pathLength,
  pointsPathD,
  pointSegDist,
  rectsOverlap,
  strokeBounds,
  strokeIntersectsRect,
  strokePathD,
  strokeSubpaths,
} from './geometry';
import { makeStroke } from './history';

describe('arrowWings', () => {
  it('produces a symmetric head about the shaft', () => {
    const a = { x: 0, y: 0 };
    const b = { x: 100, y: 0 };
    const [w1, w2] = arrowWings(a, b, 4);
    const headLen = arrowHeadLen(4);
    expect(headLen).toBeCloseTo(12.8);
    // wings sit at the head base, mirrored across the shaft
    expect(w1.x).toBeCloseTo(100 - headLen);
    expect(w2.x).toBeCloseTo(100 - headLen);
    expect(w1.y).toBeCloseTo(-w2.y);
    expect(Math.abs(w1.y)).toBeCloseTo(headLen * 0.5);
    // both wings are equidistant from the tip
    const d1 = Math.hypot(b.x - w1.x, b.y - w1.y);
    const d2 = Math.hypot(b.x - w2.x, b.y - w2.y);
    expect(d1).toBeCloseTo(d2);
  });

  it('stays symmetric for diagonal arrows', () => {
    const a = { x: 0, y: 0 };
    const b = { x: 60, y: 80 };
    const [w1, w2] = arrowWings(a, b, 2);
    // midpoint of the wings lies on the shaft
    const mx = (w1.x + w2.x) / 2;
    const my = (w1.y + w2.y) / 2;
    // shaft param: point = b - u*headLen → mx/my on the line a→b
    expect(mx / 60).toBeCloseTo(my / 80);
  });

  it('clamps the head for very short arrows', () => {
    const [w1, w2] = arrowWings({ x: 0, y: 0 }, { x: 10, y: 0 }, 7);
    const baseX = 10 - Math.min(arrowHeadLen(7), 6);
    expect(w1.x).toBeCloseTo(baseX);
    expect(w2.x).toBeCloseTo(baseX);
  });
});

describe('strokeSubpaths / path data', () => {
  it('pen strokes render one subpath; arrows render shaft + head', () => {
    const pen = makeStroke('pen', '#fff', 2, [{ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 10, y: 0 }], 'p');
    expect(strokeSubpaths(pen)).toHaveLength(1);
    const arrow = makeStroke('arrow', '#fff', 2, [{ x: 0, y: 0 }, { x: 100, y: 0 }], 'a');
    const subs = strokeSubpaths(arrow);
    expect(subs).toHaveLength(2);
    expect(subs[0]).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }]);
    expect(subs[1]).toHaveLength(3); // wing1 → tip → wing2
    expect(subs[1]![1]).toEqual({ x: 100, y: 0 });
  });

  it('degenerate strokes draw nothing', () => {
    expect(strokeSubpaths(makeStroke('pen', '#fff', 2, [{ x: 1, y: 1 }], 'x'))).toEqual([]);
    expect(strokeSubpaths(makeStroke('arrow', '#fff', 2, [], 'x'))).toEqual([]);
  });

  it('smoothed pen paths preserve endpoints and use quadratics', () => {
    const d = pointsPathD([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }], true);
    expect(d).toContain('Q');
    expect(d.startsWith('M0 0')).toBe(true);
    expect(d.endsWith('L20 0')).toBe(true);
    const flat = pointsPathD([{ x: 0, y: 0 }, { x: 10, y: 10 }], true);
    expect(flat).toBe('M0 0L10 10'); // two points: polyline, no curve
  });

  it('arrow path data contains two move commands and no curve', () => {
    const arrow = makeStroke('arrow', '#fff', 3, [{ x: 0, y: 0 }, { x: 50, y: 0 }], 'a');
    const d = strokePathD(arrow);
    expect(d.match(/M/g)?.length).toBe(2);
    expect(d).not.toContain('Q');
  });
});

describe('hit testing', () => {
  const pen = makeStroke('pen', '#fff', 4, [{ x: 0, y: 0 }, { x: 100, y: 0 }], 'p');

  it('pointSegDist clamps to segment ends', () => {
    expect(pointSegDist({ x: 50, y: 10 }, { x: 0, y: 0 }, { x: 100, y: 0 })).toBeCloseTo(10);
    expect(pointSegDist({ x: 150, y: 0 }, { x: 0, y: 0 }, { x: 100, y: 0 })).toBeCloseTo(50);
  });

  it('hitTestStroke uses half width + slack', () => {
    expect(hitTestStroke({ x: 50, y: 5 }, pen)).toBe(true); // within 2 + 4
    expect(hitTestStroke({ x: 50, y: 7 }, pen)).toBe(false);
    expect(hitTestStroke({ x: 103, y: 0 }, pen)).toBe(true); // near endpoint
    expect(hitTestStroke({ x: 110, y: 0 }, pen)).toBe(false);
  });

  it('arrows are clickable on the head too', () => {
    const arrow = makeStroke('arrow', '#fff', 4, [{ x: 0, y: 0 }, { x: 100, y: 0 }], 'a');
    const [w1] = arrowWings({ x: 0, y: 0 }, { x: 100, y: 0 }, 4);
    expect(distToStroke({ x: w1.x, y: w1.y }, arrow)).toBeLessThanOrEqual(2 + 4);
    expect(hitTestStroke({ x: w1.x, y: w1.y }, arrow)).toBe(true);
  });
});

describe('bounds & intersection', () => {
  it('strokeBounds pads by half width (+ head for arrows)', () => {
    const pen = makeStroke('pen', '#fff', 4, [{ x: 10, y: 20 }, { x: 30, y: 40 }], 'p');
    const b = strokeBounds(pen);
    expect(b).toEqual({ x: 7, y: 17, width: 26, height: 26 });
    const arrow = makeStroke('arrow', '#fff', 4, [{ x: 0, y: 0 }, { x: 100, y: 0 }], 'a');
    const ab = strokeBounds(arrow);
    expect(ab.x).toBeLessThan(0);
    expect(ab.x + ab.width).toBeGreaterThan(100); // head overhangs the tip
  });

  it('rectsOverlap + strokeIntersectsRect gate compositing work', () => {
    const pen = makeStroke('pen', '#fff', 4, [{ x: 0, y: 0 }, { x: 100, y: 0 }], 'p');
    expect(rectsOverlap({ x: 0, y: 0, width: 10, height: 10 }, { x: 9, y: 0, width: 10, height: 10 })).toBe(true);
    expect(rectsOverlap({ x: 0, y: 0, width: 10, height: 10 }, { x: 10, y: 0, width: 10, height: 10 })).toBe(false);
    expect(strokeIntersectsRect(pen, { x: 50, y: -1, width: 10, height: 2 })).toBe(true);
    expect(strokeIntersectsRect(pen, { x: 50, y: 20, width: 10, height: 10 })).toBe(false);
  });

  it('pathLength sums segments', () => {
    expect(pathLength([{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: 3, y: 0 }])).toBeCloseTo(9);
  });
});
