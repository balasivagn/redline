/**
 * Persistence lifecycle for standalone measurement pins: load per page, serialized saves,
 * A→B→A navigation, the pending-load/add race, no writes before the initial load, and undo.
 * rpc is mocked; the "backend" is a per-key map mirroring the service worker's store.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildManualPoints } from '../../../core/measure/capture';
import type { Measurement } from '../../../core/measure/schema';
import { useMeasurements, type MeasurementsApi } from './useMeasurements';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rpcMock = vi.fn();
vi.mock('../../../core/rpc', () => ({
  rpc: (...args: unknown[]) => rpcMock(...args),
  onRedlineEvent: vi.fn(() => () => {}),
}));
vi.mock('../annotation', async (orig) => ({
  ...(await orig<typeof import('../annotation')>()),
  captureShot: vi.fn(),
}));

const A = 'page-A';
const B = 'page-B';

let stored: Map<string, Measurement[]>;
let saves: { pageKey: string; ids: string[] }[];
let api: MeasurementsApi | null;
let root: Root;
let mountEl: HTMLDivElement;
/** Held-open measure/list promises per page key (for pending-load races). */
let pendingLoads: Map<string, (m: Measurement[]) => void>;

function Probe({ pageKey }: { pageKey: string }) {
  api = useMeasurements(pageKey);
  return null;
}

async function render(pageKey: string) {
  await act(async () => {
    root.render(<Probe pageKey={pageKey} />);
  });
}
const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};
const m = (id: string) => ({ ...buildManualPoints({ x: 0, y: 0 }, { x: 1, y: 1 }), id }) as Measurement;

beforeEach(async () => {
  document.body.innerHTML = '';
  stored = new Map();
  saves = [];
  pendingLoads = new Map();
  api = null;
  rpcMock.mockReset().mockImplementation((method: string, payload?: { pageKey?: string; measurements?: Measurement[] }) => {
    if (method === 'measure/list') {
      const key = payload!.pageKey!;
      if (pendingLoads.has(key)) return new Promise<Measurement[]>((r) => pendingLoads.set(key, r));
      return Promise.resolve(stored.get(key) ?? []);
    }
    if (method === 'measure/save') {
      saves.push({ pageKey: payload!.pageKey!, ids: payload!.measurements!.map((x) => x.id) });
      stored.set(payload!.pageKey!, payload!.measurements!);
      return Promise.resolve();
    }
    return Promise.resolve(undefined);
  });
  mountEl = document.createElement('div');
  document.body.appendChild(mountEl);
  root = createRoot(mountEl);
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
});

describe('persistence lifecycle', () => {
  it('loads the persisted list on mount with stable labels in stored order', async () => {
    stored.set(A, [m('m1'), m('m2')]);
    await render(A);
    await flush();
    expect(api!.list.map((x) => x.id)).toEqual(['m1', 'm2']);
    expect(api!.indexOf('m1')).toBe(0);
    expect(api!.indexOf('m2')).toBe(1);
    // An identical load writes nothing back.
    expect(saves).toEqual([]);
  });

  it('add, update and remove persist after the load resolved', async () => {
    stored.set(A, [m('m1')]);
    await render(A);
    await flush();
    act(() => api!.add(m('m2')));
    await flush();
    expect(saves.at(-1)).toEqual({ pageKey: A, ids: ['m1', 'm2'] });
    act(() => api!.update('m2', { desired: 12 }));
    await flush();
    expect(saves.at(-1)!.ids).toEqual(['m1', 'm2']);
    act(() => api!.remove('m1'));
    await flush();
    expect(saves.at(-1)).toEqual({ pageKey: A, ids: ['m2'] });
    expect(stored.get(A)!.map((x) => x.id)).toEqual(['m2']);
  });

  it('writes nothing before the initial load resolves; a pending-load add wins the merge', async () => {
    stored.set(A, [m('m1')]);
    pendingLoads.set(A, () => {});
    await render(A);
    act(() => api!.add(m('m2'))); // pinned while the load is still in flight
    expect(saves).toEqual([]); // no write pre-load — a partial list must not clobber storage
    act(() => pendingLoads.get(A)!([m('m1')]));
    await flush();
    expect(api!.list.map((x) => x.id)).toEqual(['m1', 'm2']); // stored + local, not a wipe
    expect(saves.at(-1)).toEqual({ pageKey: A, ids: ['m1', 'm2'] });
  });

  it('a remove during the pending load beats the loaded copy of the same id', async () => {
    pendingLoads.set(A, () => {});
    await render(A);
    const dup = m('dup');
    act(() => api!.add(dup));
    act(() => api!.remove('dup'));
    act(() => pendingLoads.get(A)!([m('dup'), m('m1')]));
    await flush();
    expect(api!.list.map((x) => x.id)).toEqual(['m1']); // 'dup' stayed removed
  });

  it('A → B → A: each route shows its own persisted pins; leaving a page never deletes its list', async () => {
    stored.set(A, [m('a1')]);
    stored.set(B, [m('b1')]);
    await render(A);
    await flush();
    expect(api!.list.map((x) => x.id)).toEqual(['a1']);

    await render(B);
    await flush();
    expect(api!.list.map((x) => x.id)).toEqual(['b1']);
    // Route change is an in-memory reset — no empty-list save for A.
    expect(saves.filter((s) => s.pageKey === A)).toEqual([]);

    await render(A);
    await flush();
    expect(api!.list.map((x) => x.id)).toEqual(['a1']);
    expect(api!.indexOf('a1')).toBe(0); // labels stable per page across the round trip
  });

  it('a stale load discarded by a route change can never write into the new page', async () => {
    pendingLoads.set(A, () => {});
    await render(A);
    await render(B); // A's load still pending
    await flush();
    expect(api!.list).toEqual([]);
    act(() => pendingLoads.get(A)!([m('a1')])); // late A response arrives
    await flush();
    expect(api!.list).toEqual([]); // belongs to A, not B
    expect(saves).toEqual([]);
  });

  it('a save for the old route still lands under its own key after navigating', async () => {
    stored.set(A, []);
    await render(A);
    await flush();
    act(() => api!.add(m('a1')));
    await render(B);
    await flush();
    act(() => api!.add(m('b1')));
    await flush();
    expect(saves).toEqual([
      { pageKey: A, ids: ['a1'] },
      { pageKey: B, ids: ['b1'] },
    ]);
    expect(stored.get(A)!.map((x) => x.id)).toEqual(['a1']);
  });

  it('a failed load leaves the page read-only — stored pins can never be clobbered', async () => {
    rpcMock.mockImplementation((method: string) => {
      if (method === 'measure/list') return Promise.reject(new Error('sw down'));
      return Promise.resolve(undefined);
    });
    await render(A);
    await flush();
    act(() => api!.add(m('m1')));
    await flush();
    expect(api!.list).toHaveLength(1); // session pin still works in-page
    expect(saves).toEqual([]); // but nothing overwrote storage
  });

  it('clear persists an empty list — distinct from a route-change reset', async () => {
    stored.set(A, [m('m1')]);
    await render(A);
    await flush();
    act(() => api!.clear());
    await flush();
    expect(api!.list).toEqual([]);
    expect(saves.at(-1)).toEqual({ pageKey: A, ids: [] });
    expect(stored.get(A)).toEqual([]);
  });
});

describe('release (ownership transfer to a saved annotation)', () => {
  it('removes released ids and persists; undo cannot resurrect them', async () => {
    stored.set(A, [m('m1'), m('m2')]);
    await render(A);
    await flush();

    act(() => api!.add(m('m3'))); // undoable snapshot: [m1, m2]
    act(() => api!.release(['m1']));
    await flush();
    expect(api!.list.map((x) => x.id)).toEqual(['m2', 'm3']);
    expect(saves.at(-1)).toEqual({ pageKey: A, ids: ['m2', 'm3'] });

    // The undo stack still holds a snapshot containing m1 — a released id must not come back
    // (the annotation owns it now); the rest of the snapshot restores normally.
    act(() => expect(api!.undo()).toBe(true));
    await flush();
    expect(api!.list.map((x) => x.id)).toEqual(['m2']);
    expect(saves.at(-1)).toEqual({ pageKey: A, ids: ['m2'] });
  });

  it('re-adding a released id un-releases it — normal undo applies again', async () => {
    stored.set(A, [m('m1')]);
    await render(A);
    await flush();
    act(() => api!.release(['m1']));
    await flush();
    expect(api!.list).toEqual([]);

    act(() => api!.add(m('m1'))); // e.g. detached back onto the page
    await flush();
    expect(api!.list.map((x) => x.id)).toEqual(['m1']);

    act(() => api!.remove('m1'));
    act(() => expect(api!.undo()).toBe(true));
    expect(api!.list.map((x) => x.id)).toEqual(['m1']);
  });

  it('releasing ids absent from the live list is a no-op — nothing is written', async () => {
    stored.set(A, [m('m1')]);
    await render(A);
    await flush();
    const before = saves.length;
    act(() => api!.release(['not-here']));
    await flush();
    expect(api!.list.map((x) => x.id)).toEqual(['m1']);
    expect(saves.length).toBe(before);
  });
});

describe('undo', () => {
  it('undoes add and remove, persisting each state', async () => {
    stored.set(A, [m('m1')]);
    await render(A);
    await flush();

    act(() => api!.add(m('m2')));
    expect(api!.list.map((x) => x.id)).toEqual(['m1', 'm2']);
    act(() => expect(api!.undo()).toBe(true));
    await flush();
    expect(api!.list.map((x) => x.id)).toEqual(['m1']);
    expect(saves.at(-1)).toEqual({ pageKey: A, ids: ['m1'] });

    act(() => api!.remove('m1'));
    expect(api!.list).toEqual([]);
    act(() => expect(api!.undo()).toBe(true));
    await flush();
    expect(api!.list.map((x) => x.id)).toEqual(['m1']);
    expect(saves.at(-1)).toEqual({ pageKey: A, ids: ['m1'] });

    act(() => expect(api!.undo()).toBe(false)); // stack exhausted
  });
});
