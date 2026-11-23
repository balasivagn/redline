import { describe, expect, it } from 'vitest';
import { headline, valueLabel } from './format';
import { gapBetween } from './geometry';
import { buildOffset } from './capture';
import type { Edge, GapMeasurement, MeasureTarget } from './schema';

const ctx = { capturedAt: 't', url: 'u', viewport: { width: 1280, height: 800, dpr: 2 }, scroll: { x: 0, y: 0 } };
const target = (x: number, y: number, w = 100, h = 40): MeasureTarget => ({
  selector: 'div',
  describe: 'div',
  rect: { x, y, width: w, height: h },
  pageRect: { x, y, width: w, height: h },
});

/** Gap measurement with observed recomputed from the frozen rects — consistent evidence. */
const gap = (a: MeasureTarget, aEdge: Edge, b: MeasureTarget, bEdge: Edge, axis: 'x' | 'y' = 'x'): GapMeasurement => ({
  schema: 'redline/measure/v1',
  id: 'm',
  source: 'dom',
  kind: 'gap',
  axis,
  from: { target: a, edge: aEdge },
  to: { target: b, edge: bEdge },
  observed: gapBetween({ rect: a.pageRect, edge: aEdge }, { rect: b.pageRect, edge: bEdge }),
  capture: ctx,
});

describe('valueLabel + headline — gap relations are classified by spans, not sign', () => {
  it('keeps inset magnitudes consistent across pin labels and both pick orders', () => {
    const outer = target(0, 0, 200, 200);
    const inner = target(50, 50, 100, 100);
    const forward = buildOffset(outer, 'right', inner, 'right');
    const reverse = buildOffset(inner, 'right', outer, 'right');
    expect(forward.observed).toBe(-50);
    expect(valueLabel(forward)).toBe('50');
    expect(headline(forward)).toBe('inset right: A.right − B.right = 50 px');
    expect(valueLabel(reverse)).toBe('50');
    expect(headline(reverse)).toBe('inset right: B.right − A.right = 50 px');
  });
  it('separated, forward pick: the closest gap reads positive', () => {
    const m = gap(target(100, 200), 'right', target(228, 200), 'left');
    expect(m.observed).toBe(28);
    expect(valueLabel(m)).toBe('28');
    expect(headline(m)).toBe('gap x: B.left − A.right = 28 px');
  });

  it('separated, reversed pick: the stored -28 is a real gap of 28, not an overlap', () => {
    const m = gap(target(228, 200), 'left', target(100, 200), 'right');
    expect(m.observed).toBe(-28);
    expect(valueLabel(m)).toBe('28');
    // Human labels use positive distances; JSON retains the signed observation.
    expect(headline(m)).toBe('gap x: A.left − B.right = 28 px');
  });

  it('separated: the outer direction is the union span, in either pick order', () => {
    const fwd = gap(target(100, 200), 'left', target(228, 200), 'right'); // union 100–328
    expect(fwd.observed).toBe(228);
    expect(valueLabel(fwd)).toBe('228');
    expect(headline(fwd)).toBe('span x: B.right − A.left = 228 px');
    const rev = gap(target(228, 200), 'right', target(100, 200), 'left');
    expect(rev.observed).toBe(-228);
    expect(valueLabel(rev)).toBe('228');
    expect(headline(rev)).toBe('span x: A.right − B.left = 228 px');
  });

  it('separated on y behaves identically', () => {
    const m = gap(target(100, 200), 'bottom', target(100, 300), 'top', 'y');
    expect(m.observed).toBe(60);
    expect(valueLabel(m)).toBe('60');
    expect(headline(m)).toBe('gap y: B.top − A.bottom = 60 px');
  });

  it('partial overlap, forward pick: the facing edges measure the overlap depth', () => {
    const m = gap(target(100, 200), 'right', target(188, 200), 'left'); // overlap 188–200
    expect(m.observed).toBe(-12);
    expect(valueLabel(m)).toBe('overlap 12');
    expect(headline(m)).toBe('overlap x: A.right − B.left = 12 px');
  });

  it('partial overlap, reversed pick: a positive observed is still an overlap', () => {
    const m = gap(target(150, 200, 200), 'left', target(0, 200, 200), 'right'); // overlap 150–200
    expect(m.observed).toBe(50);
    expect(valueLabel(m)).toBe('overlap 50');
    expect(headline(m)).toBe('overlap x: B.right − A.left = 50 px');
  });

  it('overlap: the non-facing direction is the union span, not an overlap', () => {
    const m = gap(target(0, 200, 200), 'left', target(150, 200, 200), 'right'); // union 350
    expect(m.observed).toBe(350);
    expect(valueLabel(m)).toBe('350');
    expect(headline(m)).toBe('span x: B.right − A.left = 350 px');
  });

  it('contained spans: a gap measurement is a signed edge delta, not a gap or overlap', () => {
    const m = gap(target(0, 200, 200, 200), 'right', target(50, 240, 100, 80), 'left');
    expect(m.observed).toBe(-150);
    expect(valueLabel(m)).toBe('-150');
    expect(headline(m)).toBe('delta x: B.left − A.right = -150 px');
    // Same-edge deltas under containment are honest signed deltas too.
    const inset = gap(target(0, 200, 200, 200), 'left', target(50, 240, 100, 80), 'left');
    expect(inset.observed).toBe(50);
    expect(valueLabel(inset)).toBe('+50');
    expect(headline(inset)).toBe('delta x: B.left − A.left = 50 px');
  });

  it('fractional values keep real precision everywhere', () => {
    const m = gap(target(0, 0, 100.5), 'right', target(128.75, 0), 'left');
    expect(m.observed).toBe(28.25);
    expect(valueLabel(m)).toBe('28.25');
    expect(headline(m)).toBe('gap x: B.left − A.right = 28.25 px');
    const ov = gap(target(0, 0, 200.5), 'right', target(150.25, 0), 'left');
    expect(valueLabel(ov)).toBe('overlap 50.25');
  });
});
