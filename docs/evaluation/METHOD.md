# Redline × Raval evaluation protocol v1

Frozen before new product scoring: 2026-11-06. Changes require a version and a rerun of both products. This evaluates the local source builds, not an unspecified Chrome Store version. Preserve current source; no product fixes until the baseline report is complete.

## Purpose and validity

Evaluate capability, actual behavior, usability, aesthetic quality and brand coherence as separate questions. The previous council numbers were uncalibrated engineering opinions. They are superseded as comparative evidence, not erased. Passing Redline tests does not reduce Raval's score. Architecture and test counts earn no product points.

This is an expert inspection plus controlled technical experiment, not a user study. Agent-operated task timings measure automation/script execution, not human ease or discoverability. Aesthetic ratings are anchored judgments, not objective measurements. Report disagreement and uncertainty.

## Fixed weights and subcriteria

Each bullet within a category has equal weight. Freeze the complete feature/task inventory before executing trials; add newly discovered features to an appendix rather than silently changing denominators.

| Category | Weight | Scored subcriteria |
| --- | ---: | --- |
| F — Feature completeness | 15% | Inspection; measurement; guides/rulers; annotation/markup; capture/export. Score each against the shared scenario requirements, with unique capabilities in a separate unweighted appendix. |
| R — Correctness and reliability | 25% | Numeric/output truth; persistence/lifecycle; cancellation/undo; tool transitions; capture/failure integrity. |
| U — Interaction and usability | 20% | Findability/labels; task steps and feedback; recovery; obstruction/density; coherent navigation/modes. |
| V — Visual design | 20% | Typography/readability; hierarchy/composition; spacing/alignment; color/contrast/state differentiation; component/icon/motion consistency. |
| B — Branding | 10% | Distinctive identity; icon/wordmark legibility at actual sizes; coherence across surfaces/assets; product language and positioning. |
| A — Accessibility | 5% | Keyboard task completion/focus; semantics/announcements; contrast/reduced motion. |
| P — Performance/compatibility | 5% | Dormant/active overhead; interaction latency; page interference across fixtures. |

## Rating scale (0–4; category result ×2.5 yields /10)

- **0:** absent, task impossible, or severe failure. Absence needs inventory/code verification; an inaccessible test environment is NE instead.
- **1:** present but major failures/friction; substantial workaround needed.
- **2:** basic task works; material inconsistency, errors or friction remain.
- **3:** expected tasks and representative edge cases work; clear, coherent presentation with minor issues.
- **4:** consistently excellent across all sampled required states, including edge cases; no material observed issue. Requires runtime/visual evidence, not feature claims.
- **NE:** not evaluated or insufficient evidence. Never convert to zero, pass, or an average.
- **NA:** genuinely irrelevant to a shared task, with written rationale fixed before trials; cannot hide a missing promised feature.

Category-specific anchor interpretation: F grades completion of the required capability set (0 none, 1 under half, 2 basic majority, 3 all core, 4 all core plus sampled edges). R grades observed success/accuracy (0 severe failure, 1 frequent failures, 2 happy path only, 3 required baseline trials pass, 4 baseline and edge/failure trials pass). U grades the explicit five heuristics using task traces; extra clicks alone do not prove worse usability. V/B grade visible consistency/readability/coherence with annotated screenshot references; a reviewer must name the defect separating a 2 from a 3 or a 3 from a 4. A/P require measured checks, not source presence alone.

## Coverage and aggregation

Every item: requirement ID, product/version, state, evidence path, actual result, expected result, rating or NE, rationale, confidence, and reproduction. Separate `present`, `working`, `reliable`, `usable`, `visually coherent`; do not collapse into a feature checkbox.

Report category score only if at least 80% of its predeclared subcriteria have sufficient evidence for BOTH products. For incomplete categories report evidence coverage and a provisional observed-only score, clearly labeled, without imputing missing items. Publish an overall score only when every category qualifies and at least 90% of all weighted items are evaluated for both. Otherwise **overall withheld**; never renormalize unknown categories away. Total = Σ(weight × category /10), expressed /10. No ranking when uncertainty intervals overlap materially. No overall superiority claim from capability breadth alone.

Confirmed loss of a successfully saved record, materially incorrect measurement represented as true, wrong-page screenshot, or blocked core workflow is a release gate regardless of total. Historical immutable evidence is not a live ruler: evaluate each against its disclosed behavior.

## Inventory and matching rules

Inventory both directions from README, UI, and code, grouped by user goal. Mark shared, unique-Raval, unique-Redline, claimed-only, and unsupported. Unique features (e.g. voice, framework/source context, curved arrows, global token browsing) are documented and tested where possible but cannot pad shared-feature scores. A missing direct counterpart must not be forced into a contrived task.

## Matched environment and scenarios

Use the same Chromium executable/version, machine, viewport 1280×800 and 1440×900, DPR, fixture page, initial storage, and fonts for both products. Isolate profiles so extensions never interfere. Record source HEAD + dirty content hashes, build commands, any build-tool deviations, browser args, OS, CPU and DPR. No editing either product to make a trial pass. Fixture changes apply equally. Build Raval from a workspace-local copy if needed; never write its reference checkout. A reconstructed bundle must be disclosed and cannot stand in silently for a production build.

Shared trial set (three clean-profile repetitions each where executable):

| ID | Task and expected observation |
| --- | --- |
| T01 | Activate, locate tools, inspect an element, exit; page input restored. |
| T02 | Inspect typography/colors/box model and copy available CSS/value output. |
| T03 | Measure separated fractional boxes in both orders and axes; compare actual output to DOM ground truth. |
| T04 | Overlap, containment, touching, diagonal cases; record semantics, not only absolute delta. |
| T05 | Scroll, nested scroller, fixed/sticky target and layout shift; distinguish live vs historical presentation. |
| T06 | Place/move/snap/delete guides, undo/redo, reload and mode-switch visibility. |
| T07 | Draw/edit arrow and pen, undo, cancel, switch tools both directions; correct tool receives input. |
| T08 | Region/viewport capture and PNG fidelity against target geometry; offscreen/view-change behavior. |
| T09 | Available comments/notes: save, leave/return, reload, edit/delete/undo. Unique voice/source/export tracked separately. |
| T10 | Inspect/export tokens; verify declared vs resolved values and inaccessible stylesheet disclosure. |
| T11 | Keyboard-only activation/selection/action/cancel/focus return; record where pointer required. |
| T12 | 100/1,000/10,000-node pages: dormant and active latency/overhead plus host-page click/scroll interference. |

Report trials attempted/completed, success numerator/denominator, outputs, clicks/key presses, capture latency and repeat distributions. Failed selectors/harness errors are not product defects until reproduced through actual supported UI. No result may be called reliable from one happy-path run. Manual expert walkthrough counts as one inspection, not a human usability population.

## Visual and brand evidence pack

Matched screens for both: dormant/activation, toolbar, hover inspect, measurement pair/result, guides, markup, token panel, export/capture and keyboard focus; also each product's unique settings/review/help surfaces without inventing missing counterparts. Capture at both declared viewport sizes on the SAME light and dark fixture pages. Include normal, selected, dense, empty, error and narrow-space states where reachable. Do not compare a polished marketing graphic to a raw runtime screen.

Record actual font family/size/weight/line height, control dimensions, spacing, contrast pairs, truncation/overlap and scale behavior. Inspect original icon at 16/32/128 px and existing wordmark/promo assets separately from runtime UI. Brand judgment must cite assets and visible product language. Review screenshots at native resolution; a code-only styling assessment remains NE for aesthetic appeal. Label missing states, unavailable assets and screenshot capture distortions.

## Evidence and council

Aggregation clarification fixed before reviewer scoring: preserve each reviewer's item ratings.
For a supported item with at least two ratings use the median, and show min–max disagreement;
with fewer than two supported ratings leave the combined item NE. If reviewers dispute evidence
sufficiency, adjudicate that evidence first; unresolved items stay NE. Calculate category and
overall coverage from the combined items using the gates above. Do not replace missing product
evidence with agreement among reviewers. Report source-only, runtime and visual evidence levels
separately. This clarification changes no weights, tasks or score anchors.

Store reproducible harness/fixture and machine-readable results under `docs/evaluation/evidence/`, disposable builds/profiles under `.orca-scratch/evaluation/` or TMPDIR. Evidence IDs link directly to files. Preserve raw failures and retries. Findings classify product defect, capability gap, design inconsistency, harness limitation or untested claim; priority includes user impact and frequency, not just reviewer preference.

After collection, give the SAME frozen method, inventory and evidence to three independent providers. Blind product labels on matched visual pairs where practical, disclose unblinding. Reviewers score subcriteria, cite evidence, assign confidence, and flag unsupported cells NE. They cannot invent weights or top-level scores. Compare disagreement at item level; parent computes valid aggregates mechanically. No product fixes during scoring. The output is an evidence ledger, category scorecard/coverage, visual/brand critique and prioritized improvement plan—not a new unsupported winner.
