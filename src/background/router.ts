/** One handler for every RpcMap key. The service worker is the only storage writer. */
import type { HelperStatus, RpcMap, RpcRequest, RpcResult, RpcType } from '../core/messages';
import { isRpcRequest } from '../core/messages';
import { parseGuides } from '../core/guides/serialize';
import { serializedGuidesSchema, type SerializedGuides } from '../core/guides/types';
import { createMeasurementStore, type MeasurementStore } from '../core/measure/persistence';
import type { Annotation } from '../core/schema';
import type { AnnotationRepo, ShotStore } from '../core/storage';
import { bytesToBase64 } from '../speech/wav';
import type { EventInput } from './broadcast';
import type { HelperClient } from './helper-client';
import { shotRelPath } from './shot-files';
import type { SettingsStore } from './settings-store';
import type { SpeechController, SpeechTarget } from './speech';

export const SHOT_DELETE_DELAY_MS = 10_000;

export interface RouterDeps {
  repo: AnnotationRepo;
  shots: ShotStore;
  settings: SettingsStore;
  helper: HelperClient;
  speech: SpeechController;
  broadcast(event: EventInput): void | Promise<void>;
  /** Grab the visible tab and crop it. `tabId` binds the capture to the requesting tab. */
  captureShot(args: { windowId: number; tabId?: number; rect: RpcMap['shot/capture']['req']['rect']; dpr: number; guides?: RpcMap['shot/capture']['req']['guides']; viewport?: RpcMap['shot/capture']['req']['viewport'] }): Promise<{ blob: Blob; width: number; height: number }>;
  getUrl(path: string): string;
  openTab(url: string): Promise<unknown>;
  /** Called after annotation writes (badge refresh). */
  onAnnotationsChanged?(pageKeys: string[]): void;
  /**
   * Storage area for standalone per-page records (`measure:<key>`, `guides:<key>`) —
   * injected in tests; defaults to chrome.storage.local on first use. The annotation
   * PageRecord (`page:<key>`) is never written through it.
   */
  pageStorageArea?: chrome.storage.StorageArea;
}

/** Per-page guides blob store — `guides:<pageKey>` → SerializedGuides. */
export interface GuidesStore {
  get(pageKey: string): Promise<SerializedGuides | null>;
  set(pageKey: string, state: SerializedGuides): Promise<void>;
}

const GUIDES_PREFIX = 'guides:';

export function createGuidesStore(area: chrome.storage.StorageArea): GuidesStore {
  // Serialized like the other stores: read-modify-write cycles never interleave.
  let tail: Promise<unknown> = Promise.resolve();
  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = tail.then(task);
    tail = run.catch(() => undefined);
    return run;
  }
  return {
    get: (pageKey) =>
      enqueue(async () => {
        const key = `${GUIDES_PREFIX}${pageKey}`;
        const stored = (await area.get(key)) as Record<string, unknown>;
        const raw = stored[key];
        if (raw === undefined) return null;
        const parsed = parseGuides(raw);
        if (!parsed) console.warn(`[redline] ignoring invalid guides record "${key}"`);
        return parsed;
      }),
    set: (pageKey, state) =>
      enqueue(async () => {
        serializedGuidesSchema.parse(state); // strict on write: a bad blob is a caller bug
        await area.set({ [`${GUIDES_PREFIX}${pageKey}`]: state });
      }),
  };
}

export interface MessageSenderLike {
  tab?: { id?: number; windowId?: number; url?: string };
  /** URL of the frame that sent the message. */
  url?: string;
}

type Handler<K extends RpcType> = (payload: RpcMap[K]['req'], sender: MessageSenderLike) => Promise<RpcMap[K]['res']>;

const unique = (xs: string[]) => [...new Set(xs)];

/** shotId → helper-saved file path, for every shot an annotation references (comment + measurement shots). */
function annotationShotRefs(a: Annotation): Map<string, string | undefined> {
  const refs = new Map<string, string | undefined>();
  if (a.screenshot) refs.set(a.screenshot.shotId, a.screenshot.path);
  for (const m of a.measurements ?? []) {
    if (m.shot && !refs.has(m.shot.shotId)) refs.set(m.shot.shotId, m.shot.path);
  }
  return refs;
}

export function createRouter(deps: RouterDeps) {
  const { repo, shots, settings, helper, speech } = deps;
  /** shotId → pending delete timer (cancelled when the annotation is restored). */
  const pendingShotDeletes = new Map<string, ReturnType<typeof setTimeout>>();
  /** shotId → saved file path, deleted together with the blob. */
  const pendingFileDeletes = new Map<string, string>();

  const annChanged = (pageKeys: string[]) => {
    const keys = unique(pageKeys);
    void deps.broadcast({ type: 'ann/changed', pageKeys: keys });
    deps.onAnnotationsChanged?.(keys);
  };

  // Standalone per-page stores share one injected area. Created lazily so the router works
  // in tests without chrome and production wiring (index.ts) needs no extra dep.
  let measureStore: MeasurementStore | undefined;
  let guidesStore: GuidesStore | undefined;
  const pageArea = () => deps.pageStorageArea ?? chrome.storage.local;
  const measurements = () => (measureStore ??= createMeasurementStore(pageArea()));
  const guides = () => (guidesStore ??= createGuidesStore(pageArea()));

  const targetOf = (s: MessageSenderLike): SpeechTarget => s.tab?.id ?? 'extension';

  /** Best effort: write the PNG through the helper. Never fails the capture. */
  async function saveShotFile(blob: Blob, shotId: string, pageUrl: string | undefined): Promise<string | undefined> {
    try {
      if (!(await helper.status()).installed) return undefined;
      const pngBase64 = bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
      const res = await helper.request({ type: 'save-shot', relPath: shotRelPath(pageUrl, shotId), pngBase64 });
      return res.path;
    } catch (e) {
      console.warn('[redline] could not save the screenshot file', e);
      return undefined;
    }
  }

  const handlers: { [K in RpcType]: Handler<K> } = {
    'ann/list': ({ pageKey }) => repo.list(pageKey),
    'ann/listAll': () => repo.listAll(),
    'ann/listPages': ({ pageKeys }) => repo.listPages(pageKeys),

    async 'ann/save'({ annotation }) {
      const saved = await repo.save(annotation);
      annChanged([saved.pageKey]);
      return saved;
    },

    async 'ann/delete'({ ids }) {
      const deleted = await repo.delete(ids);
      for (const a of deleted) {
        for (const [shotId, path] of annotationShotRefs(a)) {
          clearTimeout(pendingShotDeletes.get(shotId));
          if (path) pendingFileDeletes.set(shotId, path);
          pendingShotDeletes.set(
            shotId,
            setTimeout(() => {
              pendingShotDeletes.delete(shotId);
              const file = pendingFileDeletes.get(shotId);
              pendingFileDeletes.delete(shotId);
              void (async () => {
                // Keep the shot while ANY durable owner can still reference it: annotations
                // left on the page, and standalone measurement pins across ALL pages (a pin
                // detached/cancelled/undone from the draft outlives it and can sit under a
                // different route's record). A failed read means "can't prove orphaned" →
                // the blob and its file both stay.
                const remaining = await repo.list(a.pageKey).catch(() => null);
                if (remaining === null || remaining.some((x) => annotationShotRefs(x).has(shotId))) return;
                const measureRefs = await measurements().referencedShots().catch(() => null);
                if (measureRefs === null || measureRefs.has(shotId)) return;
                await shots.delete([shotId]).catch(() => undefined);
                if (file) {
                  await helper.request({ type: 'delete-shots', paths: [file] }).catch((e) => console.warn('[redline] could not delete screenshot file', e));
                }
              })();
            }, SHOT_DELETE_DELAY_MS),
          );
        }
      }
      if (deleted.length) annChanged(deleted.map((a) => a.pageKey));
      return { deleted };
    },

    async 'ann/enrich'({ annotation, expectUpdatedAt }) {
      const saved = await repo.saveIfUnchanged(annotation, expectUpdatedAt);
      if (saved) annChanged([saved.pageKey]);
      return saved;
    },

    async 'ann/edit'({ pageKey, id, comment, measurements: ms }) {
      const saved = await repo.edit(pageKey, id, { comment, measurements: ms });
      if (saved) annChanged([saved.pageKey]);
      return saved;
    },

    async 'ann/restore'({ annotations }) {
      for (const a of annotations) {
        for (const shotId of annotationShotRefs(a).keys()) {
          clearTimeout(pendingShotDeletes.get(shotId));
          pendingShotDeletes.delete(shotId);
          pendingFileDeletes.delete(shotId);
        }
      }
      const restored = await repo.restore(annotations);
      if (annotations.length) annChanged(annotations.map((a: Annotation) => a.pageKey));
      return { restored };
    },

    'measure/list': ({ pageKey }) => measurements().list(pageKey),
    async 'measure/save'({ pageKey, measurements: ms }) {
      await measurements().save(pageKey, ms);
    },
    async 'measure/remove'({ pageKey, ids }) {
      await measurements().remove(pageKey, ids);
    },

    'guides/get': ({ pageKey }) => guides().get(pageKey),
    async 'guides/set'({ pageKey, state }) {
      await guides().set(pageKey, state);
    },

    async 'shot/capture'({ rect, dpr, guides, viewport, transient }, sender) {
      const windowId = sender.tab?.windowId;
      if (windowId === undefined) throw new Error('Screenshots need a browser tab.');
      const { blob, width, height } = await deps.captureShot({ windowId, tabId: sender.tab?.id, rect, dpr, guides, viewport });
      if (transient) return { shotId: '', width, height, dataUrl: `data:${blob.type || 'image/png'};base64,${bytesToBase64(new Uint8Array(await blob.arrayBuffer()))}` };
      const shotId = await shots.put(blob);
      const path = await saveShotFile(blob, shotId, sender.tab?.url ?? sender.url);
      return { shotId, width, height, ...(path ? { path } : {}) };
    },

    async 'shot/get'({ shotId }) {
      const blob = await shots.get(shotId);
      if (!blob) return null;
      return { dataUrl: `data:${blob.type || 'image/png'};base64,${bytesToBase64(new Uint8Array(await blob.arrayBuffer()))}` };
    },

    'settings/get': () => settings.get(),
    async 'settings/set'({ patch }) {
      const next = await settings.patch(patch);
      void deps.broadcast({ type: 'settings/changed', settings: next });
      return next;
    },

    async 'site/setEnabled'({ origin, enabled }) {
      const next = await settings.update((cur) => {
        const rest = cur.enabledOrigins.filter((o) => o !== origin);
        return { ...cur, enabledOrigins: enabled ? [...rest, origin] : rest };
      });
      void deps.broadcast({ type: 'settings/changed', settings: next });
      return { enabledOrigins: next.enabledOrigins };
    },

    'speech/status': () => speech.status(),
    async 'speech/start'(_p, sender) {
      await speech.start(targetOf(sender));
      return { ok: true };
    },
    'speech/stop': (_p, sender) => speech.stop(targetOf(sender)),
    async 'speech/cancel'(_p, sender) {
      await speech.cancel(targetOf(sender));
      return { ok: true };
    },

    'helper/status': ({ refresh }): Promise<HelperStatus> => helper.status(refresh),
    'helper/catalog': () => helper.catalog(),
    'helper/download': ({ catalogId }) => helper.download(catalogId),
    async 'helper/cancelDownload'({ catalogId }) {
      await helper.cancelDownload(catalogId);
      return { ok: true };
    },

    async 'open/reviews'({ pageKey }) {
      const base = deps.getUrl('/reviews.html');
      await deps.openTab(pageKey ? `${base}#page=${encodeURIComponent(pageKey)}` : base);
      return { ok: true };
    },
    async 'open/settings'({ section }) {
      const base = deps.getUrl('/options.html');
      await deps.openTab(section ? `${base}#${section}` : base);
      return { ok: true };
    },
  };

  async function handle(req: RpcRequest, sender: MessageSenderLike = {}): Promise<RpcResult<RpcType>> {
    const handler = handlers[req.type] as Handler<RpcType> | undefined;
    if (!handler) return { ok: false, error: `Unknown request: ${String(req.type)}` };
    try {
      return { ok: true, data: await handler(req.payload as never, sender) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  /** chrome.runtime.onMessage listener. */
  function listener(message: unknown, sender: chrome.runtime.MessageSender, sendResponse: (r: unknown) => void): boolean {
    if (!isRpcRequest(message)) return false;
    void handle(message, sender).then(sendResponse);
    return true;
  }

  return { handle, listener, pendingShotDeletes };
}
