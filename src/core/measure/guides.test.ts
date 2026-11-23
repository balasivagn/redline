import { describe, expect, it } from 'vitest';
import { guidesForMeasurement, chipAnchor } from './guides';
import { relationCandidates } from './candidates';
import type { GapMeasurement, ManualPointsMeasurement, OffsetMeasurement } from './schema';

const ctx = { capturedAt: 't', url: 'u', viewport: { width: 1280, height: 800, dpr: 2 }, scroll: { x: 0, y: 100 } };
const scroll = { x: 0, y: 100 };
const target = (x: number, y: number, w = 100, h = 40) => ({
  selector: 'div', describe: 'div', rect: { x, y: y - 100, width: w, height: h }, pageRect: { x, y, width: w, height: h },
});

describe('guidesForMeasurement', () => {
  const gap: GapMeasurement = {
    schema: 'redline/measure/v1', id: 'm', source: 'dom', kind: 'gap', axis: 'x',
    from: { target: target(100, 200), edge: 'right' }, to: { target: target(228, 200), edge: 'left' },
    observed: 28, capture: ctx,
  };

  it('gap → connector line at edge coords + ticks + label (document → viewport via scroll)', () => {
    const gs = guidesForMeasurement(gap, scroll);
    const line = gs.find((g) => g.kind === 'line' && g.x1 !== g.x2)!;
    // from.right = 200 (doc) → viewport x 200; to.left = 228. Y mid of span: (200+20) = 220 − scroll 100 = 120
    expect(line).toMatchObject({ x1: 200, x2: 228, y1: 120, y2: 120 });
    const label = gs.find((g) => g.kind === 'label')!;
    expect(label).toMatchObject({ kind: 'label', x: 214 });
    expect((label as { text: string }).text).toBe('28');
  });

  it('overlap gap labels the negative value as overlap', () => {
    // B sits at x 188–288 so the spans cross by 12 (188–200); observed is the consistent
    // B.left − A.right = -12. A negative delta alone is not what makes this an overlap.
    const ov: GapMeasurement = { ...gap, to: { target: target(188, 200), edge: 'left' }, observed: -12 };
    const label = guidesForMeasurement(ov, scroll).find((g) => g.kind === 'label')! as { text: string };
    expect(label.text).toBe('overlap 12');
  });

  it('offset → two edge lines + connector + signed label', () => {
    const off: OffsetMeasurement = {
      schema: 'redline/measure/v1', id: 'm', source: 'dom', kind: 'offset', axis: 'x',
      a: { target: target(240, 200), edge: 'left' }, b: { target: target(248, 300), edge: 'left' },
      observed: 8, capture: ctx,
    };
    const gs = guidesForMeasurement(off, scroll);
    const label = gs.find((g) => g.kind === 'label')! as { text: string };
    expect(label.text).toBe('+8');
    expect(gs.filter((g) => g.kind === 'line').length).toBeGreaterThanOrEqual(4);
  });

  it('manual points → line between exact endpoints', () => {
    const mp: ManualPointsMeasurement = {
      schema: 'redline/measure/v1', id: 'm', source: 'manual', kind: 'manual-points',
      points: [{ x: 100, y: 250 }, { x: 160, y: 270 }],
      observed: { dx: 60, dy: 20, distance: 63.25 }, capture: ctx,
    };
    const gs = guidesForMeasurement(mp, scroll);
    expect(gs[0]).toMatchObject({ kind: 'line', x1: 100, y1: 150, x2: 160, y2: 170 });
  });

  it('chipAnchor lands on the guide bounds', () => {
    const at = chipAnchor(gap, scroll);
    expect(at.y).toBeLessThanOrEqual(120);
  });
});

describe('relationCandidates', () => {
  it('produces gap + offset candidates on both axes with live values', () => {
    const a = target(100, 200);
    const b = target(228, 300);
    const cs = relationCandidates(a, b);
    expect(cs).toHaveLength(10); // 2 gaps + 3 offsets per axis
    const xGap = cs.find((c) => c.kind === 'gap' && c.axis === 'x' && c.from.edge === 'right')!;
    expect(xGap.value).toBe(28);
    const xOff = cs.find((c) => c.kind === 'offset' && c.axis === 'x' && c.aEdge === 'left')!;
    expect(xOff.value).toBe(128); // B.left 228 − A.left 100
  });
});
