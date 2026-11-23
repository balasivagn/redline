/**
 * Public surface of the alignment-guides feature.
 *
 * INTEGRATION (MeasureLayer owner)
 * ──────────────────────────────
 *   import { AlignmentGuides } from './guides';
 *
 *   <AlignmentGuides pageKey={pageKey} host={host} persistence={adapter} />
 *
 * Mount it as a descendant inside MeasureLayer's JSX. All of its interaction (capture
 * surface, guide hit strips, rulers, panel) lives inside the shadow host, so the layer's
 * event swallowing ignores it automatically and no listener ordering matters.
 *
 * Persistence: the component never calls chrome.* — the background stays the only storage
 * writer. Either hand it a `persistence` adapter (load/save one `SerializedGuides` blob per
 * `pageKey`; e.g. an additive optional `settings.guides` field via `settings/get|set`, or a
 * dedicated RPC) or drive it with `initialState` + `onChange`. The serialized shape is
 * `redline/guides/v1`, re-exported here for the adapter's convenience.
 */
export { AlignmentGuides, type AlignmentGuidesProps, type GuideLoadStatus } from './AlignmentGuides';
export { GuidesPanel, type GuidePlacement } from './GuidesPanel';
export { Rulers, RULER_SIZE } from './Rulers';
export { serializeGuides, parseGuides } from '../../../core/guides';
export type { AlignmentGuide, GuideAxis, GuidesPersistence, SerializedGuides } from '../../../core/guides';
