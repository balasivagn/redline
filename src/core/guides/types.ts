/**
 * Alignment guides contract — `redline/guides/v1`.
 *
 * Guides are per-page, document-space reference lines the reviewer drops to check alignment
 * and spacing. They are workspace chrome, not findings: never exported with annotations and
 * never part of the measurement evidence. Positions are CSS px in document coordinates
 * (fractional precision preserved — no rounding, matching the measure contract).
 */
import { z } from 'zod';

/** Axis of the LINE: 'h' runs horizontally (constant document y), 'v' vertically (constant x). */
export const guideAxisSchema = z.enum(['h', 'v']);
export type GuideAxis = z.infer<typeof guideAxisSchema>;

export const alignmentGuideSchema = z.object({
  id: z.string().min(1),
  axis: guideAxisSchema,
  /** Document CSS px of the line: page y for 'h', page x for 'v'. */
  position: z.number().refine((n) => Number.isFinite(n), { message: 'position must be finite' }),
});
export type AlignmentGuide = z.infer<typeof alignmentGuideSchema>;

export const GUIDES_SCHEMA = 'redline/guides/v1' as const;

/** The per-page blob the integrator persists. `visible` is additive/optional (default true). */
export const serializedGuidesSchema = z.object({
  schema: z.literal(GUIDES_SCHEMA),
  guides: z.array(alignmentGuideSchema),
  visible: z.boolean().default(true),
});
export type SerializedGuides = z.infer<typeof serializedGuidesSchema>;

/**
 * Storage adapter supplied by the integrator. Content code is never a storage writer — wire
 * this to `settings/set` (additive optional field) or a dedicated background RPC. Both halves
 * may throw; the component treats persistence as best-effort and keeps working without it.
 */
export interface GuidesPersistence {
  load(pageKey: string): Promise<SerializedGuides | null>;
  save(pageKey: string, state: SerializedGuides): void | Promise<void>;
}
