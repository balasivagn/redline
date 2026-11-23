import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAnnotation } from './fixtures';

vi.mock('../../core/rpc', () => ({ rpc: vi.fn(), onRedlineEvent: vi.fn(() => () => undefined) }));
vi.mock('../../core/export', () => ({
  toMarkdown: vi.fn((a: unknown[]) => `MD(${a.length})`),
  toExportDocument: vi.fn((a: unknown[]) => ({ schema: 'redline/export/v1', pages: [], count: a.length })),
  buildBundle: vi.fn(),
}));

import { rpc } from '../../core/rpc';
import {
  bundleFileName,
  copiedMessage,
  dataUrlToBlob,
  defaultScope,
  effectiveScope,
  formatAnnotations,
  loadSiteAnnotations,
  resolveScope,
} from './copy';

const a1 = makeAnnotation({ id: 'a1', number: 1 });
const a2 = makeAnnotation({ id: 'a2', number: 2 });
const a3 = makeAnnotation({ id: 'a3', number: 3 });
const list = [a1, a2, a3];

describe('copy scope resolution', () => {
  it('selected keeps list order and only selected ids', async () => {
    expect(await resolveScope('selected', { annotations: list, selectedIds: new Set(['a3', 'a1']) })).toEqual([a1, a3]);
  });

  it('page returns everything shown', async () => {
    expect(await resolveScope('page', { annotations: list, selectedIds: new Set(['a1']) })).toEqual(list);
  });

  it('all without a site returns nothing', async () => {
    expect(await resolveScope('all', { annotations: list, selectedIds: new Set() })).toEqual([]);
  });

  it('default / effective scope fall back when nothing is selected', () => {
    expect(defaultScope(0)).toBe('page');
    expect(defaultScope(2)).toBe('selected');
    expect(effectiveScope('selected', 0)).toBe('page');
    expect(effectiveScope('selected', 2)).toBe('selected');
    expect(effectiveScope('all', 0)).toBe('all');
    expect(effectiveScope(null, 1)).toBe('selected');
  });
});

describe('loadSiteAnnotations', () => {
  const origin = 'http://localhost:3000';
  beforeEach(() => {
    vi.mocked(rpc).mockReset();
  });

  it('all fetches only pages on the exact origin, including its port', async () => {
    vi.mocked(rpc).mockImplementation((async (type: string) => {
      if (type === 'ann/listAll') return [
        { pageKey: 'k1', origin },
        { pageKey: 'k2', origin },
        { pageKey: 'k3', origin: 'http://localhost:3001' },
        { pageKey: 'k4', origin: 'https://localhost:3000' },
      ];
      if (type === 'ann/listPages') return [a1, a2];
      throw new Error(type);
    }) as never);
    expect(await resolveScope('all', { annotations: [], selectedIds: new Set(), siteOrigin: origin })).toEqual([a1, a2]);
    expect(rpc).toHaveBeenLastCalledWith('ann/listPages', { pageKeys: ['k1', 'k2'] });
  });

  it('intersects checked keys with the site pages', async () => {
    vi.mocked(rpc)
      .mockResolvedValueOnce([{ pageKey: 'k1', origin }, { pageKey: 'k2', origin }, { pageKey: 'k3', origin: 'https://other.test' }] as never)
      .mockResolvedValueOnce([a2] as never);
    expect(await loadSiteAnnotations(origin, new Set(['k2', 'k3']))).toEqual([a2]);
    expect(rpc).toHaveBeenLastCalledWith('ann/listPages', { pageKeys: ['k2'] });
  });

  it('skips the second call when there are no pages', async () => {
    vi.mocked(rpc).mockResolvedValueOnce([] as never);
    expect(await loadSiteAnnotations(origin)).toEqual([]);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

describe('formatting helpers', () => {
  it('formats markdown and pretty JSON', () => {
    expect(formatAnnotations(list, 'markdown')).toBe('MD(3)');
    const json = formatAnnotations(list, 'json');
    expect(json).toContain('\n  "schema"');
    expect(JSON.parse(json).count).toBe(3);
  });

  it('builds the toast text', () => {
    expect(copiedMessage(3, 'markdown')).toBe('Copied 3 comments as Markdown');
    expect(copiedMessage(1, 'json')).toBe('Copied 1 comment as JSON');
  });

  it('names the bundle by local date', () => {
    expect(bundleFileName(new Date(2026, 10, 3, 9, 5))).toBe('redline-2026-11-03.zip');
  });

  it('decodes data URLs to blobs', async () => {
    const blob = dataUrlToBlob('data:image/png;base64,iVBORw0K');
    expect(blob.type).toBe('image/png');
    expect(Array.from(new Uint8Array(await blob.arrayBuffer()))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
  });
});
