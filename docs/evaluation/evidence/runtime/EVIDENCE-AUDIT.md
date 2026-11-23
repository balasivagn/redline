# Evidence Audit — correction pass over canonical runtime collection

Date: 2026-11-06 · Method: `docs/evaluation/METHOD.md` v1 · Scope: **evidence/harness only — no product files touched, no numeric ratings.**

This pass re-inspects every canonical claim in `trials/` (repeats 1–3 canonical, `9-*` shakeout raw), reruns what was methodologically weak into `trials-corrections/` (`cN-*` dirs), and marks METHOD-required states that ran without assertion — or never ran — as **NE**. The canonical tree is untouched; corrections are additive and labeled.

Artifacts of this pass:
- `tasks-corrections.mjs`, `runner-corrections.mjs` — corrected task implementations + runner
- `trials-corrections/<product>/{T08C,T12C,VISC}/c*` — new raw evidence
- `corrected-summary.json` — machine-readable dispute + coverage ledger (drives this doc)
- `source-hashes.mjs`, `provenance-source-hashes.json`, `hash-manifests/` — product-source attestation

---

## 1. Corrections applied (evidence-level changes)

### C1 — Raval T08 region capture: canonical file was a stale duplicate ⇒ **real output is an exact 300×200 PNG**

Canonical `waitForChromeDownload({since: t0-1000})` sorted downloads newest-first within a 1 s look-behind. The region step ran ~0.3 s after the viewport `S` download, so the window still contained it and the same item was returned twice. Proof: `trials/raval/T08/*/raval-region.png` is **byte-identical** to `raval-viewport.png` in all four dirs (sha256-verified). The recorded "1280×800 PNG rather than a 300×200 crop" was therefore a harness artifact, not product behavior.

**T08C fix:** snapshot `chrome.downloads` item **IDs** before each action; accept only a *new* completed download. Results ×3 (`trials-corrections/raval/T08C/`): viewport `S` → new download, exact **1280×800 PNG**; region drag 300×200 → **new download ID, exact 300×200 PNG** (`delta {0,0}`). Raval's region capture is correct; the canonical region file evidence is invalid and the implied defect does not exist. Saved PNGs are in each `cN` dir.

### C2 — Redline T08 region PNG: declared 300×200 vs actual 298×198 ⇒ **real discrepancy, no longer tolerated**

Canonical step checked `magic === 'PNG'` (a type check, not fidelity) plus a ±8 px tolerance that silently passed −2/−2. T08C records exact numbers ×3: card declares `300×200`, PNG is **298×198** — the 1px selection border is excluded per edge. `exactMatch:false` with `delta {-2,-2}`; classification: **minor output-truth discrepancy** (declared geometry over-reports the captured pixels), observed consistently, no tolerance applied.

### C3 — Redline T08 comment-screenshot: `ok` ⇒ **NE**

Canonical step returned `screenshot: null` with outcome `ok`. T08C explicitly enables the screenshot toggle (`enabled-by-harness`) and the exported annotation still carries no screenshot record → outcome **ne**: the capture-with-comment path is unverified in this environment (×3).

### C4 — T12 measured unequal modes ⇒ **rerun with matched states**

Canonical T12: Redline "active" = collapsed pill (no overlay tool); Raval "active" = inspect mode with global click interceptor. The `pageClickDelivered` asymmetry (redline `true`, raval `false`) was a mode artifact.

**T12C** measures three matched phases per trial — dormant → **passive** (Redline toolbar-open-no-mode ≡ Raval `browse`) → **active inspect-hover goal** (Redline Measure-hover ≡ Raval Inspect-hover on `#n50`, click at 200,300) — ×3 repeats × {100, 1 000, 10 000} nodes, before/after screenshots per phase (`t12c-dormant/passive/active-hover.png`).

Result (all 18 runs): **both** products deliver page clicks while dormant and passive, and **both** consume the page click while an active capture/inspect tool is engaged (`pageClickDelivered:false` for redline *and* raval). Click interception is contextual to an active tool mode for both products — the canonical "Raval consumes, Redline doesn't" framing is withdrawn.

### C5 — T12 longtask metric ⇒ **buffered PerformanceObserver**

Canonical `getEntriesByType('longtask')` without an observer could report structurally-empty rather than measured-zero. T12C installs `new PerformanceObserver(...).observe({type:'longtask', buffered:true})` after navigation (`longtaskSupport.supported:true` in all 18 runs). Observed entries: **0 everywhere** — now a real measurement. Fixed-2 s rAF counts (~121–122 frames, all products/sizes) are raw scripted numbers; **no performance-superiority claim** is derived from them.

### C6 — Raval VIS toolbar fade ⇒ **capture-timing artifact; paired states recorded**

Canonical `toolbar.png` caught `raval-panel-in` (0.25 s) mid-animation — panel ≈40% opaque beside a settled Redline toolbar: a biased pair. VISC waits `document.fonts.ready` + 1 200 ms settle, parks the pointer at a defined neutral spot (400,380), records computed `opacity`/`filter`/animation states, then captures `toolbar-rest` and `toolbar-hover`. Raval panel: `opacity:1`, `filter:none`, animations `finished` at rest — **no auto-dim observed**; the fade was capture timing. Both state pairs saved ×4 (2 viewports × light/dark) for each product.

### C7 — Raval T10 export ⇒ **stays `harness`; toast is not output evidence**

The `Exported tokens.json` toast proves the code path ran to completion but the blob download is unobservable headless. The artifact content is **unverified** — `harness` classification reaffirmed; it must not be counted as successful export output.

### C8 — T10 shared scope ⇒ **global token browser is unique-Raval (appendix), not a shared failure**

Per the frozen appendix, global token browsing is a unique-Raval capability. Redline's `capability-absent` step is reclassified as appendix evidence and removed from the shared T10 denominator — **no core-task failure or score penalty**. Shared scope = scoped CSS-value/token inspection + disclosure: Redline asserted ok (custom props + stylesheet-access disclosure on the cross-origin element); Raval's global panel collects declared values (eval-brand found), while its *scoped* inspect of the cross-origin `#d2` and the export artifact remain uncovered (NE).

### C9 — Provenance hash ⇒ **source-only attestation**

Canonical redline digest hashed the unfiltered `git ls-files` set, sweeping in `docs/evaluation/**` evidence written during collection — irreproducible. New `source-hashes.mjs`:

| set | result |
|---|---|
| raval reference checkout (canonical pipeline, tracked files) | reproduces canonical `27673810…` **exactly** — unchanged |
| redline HEAD / dirty entries | `5504b5c` / 60 — matches provenance |
| redline product source (docs/, .output/, .orca-scratch/ excluded) | 267 files → `f1a4c87c…` (new reproducible baseline) |
| redline loaded artifact `.output/chrome-mv3` | 18 files, newest mtime precedes all trials |
| raval scratch build input / loaded `dist` | 197 files `deaacabd…` / 19 files `5eb89937…`, mtime precedes trials |

Limitation: absolute byte-equality of redline source with eval-time cannot be proven (canonical digest mixed evidence files); attestation rests on identical HEAD, identical dirty-entry count, and the un-rebuilt loaded artifact.

### C10 — Runtime font load ⇒ **Raval ships Neue Plak but renders fallback**

`document.fonts` evidence (`font-evidence.json`, every VISC run): Raval declares 4 Neue Plak Text faces — **all `unloaded` at capture time**; canonical and VISC shots render `-apple-system` fallback. Forced `FontFace.load()` succeeds for all 4 → loadable-but-lazy, so `toolbar-loaded-fonts.png` shows intended rendering. Extension-URL font fetches never appear in page resource timing (expected — `fontResourcesSeen:0` is not a failure). `document.fonts.check('Neue Plak'/'JetBrains Mono')` = true reflects **locally installed system families**, not the webfont — do not read as shipped-font-loaded. Redline ships no webfonts (empty `document.fonts`); toolbar = `ui-sans-serif/system-ui` 13 px.

---

## 2. Coverage audit — executed vs asserted (per METHOD T01–T12)

Canonical result `ok` meant "the step body ran without throwing" — several steps returned falsy details while scoring `ok`. The coverage matrix below (also in `corrected-summary.json`) separates **asserted** / **observed-only** / **NE**.

| Task | Product | Asserted | Observed-only (ran, no assertion) | NE (never ran / unverifiable) |
|---|---|---|---|---|
| T01 | both | all required states | — | chrome.commands activation (headless — harness) |
| T02 | redline | hover size+box-model, pinned computed+vars JSON | box-model padding/border values (screenshot only) | — |
| T02 | raval | hover W×H, details typography/colors, Copy CSS, F-cycle, padding/border | — | — |
| T03 | both | both orders + axes vs DOM truth (exact chooser / label+Δ) | — | — |
| T04 | redline | per-pair semantics ×4 | — | — |
| T04 | raval | a distance label per pair | per-relationship semantics (single metric by design; step couldn't fail on missing dist) | — |
| T05 | redline | pinned chip doc-anchored after scroll; nested-scroller reach | fixed pin while scrolled; **layout-shift outcome** (positions recorded, expectation unasserted); live-vs-stored values | **sticky target** (`#sticky-bar` never exercised) |
| T05 | raval | nested-scroller reach | labels pre/post scroll (boxes null → following unasserted); fixed pin; layout-shift labels | **sticky target**; live-vs-historical distinction |
| T06 | redline | place/numeric/undo-redo/snap/delete/mode-switch/reload-persist | — | — |
| T06 | raval | place/snap/drag/delete+undo (storage)/mode-switch/reload rehydrate | post-reload auto-reactivation gap (panel shows active while content dormant; power off/on needed) — observed | — |
| T07 | redline | pen/arrow/undo-redo/tool-switch/esc+input | — | **edit/move an existing annotation** |
| T07 | raval | arrow+pen (pixel diff)/undo/mode-switch/esc+input | annotate-item visibility across modes (ambiguous detail) | **edit/move annotation**; per-tool input routing beyond tool keys |
| T08 | redline | region capture + exact dims (298×198, −2/−2 — T08C) | — | comment-screenshot output (T08C ne); offscreen/view-change capture |
| T08 | raval | viewport exact 1280×800; region exact 300×200 NEW download (T08C) | — | offscreen/view-change capture |
| T09 | redline | save/reload/edit/delete+undo | — | — |
| T09 | raval | note commit flow; session-scoped documented | edit/delete/undo outcome (recorded, unasserted) | verified edit/delete outcome; voice notes (no counterpart — unique gap) |
| T10 | redline | per-element vars on x-origin el; stylesheet-access disclosure | — | appendix: global token browser (unique-Raval, excluded) |
| T10 | raval | token panel declared values | **inaccessible-stylesheet disclosure absent** (`discloses:false` while step `ok`) | export artifact (harness); scoped inspect of `#d2` |
| T11 | redline | input-scope/M-Enter-Esc/P-Esc cascade/focus target | — | global shortcut (harness, both) |
| T11 | raval | mode keys/? panel/R-D keys/focus target | **Esc did not deactivate** in sequence (`deactivatedByEsc:false` while step `ok`) | global shortcut (harness, both) |
| T12 | both | comparable dormant/passive/active phases ×3 sizes (T12C) | — | — |
| VIS | both | settled rest+hover pairs, fonts evidence (VISC) | — | — |

**Headline:** canonical "NE: none — all tasks ran" is corrected to the matrix above. The largest genuinely-uncovered METHOD states for both products: **T05 sticky target**, **T05 layout-shift expectation**, **T08 offscreen/view-change capture**, **T07 edit-an-annotation**.

---

## 3. Accepted as-is (no dispute)

Canonical repeats 1–3 accepted for: T01 (all states minus the documented shortcut harness), T03/T04 execution and recorded outputs, T06 (incl. the documented Raval post-reload lifecycle gap), T07 core flows, T09 redline lifecycle, T11 keyboard surfaces (with the two observed-behavior flags above), VIS non-toolbar surfaces (dormant/hover-inspect/measurement/guides/markup/tokens/shortcuts/options/reviews — pointer-state caveat applies only to the toolbar frame).

Canonical T12 dormant-load + activation timings remain valid raw data; only the mode-mismatched "active" comparison and the longtask instrumentation are superseded by T12C.

## 4. Method deviations (disclosed)

1. **T08 tolerance removed** — canonical used ±8 px; T08C records exact dims only. The 298×198 redline output is thereby a recorded discrepancy, not a pass.
2. **Download matching by ID baseline** replaces `since` timestamp windows.
3. **T12 phases added** (passive + inspect-hover) — an additive refinement of the frozen task, disclosed per METHOD §fixture-changes.
4. **VIS capture protocol tightened** (fonts.ready + settle + defined pointer state); the canonical faded frame is retained raw, not deleted.
5. **Provenance digest method narrowed** to product source; canonical redline digest declared non-reproducible.
6. `chrome.commands` activation remains untestable headless (both products) — activation used documented production API paths (`__redlineTest.toggleTab` / `TOGGLE_PANEL`), unchanged from canonical.

## 5. Limitations of this pass

- Headless-only still applies: `chrome.commands`, headed download UX, Raval token-export artifact, and the Redline comment-screenshot output remain unverified (all classified `harness`/`ne`, never as product outcomes).
- `document.fonts.check()` cannot distinguish shipped webfonts from same-named local system families — noted where relevant.
- Absolute byte-equality of the redline *source tree* with eval-time is not provable from the contaminated canonical digest (attestation via HEAD + dirty count + untouched loaded artifact instead).
- Correction timings are automated/scripted — not human performance or usability measures.
- No product fixes were made; nothing in `src/` or the raval checkout was written. All product-source files are byte-identical to the evaluated builds' inputs (attested above).
