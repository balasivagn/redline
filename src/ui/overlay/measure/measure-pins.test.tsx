/**
 * Coverage for on-page measurement evidence: draft measurements (created via the comment box or
 * loaded from an opened finding) must render immediately, edits/removals must route to the store
 * that owns the id, and the editor card must not leak desired-value state between measurements.
 * happy-dom + controlled geometry; rpc and the screenshot transport are mocked.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildAnchor } from '../../../core/anchor';
import { captureDom, capturePage } from '../../../core/capture';
import { buildInspect, buildManualPoints } from '../../../core/measure/capture';
import type { Measurement } from '../../../core/measure/schema';
import type { Annotation } from '../../../core/schema';
import { pageKeyFor } from '../../../core/page-key';
import { DEFAULT_SETTINGS } from '../../../core/settings';
import { buildAnnotation } from '../annotation';
import { Overlay } from '../Overlay';
import { MeasurePins, mergeMeasurements } from './MeasurePins';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rpcMock = vi.fn();
vi.mock('../../../core/rpc', () => ({
  rpc: (...args: unknown[]) => rpcMock(...args),
  onRedlineEvent: vi.fn(() => () => {}),
}));
const captureShotMock = vi.fn();
vi.mock('../annotation', async (orig) => ({
  ...(await orig<typeof import('../annotation')>()),
  captureShot: (...args: unknown[]) => captureShotMock(...args),
}));

function setBox(el: Element, x: number, y: number, width: number, height: number) {
  (el as HTMLElement).getBoundingClientRect = () =>
    ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON() {} }) as DOMRect;
}

let host: HTMLDivElement;
let mount: HTMLDivElement;
let root: Root;
let annotations: Annotation[];
/** Per-page standalone measurement store, mirroring the service worker. */
let stored: Map<string, Measurement[]>;

function makeAnnotation(el: Element, ms: Measurement[], number: number): Annotation {
  const { anchor } = buildAnchor({ kind: 'pin', element: el, clientPoint: { x: 5, y: 5 } });
  const a = buildAnnotation({
    id: `ann-${number}`,
    now: new Date().toISOString(),
    pageKey: pageKeyFor(location.href),
    page: capturePage(),
    anchor,
    dom: captureDom(el),
    text: `note ${number}`,
    source: 'typed',
    measurements: ms,
  });
  return { ...a, number };
}

async function mountOverlay() {
  mount = document.createElement('div');
  host.appendChild(mount);
  root = createRoot(mount);
  await act(async () => {
    root.render(<Overlay host={host} onClose={() => {}} />);
  });
}

const clickAt = (scope: ParentNode, pred: (b: Element) => boolean) => {
  const el = [...scope.querySelectorAll('button, input')].find(pred);
  if (!el) throw new Error('element not found');
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
  });
  return el;
};
const chip = (n: number) => [...mount.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith(`Measurement ${n}:`));
const clickPage = (x: number, y: number) =>
  act(() => {
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y, button: 0 }));
  });
const dialog = () => mount.querySelector('[role="dialog"]');
const desiredInput = () => mount.querySelector('input[aria-label="Desired value in CSS px"]') as HTMLInputElement | null;
function setField(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function typeDesired(value: string) {
  const input = desiredInput();
  if (!input) throw new Error('desired input not found');
  setField(input, value);
}
function typeComment(value: string) {
  const ta = mount.querySelector('textarea[aria-label="Comment text"]') as HTMLTextAreaElement | null;
  if (!ta) throw new Error('comment textarea not found');
  setField(ta, value);
}
const escKey = () =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
/** Annotations persisted via ann/save (creates) and ann/edit (edits, merged like the repo). */
const savedAnnotations = () =>
  rpcMock.mock.calls
    .filter((c) => c[0] === 'ann/save' || c[0] === 'ann/edit')
    .map((c) => {
      if (c[0] === 'ann/save') return (c[1] as { annotation: Annotation }).annotation;
      const p = c[1] as { id: string; comment: Annotation['comment']; measurements: Measurement[] };
      return {
        ...((annotations.find((x) => x.id === p.id) ?? { id: p.id }) as Annotation),
        comment: p.comment,
        measurements: p.measurements.length ? p.measurements : undefined,
      } as Annotation;
    });
const editCalls = () => rpcMock.mock.calls.filter((c) => c[0] === 'ann/edit').map((c) => c[1] as { pageKey: string; id: string; comment: Annotation['comment']; measurements: Measurement[] });
const removeCalls = () => rpcMock.mock.calls.filter((c) => c[0] === 'measure/remove').map((c) => c[1] as { pageKey: string; ids: string[] });
const measureSaves = () => rpcMock.mock.calls.filter((c) => c[0] === 'measure/save').map((c) => c[1] as { pageKey: string; measurements: Measurement[] });

beforeEach(() => {
  document.body.innerHTML = '';
  host = document.createElement('div');
  document.body.appendChild(host);
  annotations = [];
  stored = new Map();
  captureShotMock.mockReset().mockResolvedValue({ shotId: 's1', width: 10, height: 10 });
  rpcMock.mockReset().mockImplementation((method: string, payload?: { pageKey?: string; measurements?: Measurement[]; ids?: string[] }) => {
    if (method === 'settings/get') return Promise.resolve(DEFAULT_SETTINGS);
    if (method === 'ann/list') return Promise.resolve(annotations);
    if (method === 'ann/save') {
      const a = (payload as unknown as { annotation: Annotation }).annotation;
      annotations = [...annotations.filter((x) => x.id !== a.id), a];
      return Promise.resolve(a);
    }
    if (method === 'ann/enrich') {
      const { annotation, expectUpdatedAt } = payload as unknown as { annotation: Annotation; expectUpdatedAt: string };
      const cur = annotations.find((x) => x.id === annotation.id);
      if (!cur || cur.updatedAt !== expectUpdatedAt) return Promise.resolve(null);
      annotations = annotations.map((x) => (x.id === annotation.id ? annotation : x));
      return Promise.resolve(annotation);
    }
    // A per-page map mirroring the service worker's standalone store.
    if (method === 'measure/list') return Promise.resolve([...(stored.get(payload!.pageKey!) ?? [])]);
    if (method === 'measure/save') {
      stored.set(payload!.pageKey!, [...payload!.measurements!]);
      return Promise.resolve();
    }
    if (method === 'measure/remove') {
      const key = payload!.pageKey!;
      const wanted = new Set(payload!.ids!);
      stored.set(key, (stored.get(key) ?? []).filter((x) => !wanted.has(x.id)));
      return Promise.resolve();
    }
    // Mirrors repo.edit: apply onto the latest stored record, never resurrect a deleted one.
    if (method === 'ann/edit') {
      const p = payload as unknown as { pageKey: string; id: string; comment: Annotation['comment']; measurements: Measurement[] };
      const cur = annotations.find((x) => x.id === p.id);
      if (!cur) return Promise.resolve(null);
      const byId = new Map((cur.measurements ?? []).map((x) => [x.id, x]));
      const merged: Annotation = { ...cur, comment: p.comment, updatedAt: 'edit-ts' };
      if (p.measurements.length) {
        merged.measurements = p.measurements.map((x) => {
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
      annotations = annotations.map((x) => (x.id === p.id ? merged : x));
      return Promise.resolve(merged);
    }
    return Promise.resolve(undefined);
  });
});

afterEach(() => {
  act(() => root?.unmount());
  host.remove();
  document.body.innerHTML = '';
});

async function openFinding() {
  const pin = [...mount.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith('Comment '));
  if (!pin) throw new Error('pin not rendered');
  await act(async () => {
    pin.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
  });
}

describe('mergeMeasurements', () => {
  it('unions session + draft, dedupes by id with the draft copy winning', () => {
    const s1 = buildManualPoints({ x: 0, y: 0 }, { x: 1, y: 1 });
    const s2 = buildManualPoints({ x: 0, y: 0 }, { x: 2, y: 2 });
    const d2 = { ...s2, desired: 42 } as Measurement;
    const d3 = buildManualPoints({ x: 0, y: 0 }, { x: 3, y: 3 });
    const merged = mergeMeasurements([s1, s2], [d2, d3]);
    expect(merged.map((m) => m.id)).toEqual([s1.id, s2.id, d3.id]);
    expect(merged[1]).toBe(d2); // edited draft copy, not the stale session one
    const session = [s1];
    expect(mergeMeasurements(session, [])).toBe(session); // empty draft → session as-is
  });
});

describe('evidence rendered for the open draft', () => {
  it('a measurement pinned from inside the comment box renders immediately and returns to the intact editor', async () => {
    const el = document.createElement('div');
    el.id = 'tgt';
    document.body.appendChild(el);
    setBox(el, 50, 50, 100, 40);
    annotations.push(makeAnnotation(el, [], 1));
    await mountOverlay();
    await openFinding();
    typeComment('keep this text');

    // 📏 Measure inside the comment box → box suspends (mounted but inert/hidden).
    clickAt(mount, (b) => b.textContent?.includes('📏') ?? false);
    expect(dialog()?.hasAttribute('inert')).toBe(true);

    clickAt(mount, (b) => b.textContent?.includes('Point pair') ?? false);
    clickPage(20, 20);
    clickPage(60, 80);

    // Regression: previously only session pins rendered, so this evidence was invisible.
    expect(chip(1)).toBeTruthy();
    expect(mount.querySelector('svg')).toBeTruthy(); // frozen guides on the page

    // Completed pin returns to the intact editor — mounted again, unsuspended, text preserved.
    expect(dialog()?.hasAttribute('inert')).toBe(false);
    expect((mount.querySelector('textarea[aria-label="Comment text"]') as HTMLTextAreaElement).value).toBe('keep this text');
    expect([...mount.querySelectorAll('button')].some((b) => b.textContent?.includes('Point pair'))).toBe(false);
  });

  it('a saved finding’s measurements render while the finding is open', async () => {
    const el = document.createElement('div');
    el.id = 'tgt';
    document.body.appendChild(el);
    setBox(el, 50, 50, 100, 40);
    const m1 = buildManualPoints({ x: 10, y: 10 }, { x: 40, y: 50 });
    const m2 = buildManualPoints({ x: 100, y: 100 }, { x: 140, y: 120 });
    annotations.push(makeAnnotation(el, [m1, m2], 1));
    await mountOverlay();

    expect(chip(1)).toBeFalsy(); // nothing leaks onto the page before opening
    await openFinding();
    expect(chip(1)).toBeTruthy();
    expect(chip(2)).toBeTruthy();
  });
});

describe('ownership routing', () => {
  it('Escape closes a measurement card without cancelling typed comment text', async () => {
    const m = buildManualPoints({ x: 10, y: 10 }, { x: 40, y: 50 });
    await setupFindingWith([m]);
    typeComment('preserve this draft');
    clickAt(mount, (b) => b === chip(1));
    expect(desiredInput()).toBeTruthy();
    act(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(desiredInput()).toBeNull();
    expect((mount.querySelector('textarea[aria-label="Comment text"]') as HTMLTextAreaElement).value).toBe('preserve this draft');
  });
  async function setupFindingWith(ms: Measurement[]) {
    const el = document.createElement('div');
    el.id = 'tgt';
    document.body.appendChild(el);
    setBox(el, 50, 50, 100, 40);
    annotations.push(makeAnnotation(el, ms, 1));
    await mountOverlay();
    await openFinding();
  }

  it('editing a desired value on a saved measurement patches the draft, never the stored finding', async () => {
    const m1 = buildManualPoints({ x: 10, y: 10 }, { x: 40, y: 50 });
    await setupFindingWith([m1]);

    clickAt(mount, (b) => b === chip(1));
    typeDesired('24');
    expect(annotations[0]!.measurements![0]!.desired).toBeUndefined(); // stored copy untouched pre-save

    clickAt(mount, (b) => b.textContent === 'Save');
    await act(async () => {});
    const saved = savedAnnotations();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.measurements).toHaveLength(1);
    expect(saved[0]!.measurements![0]!.id).toBe(m1.id);
    expect(saved[0]!.measurements![0]!.desired).toBe(24);
  });

  it('removing a draft measurement keeps it off the saved finding but on the page', async () => {
    const m1 = buildManualPoints({ x: 10, y: 10 }, { x: 40, y: 50 });
    const m2 = buildManualPoints({ x: 100, y: 100 }, { x: 140, y: 120 });
    await setupFindingWith([m1, m2]);

    clickAt(mount, (b) => b === chip(2));
    clickAt(mount, (b) => b.textContent === 'Delete');
    expect(chip(2)).toBeTruthy(); // detached, still visible as session evidence

    clickAt(mount, (b) => b.textContent === 'Save');
    await act(async () => {});
    const saved = savedAnnotations();
    expect(saved[0]!.measurements!.map((m) => m.id)).toEqual([m1.id]);
  });

  it('a cancelled edit leaves the stored finding’s measurements untouched', async () => {
    const m1 = buildManualPoints({ x: 10, y: 10 }, { x: 40, y: 50 });
    await setupFindingWith([m1]);
    clickAt(mount, (b) => b === chip(1));
    clickAt(mount, (b) => b.textContent === 'Delete');
    clickAt(mount, (b) => b.getAttribute('aria-label') === 'Cancel');
    await act(async () => {});
    expect(savedAnnotations()).toHaveLength(0);
    expect(annotations[0]!.measurements).toHaveLength(1);
    expect(chip(1)).toBeTruthy(); // detached pin survives as session evidence
  });
});

describe('comment-box measure flow — Esc and cancel', () => {
  async function setupMeasuring(text = 'keep me') {
    const el = document.createElement('div');
    el.id = 'tgt';
    document.body.appendChild(el);
    setBox(el, 50, 50, 100, 40);
    annotations.push(makeAnnotation(el, [], 1));
    await mountOverlay();
    await openFinding();
    typeComment(text);
    clickAt(mount, (b) => b.textContent?.includes('📏') ?? false);
  }

  it('Esc while measuring exits the measure flow without cancelling the finding', async () => {
    await setupMeasuring();
    escKey();
    // Regression: the box's own Esc handler raced and cancelled the whole edit.
    expect(dialog()).toBeTruthy();
    expect(dialog()?.hasAttribute('inert')).toBe(false);
    expect((mount.querySelector('textarea[aria-label="Comment text"]') as HTMLTextAreaElement).value).toBe('keep me');
    expect(savedAnnotations()).toHaveLength(0);
  });

  it('Esc with a pending pick clears the pick first, then exits measuring', async () => {
    await setupMeasuring();
    clickAt(mount, (b) => b.textContent?.includes('Point pair') ?? false);
    clickPage(10, 10); // first endpoint pending
    escKey(); // consumed by MeasureLayer — clears pending point, still measuring
    expect(dialog()?.hasAttribute('inert')).toBe(true);
    escKey(); // now exits to the intact editor
    expect(dialog()?.hasAttribute('inert')).toBe(false);
    expect(dialog()).toBeTruthy();
  });

  it('cancel restores in-box measurements to the page as session evidence', async () => {
    await setupMeasuring();
    clickAt(mount, (b) => b.textContent?.includes('Point pair') ?? false);
    clickPage(20, 20);
    clickPage(60, 80);
    expect(chip(1)).toBeTruthy();

    clickAt(mount, (b) => b.getAttribute('aria-label') === 'Cancel');
    // Regression: cancelEdit cleared the draft before the restore effect ran — evidence vanished.
    expect(chip(1)).toBeTruthy(); // still on the page, now a session pin

    await openFinding();
    expect([...mount.querySelectorAll('button')].some((b) => b.textContent?.includes('Attach ▸ 1'))).toBe(true);
  });
});

describe('save across navigation', () => {
  it('a save in flight during an SPA route change keeps its original page key and can’t clobber the next draft', async () => {
    const oldKey = pageKeyFor(location.href);
    const oldHref = location.href;
    let resolveSave!: (v?: unknown) => void;
    rpcMock.mockImplementation((method: string) => {
      if (method === 'settings/get') return Promise.resolve(DEFAULT_SETTINGS);
      if (method === 'ann/list') return Promise.resolve(annotations);
      if (method === 'ann/save') return new Promise((r) => (resolveSave = r));
      return Promise.resolve(undefined);
    });

    const el = document.createElement('div');
    el.id = 'tgt';
    document.body.appendChild(el);
    setBox(el, 50, 50, 100, 40);
    (document as { elementsFromPoint?: (x: number, y: number) => Element[] }).elementsFromPoint = () => [el];

    await mountOverlay();
    clickAt(mount, (b) => b.getAttribute('aria-label')?.startsWith('Redline:') ?? false); // expand
    clickAt(mount, (b) => b.getAttribute('aria-label') === 'Pin');
    clickPage(60, 60); // new draft on route A
    typeComment('fix A');
    clickAt(mount, (b) => b.textContent?.includes('📏') ?? false);
    clickAt(mount, (b) => b.textContent?.includes('Point pair') ?? false);
    clickPage(20, 20);
    clickPage(60, 80); // measurement A: dx=40, dy=60

    clickAt(mount, (b) => b.textContent === 'Save');
    // ann/save is dispatched synchronously now — the held promise just models a slow write.
    await act(async () => {});
    expect(rpcMock.mock.calls.some((c) => c[0] === 'ann/save')).toBe(true);

    // SPA navigation while ann/save is still pending.
    await act(async () => {
      window.history.pushState({}, '', '/next');
      window.dispatchEvent(new Event('popstate'));
    });
    expect(dialog()).toBeFalsy(); // route A's draft was dropped by the route change

    // A new draft on route B, with its own measurement evidence.
    clickPage(60, 60);
    typeComment('fix B');
    clickAt(mount, (b) => b.textContent?.includes('📏') ?? false);
    clickAt(mount, (b) => b.textContent?.includes('Point pair') ?? false);
    clickPage(200, 200);
    clickPage(300, 350); // measurement B: dx=100, dy=150
    const dialogB = dialog();
    expect(dialogB).toBeTruthy();

    await act(async () => {
      resolveSave(undefined);
      await new Promise((r) => setTimeout(r, 0));
    });

    const saved = savedAnnotations();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.pageKey).toBe(oldKey); // frozen origin, not the new route
    expect(saved[0]!.page.url).toBe(oldHref);
    expect(saved[0]!.comment.text).toBe('fix A');
    // Route B's staged measurement must not leak into route A's saved finding.
    expect(saved[0]!.measurements).toHaveLength(1);
    const m = saved[0]!.measurements![0]!;
    if (m.kind !== 'manual-points') throw new Error(`expected manual-points, got ${m.kind}`);
    expect(m.observed).toEqual({ dx: 40, dy: 60, distance: Math.hypot(40, 60) });
    // And the late save must not have closed or cleared route B's draft.
    expect(dialog()).toBeTruthy();
    expect((mount.querySelector('textarea[aria-label="Comment text"]') as HTMLTextAreaElement).value).toBe('fix B');
    expect(chip(1)).toBeTruthy(); // B's measurement still staged on its draft
  });
});

describe('text-first save', () => {
  // The framework probe times out at ~150 ms without a MAIN-world answer — enrichment starts
  // its deferred screenshot only after that settles.
  const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 220)); });

  /** Mock store: ann/save + ann/enrich honour the updatedAt version guard like the real repo. */
  function installStoreMock() {
    rpcMock.mockImplementation((method: string, payload: unknown) => {
      if (method === 'settings/get') return Promise.resolve(DEFAULT_SETTINGS);
      if (method === 'ann/list') return Promise.resolve(annotations);
      if (method === 'measure/list') return Promise.resolve([]);
      if (method === 'ann/save') {
        const a = (payload as { annotation: Annotation }).annotation;
        annotations = [...annotations.filter((x) => x.id !== a.id), a];
        return Promise.resolve(a);
      }
      if (method === 'ann/enrich') {
        const { annotation, expectUpdatedAt } = payload as { annotation: Annotation; expectUpdatedAt: string };
        const cur = annotations.find((x) => x.id === annotation.id);
        if (!cur || cur.updatedAt !== expectUpdatedAt) return Promise.resolve(null);
        annotations = annotations.map((x) => (x.id === annotation.id ? annotation : x));
        return Promise.resolve(annotation);
      }
      return Promise.resolve(undefined);
    });
  }

  async function pinDraft(text = 'fix it') {
    const el = document.createElement('div');
    el.id = 'tgt';
    document.body.appendChild(el);
    setBox(el, 50, 50, 100, 40);
    (document as { elementsFromPoint?: (x: number, y: number) => Element[] }).elementsFromPoint = () => [el];
    await mountOverlay();
    clickAt(mount, (b) => b.getAttribute('aria-label')?.startsWith('Redline:') ?? false); // expand
    clickAt(mount, (b) => b.getAttribute('aria-label') === 'Pin');
    clickPage(60, 60);
    typeComment(text);
  }

  it('dispatches ann/save synchronously — the text is durable while the screenshot is still pending', async () => {
    installStoreMock();
    let resolveShot!: (v: { shotId: string; width: number; height: number }) => void;
    captureShotMock.mockImplementation(() => new Promise((r) => (resolveShot = r)));
    await pinDraft();
    clickAt(mount, (b) => b.getAttribute('aria-label') === 'No screenshot'); // turn 📷 on
    clickAt(mount, (b) => b.textContent === 'Save');

    // Regression: the write was dispatched inside the click, before any await — a pending
    // screenshot can no longer strand the comment.
    const saved = savedAnnotations();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.comment.text).toBe('fix it');
    expect(saved[0]!.screenshot).toBeUndefined();
    expect(annotations).toHaveLength(1);

    // The deferred capture starts and stays pending — the annotation already exists.
    await tick();
    expect(captureShotMock).toHaveBeenCalled();
    expect(annotations[0]!.screenshot).toBeUndefined();

    // Enrichment lands through the conditional save once the shot resolves.
    await act(async () => {
      resolveShot({ shotId: 'shot_late', width: 10, height: 10 });
      await new Promise((r) => setTimeout(r, 0));
    });
    await tick();
    expect(annotations[0]!.screenshot?.shotId).toBe('shot_late');
    expect(annotations[0]!.comment.text).toBe('fix it');
    expect(savedAnnotations()).toHaveLength(1); // enrichment used ann/enrich, not a blind re-save
  });

  it('a hard navigation right after Save loses only the enrichment, never the text', async () => {
    installStoreMock();
    let resolveShot!: (v: { shotId: string; width: number; height: number }) => void;
    captureShotMock.mockImplementation(() => new Promise((r) => (resolveShot = r)));
    await pinDraft();
    clickAt(mount, (b) => b.getAttribute('aria-label') === 'No screenshot');
    clickAt(mount, (b) => b.textContent === 'Save');
    const saved = savedAnnotations();
    expect(saved[0]!.comment.text).toBe('fix it');
    await tick(); // the deferred capture is now in flight on the original route
    expect(captureShotMock).toHaveBeenCalled();

    await act(async () => {
      window.history.pushState({}, '', '/elsewhere');
      window.dispatchEvent(new Event('popstate'));
    });
    await act(async () => {
      resolveShot({ shotId: 'wrong_route', width: 10, height: 10 });
      await new Promise((r) => setTimeout(r, 0));
    });
    await tick();
    // Text durable; the late shot was discarded (it would have been the new route's pixels).
    const a = annotations.find((x) => x.id === saved[0]!.id)!;
    expect(a.comment.text).toBe('fix it');
    expect(a.screenshot?.shotId).not.toBe('wrong_route');
  });

  it('the atomic enrich skips a record edited or deleted after the first save', async () => {
    installStoreMock();
    let resolveShot!: (v: { shotId: string; width: number; height: number }) => void;
    captureShotMock.mockImplementation(() => new Promise((r) => (resolveShot = r)));
    await pinDraft();
    clickAt(mount, (b) => b.getAttribute('aria-label') === 'No screenshot');
    clickAt(mount, (b) => b.textContent === 'Save');
    const savedId = savedAnnotations()[0]!.id;
    await tick();
    expect(captureShotMock).toHaveBeenCalled();

    // A concurrent edit lands first — enrichment must not clobber it.
    annotations = annotations.map((x) =>
      x.id === savedId ? { ...x, comment: { text: 'edited meanwhile', source: 'typed' as const }, updatedAt: 'edit-ts' } : x,
    );
    await act(async () => {
      resolveShot({ shotId: 'stale_shot', width: 10, height: 10 });
      await new Promise((r) => setTimeout(r, 0));
    });
    await tick();
    const after = annotations.find((x) => x.id === savedId)!;
    expect(after.comment.text).toBe('edited meanwhile');
    expect(after.screenshot).toBeUndefined();

    // And a deleted record is never resurrected by a late enrich.
    annotations = annotations.filter((x) => x.id !== savedId);
    const callsBefore = rpcMock.mock.calls.filter((c) => c[0] === 'ann/enrich').length;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(annotations.find((x) => x.id === savedId)).toBeUndefined();
    expect(rpcMock.mock.calls.filter((c) => c[0] === 'ann/enrich').length).toBe(callsBefore); // already settled, nothing pending
  });
});

describe('MeasureCard keying', () => {
  it('desired-value state does not leak when switching between measurement cards', () => {
    const m1 = { ...buildManualPoints({ x: 0, y: 0 }, { x: 5, y: 5 }), desired: 10 } as Measurement;
    const m2 = buildManualPoints({ x: 20, y: 20 }, { x: 30, y: 30 });
    const list = [m1, m2];
    mount = document.createElement('div');
    host.appendChild(mount);
    root = createRoot(mount);
    act(() => {
      root.render(<MeasurePins measurements={list} indexOf={(id) => list.findIndex((m) => m.id === id)} onUpdate={() => {}} onRemove={() => {}} />);
    });

    clickAt(mount, (b) => b === chip(1));
    expect(desiredInput()?.value).toBe('10');
    clickAt(mount, (b) => b === chip(2)); // straight M1 → M2, same card slot
    expect(desiredInput()?.value).toBe(''); // regression: previously still '10'
  });
});

describe('session pins still route to the session store', () => {
  it('update + remove work on a toolbar-mode measurement pin', async () => {
    await mountOverlay();
    clickAt(mount, (b) => b.getAttribute('aria-label')?.startsWith('Redline:') ?? false); // expand
    clickAt(mount, (b) => b.getAttribute('aria-label') === 'Measure');
    clickAt(mount, (b) => b.textContent?.includes('Point pair') ?? false);
    clickPage(20, 20);
    clickPage(60, 80);
    expect(chip(1)).toBeTruthy();

    clickAt(mount, (b) => b === chip(1));
    typeDesired('33');
    clickAt(mount, (b) => b === chip(1)); // close
    clickAt(mount, (b) => b === chip(1)); // reopen — value came from the store, not card state
    expect(desiredInput()?.value).toBe('33');

    clickAt(mount, (b) => b.textContent === 'Delete');
    expect(chip(1)).toBeFalsy();
  });
});

/** Pin one manual point-pair measurement via the toolbar Measure mode. */
async function pinSessionMeasurement() {
  const pointPair = [...mount.querySelectorAll('button')].find((b) => b.textContent?.includes('Point pair'));
  if (pointPair) act(() => pointPair.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
  else {
    clickAt(mount, (b) => b.getAttribute('aria-label')?.startsWith('Redline:') ?? false); // expand
    clickAt(mount, (b) => b.getAttribute('aria-label') === 'Measure');
    clickAt(mount, (b) => b.textContent?.includes('Point pair') ?? false);
  }
  clickPage(20, 20);
  clickPage(60, 80);
}

const keyNow = () => pageKeyFor(location.href);
const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};
// The framework probe times out at ~150 ms without a MAIN-world answer — enrichment awaits it.
const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 220)); });
const attachToggle = () => clickAt(mount, (b) => b.textContent?.includes('Attach ▸') ?? false);
const attachFirst = () => {
  const row = mount.querySelector('[aria-label="Session measurements to attach"] button');
  if (!row) throw new Error('attach row not found');
  act(() => row.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })));
};
const navigate = async (path: string) => {
  await act(async () => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new Event('popstate'));
  });
  await flush();
};

describe('durable staging — attach keeps the standalone pin until save lands', () => {
  async function setupFindingWithSessionPin() {
    const el = document.createElement('div');
    el.id = 'tgt';
    document.body.appendChild(el);
    setBox(el, 50, 50, 100, 40);
    annotations.push(makeAnnotation(el, [], 1));
    await mountOverlay();
    await pinSessionMeasurement();
    await openFinding();
    attachToggle();
    attachFirst();
  }

  it('staged pins stay durable across an unsaved SPA A→B→A trip', async () => {
    await setupFindingWithSessionPin();
    const keyA = keyNow();
    const home = location.pathname;
    const pinId = stored.get(keyA)![0]!.id;
    // Regression: attach used to persist the removal immediately — the pin was lost when the
    // draft never saved. The standalone record must be untouched until the save lands.
    expect(stored.get(keyA)!.map((x) => x.id)).toEqual([pinId]);
    expect(measureSaves().filter((s) => s.pageKey === keyA).at(-1)!.measurements.map((x) => x.id)).toEqual([pinId]);
    // Hidden from the attach list while staged (dedupe), still rendered as evidence.
    expect(mount.querySelector('[aria-label="Session measurements to attach"]')).toBeFalsy();
    expect(chip(1)).toBeTruthy();

    await navigate('/away');
    expect(chip(1)).toBeFalsy(); // route B has no pins, and the draft is gone
    expect(stored.get(keyA)!.map((x) => x.id)).toEqual([pinId]); // A's record survived

    await navigate(home);
    expect(stored.get(keyA)!.map((x) => x.id)).toEqual([pinId]);
    expect(chip(1)).toBeTruthy(); // reloaded as a standalone session pin
  });

  it('a successful save transfers ownership — the standalone copy is removed route-safely', async () => {
    await setupFindingWithSessionPin();
    const keyA = keyNow();
    const pinId = stored.get(keyA)![0]!.id;
    clickAt(mount, (b) => b.textContent === 'Save');
    await flush();
    expect(editCalls()).toHaveLength(1);
    expect(editCalls()[0]!.measurements.map((x) => x.id)).toEqual([pinId]);
    expect(removeCalls()).toEqual([{ pageKey: keyA, ids: [pinId] }]);
    expect(stored.get(keyA) ?? []).toEqual([]);
    expect(annotations[0]!.measurements!.map((x) => x.id)).toEqual([pinId]);
    expect(chip(1)).toBeFalsy(); // the annotation owns the evidence now
  });

  it('cancel after attach loses nothing — the pin was never removed', async () => {
    await setupFindingWithSessionPin();
    const keyA = keyNow();
    clickAt(mount, (b) => b.getAttribute('aria-label') === 'Cancel');
    await flush();
    expect(editCalls()).toHaveLength(0);
    expect(removeCalls()).toHaveLength(0);
    expect(stored.get(keyA)).toHaveLength(1);
    expect(chip(1)).toBeTruthy(); // still evidence on the page
  });

  it('a failed save keeps the draft open and the pin durable; retry then transfers', async () => {
    await setupFindingWithSessionPin();
    const keyA = keyNow();
    const pinId = stored.get(keyA)![0]!.id;
    const inner = rpcMock.getMockImplementation()!;
    rpcMock.mockImplementation((method: string, payload?: unknown) =>
      method === 'ann/edit' ? Promise.reject(new Error('sw down')) : inner(method, payload as never),
    );
    clickAt(mount, (b) => b.textContent === 'Save');
    await flush();
    expect(mount.textContent).toContain("Couldn't save");
    expect(stored.get(keyA)!.map((x) => x.id)).toEqual([pinId]);
    expect(removeCalls()).toHaveLength(0);
    expect(dialog()).toBeTruthy();

    rpcMock.mockImplementation(inner);
    clickAt(mount, (b) => b.textContent === 'Save');
    await flush();
    expect(removeCalls()).toEqual([{ pageKey: keyA, ids: [pinId] }]);
    expect(stored.get(keyA) ?? []).toEqual([]);
  });

  it('an in-box measurement is a durable standalone pin before Save', async () => {
    const el = document.createElement('div');
    el.id = 'tgt';
    document.body.appendChild(el);
    setBox(el, 50, 50, 100, 40);
    annotations.push(makeAnnotation(el, [], 1));
    await mountOverlay();
    await openFinding();
    typeComment('note');
    clickAt(mount, (b) => b.textContent?.includes('📏') ?? false);
    clickAt(mount, (b) => b.textContent?.includes('Point pair') ?? false);
    clickPage(20, 20);
    clickPage(60, 80);
    await flush(); // the pin's measure/save lands through the serialized persist queue
    const keyA = keyNow();
    // Regression: in-box measurements lived only on the draft — gone on cancel/nav/reload.
    expect([...stored.values()].flat()).toHaveLength(1);
    expect(stored.get(keyA)).toHaveLength(1);
    // Attached to the draft (hidden from the picker) while durable as a standalone pin.
    expect(mount.textContent).toContain('1 attached');
    expect(mount.querySelector('[aria-label="Session measurements to attach"]')).toBeFalsy();
  });
});

describe('ann/edit — atomic merge on save', () => {
  it('an edit save merges onto the latest record — enrichment landed after openEdit survives', async () => {
    const el = document.createElement('div');
    el.id = 'tgt';
    document.body.appendChild(el);
    setBox(el, 50, 50, 100, 40);
    const m1 = buildManualPoints({ x: 10, y: 10 }, { x: 40, y: 50 });
    annotations.push(makeAnnotation(el, [m1], 1));
    await mountOverlay();
    await openFinding();
    // Enrichment lands while the editor is open: a screenshot and a measurement shot.
    annotations = annotations.map((x) => ({
      ...x,
      screenshot: { shotId: 'late', width: 10, height: 10 },
      measurements: x.measurements!.map((m) => ({ ...m, shot: { shotId: 'm-late', width: 5, height: 5, status: 'ok' as const } })),
    }));
    typeComment('new text');
    clickAt(mount, (b) => b.textContent === 'Save');
    await flush();
    expect(editCalls()).toHaveLength(1);
    expect(rpcMock.mock.calls.filter((c) => c[0] === 'ann/save')).toHaveLength(0); // merge, not replace
    const saved = annotations[0]!;
    expect(saved.comment.text).toBe('new text');
    expect(saved.screenshot?.shotId).toBe('late'); // the stale draft copy didn't wipe it
    expect(saved.measurements![0]!.shot?.shotId).toBe('m-late');
  });

  it('an edit save leaves prior measurement notes alone — no shot is being taken', async () => {
    const el = document.createElement('div');
    el.id = 'tgt';
    document.body.appendChild(el);
    setBox(el, 50, 50, 100, 40);
    const m1 = buildInspect(el); // dom-source evidence
    annotations.push(makeAnnotation(el, [m1], 1));
    await mountOverlay();
    await openFinding();
    setBox(el, 120, 90, 100, 40); // target moved since measurement — stale
    typeComment('edited');
    clickAt(mount, (b) => b.textContent === 'Save');
    await flush();
    // Regression: the "screenshot guides omitted" flag was stamped even though editing never
    // takes a new screenshot — the measurement's prior state must be preserved untouched.
    expect(editCalls()[0]!.measurements[0]!.note).toBeUndefined();
  });
});

describe('host marker ownership (guides panel, measure card)', () => {
  it('⌘Z measurement undo is suspended while the guides panel owns the host', async () => {
    await mountOverlay();
    await pinSessionMeasurement();
    expect(chip(1)).toBeTruthy();
    const cmdZ = () =>
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
      });
    host.setAttribute('data-rl-guides-active', '');
    cmdZ();
    expect(chip(1)).toBeTruthy(); // the guides panel owns undo while active
    host.removeAttribute('data-rl-guides-active');
    cmdZ();
    expect(chip(1)).toBeFalsy(); // measurement undo runs again
  });

  it('Esc is yielded to the card and guides handlers via the host markers', async () => {
    await mountOverlay();
    clickAt(mount, (b) => b.getAttribute('aria-label')?.startsWith('Redline:') ?? false); // expand
    clickAt(mount, (b) => b.getAttribute('aria-label') === 'List 0'); // open the drawer
    const drawer = () => mount.querySelector('[aria-label="Redline comments"]');
    expect(drawer()?.getAttribute('aria-hidden')).toBe('false');

    host.setAttribute('data-rl-measure-card-open', '');
    escKey();
    expect(drawer()?.getAttribute('aria-hidden')).toBe('false'); // card handles Esc first
    host.removeAttribute('data-rl-measure-card-open');

    host.setAttribute('data-rl-guides-active', '');
    escKey();
    expect(drawer()?.getAttribute('aria-hidden')).toBe('false'); // guides panel handles next
    host.removeAttribute('data-rl-guides-active');

    escKey();
    expect(drawer()?.getAttribute('aria-hidden')).toBe('true'); // normal mode escape again
  });
});

describe('delete toast restores the specific pin', () => {
  it('Undo re-adds the deleted pin instead of popping the newest undo entry', async () => {
    await mountOverlay();
    await pinSessionMeasurement(); // M1
    await pinSessionMeasurement(); // M2
    // Delete M1 via its card, then pin M3 — the undo stack's newest entry is add(M3).
    clickAt(mount, (b) => b === chip(1));
    clickAt(mount, (b) => b.textContent === 'Delete');
    expect(chip(1)).toBeFalsy();
    await pinSessionMeasurement(); // M3
    clickAt(mount, (b) => b.textContent === 'Undo');
    // Regression: a stack undo un-added M3 and left M1 gone. Restoring must re-add M1.
    expect(chip(1)).toBeTruthy();
    expect(chip(2)).toBeTruthy();
    expect(chip(3)).toBeTruthy();
  });
});

describe('pending shot retakes are awaited by save enrichment', () => {
  it('a retake started right before Save lands on the saved evidence via ann/enrich', async () => {
    const shots: ((v: { shotId: string; width: number; height: number }) => void)[] = [];
    captureShotMock.mockImplementation(() => new Promise<{ shotId: string; width: number; height: number }>((r) => shots.push(r)));
    const el = document.createElement('div');
    el.id = 'tgt';
    document.body.appendChild(el);
    setBox(el, 50, 50, 100, 40);
    (document as { elementsFromPoint?: (x: number, y: number) => Element[] }).elementsFromPoint = () => [el];
    await mountOverlay();
    clickAt(mount, (b) => b.getAttribute('aria-label')?.startsWith('Redline:') ?? false); // expand
    clickAt(mount, (b) => b.getAttribute('aria-label') === 'Pin');
    clickPage(60, 60); // new draft
    typeComment('note');
    // Measure in-box → the pin is staged on the draft (screenshots off: no auto-capture).
    clickAt(mount, (b) => b.textContent?.includes('📏') ?? false);
    clickAt(mount, (b) => b.textContent?.includes('Point pair') ?? false);
    clickPage(20, 20);
    clickPage(60, 80);
    // Manual retake on the attached row — in flight when Save is pressed.
    clickAt(mount, (b) => b.textContent === '📷');
    expect(shots).toHaveLength(1);
    clickAt(mount, (b) => b.textContent === 'Save');
    await flush();
    const saved = savedAnnotations();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.measurements![0]!.shot).toBeUndefined(); // still pending

    await act(async () => {
      shots[0]!({ shotId: 'retaken', width: 10, height: 10 });
    });
    await tick();
    const a = annotations.find((x) => x.id === saved[0]!.id)!;
    // Regression: untracked retakes landed after the enrich pass and were lost.
    expect(a.measurements![0]!.shot?.shotId).toBe('retaken');
  });
});
