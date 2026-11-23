/**
 * Page markup — freehand pen strokes and arrows the user draws on the page.
 *
 * Coordinates are document-space CSS px (page coordinates), so strokes stay glued to the
 * content they annotate on scroll. Session-scoped: markup lives in memory per page key —
 * there is no storage contract for it, so a reload loses it.
 */

export type MarkupTool = 'pen' | 'arrow';

export interface MarkupPoint {
  x: number;
  y: number;
}

export interface MarkupStroke {
  id: string;
  tool: MarkupTool;
  /** CSS color (hex). */
  color: string;
  /** Stroke width in CSS px. */
  width: number;
  /**
   * Document-space points. `pen`: the sampled freehand polyline (≥2 points).
   * `arrow`: exactly [start, end] — the head is derived geometry, never stored.
   */
  points: MarkupPoint[];
  createdAt: number;
}
