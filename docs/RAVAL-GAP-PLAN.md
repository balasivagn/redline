# Redline versus Raval: improvement plan

> **Comparative scores withdrawn as a benchmark (2026-11-06).** The council numbers below are historical, uncalibrated engineering-review opinions. They used inconsistent rubrics and unequal runtime coverage, and did not systematically assess aesthetics or branding. They do not establish Redline's overall superiority. Preserve the verified implementation/test evidence; the replacement evaluation follows [the frozen protocol](evaluation/METHOD.md). No replacement overall score is valid until its coverage gates are met.

The replacement [evidence-based baseline](evaluation/REPORT.md) is now complete. It withholds overall scores for both products at 72% paired weighted evidence coverage, identifies Redline panel collisions as a concrete visual-design priority, and separates valid findings from harness artifacts. Read that report instead of using the historical scores below as a product ranking.

Baseline reviewed 2026-11-05 against both local working trees. Scores are static code-review judgments, not browser benchmarks. Existing uncommitted Redline measurement work is included.

## Council review

Rounds: 4. All three delegates approve the focused release; no demonstrable release blockers remain.

| Delegate | Round 1 Redline | Round 2 Redline | Round 3 Redline | Round 4 Redline | Final Raval |
| --- | --- | --- | --- | --- | --- |
| Claude Opus 5.5 | 5/10 | 7.5/10 | 7.9/10 | 8.1/10 | 6.4/10 |
| GPT 6.1 Sol | 5.5/10 | 7/10 | 8.2/10 | 8.4/10 | 7.2/10 |
| Gemini 4 Argon through Devin ACP | 6.2/10 | 8.3/10 | 9/10 | 9.2/10 | 6.5/10 |

Opus's initial score evaluated the measurement tool; its final 8.1 evaluates the broader extension (final measurement score 8.4). Sol's final measurement score is 8.5; Gemini's is 9.1. Rubrics and severity judgments differ, so scores should not be averaged or treated as benchmark results.

## Final delivery

Implemented by Devin ACP workers through T3 with parent architecture/integration and direct fixes
for small review findings. No commits. Existing uncommitted work preserved. Final parent checks:
`npx tsc --noEmit`, `npx vitest run` (679/679), `npx wxt build`, and real Chromium suites
`measure.mjs` (19/19), `markup.mjs` (9/9), `nav-save.mjs` (9/9), all passing.

The user's comment-loss report led to two tested fixes: stale list responses no longer hide
newer comments after A→B→A navigation, and Save dispatches durable text before screenshot waits.
Immediate hard navigation with screenshots enabled now preserves the comment under its original
page. The user's specific previously missing comment was not recovered or directly inspected.

Release approval is for this tested improvement, not proof of universal superiority. Retain the
roadmap limitations below, especially session markup, richer Raval annotation ergonomics,
pointer-seeded discovery, approximate token provenance and unbenchmarked performance.

## Agreed direction

Keep fractional geometry, immutable observed/desired evidence, framework/source context, local voice, and Markdown/JSON/bundle export. Replace the cumbersome measurement interaction. Raval is a useful interaction reference, but clamps overlaps to zero and rounds fractions; copying its geometry would regress evidence quality.

All three reviewers identify missing immediate measurement feedback, invisible attached evidence, temporary standalone measurements, missing alignment guides/rulers, and limited visual inspection. They disagree on severity and scores. Signed coordinate subtraction itself is valid; calling every negative delta an overlap is the defect. Preserve existing saved signed evidence while correcting selection and terminology.

## Delivery gates

Implemented through the second review: live measurement preview, inset/reversed-distance
labels, visible draft evidence, text-first saves, conditional enrichment, stale read guards,
durable standalone pins, staged attachment ownership, shared-shot retention, atomic edit
merging, inspector CSS copying, persistent guides/rulers, mouse placement/snapping/dragging,
guide-only undo ownership, and safe measurement-card Escape. Guides mount at overlay level
so mode switches retain reference lines. Browser acceptance now uses Enter after real UI
focus as well as pointer interactions. Final checks/re-review below must still establish
release readiness.

Token inspection/JSON, alpha-preserving color cycling, flex/grid whitespace bands, pen/arrow
markup and standalone region PNG export are implemented. Region capture is transient and creates
no stored screenshot/helper files. Markup survives SPA route round trips within the session but
clears on reload. Token declaration sources are candidates, with cascade-model limitations
disclosed. Remaining parity work includes word-level text inspection, global token browsing,
curved-arrow/sticky-note ergonomics, shadow/adopted stylesheet inspection and fully keyboard-only
target discovery. Performance has not been benchmarked. Universal superiority is unproven.

Round-three disagreement: Opus classified simultaneous guides/measurement/markup interception
as a release blocker; Gemini acknowledged it as polish while approving release. The integrator
accepted the stricter interpretation. Guides and markup now have explicit exclusive ownership,
guides suppress capture surfaces/keyboard markers when a page tool is active, and passive lines
remain visible. The real Chromium suite now passes 19 checks, including guides → Measure → pen
switching and the reverse markup → guides Undo path. Suppressed markup now yields both its
keyboard listener and ownership marker. Region capture rejects scroll/viewport/DPR/URL drift
after capture and decoding. Latest full unit suite: 679 passing; TypeScript and production build
pass. Browser suites: measure 19/19, markup 9/9, navigation-save 9/9. GPT Sol round four
independently reran TypeScript and the 679 tests, found no demonstrable release blockers and
approved the focused release. Universal superiority remains unproven.

| Priority | Change | Acceptance |
| --- | --- | --- |
| P0 | Reliable picking and immediate preview | A then hover B shows useful guides; pointer tracking and click targeting remain correct; explicit relation controls remain available. |
| P0 | Visible attached evidence | Draft and opened saved findings draw measurement guides; switching measurement cards cannot carry desired input across identities. |
| P0 | Safe comment measurement | Escape cancels selection then returns to intact comment; editor focus trap does not steal measurement controls; comment panel does not cover targets. |
| P0 | Capture integrity | Queued screenshots verify requesting tab before/after capture; concurrent capture restores original overlay visibility. |
| P1 | Correct relation semantics | Both pick orders, fractional gaps, partial overlap and containment have truthful labels; parent/child insets are explicit. |
| P1 | Browser acceptance | Real Chromium extension flow verifies known geometry, visible evidence, scroll and exported values; mocked geometry alone is insufficient. |
| P1 | Durable standalone measurements | Background-owned per-page storage, reload restoration, copy/export, deletion and undo; page isolation across SPA navigation. |
| P1 | Guides and rulers | Place, drag, delete, undo and persist H/V guides; snap to visible edges; show parallel distances and numeric positions. |
| P1 | Rich inspection | Visual box-model bands, typography/colors/radii, copy CSS and framework/source context without creating a finding. |
| P1 | Keyboard access and live layout | Keyboard picking/save/undo, announced results, focus restoration; layout shifts refresh preview without requiring scroll. |
| P2 | Tokens and visual markup | Inspect/export CSS variables with scope and inaccessible-sheet disclosure; standalone region capture and arrows/pen. |

## Verification and claim limits

### Saved comments after navigation

User reported Save → navigate away → return to original page with the comment missing. A verified `usePins` read race allowed an older `ann/list` response to overwrite a newer list, including after an A→B→A round trip. Request-generation guards now reject stale responses; regression tests fail before and pass after the fix. Separate storage tests verify persisted records survive repository reconstruction. Another verified race read the URL after asynchronous framework detection; annotation creation now freezes identity before awaiting, and Overlay integration freezes the draft's originating page before screenshot waits.

Real Chromium acceptance subsequently reproduced actual loss: with screenshot ON, immediate hard navigation kills the page before `ann/save` is dispatched because capture is awaited first. The required fix is text-first durable save, followed by optional screenshot/framework enrichment. Completed saves survive A→B→A, reload and All pages in the browser test. The initial 9/9 navigation test result allowed in-flight loss as an observation; it is not a passing regression for this bug. Strengthen that assertion before accepting the fix. The measurement suite's 16/16 result also used a synthetic click workaround for a clipped multi-row Attach menu; remove that workaround after fixing the picker.

Required repository gates: `npx tsc --noEmit`, `npx vitest run`, `npx wxt build`. Add browser acceptance for full Overlay/CommentBox integration, fixed/sticky elements, nested scrolling, layout shifts, reload, cancellation, concurrent capture and tab switching. Benchmark large pages before claiming a performance advantage.

Do not claim superiority across all aspects until these gates and a fresh independent council review support it. Website marketing and cloud collaboration were excluded from this extension comparison; product parity features above remain in scope.
