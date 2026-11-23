import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { makeAnnotation } from '../storage/test-helpers';
import { buildBundle, toExportDocument, toMarkdown } from '../export';
import { computeCropPlan, cropGuides } from '../../background/screenshots';
import type { GapMeasurement, ManualRectMeasurement } from './schema';
import type { ShotGuide } from './guides';

const ctx = { capturedAt: '2026-11-04T10:00:00Z', url: 'http://x/', viewport: { width: 1280, height: 800, dpr: 2 }, scroll: { x: 0, y: 100 } };
const target = (left: number, desc = 'div.card') => ({
  selector: `section > ${desc}`,
  describe: desc,
  rect: { x: left, y: 0, width: 100, height: 40 },
  pageRect: { x: left, y: 200, width: 100, height: 40 },
});

const gap: GapMeasurement = {
  schema: 'redline/measure/v1', id: 'meas_g1', source: 'dom', kind: 'gap', axis: 'x',
  from: { target: target(100, 'div.a'), edge: 'right' }, to: { target: target(228, 'div.b'), edge: 'left' },
  observed: 28, desired: 16, shot: { shotId: 'shot_m1', width: 300, height: 120, status: 'ok' },
  capture: ctx,
};
const manualRect: ManualRectMeasurement = {
  schema: 'redline/measure/v1', id: 'meas_r1', source: 'manual', kind: 'manual-rect',
  rect: { x: 50, y: 300, width: 120, height: 44 }, observed: { width: 120, height: 44 }, capture: ctx,
};

describe('export with measurements', () => {
  const ann = () =>
    makeAnnotation({
      id: 'ann_1',
      number: 3,
      comment: { text: 'Gap is wrong, should be 16.', source: 'typed' },
      measurements: [gap, manualRect],
    });

  it('markdown carries comment, exact values, edges, targets, desired, capture context', () => {
    const md = toMarkdown([ann()], { now: new Date(2026, 10, 4, 9, 0) });
    expect(md).toContain('Gap is wrong, should be 16.');
    expect(md).toContain('gap x: B.left − A.right = 28 px');
    expect(md).toContain('A: `div.a`');
    expect(md).toContain('desired: 16 px (entered)');
    expect(md).toContain('manual rect: 120×44 px at (50, 300)');
    expect(md).toContain('captured 2026-11-04');
    expect(md).toContain('scroll (0, 100)');
    expect(md).toContain('@2x');
  });

  it('a finding without measurements exports unchanged', () => {
    const md = toMarkdown([makeAnnotation({ id: 'ann_2' })], { now: new Date(2026, 10, 4) });
    expect(md).not.toContain('measurements:');
  });

  it('JSON export embeds the full measurement evidence', () => {
    const doc = toExportDocument([ann()]);
    const m = doc.pages[0]!.annotations[0]!.measurements!;
    expect(m).toHaveLength(2);
    expect(m[0]).toMatchObject({ kind: 'gap', observed: 28, desired: 16, axis: 'x' });
    const g = m[0]!;
    expect(g.kind === 'gap' && g.from.edge).toBe('right');
  });

  it('bundle includes measurement screenshots with honest paths', async () => {
    const png = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    const zip = await buildBundle([ann()], async () => png, { now: new Date(2026, 10, 4) });
    const files = unzipSync(zip);
    expect(Object.keys(files)).toContain('shots/3-ann_1-m0.png');
    const md = strFromU8(files['review.md']!);
    expect(md).toContain('screenshot: shots/3-ann_1-m0.png');
  });

  it('a missing measurement shot is labelled, not claimed', async () => {
    const zip = await buildBundle([ann()], async () => undefined, { now: new Date(2026, 10, 4) });
    const md = strFromU8(unzipSync(zip)['review.md']!);
    expect(md).toContain('not available (shots/3-ann_1-m0.png)');
  });
});

describe('cropGuides (CSS px → output image px)', () => {
  const plan = computeCropPlan({ x: 100, y: 100, width: 200, height: 100 }, 2, 2560, 1600);
  const guides: ShotGuide[] = [
    { kind: 'line', x1: 200, y1: 120, x2: 228, y2: 120 },
    { kind: 'rect', x: 100, y: 100, width: 100, height: 40 },
    { kind: 'label', x: 214, y: 112, text: '28' },
  ];
  const drawn = cropGuides(guides, (v) => v * 2, plan);

  it('maps line endpoints through device scale and crop offset', () => {
    const l = drawn.find((g) => g.kind === 'line')!;
    // device coords: x 400..456, y 240; minus src.sx/sy then × plan.scale
    const mx = (v: number) => (v * 2 - plan.src.sx) * plan.scale;
    const my = (v: number) => (v * 2 - plan.src.sy) * plan.scale;
    expect(l).toMatchObject({ x1: mx(200), x2: mx(228), y1: my(120), y2: my(120) });
    expect(l.x2 - l.x1).toBeCloseTo(28 * 2 * plan.scale);
  });

  it('label lands at its CSS-px point', () => {
    const lab = drawn.find((g) => g.kind === 'label')!;
    expect(lab.text).toBe('28');
    expect(lab).toMatchObject({ x1: (214 * 2 - plan.src.sx) * plan.scale });
  });
});
