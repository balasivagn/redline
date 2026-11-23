/**
 * Per-page alignment-guide storage adapter for the overlay, wired to the dedicated
 * 'guides/get' | 'guides/set' RPCs — the service worker is the only storage writer.
 * Load validates the payload before trusting it; persistence is best-effort — when the RPC
 * is absent, load resolves null and guides keep working unpersisted.
 */
import { rpc } from '../../core/rpc';
import { serializedGuidesSchema, type GuidesPersistence } from '../../core/guides';

/** Stable module-level adapter — safe to share across mounts (stateless). */
export const guidesPersistence: GuidesPersistence = {
  async load(pageKey) {
    const res = await rpc('guides/get', { pageKey });
    const parsed = serializedGuidesSchema.safeParse(res);
    return parsed.success ? parsed.data : null;
  },
  save(pageKey, state) {
    return rpc('guides/set', { pageKey, state });
  },
};
