# Redline × Raval: evidence-based baseline

Evaluation date: 2026-11-06. **Overall score withheld for both; no overall winner.**
This report supersedes the previous uncalibrated comparison, not the underlying verified fixes.
No product code was changed during this evaluation.

## What was evaluated

Local Redline 0.1.0 (dirty working tree, HEAD `5504b5c`) and Raval 0.4.0 (clean HEAD `3cf9e30`),
canonically built and run separately on the same synthetic pages, Chromium build and machine.
Core tasks ran in three isolated-profile repetitions; matched visual states cover 1280×800 and
1440×900, light and dark fixture backgrounds. The source inventory contains 17 core rows and
12 unweighted appendix rows. Raw collection contains 109 records/331 screenshots; corrections
add 32 runs. These counts are collection volume, not evidence that every requirement passed.

This is unblinded expert inspection plus technical trials, not a human usability study. Product
names were visible; the work lives in the Redline repository, so familiarity bias is possible.
Scores are anchored ordinal judgments, not scientific measurements. No test-count bonus.

## Method and result

The [protocol](METHOD.md) fixed weights, 30 subcriteria, 0–4 anchors, matched tasks, and coverage
gates before reviewer scoring. Three providers rated the same corrected evidence. The parent
validated references, adjudicated invalid claims and calculated item medians, then category means
×2.5. Disputed evidence stays NE; weights are never redistributed to hide missing categories.

| Category | Weight | Paired supported items | Redline /10 | Raval /10 |
| --- | ---: | ---: | ---: | ---: |
| Sampled feature completeness | 15% | 4/5 | 7.5 | 6.25 |
| Correctness/reliability | 25% | 3/5 | withheld | withheld |
| Interaction/usability (expert heuristics) | 20% | 5/5 | 6.5 | 6.5 |
| Visual design (expert inspection) | 20% | 5/5 | 5.5 | 6.5 |
| Branding | 10% | 2/4 | withheld | withheld |
| Accessibility | 5% | 0/3 | withheld | withheld |
| Performance/compatibility | 5% | 0/3 | withheld | withheld |
| **Overall** | **100%** | **72% weighted support** | **withheld** | **withheld** |

The protocol requires ≥80% paired support in EVERY category and ≥90% weighted support overall.
Neither gate is met. A category's published value summarizes only supported items; the completeness
score omits F3 because Raval rulers were not exercised. It is not full feature parity proof.
Reviewer ranges overlap and these category differences do not establish overall superiority.
Machine results and exclusions: [scorecard.json](scorecard.json), [ADJUDICATION.md](ADJUDICATION.md).
Reproduce: `node docs/evaluation/aggregate.mjs`.

## Typography, aesthetics and branding

**The strongest shared finding is composition, not a need for a new logo or font.** Redline's
markup palette intersects its main toolbar at both sampled widths; the expanded variable
inspector reaches behind the toolbar at 1280×800. Text and primary actions become crowded or
obscured. Controls are distributed across several screen anchors with different styling and
symbol conventions. Those are visible usability and visual-system problems, even though many
individual features work.

Raval's centered toolbar and aligned popovers present a more unified hierarchy in the sampled
states. Its small gray labels and icon-only controls have their own discoverability/readability
costs. Two reviewers preferred its typography/component cohesion; the third preferred several
Redline typography/color choices. The combined typography rating is tied; hierarchy, spacing
and component-consistency medians favor Raval, while color/state differentiation favors Redline.
This is not a claim that every Raval screen is aesthetically better.

Redline's system sans + monospace roles are appropriate for UI and technical values, but current
density, truncation and inconsistent surfaces weaken them. Raval declares Neue Plak fonts; the
default captured run used fallback sans. Forced-loaded font screenshots are supplementary intended
views, not proof of actual default rendering. Choosing a named typeface alone earns no points.

Branding is **not scored as a category yet**. Redline has an existing R/selection-outline identity
and a separate heavy marketing wordmark. The first evidence pack copied unused Raval orange
icons instead of its shipped white two-shape mark. Corrected manifest-matched icons are now
archived, but two valid independent ratings of that same set are not established. We rejected
claims of a shipped brand mismatch based on unused repo assets. Do not redesign either mark
on that evidence. Next brand review should compare actual 16/32/128 icons, wordmarks, launcher,
toolbar, settings/help and promotional language consistently.

Representative native evidence under `evidence/runtime/`:

- Redline collisions: `trials/redline/VIS/1-1280x800-light/markup.png`, `inspect-vars.png`;
  repeated in `1-1440x900-dark/markup.png`.
- Raval settled toolbar: `trials-corrections/raval/VISC/c1-1280x800-light/toolbar-rest.png`;
  original faded toolbar is invalid as a resting-state comparison.
- Raval guides/tokens: `trials/raval/VIS/1-1280x800-light/guides.png`, `tokens.png`.
- Shipped icon evidence: `evidence/brand/assets.json` and `raval-shipped-icon-*.png`.

## Functional findings and corrections

- Redline's chooser exposes fractional distances and explicit relation options; Raval presents
  a simpler rounded distance. This is a precision/breadth versus simplicity tradeoff, not a
  blanket reliability verdict. Zero minimum separation for overlapping shapes can be valid;
  absence of overlap-depth/inset detail is a capability limitation unless the UI promises otherwise.
- Redline repeatedly exports 298×198 for a 300×200 selection. Its card discloses conversion after
  download; the earlier label/filename still disagrees with output. Raval's fresh region downloads
  are exact 300×200. The initial alleged full-viewport Raval crop was a stale-download harness bug.
- Raval's reloaded active panel/content desynchronization was observed three times; recovery
  required reactivation. Its session-only notes/measurements are not called lost saved records.
- Both products pass clicks dormant/passive and intercept during active capture. The first
  performance comparison used different modes and was withdrawn. Corrected coarse frame data
  cannot establish interaction latency; large-fixture active hover targeted an offscreen element.
- Keyboard activation, comment screenshot output, some failure cases and Raval token-export
  content remain unverified. Missing artifacts or test selectors are not automatically product bugs.

Full correction ledger: [EVIDENCE-AUDIT.md](evidence/runtime/EVIDENCE-AUDIT.md).

## Prioritized next work (recommendation, not implemented)

| Priority | Action | Acceptance and reason |
| --- | --- | --- |
| 1 | One coordinated overlay layout system | Main toolbar, markup, inspector and guides never overlap each other's controls at either tested size; long-content actions remain visible/scrollable. Define occupied zones and panel ownership before styling. |
| 2 | Typography and information-density pass | One role-based type scale, consistent label/data treatment, bounded line lengths and explainable truncation; selectors and values can be revealed/copied. Validate actual computed sizes, not merely chosen fonts. |
| 3 | Unify components and interaction language | Shared toolbar/button/segmented-control/tooltip/popover rules, consistent icons and active/destructive treatment; primary actions and mode exit are obvious. Preserve current functionality. |
| 4 | Resolve region-output contract | Card, filename and decoded PNG match the explicitly intended selection model; test exact and fractional/boundary selections without loose tolerances. |
| 5 | Finish the brand assessment before redesign | Correct shipped icons for both, native sizes/themes, consistent product-surface and wordmark sampling. Separate symbol legibility, brand consistency and aesthetic preference. |
| 6 | Close evidence gaps | Paired accessibility tree/focus/contrast/reduced-motion checks; visible active targets and event-to-paint latency; missing lifecycle/edit/failure states; declare exactly what passed. |

Raval issues such as font loading, lifecycle recovery and unreadable-sheet disclosure remain useful
reference findings. They are not a reason to deprioritize Redline's own composition problems.

## Council review

New-method rounds: **1**. Old engineering-review rounds are historical and not combined here.

| Delegate | Overall product score |
| --- | --- |
| GPT Sol | withheld (insufficient coverage) |
| Claude Opus | withheld (insufficient coverage) |
| Gemini Argon | withheld (insufficient coverage) |

All three agree on Redline panel collisions and the need to withhold overall scores. They disagree
on typography/color judgments, branding strength, numeric semantics and evidence sufficiency.
Raw opinions are preserved: [Sol](reviews/sol.md), [Opus](reviews/opus.md), [Gemini](reviews/gemini.md).
Invalid icon, timing and semantic claims are excluded by parent adjudication rather than erased.
