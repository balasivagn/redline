# Overlay layout and typography pass

Scope: fix the collisions and inconsistent density documented in the balanced evaluation. Preserve Redline's approved mark, red accent, dark surfaces, system sans and monospace data. No new features or comparative scores.

## Layout contract

- Viewport inset: 16 px; minimum separation between extension panels: 12 px.
- Main toolbar is the primary anchor. Expanded workspace palettes belong near it, rather than in independent corners; keep passive drawings unchanged.
- Measure mode controls, guides/markup palettes and the inspector must avoid the main toolbar and open drawer. Existing input ownership, keyboard routing, picking and persistence remain unchanged.
- Inspector header and action footer remain visible; only its detail body scrolls. A constrained viewport may reduce panel height, never hide actions behind another panel.
- Long values wrap or expose their full value through an accessible copy/reveal action. Do not truncate the only representation of essential data.

Implementation interface (owned by layout agent): `src/ui/overlay/layout/OverlayLayout.tsx` exports `OverlayLayoutProvider` and `useOverlayPanel({ id, corner, width, maxHeight? })`. `corner` is `tl|tr|bl|br`; hook returns `{ ref, style }` for a fixed-position panel. Provider observes registered panel sizes and packs panels within available viewport space, reserving toolbar/drawer space. Inspector agent uses `id: 'inspector'`, its existing preferred corner, width 320, maxHeight 560. Layout agent owns provider wiring and other participants. If a better minimal interface is needed, retain this inspector interface and adapt internally.

## Type and component rules

- Standard controls/body: 13 px / 18 px; panel headings: 14 px / 20 px, semibold.
- Secondary metadata: 11 px / 16 px; technical values: 12 px / 18 px monospace, tabular numerals.
- 4 px spacing grid. Panel radius 10 px, 1 px existing line token, consistent shadow; button radius 6 px, minimum height 28 px, explicit focus ring.
- Existing semantic color tokens; red for active/primary, muted secondary labels. Use sentence case rather than dense uppercase labels.
- Shared opt-in classes: `rl-panel`, `rl-panel-title`, `rl-control`, `rl-meta`, `rl-data`, `rl-section-label`. No global button overrides or host-page effects.

## Agent ownership

SWE-2: new layout module and its tests; Overlay.tsx, Pill.tsx; guides/ and markup/ presentation wrappers; MeasureLayer.tsx positioning; new tests/e2e/layout.mjs. Do not edit InspectCard.tsx or shared styles.css. Adopt the opt-in classes above where useful. Preserve existing dirty edits.

SWE-2 Flash: shared styles.css opt-in classes; inspect/InspectCard.tsx and its tests. Adopt the layout hook above, keep captures/scans/exports intact, make header/footer fixed within a bounded flex panel and body independently scrollable. Do not edit layout module, Overlay, Pill, guides, markup or MeasureLayer.

## Acceptance

- At 1280x800 and 1440x900: main toolbar, expanded inspector actions, active workspace palette and measure controls have no positive-area intersections. Check drawer-open and all four pill corners, plus a short viewport.
- Real pointer access to inspector actions and guide/markup controls, keyboard reachability and independent inspector body scrolling.
- Preserve functional measure, markup and save/navigation acceptance. Capture new screenshots separately from immutable evaluation evidence.
- Run TypeScript, full Vitest and WXT build. No commits; no source changes in Raval.
