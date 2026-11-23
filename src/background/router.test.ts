import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RpcRequest, RpcType } from '../core/messages';
import type { Measurement } from '../core/measure/schema';
import type { Annotation, PageSummary } from '../core/schema';
import type { AnnotationRepo, ShotStore } from '../core/storage';
import { createFakeStorageArea } from '../core/storage/test-helpers';
import { createSettingsStore } from './settings-store';
import { createRouter, SHOT_DELETE_DELAY_MS, type RouterDeps } from './router';

function ann(id: string, pageKey = 'https://a.test/x', shotId?: string): Annotation {
  return {
    schema: 'redline/v1', id, number: 1, pageKey, createdAt: 'c', updatedAt: 'u',
    page: { url: pageKey, origin: 'https://a.test', path: '/x', title: 't', viewport: { width: 1, height: 1, dpr: 1 }, scroll: { x: 0, y: 0 }, userAgent: 'ua' },
    comment: { text: 'hi', source: 'typed' }, tags: [], meta: {},
    anchor: { kind: 'pin', selector: 'a', xpath: '/a', offset: { xRatio: 0, yRatio: 0 }, pagePoint: { x: 0, y: 0 } },
    dom: { tag: 'a', classes: [], text: '', outerHTML: '', rect: { x: 0, y: 0, width: 1, height: 1 }, styles: {}, ancestors: [] },
    ...(shotId ? { screenshot: { shotId, width: 1, height: 1 } } : {}),
  };
}

function meas(id: string, shotId?: string, path?: string): Measurement {
  return {
    schema: 'redline/measure/v1', id, source: 'manual', kind: 'manual-rect',
    rect: { x: 0, y: 0, width: 10, height: 10 },
    observed: { width: 10, height: 10 },
    capture: { capturedAt: 'c', url: 'https://a.test/x', viewport: { width: 1, height: 1, dpr: 1 }, scroll: { x: 0, y: 0 } },
    ...(shotId ? { shot: { shotId, width: 1, height: 1, status: 'ok' as const, ...(path ? { path } : {}) } } : {}),
  };
}

function fakeRepo() {
  const store = new Map<string, Annotation>();
  const repo: AnnotationRepo = {
    list: async (k) => [...store.values()].filter((a) => a.pageKey === k),
    listAll: async (): Promise<PageSummary[]> => [],
    listPages: async (ks) => [...store.values()].filter((a) => ks.includes(a.pageKey)),
    save: async (a) => { const s = { ...a, number: a.number || 1 }; store.set(s.id, s); return s; },
    saveIfUnchanged: async (a, expectUpdatedAt) => {
      const cur = store.get(a.id);
      if (!cur || cur.updatedAt !== expectUpdatedAt) return null;
      store.set(a.id, a);
      return a;
    },
    // Mirrors repo.edit's merge semantics: comment + attached list applied onto the stored
    // record; stored-only measurement evidence (shot/note) survives when the staged copy lacks it.
    edit: async (pageKey, id, patch) => {
      const cur = store.get(id);
      if (!cur || cur.pageKey !== pageKey) return null;
      const byId = new Map((cur.measurements ?? []).map((x) => [x.id, x]));
      const merged: Annotation = { ...cur, comment: patch.comment, updatedAt: 'edit-ts' };
      if (patch.measurements.length) {
        merged.measurements = patch.measurements.map((x) => {
          const prev = byId.get(x.id);
          if (!prev) return x;
          const next = { ...x };
          if (next.shot === undefined && prev.shot !== undefined) next.shot = prev.shot;
          if (next.note === undefined && prev.note !== undefined) next.note = prev.note;
          return next;
        });
      } else {
        delete merged.measurements;
      }
      store.set(id, merged);
      return merged;
    },
    delete: async (ids) => { const out = ids.map((i) => store.get(i)).filter((a): a is Annotation => !!a); ids.forEach((i) => store.delete(i)); return out; },
    restore: async (as) => { as.forEach((a) => store.set(a.id, a)); return as.length; },
  };
  return { repo, store };
}

function fakeShots() {
  const blobs = new Map<string, Blob>();
  const shots: ShotStore = {
    put: async (b) => { const id = `shot_${blobs.size + 1}`; blobs.set(id, b); return id; },
    get: async (id) => blobs.get(id),
    delete: async (ids) => { ids.forEach((i) => blobs.delete(i)); },
  };
  return { shots, blobs };
}

function setup() {
  const { repo, store } = fakeRepo();
  const { shots, blobs } = fakeShots();
  const area = { data: {} as Record<string, unknown>, get: async (k: string) => ({ [k]: area.data[k] }), set: async (o: Record<string, unknown>) => { Object.assign(area.data, o); } };
  const events: any[] = [];
  const opened: string[] = [];
  const speech = { start: vi.fn(async () => {}), stop: vi.fn(async () => ({ text: 'hello' })), cancel: vi.fn(async () => {}), status: vi.fn(), handleOffscreenEvent: vi.fn() };
  const helper = { status: vi.fn(async () => ({ installed: false, binaries: [], models: [], error: 'x' })), catalog: vi.fn(), download: vi.fn(), cancelDownload: vi.fn(async () => {}), request: vi.fn(), transcribe: vi.fn(), invalidateStatus: vi.fn() };
  const pageStorageArea = createFakeStorageArea();
  const changed: string[][] = [];
  const captureShot = vi.fn(async ({ rect }: { rect: { width: number; height: number } }) => ({ blob: new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }), width: rect.width, height: rect.height }));
  const deps: RouterDeps = {
    repo, shots, settings: createSettingsStore(area as never), helper: helper as never, speech: speech as never,
    broadcast: (e) => { events.push(e); },
    captureShot,
    getUrl: (p) => `chrome-extension://abc${p}`,
    openTab: async (u) => { opened.push(u); },
    onAnnotationsChanged: (k) => changed.push(k),
    pageStorageArea,
  };
  const router = createRouter(deps);
  const call = <T extends RpcType>(type: T, payload: RpcRequest<T>['payload'], sender = { tab: { id: 5, windowId: 9 } }) =>
    router.handle({ channel: 'redline/rpc', type, payload } as RpcRequest, sender);
  return { call, router, store, blobs, events, opened, speech, helper, changed, area, captureShot, pageStorageArea };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('router', () => {
  it('returns transient capture pixels without storing blobs or helper files', async () => {
    const t = setup();
    const result = await t.call('shot/capture', { rect: { x: 0, y: 0, width: 20, height: 10 }, dpr: 1, transient: true }, { tab: { id: 7, windowId: 3 } });
    expect(result).toMatchObject({ ok: true, data: { shotId: '', width: 20, height: 10, dataUrl: expect.stringMatching(/^data:image\/png;base64,/) } });
    expect(t.blobs.size).toBe(0);
    expect(t.helper.request).not.toHaveBeenCalled();
  });
  it('save → broadcasts ann/changed and notifies badge', async () => {
    const t = setup();
    const r = await t.call('ann/save', { annotation: ann('a1') });
    expect(r).toMatchObject({ ok: true, data: { id: 'a1' } });
    expect(t.events).toEqual([{ type: 'ann/changed', pageKeys: ['https://a.test/x'] }]);
    expect(t.changed).toEqual([['https://a.test/x']]);
    expect(await t.call('ann/list', { pageKey: 'https://a.test/x' })).toMatchObject({ ok: true, data: [{ id: 'a1' }] });
  });

  it('returns {ok:false,error} when a handler throws', async () => {
    const t = setup();
    t.speech.start.mockRejectedValueOnce(new Error('nope'));
    expect(await t.call('speech/start', {})).toEqual({ ok: false, error: 'nope' });
  });

  it('delete removes screenshots only after 10 s', async () => {
    const t = setup();
    t.blobs.set('shot_a', new Blob(['x']));
    await t.call('ann/save', { annotation: ann('a1', 'https://a.test/x', 'shot_a') });
    const del = await t.call('ann/delete', { ids: ['a1'] });
    expect(del).toMatchObject({ ok: true, data: { deleted: [{ id: 'a1' }] } });
    expect(t.events.at(-1)).toEqual({ type: 'ann/changed', pageKeys: ['https://a.test/x'] });
    await vi.advanceTimersByTimeAsync(SHOT_DELETE_DELAY_MS - 1);
    expect(t.blobs.has('shot_a')).toBe(true);
    await vi.advanceTimersByTimeAsync(2);
    expect(t.blobs.has('shot_a')).toBe(false);
  });

  it('undo (restore) within 10 s keeps the screenshot', async () => {
    const t = setup();
    t.blobs.set('shot_a', new Blob(['x']));
    await t.call('ann/save', { annotation: ann('a1', 'https://a.test/x', 'shot_a') });
    const del = await t.call('ann/delete', { ids: ['a1'] });
    const deleted = (del as { ok: true; data: { deleted: Annotation[] } }).data.deleted;
    await vi.advanceTimersByTimeAsync(5000);
    expect(await t.call('ann/restore', { annotations: deleted })).toEqual({ ok: true, data: { restored: 1 } });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.blobs.has('shot_a')).toBe(true);
    expect(t.store.has('a1')).toBe(true);
    expect(t.router.pendingShotDeletes.size).toBe(0);
  });

  it('shot/capture uses the sender window and stores the blob; shot/get returns a data URL', async () => {
    const t = setup();
    const r = await t.call('shot/capture', { rect: { x: 0, y: 0, width: 10, height: 20 }, dpr: 2 });
    expect(r).toMatchObject({ ok: true, data: { width: 10, height: 20 } });
    const shotId = (r as { ok: true; data: { shotId: string } }).data.shotId;
    const got = await t.call('shot/get', { shotId });
    expect((got as { ok: true; data: { dataUrl: string } }).data.dataUrl).toBe('data:image/png;base64,iVBORw==');
    expect(await t.call('shot/get', { shotId: 'missing' })).toEqual({ ok: true, data: null });
    expect(await t.call('shot/capture', { rect: { x: 0, y: 0, width: 1, height: 1 }, dpr: 1 }, {} as never)).toMatchObject({ ok: false });
  });

  it('shot/capture binds the capture to the requesting tab, not just its window', async () => {
    const t = setup();
    await t.call('shot/capture', { rect: { x: 0, y: 0, width: 10, height: 20 }, dpr: 2 });
    expect(t.captureShot).toHaveBeenCalledWith(expect.objectContaining({ windowId: 9, tabId: 5 }));
  });

  it('ann/delete sweeps measurement evidence shots on the same 10 s undo window', async () => {
    const t = setup();
    t.blobs.set('shot_main', new Blob(['x']));
    t.blobs.set('shot_m1', new Blob(['y']));
    await t.call('ann/save', { annotation: { ...ann('a1', 'https://a.test/x', 'shot_main'), measurements: [meas('m1', 'shot_m1')] } });
    const del = await t.call('ann/delete', { ids: ['a1'] });
    const deleted = (del as { ok: true; data: { deleted: Annotation[] } }).data.deleted;
    await vi.advanceTimersByTimeAsync(SHOT_DELETE_DELAY_MS - 1);
    expect(t.blobs.has('shot_m1')).toBe(true); // still undoable
    await t.call('ann/restore', { annotations: deleted });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.blobs.has('shot_main')).toBe(true);
    expect(t.blobs.has('shot_m1')).toBe(true);
    expect(t.router.pendingShotDeletes.size).toBe(0);
  });

  it('ann/delete removes measurement shots (blob + helper file) once the undo window passes', async () => {
    const t = setup();
    t.helper.request.mockResolvedValue({ ok: true, type: 'delete-shots', deleted: 1 });
    t.blobs.set('shot_m1', new Blob(['y']));
    const withMeasureShot = { ...ann('a1', 'https://a.test/x'), measurements: [meas('m1', 'shot_m1', '/home/u/.redline/shots/m1.png')] };
    await t.call('ann/save', { annotation: withMeasureShot });
    await t.call('ann/delete', { ids: ['a1'] });
    await vi.advanceTimersByTimeAsync(SHOT_DELETE_DELAY_MS + 1);
    expect(t.blobs.has('shot_m1')).toBe(false);
    expect(t.helper.request).toHaveBeenCalledWith({ type: 'delete-shots', paths: ['/home/u/.redline/shots/m1.png'] });
  });

  it('keeps a shot that a remaining annotation on the page still references', async () => {
    const t = setup();
    t.blobs.set('shot_s', new Blob(['x']));
    // Two annotations pointing at the same shotId (e.g. a duplicated comment): deleting one must not pull the blob.
    await t.call('ann/save', { annotation: ann('a1', 'https://a.test/x', 'shot_s') });
    await t.call('ann/save', { annotation: ann('a2', 'https://a.test/x', 'shot_s') });
    await t.call('ann/delete', { ids: ['a1'] });
    await vi.advanceTimersByTimeAsync(SHOT_DELETE_DELAY_MS + 1);
    expect(t.blobs.has('shot_s')).toBe(true);
    await t.call('ann/delete', { ids: ['a2'] });
    await vi.advanceTimersByTimeAsync(SHOT_DELETE_DELAY_MS + 1);
    expect(t.blobs.has('shot_s')).toBe(false);
  });

  it('keeps a shot that a standalone measurement pin still references — checked across ALL pages', async () => {
    const t = setup();
    t.blobs.set('shot_m', new Blob(['x']));
    await t.call('ann/save', { annotation: { ...ann('a1', 'https://a.test/x', 'shot_m') } });
    await t.call('ann/save', { annotation: { ...ann('a2', 'https://a.test/x', 'shot_m') } });
    // A standalone pin shares the shot — detached/cancelled evidence can even sit under a
    // different route's record, so the sweep must look past the annotation's own page.
    await t.call('measure/save', { pageKey: 'https://a.test/other', measurements: [meas('m1', 'shot_m')] });

    await t.call('ann/delete', { ids: ['a1'] });
    await vi.advanceTimersByTimeAsync(SHOT_DELETE_DELAY_MS + 1);
    expect(t.blobs.has('shot_m')).toBe(true); // a2 still references it

    await t.call('ann/delete', { ids: ['a2'] });
    await vi.advanceTimersByTimeAsync(SHOT_DELETE_DELAY_MS + 1);
    expect(t.blobs.has('shot_m')).toBe(true); // the standalone pin is the last durable owner

    await t.call('measure/remove', { pageKey: 'https://a.test/other', ids: ['m1'] });
    await t.call('ann/save', { annotation: { ...ann('a3', 'https://a.test/x', 'shot_m') } });
    await t.call('ann/delete', { ids: ['a3'] });
    await vi.advanceTimersByTimeAsync(SHOT_DELETE_DELAY_MS + 1);
    expect(t.blobs.has('shot_m')).toBe(false); // no durable owner left → swept
  });

  it('keeps the shot when a durable owner cannot be read (annotation or measurement store)', async () => {
    const t = setup();
    t.blobs.set('shot_m', new Blob(['x']));
    await t.call('ann/save', { annotation: { ...ann('a1', 'https://a.test/x', 'shot_m') } });
    await t.call('ann/delete', { ids: ['a1'] });
    // Break the standalone store's full-area read — "can't prove orphaned" must mean keep.
    const area = t.pageStorageArea as unknown as { get: (k?: unknown) => Promise<Record<string, unknown>> };
    const origGet = area.get.bind(area);
    area.get = async (k?: unknown) => {
      if (k === null || k === undefined) throw new Error('storage gone');
      return origGet(k);
    };
    await vi.advanceTimersByTimeAsync(SHOT_DELETE_DELAY_MS + 1);
    expect(t.blobs.has('shot_m')).toBe(true);
  });

  describe('ann/edit (atomic merge onto the latest record)', () => {
    it('applies comment + attached list onto the stored annotation and broadcasts', async () => {
      const t = setup();
      await t.call('ann/save', { annotation: { ...ann('a1'), screenshot: { shotId: 's1', width: 1, height: 1 }, measurements: [meas('m1', 'm-shot')] } });
      // The staged edit carries no shots — stored-only evidence must survive the merge.
      const r = await t.call('ann/edit', {
        pageKey: 'https://a.test/x',
        id: 'a1',
        comment: { text: 'new text', source: 'typed' },
        measurements: [{ ...meas('m1'), desired: 24 }],
      });
      expect(r).toMatchObject({
        ok: true,
        data: {
          id: 'a1',
          comment: { text: 'new text' },
          screenshot: { shotId: 's1' },
          measurements: [{ id: 'm1', desired: 24, shot: { shotId: 'm-shot' } }],
        },
      });
      expect(t.events.at(-1)).toEqual({ type: 'ann/changed', pageKeys: ['https://a.test/x'] });
    });

    it('returns null for a deleted or unknown annotation — an edit never resurrects', async () => {
      const t = setup();
      await t.call('ann/save', { annotation: ann('a1') });
      await t.call('ann/delete', { ids: ['a1'] });
      expect(await t.call('ann/edit', { pageKey: 'https://a.test/x', id: 'a1', comment: { text: 'x', source: 'typed' }, measurements: [] })).toEqual({ ok: true, data: null });
      expect(await t.call('ann/edit', { pageKey: 'https://a.test/x', id: 'ghost', comment: { text: 'x', source: 'typed' }, measurements: [] })).toEqual({ ok: true, data: null });
      expect(t.store.size).toBe(0);
    });
  });

  describe('measure/remove (ownership transfer)', () => {
    it('removes ids from the page record; unknown ids are a no-op', async () => {
      const t = setup();
      await t.call('measure/save', { pageKey: 'https://a.test/x', measurements: [meas('m1'), meas('m2')] });
      expect(await t.call('measure/remove', { pageKey: 'https://a.test/x', ids: ['m1'] })).toEqual({ ok: true });
      const listed = await t.call('measure/list', { pageKey: 'https://a.test/x' });
      expect((listed as { ok: true; data: { id: string }[] }).data.map((x) => x.id)).toEqual(['m2']);
      // Removing the rest (plus ghosts) empties the record.
      expect(await t.call('measure/remove', { pageKey: 'https://a.test/x', ids: ['ghost', 'm2'] })).toEqual({ ok: true });
      expect(t.pageStorageArea.dump()['measure:https://a.test/x']).toBeUndefined();
    });
  });

  describe('screenshot files', () => {
    const installed = { installed: true, binaries: [], models: [] };
    const tabSender = { tab: { id: 5, windowId: 9, url: 'http://127.0.0.1:5173/pricing?x=1' } };

    it('shot/capture saves the PNG via the helper and returns its path', async () => {
      const t = setup();
      t.helper.status.mockResolvedValue(installed as never);
      t.helper.request.mockImplementation(async (r: { relPath: string }) => ({ ok: true, type: 'save-shot', path: `/home/u/.redline/shots/${r.relPath}` }));
      const r = await t.call('shot/capture', { rect: { x: 0, y: 0, width: 10, height: 20 }, dpr: 1 }, tabSender);
      const data = (r as { ok: true; data: { shotId: string; path: string } }).data;
      expect(t.helper.request).toHaveBeenCalledWith({
        type: 'save-shot',
        relPath: expect.stringMatching(new RegExp(`^127\\.0\\.0\\.1-5173/pricing/\\d{8}-\\d{6}-${data.shotId}\\.png$`)),
        pngBase64: 'iVBORw==',
      });
      expect(data.path).toMatch(/^\/home\/u\/\.redline\/shots\/127\.0\.0\.1-5173\/pricing\//);
    });

    it('no helper → no path; a failing write does not fail the capture', async () => {
      const t = setup();
      expect(await t.call('shot/capture', { rect: { x: 0, y: 0, width: 1, height: 1 }, dpr: 1 }, tabSender)).toMatchObject({ ok: true, data: { width: 1 } });
      expect(t.helper.request).not.toHaveBeenCalled();
      t.helper.status.mockResolvedValue(installed as never);
      t.helper.request.mockRejectedValue(new Error('disk full'));
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const r = await t.call('shot/capture', { rect: { x: 0, y: 0, width: 1, height: 1 }, dpr: 1 }, tabSender);
      expect(r).toMatchObject({ ok: true });
      expect((r as { ok: true; data: object }).data).not.toHaveProperty('path');
      warn.mockRestore();
    });

    it('delete removes the saved file after 10 s; undo keeps it', async () => {
      const t = setup();
      t.helper.request.mockResolvedValue({ ok: true, type: 'delete-shots', deleted: 1 });
      const withPath = (id: string, shotId: string): Annotation => ({ ...ann(id, 'https://a.test/x', shotId), screenshot: { shotId, width: 1, height: 1, path: `/home/u/.redline/shots/${shotId}.png` } });
      await t.call('ann/save', { annotation: withPath('a1', 'shot_a') });
      await t.call('ann/save', { annotation: withPath('a2', 'shot_b') });
      const del = await t.call('ann/delete', { ids: ['a1', 'a2'] });
      const deleted = (del as { ok: true; data: { deleted: Annotation[] } }).data.deleted;
      await vi.advanceTimersByTimeAsync(SHOT_DELETE_DELAY_MS - 1);
      expect(t.helper.request).not.toHaveBeenCalled();
      await t.call('ann/restore', { annotations: deleted.filter((a) => a.id === 'a2') });
      await vi.advanceTimersByTimeAsync(2);
      expect(t.helper.request).toHaveBeenCalledTimes(1);
      expect(t.helper.request).toHaveBeenCalledWith({ type: 'delete-shots', paths: ['/home/u/.redline/shots/shot_a.png'] });
    });
  });

  describe('ann/enrich (atomic conditional save)', () => {
    it('applies the enrichment and broadcasts when updatedAt still matches', async () => {
      const t = setup();
      const saved = (await t.call('ann/save', { annotation: ann('a1') })) as { ok: true; data: Annotation };
      const enriched = { ...saved.data, screenshot: { shotId: 's1', width: 1, height: 1 }, updatedAt: 'later' };
      const r = await t.call('ann/enrich', { annotation: enriched, expectUpdatedAt: saved.data.updatedAt });
      expect(r).toMatchObject({ ok: true, data: { id: 'a1', screenshot: { shotId: 's1' } } });
      expect(t.events.at(-1)).toEqual({ type: 'ann/changed', pageKeys: ['https://a.test/x'] });
    });

    it('is a no-op when the record was edited or deleted — never resurrects, never clobbers', async () => {
      const t = setup();
      const saved = (await t.call('ann/save', { annotation: ann('a1') })) as { ok: true; data: Annotation };
      // Concurrent edit lands first.
      const edited = { ...saved.data, comment: { text: 'new text', source: 'typed' as const }, updatedAt: 'edit-ts' };
      await t.call('ann/save', { annotation: edited });
      const stale = { ...saved.data, screenshot: { shotId: 's1', width: 1, height: 1 } };
      const r = await t.call('ann/enrich', { annotation: stale, expectUpdatedAt: saved.data.updatedAt });
      expect(r).toEqual({ ok: true, data: null });
      expect(t.store.get('a1')!.comment.text).toBe('new text'); // the edit survived
      // Concurrent delete lands first — enrich must not bring it back.
      await t.call('ann/delete', { ids: ['a1'] });
      const r2 = await t.call('ann/enrich', { annotation: stale, expectUpdatedAt: 'edit-ts' });
      expect(r2).toEqual({ ok: true, data: null });
      expect(t.store.has('a1')).toBe(false);
    });
  });

  describe('standalone per-page records', () => {
    it('measure/save + measure/list round-trip under measure:<pageKey>, never touching page: records', async () => {
      const t = setup();
      expect(await t.call('measure/list', { pageKey: 'https://a.test/x' })).toEqual({ ok: true, data: [] });
      await t.call('measure/save', { pageKey: 'https://a.test/x', measurements: [meas('m1'), meas('m2')] });
      const listed = await t.call('measure/list', { pageKey: 'https://a.test/x' });
      expect((listed as { ok: true; data: { id: string }[] }).data.map((x) => x.id)).toEqual(['m1', 'm2']);
      expect(t.pageStorageArea.dump()['measure:https://a.test/x']).toMatchObject({ schema: 'redline/measure/v1' });
      expect(t.pageStorageArea.dump()['page:https://a.test/x']).toBeUndefined();
      // Empty list removes the record (explicit clear), and saves reject invalid payloads.
      await t.call('measure/save', { pageKey: 'https://a.test/x', measurements: [] });
      expect(t.pageStorageArea.dump()['measure:https://a.test/x']).toBeUndefined();
      expect(await t.call('measure/save', { pageKey: 'https://a.test/x', measurements: [{ bad: 1 } as never] })).toMatchObject({ ok: false });
    });

    it('guides/set + guides/get round-trip under guides:<pageKey>, validated by serializedGuidesSchema', async () => {
      const t = setup();
      expect(await t.call('guides/get', { pageKey: 'https://a.test/x' })).toEqual({ ok: true, data: null });
      const state = { schema: 'redline/guides/v1' as const, guides: [{ id: 'g1', axis: 'h' as const, position: 120.5 }], visible: true };
      expect(await t.call('guides/set', { pageKey: 'https://a.test/x', state })).toEqual({ ok: true });
      expect(await t.call('guides/get', { pageKey: 'https://a.test/x' })).toEqual({ ok: true, data: state });
      // Invalid stored blob → null; invalid write → error, nothing persisted.
      await t.pageStorageArea.set({ 'guides:bad': { schema: 'wrong' } });
      expect(await t.call('guides/get', { pageKey: 'bad' })).toEqual({ ok: true, data: null });
      expect(await t.call('guides/set', { pageKey: 'https://a.test/x', state: { schema: 'nope' } as never })).toMatchObject({ ok: false });
    });
  });

  it('settings/set merges nested patches and broadcasts', async () => {
    const t = setup();
    const r = await t.call('settings/set', { patch: { voice: { engine: 'chrome', language: 'en' }, pillCorner: 'tl' } });
    expect(r).toMatchObject({ ok: true, data: { pillCorner: 'tl', voice: { engine: 'chrome' }, shortcuts: { pin: 'P' } } });
    expect(t.events.at(-1)).toMatchObject({ type: 'settings/changed', settings: { pillCorner: 'tl' } });
    expect(await t.call('settings/get', {})).toMatchObject({ ok: true, data: { pillCorner: 'tl' } });
  });

  it('site/setEnabled adds and removes origins without duplicates', async () => {
    const t = setup();
    await t.call('site/setEnabled', { origin: 'https://a.test', enabled: true });
    expect(await t.call('site/setEnabled', { origin: 'https://a.test', enabled: true })).toEqual({ ok: true, data: { enabledOrigins: ['https://a.test'] } });
    expect(await t.call('site/setEnabled', { origin: 'https://a.test', enabled: false })).toEqual({ ok: true, data: { enabledOrigins: [] } });
  });

  it('speech calls are scoped to the sender tab (or extension pages)', async () => {
    const t = setup();
    await t.call('speech/start', {}, { tab: { id: 5, windowId: 1 } });
    expect(t.speech.start).toHaveBeenCalledWith(5);
    expect(await t.call('speech/stop', {}, {} as never)).toEqual({ ok: true, data: { text: 'hello' } });
    expect(t.speech.stop).toHaveBeenCalledWith('extension');
  });

  it('opens extension pages', async () => {
    const t = setup();
    await t.call('open/reviews', { pageKey: 'https://a.test/x y' });
    await t.call('open/reviews', {});
    await t.call('open/settings', { section: 'voice' });
    expect(t.opened).toEqual([
      'chrome-extension://abc/reviews.html#page=https%3A%2F%2Fa.test%2Fx%20y',
      'chrome-extension://abc/reviews.html',
      'chrome-extension://abc/options.html#voice',
    ]);
  });

  it('helper/status passes through (installed:false with error)', async () => {
    const t = setup();
    expect(await t.call('helper/status', { refresh: true })).toEqual({ ok: true, data: { installed: false, binaries: [], models: [], error: 'x' } });
    expect(t.helper.status).toHaveBeenCalledWith(true);
  });

  it('listener ignores non-rpc messages and answers rpc asynchronously', async () => {
    const t = setup();
    const respond = vi.fn();
    expect(t.router.listener({ channel: 'other' }, {} as never, respond)).toBe(false);
    expect(t.router.listener({ channel: 'redline/rpc', type: 'settings/get', payload: {} }, {} as never, respond)).toBe(true);
    await vi.waitFor(() => expect(respond).toHaveBeenCalled());
    expect(respond.mock.calls[0]![0]).toMatchObject({ ok: true });
  });
});
