# Sol — independent evaluation, round 1 (METHOD v1)

**Overall WITHHELD for both products. No winner or overall /10.** Accessibility has 0/3 supported criteria; performance has 2/3, below its 80% gate. Reliability reaches 4/5. Weighted supported coverage is 88.33%, below 90%. Parent must aggregate reviewer medians and adjudicate sufficiency before category/overall publication.

Method read first. This is unblinded expert inspection: names were visible, visual judgments are subjective, and no human study was conducted. Previous council scores were not read or used. Tests/build counts earn no points. No product edits, reruns, commits or subagents. All 30 entries, actual paths, confidence, limitations and reproduction context are in [sol.json](sol.json).

Evaluated Redline 0.1.0 / 5504b5c dirty and Raval 0.4.0 / 3cf9e30 canonical local builds, not store releases. Functional evidence is three clean-profile repetitions at 1280×800; matched visuals cover 1280×800 and 1440×900, light/dark fixture themes, DPR1. Redline historical source byte equality is not proven; source-only and untouched loaded-artifact attestation are the disclosed boundary.

Corrected audit/summary override RUNTIME.md. Raval exact region 300×200; Redline declares 300×200 and saves 298×198. Both deliver dormant/passive page clicks and intercept active capture clicks. Settled Raval toolbar is opaque. Global token browsing is unique-Raval, excluded from shared denominators. Raval default captures use fallback sans; forced Neue Plak is only a supplementary intended view. Headless shortcut/download/output gaps are NE, not product failures.

| Criterion (METHOD order) | Redline 0–4 | Raval 0–4 |
|---|---:|---:|
| F1 — Inspection | 3 | 2 |
| F2 — Measurement | 3 | 2 |
| F3 — Guides/rulers | 3 | 2 |
| F4 — Annotation/markup | 2 | 2 |
| F5 — Capture/export | 2 | 3 |
| R1 — Numeric/output truth | 2 | 2 |
| R2 — Persistence/lifecycle | 2 | 2 |
| R3 — Cancellation/undo | 3 | 2 |
| R4 — Tool transitions | 3 | 2 |
| R5 — Capture/failure integrity | NE | NE |
| U1 — Findability/labels | 2 | 2 |
| U2 — Task steps and feedback | 3 | 3 |
| U3 — Recovery | 3 | 2 |
| U4 — Obstruction/density | 2 | 3 |
| U5 — Coherent navigation/modes | 2 | 3 |
| V1 — Typography/readability | 2 | 2 |
| V2 — Hierarchy/composition | 2 | 3 |
| V3 — Spacing/alignment | 2 | 3 |
| V4 — Color/contrast/state differentiation | 3 | 2 |
| V5 — Component/icon/motion consistency | 2 | 3 |
| B1 — Distinctive identity | 3 | 3 |
| B2 — Icon/wordmark legibility at actual sizes | 3 | 2 |
| B3 — Coherence across surfaces/assets | 3 | 2 |
| B4 — Product language/positioning | 3 | 3 |
| A1 — Keyboard task completion/focus | NE | NE |
| A2 — Semantics/announcements | NE | NE |
| A3 — Contrast/reduced motion | NE | NE |
| P1 — Dormant/active overhead | 2 | 2 |
| P2 — Interaction latency | NE | NE |
| P3 — Page interference across fixtures | 2 | 2 |

These are criterion judgments, not assertions that every required subtask passed. A 2 can reflect demonstrated basic operation with incomplete or inconsistent scope. Missing critical evidence is NE; unknown cases are never counted as passes. No 4 is awarded because representative edge/error/narrow/motion coverage is incomplete.

| Category | Weight | Redline / Raval supported | Gate | Evidence boundary |
|---|---:|---|---|---|
| F | 15% | 5/5 / 5/5 | qualifies for parent aggregation | Capabilities evidenced at basic/core levels; edits/offscreen capture and scoped Raval tokens remain incomplete; unique capabilities excluded. |
| R | 25% | 4/5 / 4/5 | qualifies for parent aggregation | 80% item coverage exactly; R5 NE for failure integrity. Baseline trial counts do not imply full reliability. |
| U | 20% | 5/5 / 5/5 | qualifies for parent aggregation | Expert heuristic ratings backed by traces/screenshots; no human timings or discoverability population. |
| V | 20% | 5/5 / 5/5 | qualifies for parent aggregation | 64 original-resolution images enumerated, including all 4 size/theme combinations for 6 states per product. Dense/error/narrow/motion limits prevent excellent-state assertions. |
| B | 10% | 4/4 / 4/4 | qualifies for parent aggregation | Equivalent native icons inspected at 16/32/128; runtime and concept assets distinguished. Small runtime wordmark evidence partial; no recognition study. |
| A | 5% | 0/3 / 0/3 | does not qualify | No complete keyboard task, screen-reader semantics, measured contrast or reduced-motion runtime audit. |
| P | 5% | 2/3 / 2/3 | does not qualify | Coarse overhead and contextual clicks measured; interaction latency NE and active hover target offscreen on larger fixtures. |

## Visual and brand critique

Redline successfully connects its extended-foot R, red numbered targets, selection outlines and ink toolbars to the idea of precise markup. The native R remains readable at 16px, with a stronger silhouette at 32/128. Settings and empty reviews repeat the same mark and type roles. Its system sans and monospace pairing is appropriate for labels and CSS/numeric data. The heavy raster wordmark/brand board is a separate marketing direction, not evidence that runtime typography has that weight or finish.

The largest Redline visual weakness is composition under simultaneous tools. In every inspected markup viewport/theme, the main bottom-right toolbar intersects the lower-center palette. The variable inspector at 1280 also descends behind the toolbar; CSS values and selector metadata are compressed or truncated. Guide controls present many symbols and a tiny monospace hint without the generous label structure of settings. The result is a coherent palette with uneven density and surface hierarchy. References: `trials/redline/VIS/1-1280x800-light/{markup,inspect-vars,guides,options}.png` and the corresponding 1440×900/dark markup frames, all under the runtime evidence root.

Raval successfully uses one centered toolbar anchor, thin line icons, white rounded cards, orange outlines, peach selections, even toggle rows and aligned popovers. A/B measurement badges and the next-element instruction communicate the basic sequence cleanly. Those structural choices hold at both sizes and on both fixture themes; a white panel on a dark page is not inherently a defect. It avoids Redline's bar-to-bar collision in the sampled states.

Raval's tiny gray secondary labels, token values and segmented controls weaken readability and emphasis. Its icon-only bar makes tool names less immediately visible than Redline's main labels; the shortcut sheet supplies useful language but is itself dense. Typography is judged as actually rendered fallback sans at default, with 13px surface font metadata, not as an imagined loaded Neue Plak design. Numeric/data roles use monospaced treatment, but no complete rendered-size/line-height census or contrast measurement exists. References: `trials/raval/VIS/1-1280x800-light/{guides,markup,tokens,shortcuts}.png`, corrected `VISC/.../font-evidence.json`, and the native screenshot list below.

Raval's orange ruler-frame launcher is meaningfully tied to measurement at 128px, but its internal ruler detail collapses at 16px. Its black angular toolbar mark differs from that launcher silhouette; the source `raval-logo.svg` also contains the angular motif. This limits cross-surface coherence without making either mark intrinsically poor. Redline's simpler R repeats more directly across runtime surfaces. No matched small Raval wordmark raster or recognition study was available; no marketing-versus-runtime comparison was used.

All color/readability comments above are expert visual impressions. They are not measured WCAG results. The page's blue Syne-free fixture heading is host content and contributes no product typography points. The T02 Raval details screenshot appears transient/pale and is excluded as evidence of a settled opacity defect; its settled box-model panel supports styling inspection instead. Static frames do not establish motion excellence.

## Priority findings and reproducible acceptance

### S01 P1 — Declared region size disagrees with saved pixels

Product: redline. Classification: **product-defect**. Confidence: high.

A precise crop is two pixels smaller on each axis than represented; downstream pixel comparisons/export users receive misleading geometry. Frequency: 3/3 corrected region trials.

Reproduce: Activate region capture; drag 300×200; compare card declaration to newly downloaded PNG IHDR.

Acceptance: For 300×200 and fractional/boundary selections, reported output dimensions equal decoded PNG dimensions and intended crop; use fresh download IDs, no loose tolerance.

Evidence: `docs/evaluation/evidence/runtime/corrected-summary.json`, `docs/evaluation/evidence/runtime/trials-corrections/redline/T08C/c1-1280x800/result.json`.

### S02 P1 — Markup palette collides with the main toolbar

Product: redline. Classification: **design-inconsistency**. Confidence: high.

Palette controls are visually obscured where bars intersect; simultaneous utility controls lose a clear hierarchy. Frequency: All four matched markup size/theme screenshots.

Reproduce: Open markup with default bottom-right main toolbar in each sampled viewport/theme.

Acceptance: All palette controls and instructions remain visible, separated from the main toolbar and hit-testable; verify both sizes/themes and supported toolbar corners.

Evidence: `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1280x800-light/markup.png`, `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1440x900-dark/markup.png`.

### S03 P1 — Accessibility and failure-state coverage cannot support an overall score

Product: both. Classification: **untested-claim**. Confidence: medium.

Current baseline cannot establish keyboard-only completion, accessible feedback or capture integrity during page changes. Frequency: Pack-wide missing required checks.

Reproduce: Audit T11 pointer use/BODY focus and missing T08 offscreen/navigation failure cases.

Acceptance: Collect full keyboard-only workflows with deep focus records, semantics/announcement checks, measured contrast/reduced motion, and capture cancel/navigation/failure artifacts before recomputing gates.

Evidence: `docs/evaluation/evidence/runtime/EVIDENCE-AUDIT.md`, `docs/evaluation/evidence/runtime/corrected-summary.json`.

### S04 P2 — Reload active-state mismatch needs supported-UI confirmation

Product: raval. Classification: **untested-claim**. Confidence: medium.

User may see pressed mode while guides are absent and need a power cycle; stored guides themselves are retained. Frequency: 3/3 canonical T06 observations.

Reproduce: Through supported browser action, create guides, reload, reopen and compare pressed mode with overlay; record before recovery.

Acceptance: Either reopened active tool actually handles input/displays saved guides or clearly shows inactive state; preserve guide records without unexplained off/on recovery. Classify product-defect only after this reproduction.

Evidence: `docs/evaluation/evidence/runtime/trials/raval/T06/1-1280x800/trace.json`, `docs/evaluation/evidence/runtime/trials/raval/T06/2-1280x800/trace.json`, `docs/evaluation/evidence/runtime/trials/raval/T06/3-1280x800/trace.json`.

### S05 P2 — One distance cannot distinguish required spatial relationships

Product: raval. Classification: **capability-gap**. Confidence: medium.

Overlap, containment and touching all display 0px, limiting diagnostic usefulness; rounded fractional gaps obscure precision. Frequency: T03/T04 repeats 1–3.

Reproduce: Measure ov-a/ov-b, outer/inner, t1/t2, d1/d2 and fractional A/B in both orders.

Acceptance: For the shared diagnostic goal, visibly distinguish relation/axis and show or disclose rounding; preserve valid scalar-gap semantics rather than treating zero as incorrect.

Evidence: `docs/evaluation/evidence/runtime/trials/raval/T03/1-1280x800/trace.json`, `docs/evaluation/evidence/runtime/trials/raval/T04/1-1280x800/trace.json`.

### S06 P2 — Small secondary typography loses useful information

Product: both. Classification: **design-inconsistency**. Confidence: medium.

Redline CSS/guide metadata is compressed/truncated; Raval light gray token values/help labels are small and weakly emphasized. Frequency: Repeated overlay patterns; default captured font state.

Reproduce: Open variable inspector, guide controls, tokens and help at native DPR1; inspect complete values and secondary instructions.

Acceptance: Full critical values accessible without hidden clipping; readable secondary type at intended scale; measure final foreground/background contrast and check zoom, avoiding claims from screenshot impression alone.

Evidence: `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1280x800-light/inspect-vars.png`, `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1280x800-dark/guides.png`, `docs/evaluation/evidence/runtime/trials/raval/VIS/1-1280x800-light/tokens.png`, `docs/evaluation/evidence/runtime/trials/raval/VIS/1-1280x800-light/shortcuts.png`.

### S07 P2 — Native launcher and in-page symbol use different identities

Product: raval. Classification: **design-inconsistency**. Confidence: medium.

Orange ruler-frame icon and black angular toolbar mark make recognition across surfaces less immediate. Frequency: Native icons versus all settled toolbar states.

Reproduce: Compare manifest-native icon with leftmost toolbar mark at actual sizes.

Acceptance: Adopt a documented relationship or consistent silhouette across launcher, toolbar and onboarding; inspect 16/32/128 and runtime placement. Do not require a full marketing redesign.

Evidence: `docs/evaluation/evidence/brand/raval-icon-16.png`, `docs/evaluation/evidence/brand/raval-icon-128.png`, `docs/evaluation/evidence/runtime/trials-corrections/raval/VISC/c1-1280x800-light/toolbar-rest.png`.

### S08 P2 — Esc and unreadable-stylesheet outcomes were labeled ok

Product: raval. Classification: **untested-claim**. Confidence: medium.

Users may remain in active mode or mistake a partial token list for a complete scan; raw observations do not validate expected behavior. Frequency: T10 discloses:false and T11 deactivatedByEsc:false in all 3 repeats.

Reproduce: Use second-origin stylesheet fixture and D token panel; independently walk R/D/Esc cascade through supported UI.

Acceptance: Disclose unreadable stylesheet scope; document/assert expected Esc level on each press and verify actual mode/page input. Confirm before classifying a broader runtime defect.

Evidence: `docs/evaluation/evidence/runtime/trials/raval/T10/1-1280x800/trace.json`, `docs/evaluation/evidence/runtime/trials/raval/T11/1-1280x800/trace.json`.

### S09 P2 — Large-fixture active hover is recorded against an offscreen target

Product: both. Classification: **harness-limitation**. Confidence: high.

Coarse no-longtask results cannot establish overlay work or interaction latency on the intended target. Frequency: 12/18 T12C runs (both products, 1k/10k, three repeats).

Reproduce: Read t12c.hoverTarget.box: y=-1640 after prior scrolling.

Acceptance: In a future evidence run assert target intersects viewport and pointer hit-test resolves to it before measurement; collect event-to-paint latency and extension-free baseline. No rerun performed in this review.

Evidence: `docs/evaluation/evidence/runtime/trials-corrections/redline/T12C/c1-1280x800-n1000/trace.json`, `docs/evaluation/evidence/runtime/trials-corrections/raval/T12C/c1-1280x800-n10000/trace.json`.

### S10 P3 — Declared typeface differs from captured default rendering

Product: raval. Classification: **design-inconsistency**. Confidence: high.

Intended Neue Plak identity cannot be credited to the fallback UI actually seen. Frequency: Four default VISC size/theme states.

Reproduce: Inspect declaredFaces before any forced FontFace.load; compare against supplemental forced-loaded image.

Acceptance: Document intentional fallback or demonstrate intended faces loaded at settled default capture without manual force; preserve readable fallback and verify text-bearing panels across states.

Evidence: `docs/evaluation/evidence/runtime/trials-corrections/raval/VISC/c1-1280x800-light/font-evidence.json`, `docs/evaluation/evidence/runtime/trials-corrections/raval/VISC/c1-1280x800-light/toolbar-loaded-fonts.png`.

## Unsupported assertions and corrections

- `docs/evaluation/evidence/runtime/RUNTIME.md`: All task bodies/ok counts establish completed tasks; no NE. **Correction:** Use corrected-summary coverageMatrix; omit shakeout r9 and unasserted/never-run subtasks. No blanket pass.
- `docs/evaluation/evidence/runtime/RUNTIME.md`: Raval region PNG is full viewport; active interception differs; zero legacy longtasks proves no overhead; faded panel is rest. **Correction:** T08C/T12C/VISC supersede these interpretations: exact Raval crop, both intercept active, buffered zero longtasks only coarse sampling, settled panel opaque.
- `docs/evaluation/evidence/runtime/RUNTIME.md`: T04 Raval outputs 40/60/121/132 px on canonical pairs. **Correction:** Canonical repeats 1–3 raw T04 trace details show 0/0/0/120 px. Use raw refs, not narrative numbers.
- `docs/evaluation/evidence/runtime/EVIDENCE-AUDIT.md`: All T02 hover/box-model states asserted and all source files absolutely byte-identical to evaluated inputs. **Correction:** Redline raw T02 hover detail cardText is empty; field-presence booleans and screenshots support availability, not full numeric truth. Audit itself disclaims historical Redline source byte equality. Limit attestation accordingly.
- `docs/evaluation/evidence/runtime/corrected-summary.json`: Active inspect-hover goal fully validated at 1k/10k nodes. **Correction:** Every larger T12C trace records #n50 box y=-1640; mode engagement and clicks are supported, target-hit processing/active hover latency is not.
- `docs/evaluation/evidence/runtime/trials/raval/T02/1-1280x800/t02-details.png`: Pale detail panel proves settled low-opacity UI. **Correction:** Frame visibly appears transient like original toolbar; no settled detail-panel opacity evidence. Do not score that fading as a defect. Use settled boxmodel frame for panel styling.
- `docs/evaluation/evidence/runtime/trials-corrections/raval/VISC/c1-1280x800-light/font-evidence.json`: Declared font or fonts.check true proves shipped Neue Plak rendered. **Correction:** All four declared faces unloaded in default run; forced-loaded supplement does not replace actual default font evidence.

No confirmed loss of a successfully saved record or wrong-page screenshot is established. Session-only notes/drawings are not treated as saved-record loss. Redline's crop discrepancy is minor observed output truth error; the material-measurement gate is not asserted from it. Potential blocked workflows and capture failure gates remain incompletely tested. This review is a baseline and design/evidence plan, not release approval.

## Viewed images

Every file below was opened with view_image at original resolution. This includes 48 matched images: both products × four size/theme combinations × settled toolbar rest/hover, hover inspect, measurement, guides and markup. Supplementary images are identified by their filenames. Paths are workspace-relative.

- `docs/evaluation/evidence/runtime/trials-corrections/redline/VISC/c1-1280x800-light/toolbar-rest.png`
- `docs/evaluation/evidence/runtime/trials-corrections/redline/VISC/c1-1280x800-light/toolbar-hover.png`
- `docs/evaluation/evidence/runtime/trials-corrections/redline/VISC/c1-1280x800-light/hover-inspect.png`
- `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1280x800-light/measurement.png`
- `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1280x800-light/guides.png`
- `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1280x800-light/markup.png`
- `docs/evaluation/evidence/runtime/trials-corrections/raval/VISC/c1-1280x800-light/toolbar-rest.png`
- `docs/evaluation/evidence/runtime/trials-corrections/raval/VISC/c1-1280x800-light/toolbar-hover.png`
- `docs/evaluation/evidence/runtime/trials-corrections/raval/VISC/c1-1280x800-light/hover-inspect.png`
- `docs/evaluation/evidence/runtime/trials/raval/VIS/1-1280x800-light/measurement.png`
- `docs/evaluation/evidence/runtime/trials/raval/VIS/1-1280x800-light/guides.png`
- `docs/evaluation/evidence/runtime/trials/raval/VIS/1-1280x800-light/markup.png`
- `docs/evaluation/evidence/runtime/trials-corrections/redline/VISC/c1-1280x800-dark/toolbar-rest.png`
- `docs/evaluation/evidence/runtime/trials-corrections/redline/VISC/c1-1280x800-dark/toolbar-hover.png`
- `docs/evaluation/evidence/runtime/trials-corrections/redline/VISC/c1-1280x800-dark/hover-inspect.png`
- `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1280x800-dark/measurement.png`
- `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1280x800-dark/guides.png`
- `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1280x800-dark/markup.png`
- `docs/evaluation/evidence/runtime/trials-corrections/raval/VISC/c1-1280x800-dark/toolbar-rest.png`
- `docs/evaluation/evidence/runtime/trials-corrections/raval/VISC/c1-1280x800-dark/toolbar-hover.png`
- `docs/evaluation/evidence/runtime/trials-corrections/raval/VISC/c1-1280x800-dark/hover-inspect.png`
- `docs/evaluation/evidence/runtime/trials/raval/VIS/1-1280x800-dark/measurement.png`
- `docs/evaluation/evidence/runtime/trials/raval/VIS/1-1280x800-dark/guides.png`
- `docs/evaluation/evidence/runtime/trials/raval/VIS/1-1280x800-dark/markup.png`
- `docs/evaluation/evidence/runtime/trials-corrections/redline/VISC/c1-1440x900-light/toolbar-rest.png`
- `docs/evaluation/evidence/runtime/trials-corrections/redline/VISC/c1-1440x900-light/toolbar-hover.png`
- `docs/evaluation/evidence/runtime/trials-corrections/redline/VISC/c1-1440x900-light/hover-inspect.png`
- `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1440x900-light/measurement.png`
- `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1440x900-light/guides.png`
- `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1440x900-light/markup.png`
- `docs/evaluation/evidence/runtime/trials-corrections/raval/VISC/c1-1440x900-light/toolbar-rest.png`
- `docs/evaluation/evidence/runtime/trials-corrections/raval/VISC/c1-1440x900-light/toolbar-hover.png`
- `docs/evaluation/evidence/runtime/trials-corrections/raval/VISC/c1-1440x900-light/hover-inspect.png`
- `docs/evaluation/evidence/runtime/trials/raval/VIS/1-1440x900-light/measurement.png`
- `docs/evaluation/evidence/runtime/trials/raval/VIS/1-1440x900-light/guides.png`
- `docs/evaluation/evidence/runtime/trials/raval/VIS/1-1440x900-light/markup.png`
- `docs/evaluation/evidence/runtime/trials-corrections/redline/VISC/c1-1440x900-dark/toolbar-rest.png`
- `docs/evaluation/evidence/runtime/trials-corrections/redline/VISC/c1-1440x900-dark/toolbar-hover.png`
- `docs/evaluation/evidence/runtime/trials-corrections/redline/VISC/c1-1440x900-dark/hover-inspect.png`
- `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1440x900-dark/measurement.png`
- `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1440x900-dark/guides.png`
- `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1440x900-dark/markup.png`
- `docs/evaluation/evidence/runtime/trials-corrections/raval/VISC/c1-1440x900-dark/toolbar-rest.png`
- `docs/evaluation/evidence/runtime/trials-corrections/raval/VISC/c1-1440x900-dark/toolbar-hover.png`
- `docs/evaluation/evidence/runtime/trials-corrections/raval/VISC/c1-1440x900-dark/hover-inspect.png`
- `docs/evaluation/evidence/runtime/trials/raval/VIS/1-1440x900-dark/measurement.png`
- `docs/evaluation/evidence/runtime/trials/raval/VIS/1-1440x900-dark/guides.png`
- `docs/evaluation/evidence/runtime/trials/raval/VIS/1-1440x900-dark/markup.png`
- `docs/evaluation/evidence/brand/redline-icon-16.png`
- `docs/evaluation/evidence/brand/redline-icon-32.png`
- `docs/evaluation/evidence/brand/redline-icon-128.png`
- `docs/evaluation/evidence/brand/raval-icon-16.png`
- `docs/evaluation/evidence/brand/raval-icon-32.png`
- `docs/evaluation/evidence/brand/raval-icon-128.png`
- `docs/brand/assets/redline-wordmark-v1.png`
- `docs/brand/assets/redline-brand-board-v1.png`
- `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1280x800-light/inspect-vars.png`
- `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1280x800-light/options.png`
- `docs/evaluation/evidence/runtime/trials/redline/VIS/1-1280x800-light/reviews.png`
- `docs/evaluation/evidence/runtime/trials/raval/VIS/1-1280x800-light/tokens.png`
- `docs/evaluation/evidence/runtime/trials/raval/VIS/1-1280x800-light/shortcuts.png`
- `docs/evaluation/evidence/runtime/trials/raval/T02/1-1280x800/t02-details.png`
- `docs/evaluation/evidence/runtime/trials/raval/T02/1-1280x800/t02-boxmodel.png`
- `docs/evaluation/evidence/runtime/trials-corrections/raval/VISC/c1-1280x800-light/toolbar-loaded-fonts.png`

