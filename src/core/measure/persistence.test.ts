import { describe, expect, it } from 'vitest';
import { createFakeStorageArea } from '../storage/test-helpers';
import { createMeasurementStore } from './persistence';
import type { Measurement } from './schema';

function meas(id: string): Measurement {
  return {
    schema: 'redline/measure/v1',
    id,
    source: 'manual',
    kind: 'manual-rect',
    rect: { x: 1, y: 2, width: 10, height: 20 },
    observed: { width: 10, height: 20 },
    capture: { capturedAt: '2026-11-05T00:00:00Z', url: 'https://a.test/x', viewport: { width: 1, height: 1, dpr: 1 }, scroll: { x: 0, y: 0 } },
  };
}

const KEY = 'measure:https://a.test/x';

describe('measurement persistence', () => {
  it('save → list round-trips the pinned list under measure:<pageKey>', async () => {
    const area = createFakeStorageArea();
    const store = createMeasurementStore(area);
    expect(await store.list('https://a.test/x')).toEqual([]);
    await store.save('https://a.test/x', [meas('m1'), meas('m2')]);
    const record = area.dump()[KEY] as { schema: string; measurements: unknown[] };
    expect(record.schema).toBe('redline/measure/v1');
    expect(record.measurements).toHaveLength(2);
    // A second store over the same area (new service worker / reload) reads it back.
    expect(await createMeasurementStore(area).list('https://a.test/x')).toEqual([meas('m1'), meas('m2')]);
  });

  it('does not touch annotation page:<key> records', async () => {
    const area = createFakeStorageArea({ 'page:https://a.test/x': { sentinel: true } });
    const store = createMeasurementStore(area);
    await store.save('https://a.test/x', [meas('m1')]);
    expect(area.dump()['page:https://a.test/x']).toEqual({ sentinel: true });
  });

  it('saving an empty list removes the record', async () => {
    const area = createFakeStorageArea();
    const store = createMeasurementStore(area);
    await store.save('https://a.test/x', [meas('m1')]);
    await store.save('https://a.test/x', []);
    expect(area.dump()[KEY]).toBeUndefined();
    expect(await store.list('https://a.test/x')).toEqual([]);
  });

  it('list skips invalid items and ignores a corrupt record', async () => {
    const area = createFakeStorageArea({
      [KEY]: { schema: 'redline/measure/v1', updatedAt: 't', measurements: [meas('m1'), { garbage: true }, meas('m2')] },
      'measure:corrupt': 'not-an-object',
    });
    const warn = console.warn;
    const seen: unknown[] = [];
    console.warn = (...a: unknown[]) => seen.push(a);
    try {
      const store = createMeasurementStore(area);
      expect((await store.list('https://a.test/x')).map((m) => m.id)).toEqual(['m1', 'm2']);
      expect(await store.list('corrupt')).toEqual([]);
    } finally {
      console.warn = warn;
    }
    expect(seen.length).toBeGreaterThan(0);
  });

  it('save throws on an invalid measurement (caller bug surfaces as an RPC error)', async () => {
    const store = createMeasurementStore(createFakeStorageArea());
    await expect(store.save('https://a.test/x', [{ bad: 1 } as never])).rejects.toThrow();
  });

  it('writes are serialized — saves apply in call order', async () => {
    const area = createFakeStorageArea();
    const store = createMeasurementStore(area);
    const p1 = store.save('https://a.test/x', [meas('m1')]);
    const p2 = store.save('https://a.test/x', [meas('m1'), meas('m2')]);
    const p3 = store.save('https://a.test/x', []);
    await Promise.all([p1, p2, p3]);
    expect(await store.list('https://a.test/x')).toEqual([]);
  });

  describe('remove (ownership transfer)', () => {
    it('filters the given ids and keeps the rest; removing all deletes the record', async () => {
      const area = createFakeStorageArea();
      const store = createMeasurementStore(area);
      await store.save('https://a.test/x', [meas('m1'), meas('m2'), meas('m3')]);
      await store.remove('https://a.test/x', ['m1', 'm3']);
      expect((await store.list('https://a.test/x')).map((x) => x.id)).toEqual(['m2']);
      await store.remove('https://a.test/x', ['m2']);
      expect(area.dump()[KEY]).toBeUndefined();
    });

    it('keeps unparseable items and is a no-op for unknown ids and pages', async () => {
      const area = createFakeStorageArea({
        [KEY]: { schema: 'redline/measure/v1', updatedAt: 't', measurements: [{ garbage: true }, meas('m1')] },
      });
      const store = createMeasurementStore(area);
      await store.remove('https://a.test/x', ['m1']);
      // The unparseable item survived — never drop what we can't read.
      expect((area.dump()[KEY] as { measurements: unknown[] }).measurements).toHaveLength(1);
      await store.remove('https://a.test/x', ['ghost', 'also-ghost']);
      expect((area.dump()[KEY] as { measurements: unknown[] }).measurements).toHaveLength(1);
      await store.remove('https://nope.test/', ['m1']); // unknown page → no record created
      expect(area.dump()['measure:https://nope.test/']).toBeUndefined();
    });
  });

  describe('referencedShots', () => {
    const shotMeas = (id: string, shotId: string): Measurement => ({
      ...meas(id),
      shot: { shotId, width: 1, height: 1, status: 'ok' },
    });

    it('collects every shot id referenced by standalone pins, across all pages', async () => {
      const area = createFakeStorageArea({
        [KEY]: { schema: 'redline/measure/v1', updatedAt: 't', measurements: [meas('m1'), shotMeas('m2', 's-a')] },
        'measure:https://b.test/y': { schema: 'redline/measure/v1', updatedAt: 't', measurements: [shotMeas('m9', 's-b'), { garbage: 1 }] },
        'measure:corrupt': 'junk',
        'page:https://a.test/x': { annotations: [] }, // unrelated records are ignored
      });
      const store = createMeasurementStore(area);
      expect(await store.referencedShots()).toEqual(new Set(['s-a', 's-b']));
    });

    it('returns an empty set when nothing references a shot', async () => {
      const store = createMeasurementStore(createFakeStorageArea());
      expect(await store.referencedShots()).toEqual(new Set());
    });
  });
});
