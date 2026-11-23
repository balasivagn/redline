import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RedlineEvent } from '../../core/messages';
import type { Annotation } from '../../core/schema';
import { makeAnnotation } from '../../core/storage/test-helpers';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const eventHandlers = new Set<(e: RedlineEvent) => void>();
vi.mock('../../core/rpc', () => ({
  rpc: vi.fn(),
  onRedlineEvent: vi.fn((h: (e: RedlineEvent) => void) => {
    eventHandlers.add(h);
    return () => eventHandlers.delete(h);
  }),
}));

// Anchor resolution is covered elsewhere; here every annotation resolves detached.
vi.mock('../../core/anchor', () => ({
  resolveAnchor: vi.fn(() => ({ status: 'detached', clientPoint: { x: 0, y: 0 } })),
}));

import { rpc } from '../../core/rpc';
import { usePins, type PinsData } from './hooks';

const mockedRpc = vi.mocked(rpc) as unknown as ReturnType<typeof vi.fn>;

interface PendingList {
  pageKey: string;
  resolve: (list: Annotation[]) => void;
  reject: (e: Error) => void;
}

let host: HTMLElement;
let root: Root;
let container: HTMLDivElement;
let listCalls: PendingList[];
let latest: PinsData | null;
let latestKey: string | null;

function emit(e: RedlineEvent) {
  for (const h of [...eventHandlers]) h(e);
}

function PinsProbe({ pageKey }: { pageKey: string }) {
  latest = usePins(pageKey, host, true);
  return null;
}

async function render(el: React.ReactElement) {
  await act(async () => {
    root.render(el);
  });
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

const anns = (...ids: string[]) => ids.map((id) => makeAnnotation({ id }));

beforeEach(() => {
  listCalls = [];
  latest = null;
  latestKey = null;
  eventHandlers.clear();
  mockedRpc.mockReset();
  mockedRpc.mockImplementation((type: string, payload: { pageKey?: string }) => {
    if (type === 'ann/list') {
      return new Promise<Annotation[]>((resolve, reject) => listCalls.push({ pageKey: payload.pageKey!, resolve, reject }));
    }
    return Promise.reject(new Error(`unexpected rpc ${type}`));
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  host = document.createElement('div');
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  host.remove();
});

describe('usePins', () => {
  it('loads annotations for the current page on mount', async () => {
    await render(<PinsProbe pageKey="http://a.test/one" />);
    expect(listCalls).toHaveLength(1);
    expect(listCalls[0]!.pageKey).toBe('http://a.test/one');
    await act(async () => {
      listCalls[0]!.resolve(anns('a1'));
    });
    await flush();
    expect(latest!.annotations.map((a) => a.id)).toEqual(['a1']);
    expect(latest!.detachedIds.has('a1')).toBe(true);
  });

  it('reloads on ann/changed for the current page and ignores other pages', async () => {
    await render(<PinsProbe pageKey="http://a.test/one" />);
    await act(async () => {
      listCalls[0]!.resolve([]);
    });
    await flush();
    await act(async () => {
      emit({ channel: 'redline/event', type: 'ann/changed', pageKeys: ['http://a.test/other'] });
    });
    expect(listCalls).toHaveLength(1);
    await act(async () => {
      emit({ channel: 'redline/event', type: 'ann/changed', pageKeys: ['http://a.test/one'] });
    });
    expect(listCalls).toHaveLength(2);
    await act(async () => {
      listCalls[1]!.resolve(anns('a1', 'a2'));
    });
    await flush();
    expect(latest!.annotations).toHaveLength(2);
  });

  it('reloads on settings/changed', async () => {
    await render(<PinsProbe pageKey="http://a.test/one" />);
    await act(async () => {
      listCalls[0]!.resolve([]);
    });
    await flush();
    await act(async () => {
      emit({ channel: 'redline/event', type: 'settings/changed', settings: {} as never });
    });
    expect(listCalls).toHaveLength(2);
  });

  it('drops results for a page the user already left', async () => {
    await render(<PinsProbe pageKey="http://a.test/one" />);
    await render(<PinsProbe pageKey="http://a.test/two" />);
    expect(listCalls.map((c) => c.pageKey)).toEqual(['http://a.test/one', 'http://a.test/two']);
    // Page one's list lands after the user left — it must not be applied.
    await act(async () => {
      listCalls[0]!.resolve(anns('a1'));
    });
    await flush();
    expect(latest!.annotations).toEqual([]);
    await act(async () => {
      listCalls[1]!.resolve(anns('b1'));
    });
    await flush();
    expect(latest!.annotations.map((a) => a.id)).toEqual(['b1']);
  });

  it('a stale list started before leaving cannot clobber the fresh list after returning (save → B → back to A)', async () => {
    await render(<PinsProbe pageKey="http://a.test/one" />);
    // R1: in-flight ann/list(A), e.g. issued at mount while the service worker cold-starts.
    const r1 = listCalls[0]!;
    // Navigate to B and back before R1 resolves (SPA round trip inside R1's latency).
    await render(<PinsProbe pageKey="http://a.test/two" />);
    await act(async () => {
      listCalls[1]!.resolve([]);
    });
    await flush();
    await render(<PinsProbe pageKey="http://a.test/one" />);
    // R3: fresh read after returning sees the saved comment.
    await act(async () => {
      listCalls[2]!.resolve(anns('saved'));
    });
    await flush();
    expect(latest!.annotations.map((a) => a.id)).toEqual(['saved']);
    // R1's stale pre-save snapshot lands last — the page key matches again, so a
    // value-based guard lets it wipe the fresh list. Only a generation check survives this.
    await act(async () => {
      r1.resolve([]);
    });
    await flush();
    expect(latest!.annotations.map((a) => a.id)).toEqual(['saved']);
  });

  it('an older same-page read resolving after a newer one cannot revert it', async () => {
    await render(<PinsProbe pageKey="http://a.test/one" />);
    const r1 = listCalls[0]!; // mount read, issued before the save
    await act(async () => {
      emit({ channel: 'redline/event', type: 'ann/changed', pageKeys: ['http://a.test/one'] });
    });
    const r2 = listCalls[1]!; // post-save read
    await act(async () => {
      r2.resolve(anns('saved'));
    });
    await flush();
    expect(latest!.annotations.map((a) => a.id)).toEqual(['saved']);
    await act(async () => {
      r1.resolve([]); // pre-save snapshot resolving last
    });
    await flush();
    expect(latest!.annotations.map((a) => a.id)).toEqual(['saved']);
  });

  it('stays empty when the list call fails, and the next event retries', async () => {
    await render(<PinsProbe pageKey="http://a.test/one" />);
    await act(async () => {
      listCalls[0]!.reject(new Error('background not ready'));
    });
    await flush();
    expect(latest!.annotations).toEqual([]);
    await act(async () => {
      emit({ channel: 'redline/event', type: 'ann/changed', pageKeys: ['http://a.test/one'] });
    });
    await act(async () => {
      listCalls[1]!.resolve(anns('a1'));
    });
    await flush();
    expect(latest!.annotations.map((a) => a.id)).toEqual(['a1']);
  });

  it('manual reload issues a fresh read', async () => {
    await render(<PinsProbe pageKey="http://a.test/one" />);
    await act(async () => {
      listCalls[0]!.resolve([]);
    });
    await flush();
    await act(async () => {
      void latest!.reload();
    });
    expect(listCalls).toHaveLength(2);
    await act(async () => {
      listCalls[1]!.resolve(anns('a1'));
    });
    await flush();
    expect(latest!.annotations.map((a) => a.id)).toEqual(['a1']);
  });
});

describe('usePageKey', () => {
  it('follows navigation via popstate and hashchange', async () => {
    let current = 'http://a.test/one';
    vi.doMock('../../core/page-key', () => ({ pageKeyFor: () => current }));
    vi.resetModules();
    const { usePageKey: isolatedUsePageKey } = await import('./hooks');
    function Probe() {
      latestKey = isolatedUsePageKey();
      return null;
    }
    const c = document.createElement('div');
    document.body.appendChild(c);
    const r = createRoot(c);
    await act(async () => {
      r.render(<Probe />);
    });
    expect(latestKey).toBe('http://a.test/one');
    current = 'http://a.test/two';
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(latestKey).toBe('http://a.test/two');
    current = 'http://a.test/one';
    await act(async () => {
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(latestKey).toBe('http://a.test/one');
    await act(async () => {
      r.unmount();
    });
    c.remove();
  });
});
