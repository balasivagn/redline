/**
 * Persistence regression: save on page A → navigate away → return to A.
 * A fresh repo instance stands in for the service worker after an MV3 restart —
 * the worker is stateless by design, so a rebuilt repo must see everything written.
 */
import { describe, expect, it } from 'vitest';
import { createAnnotationRepo } from './index';
import { createFakeStorageArea, makeAnnotation } from './test-helpers';

const PAGE_A = 'http://localhost:3000/pricing';
const PAGE_B = 'http://localhost:3000/checkout';

describe('annotation repo — persistence across worker restarts', () => {
  it('a comment saved on page A is still listed by a rebuilt repo after "leaving" for B', async () => {
    const area = createFakeStorageArea();
    const repo1 = createAnnotationRepo(area);
    const saved = await repo1.save(makeAnnotation({ id: 'a1' }));

    // Navigate away: a write happens on page B in the meantime.
    await repo1.save(makeAnnotation({ id: 'b1', pagePath: '/checkout' }));

    // Return to A after a service-worker restart: a brand-new repo on the same area.
    const repo2 = createAnnotationRepo(area);
    expect((await repo2.list(PAGE_A)).map((a) => a.id)).toEqual(['a1']);
    expect((await repo2.list(PAGE_B)).map((a) => a.id)).toEqual(['b1']);
    expect((await repo2.listAll()).map((p) => p.pageKey).sort()).toEqual([PAGE_B, PAGE_A].sort());
    expect((await repo2.list(PAGE_A))[0]!.number).toBe(saved.number);
  });

  it('an in-flight save that finishes during the restart is still visible', async () => {
    const area = createFakeStorageArea();
    const repo1 = createAnnotationRepo(area);
    // The message that carried this save may die with the worker, but the write itself lands.
    const pending = repo1.save(makeAnnotation({ id: 'a1' }));
    const repo2 = createAnnotationRepo(area);
    await pending;
    expect((await repo2.list(PAGE_A)).map((a) => a.id)).toEqual(['a1']);
  });

  it('edits made before leaving are the versions seen after returning', async () => {
    const area = createFakeStorageArea();
    const repo1 = createAnnotationRepo(area);
    const saved = await repo1.save(makeAnnotation({ id: 'a1' }));
    await repo1.save({ ...saved, comment: { text: 'edited before nav', source: 'typed' } });
    const repo2 = createAnnotationRepo(area);
    const list = await repo2.list(PAGE_A);
    expect(list).toHaveLength(1);
    expect(list[0]!.comment.text).toBe('edited before nav');
  });

  it('a delete issued before leaving stays deleted after returning', async () => {
    const area = createFakeStorageArea();
    const repo1 = createAnnotationRepo(area);
    await repo1.save(makeAnnotation({ id: 'a1' }));
    await repo1.delete(['a1']);
    const repo2 = createAnnotationRepo(area);
    expect(await repo2.list(PAGE_A)).toEqual([]);
    expect(area.dump()[`page:${PAGE_A}`]).toBeUndefined();
  });

  it('a read issued on the old worker cannot see an uncommitted save, a later read can', async () => {
    const area = createFakeStorageArea();
    const repo1 = createAnnotationRepo(area);
    const pending = repo1.save(makeAnnotation({ id: 'a1' }));
    const repo2 = createAnnotationRepo(area);
    // Reads go straight to storage: only committed writes are visible.
    expect(await repo2.list(PAGE_A)).toEqual([]);
    await pending;
    expect((await repo2.list(PAGE_A)).map((a) => a.id)).toEqual(['a1']);
  });

  it('numbers stay stable across a restart: save A, leave, return, save again', async () => {
    const area = createFakeStorageArea();
    const repo1 = createAnnotationRepo(area);
    const first = await repo1.save(makeAnnotation({ id: 'a1' }));
    await repo1.save(makeAnnotation({ id: 'b1', pagePath: '/checkout' }));
    const repo2 = createAnnotationRepo(area);
    const second = await repo2.save(makeAnnotation({ id: 'a2' }));
    expect([first.number, second.number]).toEqual([1, 2]);
    expect((await repo2.list(PAGE_A)).map((a) => a.number)).toEqual([1, 2]);
  });
});
