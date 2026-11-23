import { describe, expect, it } from 'vitest';
import { measurementSchema, parseMeasurement, type GapMeasurement } from './schema';
import { migrateAnnotation, SCHEMA, type Annotation } from '../schema';

const ctx = { capturedAt: '2026-11-04T10:00:00Z', url: 'http://x/', viewport: { width: 1280, height: 800, dpr: 2 }, scroll: { x: 0, y: 100 } };
const target = (left: number) => ({ selector: `div.l${left}`, describe: `div.l${left}`, rect: { x: left, y: 0, width: 100, height: 40 }, pageRect: { x: left, y: 100, width: 100, height: 40 } });

const gap: GapMeasurement = {
  schema: 'redline/measure/v1',
  id: 'meas_1',
  source: 'dom',
  kind: 'gap',
  axis: 'x',
  from: { target: target(100), edge: 'right' },
  to: { target: target(228), edge: 'left' },
  observed: 28,
  capture: ctx,
};

describe('measurementSchema', () => {
  it('round-trips a gap measurement with fractional values intact', () => {
    const m = { ...gap, observed: 27.5 };
    const parsed = parseMeasurement(JSON.parse(JSON.stringify(m)));
    expect(parsed.kind === 'gap' && parsed.observed).toBe(27.5);
  });

  it('desired stays a separate user-entered field', () => {
    const withDesired = parseMeasurement({ ...gap, desired: 16 });
    expect(withDesired.kind === 'gap' && withDesired.observed).toBe(28);
    expect(withDesired.desired).toBe(16);
    expect(parseMeasurement(gap).desired).toBeUndefined();
  });

  it('rejects a missing kind', () => {
    const { kind: _k, ...bad } = gap;
    expect(measurementSchema.safeParse(bad).success).toBe(false);
  });
});

describe('migrateAnnotation with measurements', () => {
  const baseAnn = {
    schema: SCHEMA,
    id: 'ann_1',
    number: 1,
    pageKey: 'x/',
    createdAt: 't',
    updatedAt: 't',
    page: { url: 'u', origin: 'o', path: '/', title: 't', viewport: { width: 1, height: 1, dpr: 1 }, scroll: { x: 0, y: 0 }, userAgent: 'a' },
    comment: { text: 'fix', source: 'typed' },
    anchor: { kind: 'pin', selector: 'div', xpath: '/div', offset: { xRatio: 0, yRatio: 0 }, pagePoint: { x: 1, y: 2 } },
    dom: { tag: 'div', classes: [], text: '', outerHTML: '<div/>', rect: { x: 0, y: 0, width: 1, height: 1 }, styles: {}, ancestors: [] },
  };

  it('annotation without measurements parses (old findings)', () => {
    const a: Annotation = migrateAnnotation(baseAnn);
    expect(a.measurements).toBeUndefined();
  });

  it('annotation with measurements parses and keeps them', () => {
    const a = migrateAnnotation({ ...baseAnn, measurements: [gap] });
    expect(a.measurements).toHaveLength(1);
    const first = a.measurements![0]!;
    expect(first.kind === 'gap' && first.observed).toBe(28);
  });

  it('a corrupt measurement is dropped, the finding survives', () => {
    const a = migrateAnnotation({ ...baseAnn, measurements: [gap, { kind: 'bogus' }] });
    expect(a.comment.text).toBe('fix');
    expect(a.measurements).toHaveLength(1);
  });
});
