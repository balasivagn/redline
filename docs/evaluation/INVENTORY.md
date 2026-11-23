# Redline × Raval frozen feature inventory v1

Frozen 2026-11-06 before runtime trials. This is the pre-trial inventory for
[`METHOD.md`](METHOD.md); it contains no product scores or conclusions about which product is
better. The fixed core below is the numbered comparison set. Add newly discovered functionality
only to the unweighted appendix, not to this core or its denominator.

“Documented” means a README, wireframe, architecture note, or product help/listing states the
capability. “Implemented in source” means inspected local source contains a corresponding UI or
code path; it does not establish that the feature runs correctly. All rows have
`runtimeVerification: "not evaluated"`: no new runtime trials were run for this inventory.
Source-only unknowns, limitations and differences are stated as such, not converted to ratings.

## Source snapshot and scope

- Redline checkout: `5504b5cd2ae1e9ec896abc90d85d3f7d233ee0a2`, with a dirty working tree at
  review time. Inventory evidence reflects the current working tree, including uncommitted
  product/source changes; no dirty files were reverted or edited outside the two owned paths.
- Raval checkout: `/Users/balasivagnanam/Codes/github-downloaded-projects/raval`,
  `3cf9e30756b0acb2ce3c2ea8d93273dc1a03f74b`, clean at review time and read-only throughout.
- The sources are the local README, wireframes/architecture, extension UI and implementation
  code, relevant product help/store copy, and brand assets. No Chrome Store build was used.
- `docs/evaluation/evidence/runtime/` had no runtime evidence when reviewed. Presence below
  distinguishes documentation from source; neither is a runtime pass.

## Frozen core set

The identifiers and feature boundaries below are frozen for METHOD v1. “Partial shared” means
the high-level user goal overlaps, but the source describes a different interaction, output,
scope, or persistence model. Unique subfeatures are kept in the appendix and must not pad shared
feature-completeness scoring.

| ID | User goal / feature | Comparison boundary | METHOD tasks |
| --- | --- | --- | --- |
| F01 | Activate, locate tools, switch modes, exit, and restore page input | Shared goal; both provide browser activation and in-page modes. Actual key/pointer behavior remains untested. | T01, T11 |
| F02 | Identify an element and inspect its dimensions/context | Shared goal; Redline exposes pin/measure inspection surfaces, Raval has Inspect mode. | T01, T02 |
| F03 | Inspect typography, color and box values; copy values/CSS | Shared goal; inspected fields and copy paths differ. | T02 |
| F04 | Inspect box spacing and inter-child gaps | Partial shared; Raval has an Inspect spacing overlay, Redline has box-model/layout details in its measurement inspector. | T02, T04 |
| F05 | Find and export design tokens / CSS custom properties | Partial shared; Raval scans page stylesheets and exports a global list; Redline inspects variables/rules for a picked element. | T10 |
| F06 | Measure the relation between selected elements | Shared goal; Raval chains 2–5 DOM elements; Redline supports element pairs plus point and rectangle submodes. | T03 |
| F07 | Interpret overlap, containment, touching and diagonal relations | Shared scenario; formulas and displayed semantics differ in source and need ground-truth trials. | T04 |
| F08 | Recheck geometry through scroll, route and layout changes | Shared scenario; Raval holds live DOM element references for current-session pins; Redline records/freeze-snapshots evidence and also has live guides. | T05 |
| F09 | Place rulers/alignment guides and snap them to page geometry | Shared goal; Raval has Guides mode and a ruler toggle; Redline has a guides workspace and rulers. | T06 |
| F10 | Move, delete, undo/redo and show/hide guides across modes/reload | Partial shared; both have guide editing and persistence paths, but controls/history differ. | T06 |
| F11 | Add textual feedback associated with a page target | Partial shared; Redline creates anchored element/area comments, while Raval creates free-position notes. | T09 |
| F12 | Draw/edit arrows and freehand pen marks | Shared subtask; both expose arrow and pen tools. Their selection/edit models differ; Redline markup is session-scoped. | T07 |
| F13 | Cancel, undo/delete and switch tools without misrouting page input | Shared scenario; source exposes cancellation/history handling, but functioning and host-page effects are untested. | T07, T09, T11 |
| F14 | Capture viewport or selected region as PNG with marks in view | Partial shared; Raval exposes viewport and region PNG downloads; Redline provides comment/measurement screenshots and standalone region PNG. | T08 |
| F15 | Preserve and revisit saved material across route changes and reloads | Shared lifecycle comparison; Raval documents durable guides/settings but session-only measurements/annotations; Redline stores comments, guides and standalone measurements per page. | T05, T06, T09 |
| F16 | Use keyboard shortcuts for activation and in-tool actions | Shared goal; Raval publishes fixed single-key help; Redline records configurable in-page shortcuts and uses Chrome's global command. Keyboard-only completion is untested. | T01, T11 |
| F17 | Keep dormant/active work from interfering with the host page; measure overhead | Shared requirement, not a source-derived capability score. Both have activation/interception code; no latency, node-count or interference data exists. | T12 |

Row-level presence, source evidence and the core/unique flags are in
[`evidence/inventory.json`](evidence/inventory.json). That file is the machine-readable record;
this table is the frozen human-readable core index.

## Unweighted optional and unique appendix

These capabilities are inventoried for completeness and can be inspected separately, but do not
increase the shared-feature denominator.

### Redline-only or product-specific detail

- Anchored element/area comments: target DOM snapshot, selector, text, geometry, edit/re-pin of
  detached anchors, optional screenshots, page identity, persisted edit/delete and numbering.
- Framework/component and source context: separate MAIN-world probe for framework component and
  source locations; source-map refinement; export retains framework/source context. Not found in
  the reviewed Raval extension README/manifest/source scope.
- Local voice: typed or dictated comments, local native helper (whisper.cpp/parakeet discovery,
  model download/checksum path), Chrome on-device speech fallback, language/model settings,
  microphone permission/test and helper setup. No voice feature was found in the reviewed Raval
  extension scope.
- All reviews page: groups stored comments by host/page, searches text/title/URL/selector, opens a
  page with its pins, and supports copy scopes.
- Agent-ready comment export: Markdown or JSON copied by selected/page/all scope, plus ZIP
  containing `review.md`, `annotations.json` and available screenshots. Raval's viewport/region
  PNG and design-token JSON are different outputs, not comment-export counterparts.
- Extension Settings pages: General (pill corner, screenshot default, copy format, enabled
  origins), Shortcuts (record/reset/conflict feedback and Chrome global-toggle link), and Voice.
  Shortcut customisation and the global extension command are distinct.
- Measurement evidence can be attached to a comment, retaken, edited and transferred from the
  standalone per-page measurement store. It is separate from ordinary comment DOM context.
- Redline Measure has element, point-pair and rectangle submodes; element-pair selection offers
  multiple edge/axis relations. These variants are additional to the frozen matched element-pair
  task.
- Redline's standalone markup currently lists pen, arrow, region shot, selection, colors,
  widths, undo/redo and delete/clear. It is session-scoped per page and is not the persisted,
  exported comment record.

### Raval-only or product-specific detail

- Word-under-pointer inspection: Raval finds a text `Range` for a rendered word, highlights it,
  and shows typography and colors for its containing element. Redline's inspected target is an
  element; no word-range inspection control was found in the reviewed Redline source/UI.
- Raval's Annotate subtools include element-size callout, free-position note, bendable arrow with
  configurable endpoints, and freehand pen; notes offer four system-font stacks and size
  choices. These are not Redline's anchored comments, and are not made durable by the in-memory
  page shelf.
- Raval Measure can chain two to five element pins; this capacity differs from the matched
  two-element task and Redline's manual point/rectangle measurement variants.
- Raval's global token view classifies CSS custom properties into color/space/font/other, lets
  users filter and copy values, and downloads JSON. This differs from Redline's selected-element
  variable/rule inspection.
- Raval in-page panel has contextual options for rulers, spacing, guide visibility/labels/gaps,
  snapping and placement, plus stored panel position and mark color. Its `?` panel documents
  mode and subtool shortcuts. No separate extension options page was found in the reviewed
  Raval manifest/entrypoint scope.
- First-install welcome page links to practice, explains shortcut conflicts and the limits on
  browser-internal pages, and states which content is page-session-only. Raval also ships a
  companion website/docs. Redline's inspected setup surface is its README plus the optional
  voice-helper setup UI; no general first-install welcome page was found among its reviewed
  extension entrypoints.

### Typography and brand asset facts (no aesthetic judgment)

- Redline product UI source declares the system sans stack
  `ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif` and a system monospace stack;
  `styles.css` sets px-based type/theme values. Brand docs specify an editorial headline
  direction but identify no bundled marketing typeface. Product copy says “Make your point.
  Precisely.” and “Pin feedback. Keep the context.”
- Redline's identity files include `docs/brand/assets/redline-mark.svg`,
  `redline-mark-v1.png`, `redline-wordmark-v1.png`, and `redline-brand-board-v1.png`; runtime
  icon PNGs are 16/32/48/128 px. Store artwork includes a 128 px icon, two 1280×800 screenshots,
  440×280 and 1400×560 promo tiles. Brand docs distinguish concept/marketing assets from runtime
  UI and state no marketing PNG/font download is in the runtime bundle.
- Raval extension UI uses `Neue Plak Text` with system fallbacks and a `JetBrains Mono`/system
  monospace stack; four TTF faces (Light, Regular, SemiBold, Bold) are shipped under
  `apps/extension/public/assets/fonts/`. Raval source declares white, black/gray and `#FF4500`
  UI tokens. The manifest references 16/32/48/128 px PNGs under
  `apps/extension/public/assets/icons/`. Other source assets include
  `apps/extension/src/assets/icon-source.svg`, `icon.svg` and `raval-logo.svg`; the source tree
  also has website favicon/logo assets. Their runtime role is not inferred from presence alone.
  The website contains Ashbury/Neue Plak font files. These are asset/source facts only; their
  visual quality was not rated.

## Coverage boundaries and omissions

- Covered here: source/documented feature claims, all four Raval modes plus Browse, Redline's
  page review, measurement, guides and markup surfaces, the inspected settings/help/onboarding
  surfaces, voice and code context, exports/persistence, and source-level typography/brand assets.
- Not covered: runtime correctness/usability/visual scores, actual font rendering at matched
  viewports, image/icon inspection at 16/32/128 px, screenshot fidelity, keyboard-only task
  completion, performance/compatibility trials, or any claim that a source path works in the
  installed extension.
- Raval's extension checkout was inspected read-only. Website/store copy is treated as
  documentation, not proof of extension behavior. Items not found are scoped to the reviewed
  local README, extension UI/code and manifest; they are not runtime assertions about another
  distribution/version. The companion website was sampled for the first-install Welcome page;
  its other docs/use-case pages and generated marketing surfaces were not exhaustively
  inventoried.
