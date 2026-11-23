import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Measurement } from '../measure/schema';
import { createAnnotationRepo } from './index';
import { createFakeStorageArea, makeAnnotation } from './test-helpers';

function setup(initial: Record<string, unknown> = {}) {
  const area = createFakeStorageArea(initial);
  return { area, repo: createAnnotationRepo(area) };
}

function meas(id: string, shotId?: string): Measurement {
  return {
    schema: 'redline/measure/v1', id, source: 'manual', kind: 'manual-rect',
    rect: { x: 0, y: 0, width: 10, height: 10 },
    observed: { width: 10, height: 10 },
    capture: { capturedAt: 'c', url: 'http://localhost:3000/pricing', viewport: { width: 1, height: 1, dpr: 1 }, scroll: { x: 0, y: 0 } },
    ...(shotId ? { shot: { shotId, width: 1, height: 1, status: 'ok' as const } } : {}),
  };
}

afterEach(() => vi.restoreAllMocks());

describe('annotation repo', () => {
  it('assigns sequential numbers and stores under page:<key>', async () => {
    const { repo, area } = setup();
    const a = await repo.save(makeAnnotation({ id: 'a' }));
    const b = await repo.save(makeAnnotation({ id: 'b' }));
    expect([a.number, b.number]).toEqual([1, 2]);
    const record = area.dump()['page:http://localhost:3000/pricing'] as { nextNumber: number; title: string; path: string };
    expect(record.nextNumber).toBe(3);
    expect(record.title).toBe('Pricing — Acme');
    expect(record.path).toBe('/pricing');
  });

  it('keeps createdAt and number on update, bumps updatedAt, refreshes page info', async () => {
    const { repo, area } = setup();
    const first = await repo.save(makeAnnotation({ id: 'a', createdAt: '2020-01-01T00:00:00.000Z' }));
    await new Promise((r) => setTimeout(r, 5));
    const base = makeAnnotation({ id: 'a', number: 0, createdAt: '2025-05-05T00:00:00.000Z' });
    const updated = await repo.save({
      ...base,
      comment: { text: 'changed', source: 'typed' },
      page: { ...base.page, title: 'New title' },
    });
    expect(updated.number).toBe(first.number);
    expect(updated.createdAt).toBe('2020-01-01T00:00:00.000Z');
    expect(updated.updatedAt > first.updatedAt).toBe(true);
    expect(await repo.list(first.pageKey)).toHaveLength(1);
    expect((area.dump()['page:http://localhost:3000/pricing'] as { title: string }).title).toBe('New title');
  });

  it('numbers per page independently', async () => {
    const { repo } = setup();
    await repo.save(makeAnnotation({ id: 'a' }));
    const other = await repo.save(makeAnnotation({ id: 'b', pagePath: '/checkout' }));
    expect(other.number).toBe(1);
  });

  it('numbers never get reused after deleting', async () => {
    const { repo } = setup();
    await repo.save(makeAnnotation({ id: 'a' }));
    const b = await repo.save(makeAnnotation({ id: 'b' }));
    await repo.delete([b.id]);
    const c = await repo.save(makeAnnotation({ id: 'c' }));
    expect(c.number).toBe(3);
  });

  it('20 concurrent saves get 20 distinct numbers and none are lost', async () => {
    const { repo } = setup();
    const saved = await Promise.all(Array.from({ length: 20 }, (_, i) => repo.save(makeAnnotation({ id: `a${i}` }))));
    expect(new Set(saved.map((s) => s.number)).size).toBe(20);
    const listed = await repo.list(saved[0]!.pageKey);
    expect(listed).toHaveLength(20);
    expect(listed.map((a) => a.number)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it('concurrent saves and deletes do not lose updates', async () => {
    const { repo } = setup();
    const first = await repo.save(makeAnnotation({ id: 'keep' }));
    await Promise.all([
      repo.delete(['nope']),
      ...Array.from({ length: 5 }, (_, i) => repo.save(makeAnnotation({ id: `n${i}` }))),
      repo.save({ ...first, comment: { text: 'edited', source: 'typed' } }),
    ]);
    const all = await repo.list(first.pageKey);
    expect(all).toHaveLength(6);
    expect(all.find((a) => a.id === 'keep')?.comment.text).toBe('edited');
  });

  it('delete works across pages, returns deleted annotations and removes empty page keys', async () => {
    const { repo, area } = setup();
    const a = await repo.save(makeAnnotation({ id: 'a' }));
    const b = await repo.save(makeAnnotation({ id: 'b', pagePath: '/checkout' }));
    await repo.save(makeAnnotation({ id: 'c', pagePath: '/checkout' }));
    const deleted = await repo.delete([a.id, b.id, 'missing']);
    expect(deleted.map((d) => d.id).sort()).toEqual(['a', 'b']);
    expect(Object.keys(area.dump())).toEqual(['page:http://localhost:3000/checkout']);
  });

  it('delete + restore round-trips exactly and bumps nextNumber', async () => {
    const { repo, area } = setup();
    await repo.save(makeAnnotation({ id: 'a' }));
    const b = await repo.save(makeAnnotation({ id: 'b' }));
    const c = await repo.save(makeAnnotation({ id: 'c' }));
    const deleted = await repo.delete([b.id, c.id]);
    expect(Object.keys(area.dump())).toHaveLength(1);
    expect(await repo.restore(deleted)).toBe(2);
    expect(await repo.list(b.pageKey)).toEqual([expect.objectContaining({ id: 'a', number: 1 }), b, c]);
    expect((await repo.save(makeAnnotation({ id: 'd' }))).number).toBe(4);
  });

  it('restore recreates a removed page and ignores ids that already exist', async () => {
    const { repo } = setup();
    const only = await repo.save(makeAnnotation({ id: 'a' }));
    const [deleted] = [await repo.delete([only.id])];
    expect(await repo.restore(deleted)).toBe(1);
    expect(await repo.restore(deleted)).toBe(0);
    expect(await repo.list(only.pageKey)).toHaveLength(1);
    expect((await repo.listAll())[0]?.title).toBe('Pricing — Acme');
  });

  it('skips invalid stored annotations with a warning instead of throwing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const good = makeAnnotation({ id: 'good', number: 1 });
    const key = 'page:http://localhost:3000/pricing';
    const { repo } = setup({
      [key]: {
        pageKey: good.pageKey,
        url: good.page.url,
        origin: good.page.origin,
        path: good.page.path,
        title: good.page.title,
        updatedAt: good.updatedAt,
        nextNumber: 3,
        annotations: [good, { id: 'bad', schema: 'nope' }, 42],
      },
      'page:http://broken': { nonsense: true },
      settings: { theme: 'dark' },
    });
    expect((await repo.list(good.pageKey)).map((a) => a.id)).toEqual(['good']);
    expect(await repo.listAll()).toHaveLength(1);
    expect(warn).toHaveBeenCalled();
  });

  it('listAll sorts pages by updatedAt desc with counts', async () => {
    const { repo } = setup();
    await repo.save(makeAnnotation({ id: 'a', pagePath: '/one' }));
    await new Promise((r) => setTimeout(r, 5));
    await repo.save(makeAnnotation({ id: 'b', pagePath: '/two' }));
    await new Promise((r) => setTimeout(r, 5));
    await repo.save(makeAnnotation({ id: 'c', pagePath: '/one' }));
    const all = await repo.listAll();
    expect(all.map((p) => [p.path, p.count])).toEqual([['/one', 2], ['/two', 1]]);
  });

  it('list is sorted by number and listPages concatenates in the given page order', async () => {
    const { repo } = setup();
    await repo.restore([
      makeAnnotation({ id: 'x3', number: 3 }),
      makeAnnotation({ id: 'x1', number: 1 }),
      makeAnnotation({ id: 'y1', number: 1, pagePath: '/other' }),
    ]);
    const k1 = 'http://localhost:3000/pricing';
    const k2 = 'http://localhost:3000/other';
    expect((await repo.list(k1)).map((a) => a.id)).toEqual(['x1', 'x3']);
    expect((await repo.listPages([k2, k1, 'missing'])).map((a) => a.id)).toEqual(['y1', 'x1', 'x3']);
    expect(await repo.list('missing')).toEqual([]);
  });

  it('updatedAt is strictly monotonic — same-millisecond writes still version correctly', async () => {
    const { repo } = setup();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-05T12:00:00.000Z'));
    try {
      const first = await repo.save(makeAnnotation({ id: 'a' }));
      // Same wall clock ms: the second write must still land a strictly newer updatedAt,
      // so a saveIfUnchanged holding the first version can never match.
      const second = await repo.save({ ...first, comment: { text: 'edit', source: 'typed' } });
      expect(second.updatedAt > first.updatedAt).toBe(true);
      const third = await repo.save({ ...second, comment: { text: 'edit 2', source: 'typed' } });
      expect(third.updatedAt > second.updatedAt).toBe(true);
      // CAS regression: the stale version is rejected, the current one applies.
      expect(await repo.saveIfUnchanged({ ...first, comment: { text: 'stale enrich', source: 'typed' } }, first.updatedAt)).toBeNull();
      expect((await repo.list(first.pageKey))[0]!.comment.text).toBe('edit 2');
      const enriched = { ...third, comment: { text: 'late enrich', source: 'typed' as const } };
      expect((await repo.saveIfUnchanged(enriched, third.updatedAt))?.comment.text).toBe('late enrich');
      // And a deleted record stays deleted.
      await repo.delete(['a']);
      expect(await repo.saveIfUnchanged(enriched, 'whatever')).toBeNull();
      expect(await repo.list(first.pageKey)).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('edit (atomic merge onto the latest record)', () => {
  it('applies comment + attached list while preserving stored-only evidence', async () => {
    const { repo } = setup();
    // The stored record carries evidence that landed after the editor opened (enrichment).
    const stored = await repo.save(
      makeAnnotation({
        id: 'a',
        measurements: [meas('m1', 'm-shot'), { ...meas('m2'), note: 'flagged' }],
        screenshot: { shotId: 'a-shot', width: 1, height: 1 },
      }),
    );
    // The staged edit only knows its own copies: new text, a desired value, no shots.
    const merged = await repo.edit(stored.pageKey, 'a', {
      comment: { text: 'new text', source: 'typed' },
      measurements: [{ ...meas('m1'), desired: 42 }, meas('m2')],
    });
    expect(merged).not.toBeNull();
    expect(merged!.comment.text).toBe('new text');
    expect(merged!.screenshot?.shotId).toBe('a-shot'); // stale draft copy did not wipe it
    expect(merged!.measurements![0]!.shot?.shotId).toBe('m-shot'); // stored shot survives
    expect(merged!.measurements![0]!.desired).toBe(42); // staged edit applied
    expect(merged!.measurements![1]!.note).toBe('flagged'); // stored note survives
    expect(merged!.updatedAt > stored.updatedAt).toBe(true);
    expect(merged!.number).toBe(stored.number);
  });

  it('an empty measurements list removes the field entirely', async () => {
    const { repo } = setup();
    await repo.save(makeAnnotation({ id: 'a', measurements: [meas('m1')] }));
    const merged = await repo.edit('http://localhost:3000/pricing', 'a', { comment: { text: 'x', source: 'typed' }, measurements: [] });
    expect(merged).not.toBeNull();
    expect(merged!.measurements).toBeUndefined();
  });

  it('returns null when the annotation is gone — a delete always wins', async () => {
    const { repo } = setup();
    const stored = await repo.save(makeAnnotation({ id: 'a' }));
    await repo.delete(['a']);
    expect(await repo.edit(stored.pageKey, 'a', { comment: { text: 'x', source: 'typed' }, measurements: [] })).toBeNull();
    expect(await repo.list(stored.pageKey)).toHaveLength(0);
  });
});
