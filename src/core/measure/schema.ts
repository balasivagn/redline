/**
 * Measurement evidence — `redline/measure/v1`.
 *
 * A Measurement is a frozen, self-describing snapshot of geometry the user explicitly measured.
 * It travels inside an Annotation (`annotation.measurements`) and through the export document.
 *
 * Geometry semantics (deterministic, no inference):
 * - All geometry is CSS pixels. `rect` is the element's border box in *viewport* coordinates at
 *   capture time; `pageRect`/`points`/`rect` for manual kinds are *document* coordinates
 *   (viewport + scroll at capture). Fractional precision is preserved; never rounded on capture.
 * - `gap` is the signed delta of two explicitly named edges on one axis:
 *   `observed = to.<edge> − from.<edge>`. The sign records the measured direction in pick
 *   order, not the spatial relation — a reversed pick makes a real whitespace gap read
 *   negative, and a real overlap between the facing edges can read positive. What the
 *   value means is decided by the frozen target spans and the named edges: separated
 *   spans + facing edges → whitespace gap; crossing spans + facing edges → overlap
 *   depth; nested spans or non-facing edges → a plain edge delta. It is never clamped
 *   or relabelled.
 * - `offset` is a signed alignment difference: `observed = b.<edge> − a.<edge>` where `b` is the
 *   second picked element. Direction is fixed and documented on each measurement.
 * - `manual-points` / `manual-rect` record exactly the endpoints/region the user selected
 *   (`source: 'manual'`); they make no claim about element edges.
 * - `desired` is only ever what the user typed — stored separately from `observed`.
 */
import { z } from 'zod';

// Local copy — schema.ts imports this module, so we can't import back (cycle).
const rectSchema = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() });

export const MEASURE_SCHEMA = 'redline/measure/v1' as const;

export const axisSchema = z.enum(['x', 'y']);
export type Axis = z.infer<typeof axisSchema>;

/** A named border-box edge (or centre line) of an element. */
export const edgeSchema = z.enum(['left', 'right', 'top', 'bottom', 'centerX', 'centerY']);
export type Edge = z.infer<typeof edgeSchema>;

export const pointSchema = z.object({ x: z.number(), y: z.number() });
export type Point = z.infer<typeof pointSchema>;

/** Per-side pixel values. */
export const boxEdgesSchema = z.object({ top: z.number(), right: z.number(), bottom: z.number(), left: z.number() });
export type BoxEdges = z.infer<typeof boxEdgesSchema>;

/** Explicit box-model facts for an inspected element, all CSS px. */
export const boxModelSchema = z.object({
  /** Content-box size (border box minus padding and border — box-sizing independent). */
  content: z.object({ width: z.number(), height: z.number() }),
  padding: boxEdgesSchema,
  border: boxEdgesSchema,
  margin: boxEdgesSchema,
});
export type BoxModel = z.infer<typeof boxModelSchema>;

/** How to find and recognise the element later + its frozen border box. */
export const measureTargetSchema = z.object({
  /** As-stable-as-possible CSS selector (same generator as annotation anchors). */
  selector: z.string(),
  /** Short human label, e.g. "div.card.card--pro". */
  describe: z.string(),
  /** Short identifying text, when the element has any. */
  text: z.string().optional(),
  /** Border box in viewport CSS px at capture time. */
  rect: rectSchema,
  /** Border box in document CSS px at capture time (rect + scroll). Canonical for guides. */
  pageRect: rectSchema,
});
export type MeasureTarget = z.infer<typeof measureTargetSchema>;

export const edgedTargetSchema = z.object({ target: measureTargetSchema, edge: edgeSchema });
export type EdgedTarget = z.infer<typeof edgedTargetSchema>;

/** What the surface under a manual measurement is (context only — not a measured edge). */
export const surfaceSchema = z.object({ selector: z.string(), describe: z.string() });
export type MeasureSurface = z.infer<typeof surfaceSchema>;

/** Where/when the measurement was taken. */
export const measureContextSchema = z.object({
  capturedAt: z.string(),
  url: z.string(),
  viewport: z.object({ width: z.number(), height: z.number(), dpr: z.number() }),
  scroll: z.object({ x: z.number(), y: z.number() }),
});
export type MeasureContext = z.infer<typeof measureContextSchema>;

export const measureShotSchema = z.object({
  shotId: z.string(),
  width: z.number(),
  height: z.number(),
  path: z.string().optional(),
  /** 'ok' | 'moved' (geometry shifted while capturing — image kept, flagged) | 'failed'. */
  status: z.enum(['ok', 'moved', 'failed']),
  note: z.string().optional(),
});
export type MeasureShot = z.infer<typeof measureShotSchema>;

const base = z.object({
  schema: z.literal(MEASURE_SCHEMA),
  id: z.string(),
  /** 'dom' = element geometry, 'manual' = user-picked endpoints/region. */
  source: z.enum(['dom', 'manual']),
  /** User-entered desired value (CSS px). Never inferred — absent unless typed. */
  desired: z.number().optional(),
  shot: measureShotSchema.optional(),
  capture: measureContextSchema,
  /** Free-form flag, e.g. 'geometry-changed-during-capture'. */
  note: z.string().optional(),
});

export const inspectMeasurementSchema = base.extend({
  kind: z.literal('inspect'),
  source: z.literal('dom'),
  target: measureTargetSchema,
  boxModel: boxModelSchema,
});

export const gapMeasurementSchema = base.extend({
  kind: z.literal('gap'),
  source: z.literal('dom'),
  axis: axisSchema,
  /**
   * Signed delta: to.<edge> − from.<edge>. The sign is direction in pick order, not
   * semantics — classify gap/overlap/plain delta from the frozen target spans and the
   * named edges (see the module doc). Never migrated or re-signed.
   */
  from: edgedTargetSchema,
  to: edgedTargetSchema,
  observed: z.number(),
});

export const offsetMeasurementSchema = base.extend({
  kind: z.literal('offset'),
  source: z.literal('dom'),
  axis: axisSchema,
  a: edgedTargetSchema,
  /** Signed: b.<edge> − a.<edge>. `b` is the second picked element. */
  b: edgedTargetSchema,
  observed: z.number(),
});

export const manualPointsMeasurementSchema = base.extend({
  kind: z.literal('manual-points'),
  source: z.literal('manual'),
  /** Exactly the two points selected, document CSS px. */
  points: z.tuple([pointSchema, pointSchema]),
  surface: surfaceSchema.optional(),
  observed: z.object({ dx: z.number(), dy: z.number(), distance: z.number() }),
});

export const manualRectMeasurementSchema = base.extend({
  kind: z.literal('manual-rect'),
  source: z.literal('manual'),
  /** Exactly the region selected, document CSS px. */
  rect: rectSchema,
  surface: surfaceSchema.optional(),
  observed: z.object({ width: z.number(), height: z.number() }),
});

export const measurementSchema = z.discriminatedUnion('kind', [
  inspectMeasurementSchema,
  gapMeasurementSchema,
  offsetMeasurementSchema,
  manualPointsMeasurementSchema,
  manualRectMeasurementSchema,
]);
export type InspectMeasurement = z.infer<typeof inspectMeasurementSchema>;
export type GapMeasurement = z.infer<typeof gapMeasurementSchema>;
export type OffsetMeasurement = z.infer<typeof offsetMeasurementSchema>;
export type ManualPointsMeasurement = z.infer<typeof manualPointsMeasurementSchema>;
export type ManualRectMeasurement = z.infer<typeof manualRectMeasurementSchema>;
export type Measurement = z.infer<typeof measurementSchema>;
export type MeasurementKind = Measurement['kind'];

/** Parse/upgrade a stored measurement. Throws on garbage (caller skips the item). */
export function parseMeasurement(raw: unknown): Measurement {
  return measurementSchema.parse(raw);
}
