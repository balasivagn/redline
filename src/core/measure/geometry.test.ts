import { describe, expect, it } from 'vitest';
import {
  edgeAxis,
  edgeCoord,
  fmtPx,
  fmtSignedPx,
  gapBetween,
  measurementBounds,
  offsetBetween,
  pageToViewport,
  pointDeltas,
  unionRect,
} from './geometry';
import type { Rect } from '../schema';

const r = (x: number, y: number, w: number, h: number): Rect => ({ x, y, width: w, height: h });

describe('edgeCoord / edgeAxis', () => {
  const box = r(100, 50, 40, 20);
  it('maps every named edge to a coordinate and axis', () => {
    expect(edgeCoord(box, 'left')).toBe(100);
    expect(edgeCoord(box, 'right')).toBe(140);
    expect(edgeCoord(box, 'top')).toBe(50);
    expect(edgeCoord(box, 'bottom')).toBe(70);
    expect(edgeCoord(box, 'centerX')).toBe(120);
    expect(edgeCoord(box, 'centerY')).toBe(60);
    expect(edgeAxis('left')).toBe('x');
    expect(edgeAxis('centerX')).toBe('x');
    expect(edgeAxis('top')).toBe('y');
    expect(edgeAxis('centerY')).toBe('y');
  });
});

describe('acceptance A — signed alignment offset', () => {
  it('A.left=240, B.left=248 → B.left − A.left = +8', () => {
    const a = r(240, 100, 100, 40);
    const b = r(248, 200, 100, 40);
    expect(offsetBetween({ rect: a, edge: 'left' }, { rect: b, edge: 'left' })).toBe(8);
    expect(offsetBetween({ rect: b, edge: 'left' }, { rect: a, edge: 'left' })).toBe(-8);
  });

  it('fractional coordinates keep precision', () => {
    const a = r(240.25, 0, 100, 40);
    const b = r(248.5, 0, 100, 40);
    expect(offsetBetween({ rect: a, edge: 'left' }, { rect: b, edge: 'left' })).toBe(8.25);
  });

  it('rejects mixed axes', () => {
    expect(() => offsetBetween({ rect: r(0, 0, 1, 1), edge: 'left' }, { rect: r(0, 0, 1, 1), edge: 'top' })).toThrow();
  });
});

describe('acceptance B — gap semantics', () => {
  it('A.right=200, B.left=228 → horizontal gap = 28', () => {
    const a = r(100, 0, 100, 40); // right = 200
    const b = r(228, 0, 100, 40);
    expect(gapBetween({ rect: a, edge: 'right' }, { rect: b, edge: 'left' })).toBe(28);
  });

  it('overlap is reported as a negative gap, never clamped', () => {
    const a = r(100, 0, 100, 40); // right = 200
    const b = r(188, 0, 100, 40); // left = 188 → -12 overlap
    expect(gapBetween({ rect: a, edge: 'right' }, { rect: b, edge: 'left' })).toBe(-12);
  });

  it('touching edges produce exactly 0', () => {
    const a = r(100, 0, 100, 40);
    const b = r(200, 0, 100, 40);
    expect(gapBetween({ rect: a, edge: 'right' }, { rect: b, edge: 'left' })).toBe(0);
  });

  it('vertical gap: A.bottom=70, B.top=90 → 20', () => {
    const a = r(0, 50, 100, 20); // bottom = 70
    const b = r(0, 90, 100, 20);
    expect(gapBetween({ rect: a, edge: 'bottom' }, { rect: b, edge: 'top' })).toBe(20);
  });

  it('fractional gap keeps precision', () => {
    const a = r(100.5, 0, 100.25, 40); // right = 200.75
    const b = r(228.25, 0, 100, 40);
    expect(gapBetween({ rect: a, edge: 'right' }, { rect: b, edge: 'left' })).toBeCloseTo(27.5);
  });
});

describe('acceptance C — manual deltas', () => {
  it('records endpoints exactly; deltas are p2 − p1', () => {
    const d = pointDeltas({ x: 100, y: 50 }, { x: 112.5, y: 53 });
    expect(d.dx).toBe(12.5);
    expect(d.dy).toBe(3);
    expect(d.distance).toBeCloseTo(12.853, 2);
  });

  it('negative deltas stay negative', () => {
    const d = pointDeltas({ x: 50, y: 50 }, { x: 40, y: 30 });
    expect(d.dx).toBe(-10);
    expect(d.dy).toBe(-20);
  });
});

describe('rect helpers', () => {
  it('unionRect covers all inputs', () => {
    const u = unionRect([r(10, 10, 20, 20), r(50, 60, 10, 10)]);
    expect(u).toEqual({ x: 10, y: 10, width: 50, height: 60 });
    expect(unionRect([])).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });

  it('pageToViewport subtracts scroll', () => {
    expect(pageToViewport(r(100, 400, 20, 20), { x: 0, y: 300 })).toEqual({ x: 100, y: 100, width: 20, height: 20 });
  });
});

describe('measurementBounds', () => {
  const target = (x: number, y: number, w = 10, h = 10) => ({
    selector: 'div', describe: 'div', rect: r(x, y, w, h), pageRect: r(x, y, w, h),
  });
  const ctx = { capturedAt: 't', url: 'u', viewport: { width: 1, height: 1, dpr: 1 }, scroll: { x: 0, y: 0 } };

  it('gap bounds cover both targets', () => {
    const m = {
      schema: 'redline/measure/v1' as const, id: 'm1', source: 'dom' as const, capture: ctx,
      kind: 'gap' as const, axis: 'x' as const,
      from: { target: target(0, 0), edge: 'right' as const },
      to: { target: target(100, 0), edge: 'left' as const },
      observed: 90,
    };
    const u = unionRect(measurementBounds(m));
    expect(u).toEqual({ x: 0, y: 0, width: 110, height: 10 });
  });
});

describe('formatting', () => {
  it('fmtPx trims without losing real fractions', () => {
    expect(fmtPx(28)).toBe('28');
    expect(fmtPx(8.5)).toBe('8.5');
    expect(fmtPx(8.25)).toBe('8.25');
    expect(fmtPx(-12)).toBe('-12');
    expect(fmtPx(0)).toBe('0');
  });
  it('fmtSignedPx', () => {
    expect(fmtSignedPx(8)).toBe('+8');
    expect(fmtSignedPx(-3.5)).toBe('-3.5');
    expect(fmtSignedPx(0)).toBe('0');
  });
});
