import { describe, expect, it } from 'vitest';
import { relationCandidates } from './candidates';
import type { RelationCandidate } from './candidates';
import { gapBetween, offsetBetween } from './geometry';
import type { MeasureTarget } from './schema';

const t = (x: number, y: number, w: number, h: number): MeasureTarget => ({
  selector: 'div',
  describe: 'div',
  rect: { x, y, width: w, height: h },
  pageRect: { x, y, width: w, height: h },
});

const axis = (cs: RelationCandidate[], a: 'x' | 'y') => cs.filter((c) => c.axis === a);
const labels = (cs: RelationCandidate[]) => cs.map((c) => c.label);
const gaps = (cs: RelationCandidate[], a: 'x' | 'y') => axis(cs, a).filter((c) => c.kind === 'gap');

/** Every candidate's value must equal what pinning it records (signed b − a semantics). */
const expectValuesMatchEdgeMath = (a: MeasureTarget, b: MeasureTarget, cs: RelationCandidate[]) => {
  for (const c of cs) {
    const expected =
      c.kind === 'gap'
        ? gapBetween({ rect: a.pageRect, edge: c.from.edge }, { rect: b.pageRect, edge: c.to.edge })
        : offsetBetween({ rect: a.pageRect, edge: c.aEdge }, { rect: b.pageRect, edge: c.bEdge });
    expect(c.value).toBe(expected);
  }
};

describe('relationCandidates — separated / overlapping pairs', () => {
  it('separated on both axes: facing direction is the gap, the other is the union span', () => {
    const a = t(100, 200, 100, 40); // x 100–200, y 200–240
    const b = t(228, 300, 100, 40); // x 228–328, y 300–340
    const cs = relationCandidates(a, b);
    expect(cs).toHaveLength(10);
    expectValuesMatchEdgeMath(a, b, cs);
    expect(labels(gaps(cs, 'x'))).toEqual([
      'gap x: B.left − A.right = 28',
      'span x: B.right − A.left = 228',
    ]);
    expect(labels(gaps(cs, 'y'))).toEqual([
      'gap y: B.top − A.bottom = 60',
      'span y: B.bottom − A.top = 140',
    ]);
    expect(cs.every((c) => !c.label.startsWith('inset'))).toBe(true);
  });

  it('reversed pick order (B sits left of A): the closest gap still reads 28, never overlap', () => {
    const a = t(228, 300, 100, 40); // x 228–328, y 300–340
    const b = t(100, 200, 100, 40); // x 100–200, y 200–240 — spatially first, picked second
    const cs = relationCandidates(a, b);
    expect(cs).toHaveLength(10);
    expectValuesMatchEdgeMath(a, b, cs);
    const [outer, inner] = gaps(cs, 'x');
    // The stored value is negative (to − from, pick order); the label reports the true
    // positive distance written in the direction that reads positive.
    expect(inner!.value).toBe(-28);
    expect(inner!.from.edge).toBe('left');
    expect(inner!.to.edge).toBe('right');
    expect(inner!.label).toBe('gap x: A.left − B.right = 28');
    expect(inner!.label).not.toContain('overlap');
    expect(outer!.value).toBe(-228);
    expect(outer!.label).toBe('span x: A.right − B.left = 228');
    expect(labels(gaps(cs, 'y'))).toEqual([
      'span y: A.bottom − B.top = 140',
      'gap y: A.top − B.bottom = 60',
    ]);
  });

  it('partial overlap without containment: facing edges are the overlap, outer is the span', () => {
    const a = t(0, 0, 200, 100); // x 0–200, y 0–100
    const b = t(150, 120, 200, 50); // x 150–350 (crosses), y 120–170 (below)
    const cs = relationCandidates(a, b);
    expect(cs).toHaveLength(10);
    expectValuesMatchEdgeMath(a, b, cs);
    const [inner, outer] = gaps(cs, 'x');
    expect(inner!.value).toBe(-50);
    expect(inner!.label).toBe('overlap x: A.right − B.left = 50');
    expect(outer!.value).toBe(350);
    expect(outer!.label).toBe('span x: B.right − A.left = 350');
    expect(labels(gaps(cs, 'y'))).toEqual([
      'gap y: B.top − A.bottom = 20',
      'span y: B.bottom − A.top = 170',
    ]);
    expect(cs.every((c) => !c.label.startsWith('inset'))).toBe(true);
  });

  it('reversed pick of an overlapping pair: the overlap can read positive', () => {
    const a = t(150, 120, 200, 50); // x 150–350
    const b = t(0, 0, 200, 100); // x 0–200 — spatially first, picked second
    const cs = relationCandidates(a, b);
    expectValuesMatchEdgeMath(a, b, cs);
    const [outer, inner] = gaps(cs, 'x');
    // B.right − A.left = +50: positive observed, still a true overlap of 50.
    expect(inner!.value).toBe(50);
    expect(inner!.label).toBe('overlap x: B.right − A.left = 50');
    expect(outer!.value).toBe(-350);
    expect(outer!.label).toBe('span x: A.right − B.left = 350');
  });

  it('touching edges count as a zero gap, not an overlap', () => {
    const a = t(0, 0, 200, 40); // x 0–200
    const b = t(200, 0, 100, 40); // x 200–300 — flush against A
    const cs = relationCandidates(a, b);
    expectValuesMatchEdgeMath(a, b, cs);
    const [inner] = gaps(cs, 'x');
    expect(inner!.value).toBe(0);
    expect(inner!.label).toBe('gap x: B.left − A.right = 0');
  });
});

describe('relationCandidates — containment', () => {
  it('B inside A on both axes: inset candidates replace gaps, labels read positive', () => {
    const a = t(0, 0, 200, 200); // outer
    const b = t(50, 40, 100, 80); // inner: left 50, right 150, top 40, bottom 120
    const cs = relationCandidates(a, b);
    expect(cs.every((c) => c.kind === 'offset')).toBe(true);
    expect(cs).toHaveLength(6); // 2 insets + centre offset per axis
    expectValuesMatchEdgeMath(a, b, cs);
    expect(labels(axis(cs, 'x'))).toEqual([
      'inset left: B.left − A.left = 50',
      'inset right: A.right − B.right = 50',
      'offset x: B.centerX − A.centerX = 0',
    ]);
    expect(labels(axis(cs, 'y'))).toEqual([
      'inset top: B.top − A.top = 40',
      'inset bottom: A.bottom − B.bottom = 80',
      'offset y: B.centerY − A.centerY = -20',
    ]);
    // Signed semantics: near-side inset pins positive, far-side negative for a B-inner pair.
    const [xNear, xFar] = axis(cs, 'x');
    expect(xNear!.value).toBe(50);
    expect(xFar!.value).toBe(-50);
  });

  it('A inside B (reversed pick order): insets are described inner-within-outer', () => {
    const a = t(50, 40, 100, 80); // inner
    const b = t(0, 0, 200, 200); // outer
    const cs = relationCandidates(a, b);
    expect(cs.every((c) => c.kind === 'offset')).toBe(true);
    expect(cs).toHaveLength(6);
    expectValuesMatchEdgeMath(a, b, cs);
    expect(labels(axis(cs, 'x'))).toEqual([
      'inset left: A.left − B.left = 50',
      'inset right: B.right − A.right = 50',
      'offset x: B.centerX − A.centerX = 0',
    ]);
    expect(labels(axis(cs, 'y'))).toEqual([
      'inset top: A.top − B.top = 40',
      'inset bottom: B.bottom − A.bottom = 80',
      'offset y: B.centerY − A.centerY = +20',
    ]);
    // Signed semantics hold in this order too: the near-side inset of an A-inner pair
    // pins negative (b − a), the far-side positive.
    const [xNear, xFar] = axis(cs, 'x');
    expect(xNear!.value).toBe(-50);
    expect(xFar!.value).toBe(50);
  });

  it('contained on x, separated on y: insets on the contained axis only', () => {
    const a = t(0, 0, 200, 100); // x 0–200, y 0–100
    const b = t(50, 150, 100, 50); // x inside A; y below A
    const cs = relationCandidates(a, b);
    expect(cs).toHaveLength(8);
    expectValuesMatchEdgeMath(a, b, cs);
    const x = axis(cs, 'x');
    expect(x.every((c) => c.kind === 'offset')).toBe(true);
    expect(labels(x)).toEqual([
      'inset left: B.left − A.left = 50',
      'inset right: A.right − B.right = 50',
      'offset x: B.centerX − A.centerX = 0',
    ]);
    expect(labels(gaps(cs, 'y'))).toEqual([
      'gap y: B.top − A.bottom = 50',
      'span y: B.bottom − A.top = 200',
    ]);
    // All x candidates still precede all y candidates (stable grouped ordering).
    expect(cs.findIndex((c) => c.axis === 'y')).toBeGreaterThan(cs.findLastIndex((c) => c.axis === 'x'));
  });

  it('inner edge flush with the outer edge still counts as containment (zero inset)', () => {
    const a = t(0, 0, 200, 200);
    const b = t(0, 40, 100, 80); // left edges flush
    const cs = relationCandidates(a, b);
    const x = axis(cs, 'x');
    expect(x[0]!.label).toBe('inset left: B.left − A.left = 0');
    expect(x[0]!.value).toBe(0);
    expect(x.every((c) => c.kind === 'offset')).toBe(true);
  });
});

describe('relationCandidates — precision and degenerate rects', () => {
  it('fractional gaps and spans keep real precision', () => {
    const a = t(0, 0, 100.5, 40); // right 100.5
    const b = t(128.75, 0, 50.25, 40); // left 128.75, right 179
    const cs = relationCandidates(a, b);
    expectValuesMatchEdgeMath(a, b, cs);
    const [inner, outer] = gaps(cs, 'x');
    expect(inner!.value).toBe(28.25);
    expect(inner!.label).toBe('gap x: B.left − A.right = 28.25');
    expect(outer!.label).toBe('span x: B.right − A.left = 179');
  });

  it('fractional insets keep real precision', () => {
    const a = t(10.5, 20.25, 200.5, 100.75); // right 211, bottom 121
    const b = t(23, 40.5, 150.25, 40.5); // right 173.25, bottom 81
    const cs = relationCandidates(a, b);
    expectValuesMatchEdgeMath(a, b, cs);
    const [xNear, xFar] = axis(cs, 'x');
    expect(xNear!.value).toBe(12.5);
    expect(xNear!.label).toBe('inset left: B.left − A.left = 12.5');
    expect(xFar!.label).toBe('inset right: A.right − B.right = 37.75');
    const [yNear, yFar] = axis(cs, 'y');
    expect(yNear!.value).toBe(20.25);
    expect(yNear!.label).toBe('inset top: B.top − A.top = 20.25');
    expect(yFar!.label).toBe('inset bottom: A.bottom − B.bottom = 40');
  });

  it('equal rects nest both ways — B is reported inner, all insets zero', () => {
    const a = t(10, 10, 100, 50);
    const b = t(10, 10, 100, 50);
    const cs = relationCandidates(a, b);
    expect(cs).toHaveLength(6);
    expect(cs.every((c) => c.kind === 'offset' && c.value === 0)).toBe(true);
    expectValuesMatchEdgeMath(a, b, cs);
    expect(labels(axis(cs, 'x'))).toEqual([
      'inset left: B.left − A.left = 0',
      'inset right: A.right − B.right = 0',
      'offset x: B.centerX − A.centerX = 0',
    ]);
    expect(cs.every((c) => !c.label.startsWith('overlap'))).toBe(true);
  });
});

describe('relationCandidates — default suggestion fields', () => {
  // MeasureLayer.defaultCandidateIndex picks the dominant relation purely from
  // kind/axis/from.edge/value — these tests pin the fields that logic relies on.
  const dominantGap = (cs: RelationCandidate[], a: 'x' | 'y') => {
    let sep = 0;
    let pick: RelationCandidate | null = null;
    for (const c of gaps(cs, a)) {
      const s = c.kind === 'gap' && (c.from.edge === 'right' || c.from.edge === 'bottom') ? c.value : -c.value;
      if (c.kind === 'gap' && s > sep) {
        sep = s;
        pick = c;
      }
    }
    return { sep, pick };
  };

  it('forward separated pair: the facing gap is the dominant relation', () => {
    const cs = relationCandidates(t(100, 200, 100, 40), t(228, 300, 100, 40));
    const { sep, pick } = dominantGap(cs, 'x');
    expect(sep).toBe(28);
    expect(pick).toMatchObject({ kind: 'gap', from: { edge: 'right' }, to: { edge: 'left' }, value: 28 });
  });

  it('reversed separated pair: the dominant relation is still the 28px gap', () => {
    const cs = relationCandidates(t(228, 300, 100, 40), t(100, 200, 100, 40));
    const { sep, pick } = dominantGap(cs, 'x');
    expect(sep).toBe(28);
    expect(pick).toMatchObject({ kind: 'gap', from: { edge: 'left' }, to: { edge: 'right' }, value: -28 });
  });

  it('overlapping pair: no gap candidate reads as positive separation', () => {
    const cs = relationCandidates(t(0, 0, 200, 100), t(150, 120, 200, 50));
    expect(dominantGap(cs, 'x').sep).toBeLessThanOrEqual(0);
  });
});
