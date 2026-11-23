# Runtime Evidence — Redline vs Raval

> **Raw collection report, not the final interpretation.** Several success labels and comparative claims below were invalidated. Read [EVIDENCE-AUDIT.md](EVIDENCE-AUDIT.md), `corrected-summary.json`, and `../../ADJUDICATION.md` first. In particular, the alleged Raval full-viewport region crop, unique active-click interception and faded resting toolbar were harness artifacts. Executed tasks do not imply complete assertion coverage.

Frozen, balanced runtime comparison. Both products built canonically, driven through their
production activation paths on the **same fixture, same browser build, same viewports, same
fonts** in throwaway Chromium profiles. No product source was modified in either tree.
This pack is **evidence, not scores** — per METHOD.md no numeric product ratings are assigned.

- Fixture: `fixture.mjs` (single origin `http://127.0.0.1:<dyn>` + a second-origin stylesheet server for the inaccessible-CSS case)
- Harness: `harness.mjs` (Playwright 1.64.1 persistent contexts, `scripts/chromium.mjs`)
- Tasks: `tasks.mjs` · Runner: `runner.mjs` · Aggregator: `aggregate.mjs`
- Raw data: `trials/<product>/<task>/<repeat>-<viewport>[-nodes]/{result,trace}.json` + screenshots + downloads
- Full machine summary: `trials/summary.json`

## Provenance

| | Redline | Raval |
|---|---|---|
| version | 0.1.0 | 0.4.0 |
| HEAD | `5504b5c` | `3cf9e30` |
| dirty entries | 60 (uncommitted feature work, evaluated as found) | 0 |
| content SHA-256 | `ca0f7380…7ca0f6f` (tracked+untracked, nonignored) | `27673810…abb153` (tracked) |
| build | `npx wxt build` → `.output/chrome-mv3` | `pnpm install` + `pnpm build --filter=@raval/extension` → `apps/extension/dist` |
| build location | repo (normal output) | `.orca-scratch/evaluation/runtime/raval` (copy; reference checkout never written) |

`provenance.json` has the full record (hash method, commands, pnpm version).

## Environment

macOS Darwin 25.6.0 arm64 · Node v22.23.4 · Playwright 1.64.1 ·
Chromium (Chrome for Testing) 157.0.8103.15, `chromium-1252` build · DPR 1 ·
viewports 1280×800 + 1440×900 · `--disable-extensions-except/--load-extension` per trial ·
fresh `mkdtemp` profile per trial, extensions never co-resident · system fonts only
(fixture uses no webfonts) · headless.

## Method

T01–T12 from `docs/evaluation/METHOD.md`, 3 isolated-profile repeats each at 1280×800 for
both products, plus a native-resolution screenshot pack (VIS) at both viewports × light/dark
fixture themes, plus T12 at 100/1 000/10 000-node neutral pages ×3 repeats.
Inputs are recorded in `trace.json` (`inputs[]`) with relative timestamps — automated
timings only; nothing here claims human usability measurement.
Step outcomes: `ok` · `product-defect` · `harness` · `capability-absent` · `ne`.

## Results (matrix repeats 1–3; `9-*` dirs are pre-matrix shakeout runs kept as raw)

| task | redline | raval |
|---|---|---|
| T01 activation/inspect/exit | 8/8 ×3 | 8/8 ×3 |
| T02 inspect detail (typography/colors/box model/copy) | 3/3 ×3 | 5/5 ×3 |
| T03 measure both orders/axes vs DOM truth | 4/4 ×3 | 3/3 ×3 |
| T04 overlap/containment/touching/diagonal | 5/5 ×3 | 4/4 ×3 |
| T05 scroll/nested/fixed/sticky | 4/4 ×3 | 4/4 ×3 |
| T06 guides place/move/snap/delete/undo/reload | 6/6 ×3 | 5/5 ×3 |
| T07 arrow+pen draw/edit/undo/cancel/tool-switch | 5/5 ×3 | 5/5 ×3 |
| T08 capture region/viewport + PNG fidelity | 2/2 ×3 | 2/2 ×3 |
| T09 comment save/return/reload/edit/delete | 4/4 ×3 | 3/3 ×3 |
| T10 tokens | 1/2 ×3 — `capability-absent` global token browser | 2/3 ×3 — `harness` blob-download unobservable headless (export code ran: toast "Exported tokens.json") |
| T11 keyboard flows | 4/5 ×3 — `harness` chrome.commands no-op headless | 3/4 ×3 — `harness` same |
| T12 100/1 k/10 k-node overhead | 4/4 ×9 runs | 4/4 ×9 runs |
| VIS screenshot pack | 7/7 ×4 (2 viewports × light/dark) | 7/7 ×4 |

Steps `ok` total: redline 235/244, raval 225/232 (denominators include shakeout runs).

## Measured highlights (raw values in traces)

- **T03**: Redline chooser offers exact fractional options — `gap x = 59.75 closest`,
  `span x = 420.5`, signed offsets `+260.25 / −260.25`, `+240.13 / −240.13` — matching DOM
  `getBoundingClientRect` truth to two decimals. Raval displays one rounded distance —
  `60px` (truth 59.75, Δ 0.25) and `80px` (truth 79.75) — symmetric across reversed pick order.
- **T04**: Redline exposes relationship-specific semantics per pair — overlap
  (`overlap x = 60.5`, `span = 220.5`), containment (`inset left/right/top/bottom`, center
  offsets), touching (`gap = 0`, `inset = 0`), diagonal (`gap x/y`). Raval emits a single
  `distanceBetweenRects` label per pair (`40px`, `60px`, `121px`, `132px` on the same fixture).
- **T06 reload**: Redline re-mounts on the enabled origin (pill returns) and guides persist at
  document positions. Raval: **lifecycle gap observed** — after reload the SW still reports the
  tab `active`, so the reopened panel shows the mode pressed while the content overlay is
  dormant; recovery needs power-off-then-on (`autoReactivated:false`, trace
  `raval/T06/*/trace.json`). Persisted guides do rehydrate on re-activation (2/2).
- **T08**: Redline region PNG 298×198 vs drag 300×200 (card reports 300×200; border pixels
  excluded) + toast + comment-screenshot flow. Raval `S` captures an exact 1280×800 PNG
  (fidelity `true`); the region-drag download produced a full-viewport 1280×800 PNG rather
  than a 300×200 crop — recorded as observed.
- **T12** (per-trial ms, r1): dormant page load ≈4–28 ms; 2 s scroll+click ≈2.0 s, ~121 frames,
  0 longtasks for both at all sizes; activation ≈26–170 ms; active scroll+click ≈2.2 s.
  Redline delivers the page click while active (`pageClickDelivered:true`); Raval consumes it
  (`false`) at all node counts — consistent with its global click interceptor while a
  non-browse mode is active (design, recorded as behavior).

## Classification

- **product-defect**: none in matrix repeats for either product. (One `redline T11 r9`
  shakeout dir records a pre-fix run where a shortcut fired inside a focused text field —
  kept as raw evidence; fixed harness step ordering, repeats 1–3 pass.)
- **capability-absent**: Redline has no global token browser (per-element CSS-variable
  inspection only) — T10 ×3.
- **harness limitations** (do NOT read as product defects):
  - `chrome.commands` shortcuts (Redline `Cmd+Shift+.`, Raval `Alt+Shift+C`) are inert in
    headless Chromium for both products → activation used production API paths instead:
    Redline's existing `__redlineTest.toggleTab` background hook (shipped code path) and
    Raval's `TOGGLE_PANEL` tab message (the exact message `chrome.action.onClicked` sends).
  - `chrome.downloads` (browser-level, used by Raval captures) is invisible to Playwright
    page download events — recovered via `chrome.downloads.search` artifact paths.
  - Raval token export: `<a download>` blob click runs (toast confirms completion) but the
    synthetic download is not observable in headless Chromium — `harness`, not a defect.
- **NE**: none — all T01–T12 ran for both products. (Raval has no separate voice notes /
  comment-thread model — T09 covers its note tool; Redline voice notes were not exercised.)

## Notable product behaviors observed (not scored)

- Raval's panel ✕ is the product power switch (`hidePanel → DEACTIVATE`) — the floating panel
  is the persistent toolbar, and modes toggle back to `browse` on re-click.
- Raval inspect shows W×H labels only for non-text element hover; text hover selects words.
- Redline measure ignores `M` while a text field is focused (correct shortcut scoping).
- Raval swallows page clicks while any non-browse mode is active; Redline's measure layer
  passed page clicks through.

## Reproduce

```bash
node docs/evaluation/evidence/runtime/runner.mjs --all --repeats 3 --viewport 1280x800
node docs/evaluation/evidence/runtime/runner.mjs --visual
node docs/evaluation/evidence/runtime/runner.mjs --t12 --repeats 3
node docs/evaluation/evidence/runtime/aggregate.mjs   # → trials/summary.json
```

## Limitations

- Headless-only: real-world `chrome.commands` activation, Chrome-UI shortcuts, and
  headed-browser download UX were not testable in this environment.
- Automated timings measure automation, not human task time.
- Single Chromium build; no Firefox/Safari coverage.
- Fixture is synthetic; site-specific interference (heavy iframes, CSP-blocked injection)
  is out of scope.
- Shakeout dirs (`9-*`) contain pre-fix runs — kept raw; matrix repeats 1–3 are canonical.
