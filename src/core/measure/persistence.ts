/**
 * Standalone measurement pins, persisted per page.
 *
 * Session-pinned measurements (not yet attached to a finding) live under their own
 * chrome.storage.local records — `measure:<pageKey>` — separate from the annotation
 * `page:<pageKey>` PageRecord, which is not touched. The service worker is the only writer
 * (content scripts go through measure/list + measure/save); reads are lenient like the
 * annotation repo: a corrupt record or item is skipped, never fatal.
 */
import { z } from 'zod';
import { MEASURE_SCHEMA, measurementSchema, type Measurement } from './schema';

const MEASURE_PREFIX = 'measure:';
const storageKey = (pageKey: string) => `${MEASURE_PREFIX}${pageKey}`;

const recordSchema = z.object({
  schema: z.literal(MEASURE_SCHEMA),
  updatedAt: z.string(),
  measurements: z.array(z.unknown()),
});

export interface MeasurementStore {
  list(pageKey: string): Promise<Measurement[]>;
  /** Replace the page's pinned list. An empty list removes the record. Throws on invalid input. */
  save(pageKey: string, measurements: Measurement[]): Promise<void>;
  /**
   * Remove the given ids from the page's stored list — the ownership transfer after a
   * successful annotation save. Read-filter-write inside one queue slot, so it is route-safe
   * (no content-side list needed). Emptying the list removes the record; items that fail to
   * parse are kept (never drop what we can't read). Unknown ids are a no-op.
   */
  remove(pageKey: string, ids: string[]): Promise<void>;
  /** Every shotId referenced by a stored standalone measurement, across ALL pages. */
  referencedShots(): Promise<Set<string>>;
}

export function createMeasurementStore(area: chrome.storage.StorageArea = chrome.storage.local): MeasurementStore {
  // All reads and writes run through one promise chain so they never interleave.
  let tail: Promise<unknown> = Promise.resolve();
  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = tail.then(task);
    tail = run.catch(() => undefined);
    return run;
  }

  return {
    list: (pageKey) =>
      enqueue(async () => {
        const key = storageKey(pageKey);
        const stored = (await area.get(key)) as Record<string, unknown>;
        const raw = stored[key];
        if (raw === undefined) return [];
        const rec = recordSchema.safeParse(raw);
        if (!rec.success) {
          console.warn(`[redline] ignoring invalid measurement record "${key}"`, rec.error.message);
          return [];
        }
        const out: Measurement[] = [];
        for (const item of rec.data.measurements) {
          const parsed = measurementSchema.safeParse(item);
          if (parsed.success) out.push(parsed.data);
          else console.warn(`[redline] skipping invalid measurement in "${key}"`, parsed.error.message);
        }
        return out;
      }),

    save: (pageKey, measurements) =>
      enqueue(async () => {
        // Writes are strict: a malformed measurement is a caller bug — surface it.
        for (const m of measurements) measurementSchema.parse(m);
        const key = storageKey(pageKey);
        if (measurements.length === 0) {
          await area.remove(key);
        } else {
          await area.set({ [key]: { schema: MEASURE_SCHEMA, updatedAt: new Date().toISOString(), measurements } });
        }
      }),

    remove: (pageKey, ids) =>
      enqueue(async () => {
        const wanted = new Set(ids);
        if (wanted.size === 0) return;
        const key = storageKey(pageKey);
        const stored = (await area.get(key)) as Record<string, unknown>;
        const raw = stored[key];
        if (raw === undefined) return;
        const rec = recordSchema.safeParse(raw);
        if (!rec.success) return;
        // Keep the raw items (not re-serialised), and keep anything we can't parse.
        const kept = rec.data.measurements.filter((item) => {
          const parsed = measurementSchema.safeParse(item);
          return !parsed.success || !wanted.has(parsed.data.id);
        });
        if (kept.length === rec.data.measurements.length) return;
        if (kept.length === 0) await area.remove(key);
        else await area.set({ [key]: { schema: MEASURE_SCHEMA, updatedAt: new Date().toISOString(), measurements: kept } });
      }),

    referencedShots: () =>
      enqueue(async () => {
        const stored = (await area.get(null)) as Record<string, unknown>;
        const refs = new Set<string>();
        for (const [key, raw] of Object.entries(stored)) {
          if (!key.startsWith(MEASURE_PREFIX)) continue;
          const rec = recordSchema.safeParse(raw);
          if (!rec.success) continue;
          for (const item of rec.data.measurements) {
            const parsed = measurementSchema.safeParse(item);
            if (parsed.success && parsed.data.shot) refs.add(parsed.data.shot.shotId);
          }
        }
        return refs;
      }),
  };
}
