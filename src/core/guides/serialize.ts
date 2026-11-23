/** (De)serialise the per-page guide blob for the integrator's storage adapter. */
import { serializedGuidesSchema, GUIDES_SCHEMA, type AlignmentGuide, type SerializedGuides } from './types';

export function serializeGuides(guides: AlignmentGuide[], visible = true): SerializedGuides {
  return { schema: GUIDES_SCHEMA, guides, visible };
}

/** Parse a stored blob; returns null on any shape/version mismatch (never throws). */
export function parseGuides(raw: unknown): SerializedGuides | null {
  const r = serializedGuidesSchema.safeParse(raw);
  return r.success ? r.data : null;
}
