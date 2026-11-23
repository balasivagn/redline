# Review: opus (protocol v1, round 1)

Reviewer: `opus` (claude-opus-5-5) · 2026-11-06 · Machine-readable: [`opus.json`](opus.json)

**Overall: WITHHELD for both products.** Accessibility has 1/3 subcriteria evaluated for both and
Performance has 2/3. Both are below METHOD's 80% per-category gate, so no overall /10 and no winner.
One possible release-gate candidate needs council adjudication (FND-02, Raval containment/overlap shown as `0px`).

## Disclosures

- **Not blinded.** Product chrome identifies each product, and I worked inside the Redline repo, so
  familiarity bias is possible. All U/V/B ratings are expert inspection of native-resolution PNGs,
  not a user study. Task timings are scripted automation.
- I read METHOD → INVENTORY → `inventory.json` → EVIDENCE-AUDIT → `corrected-summary.json` (which
  overrides RUNTIME.md), then the raw traces for repeats 1–3 of T01–T12 and T08C/T12C/VISC.
- Fonts: Raval's actual default run renders the `-apple-system` fallback (Neue Plak declared but
  `unloaded`). I rated what actually rendered. `toolbar-loaded-fonts.png` was viewed only as the
  intended look.
- **Brand evidence correction:** the Raval icons in `evidence/brand/raval-icon-*.png` were copied
  from `src/assets/icons` (an orange caliper set). The loaded `dist` icons hash-match
  `public/assets/icons` (a white two-parallelogram mark on near-black). I rated the shipped set
  (viewed read-only) and recorded this as FND-11.
- No product edits, no reruns, no subagents. Only `reviews/opus.{md,json}` were written.

## Ratings (0–4, NE = null)

| ID | Criterion | Redline | Raval | Separating defect / note |
|---|---|:-:|:-:|---|
| F1 | Inspection | 3 | 3 | Both complete. Redline box-model values only observed; Raval cross-origin scoped inspect NE |
| F2 | Measurement | 4 | 3 | Redline's relation chooser covers overlap/containment/touching/diagonal exactly; Raval shows a single `0px` for non-separated pairs |
| F3 | Guides/rulers | 4 | 3 | Raval rulers never rendered in any frame (toggle off) |
| F4 | Annotation/markup | 3 | 3 | Edit/move existing mark NE for both |
| F5 | Capture/export | 2 | 3 | Redline: region only (comment screenshot NE). Raval: exact viewport + region |
| R1 | Numeric/output truth | 3 | 2 | Redline 298×198 vs 300×200 label/filename. Raval `0px` for containment (truth inset 24/76), plus rounding |
| R2 | Persistence/lifecycle | 3 | 2 | Raval post-reload panel/content desync 3/3 |
| R3 | Cancellation/undo | 3 | 3 | Raval T11 Esc result is a DOM proxy that conflicts with T07 (low confidence) |
| R4 | Tool transitions | 3 | 3 | Raval stale cross-mode hints; trace says `itemsStayedVisible:false`, screenshot shows the arrow |
| R5 | Capture/failure integrity | 3 | 3 | Redline discloses cross-origin failure. Raval token panel is silent (`discloses:false`) |
| U1 | Findability/labels | 3 | 2 | Raval icon-only toolbar with no tooltip in the hover capture |
| U2 | Steps & feedback | 3 | 3 | Both give continuous hints. Redline chooser adds steps |
| U3 | Recovery | 3 | 2 | Raval power-cycle needed after reload |
| U4 | Obstruction/density | **2** | 3 | Redline surfaces collide with each other and cover host content (FND-01) |
| U5 | Navigation/modes | **2** | 3 | Redline modes spread over 4 screen anchors |
| V1 | Typography/readability | 2 | 3 | Redline truncates values in the inspector. Raval shows fallback font and tiny grey segmented labels |
| V2 | Hierarchy/composition | 2 | 3 | Redline has no single focal tool zone |
| V3 | Spacing/alignment | 2 | 3 | Redline Markup bar overlaps the toolbar at 1280 and 1440 |
| V4 | Colour/contrast/state | 3 | 3 | Redline dark chips on dark pages. Raval orange page wash in inspect |
| V5 | Component/icon/motion | 2 | 3 | Redline mixes four control languages plus emoji |
| B1 | Distinctive identity | 3 | 3 | Both moderately distinctive (low confidence) |
| B2 | Icon legibility at actual size | 3 | 3 | Redline transparent background untested on themed toolbars. Raval 16px merges into a "Z" |
| B3 | Cross-surface coherence | 3 | 2 | Raval's declared brand typeface doesn't load and a second icon set sits in the repo |
| B4 | Language & positioning | 3 | 3 | Each has a precision claim that sits beside its own output gaps |
| A1 | Keyboard completion/focus | 3 | 2 | Raval selection is click-only |
| A2 | Semantics/announcements | NE | NE | No a11y-tree or ARIA evidence |
| A3 | Contrast/reduced motion | NE | NE | No measured ratios, no reduced-motion emulation |
| P1 | Dormant/active overhead | 3 | 3 | 0 longtasks, ~121 frames everywhere; coarse metric |
| P2 | Interaction latency | NE | NE | Only harness step durations, with different activation paths |
| P3 | Page interference | 3 | 3 | Click semantics symmetric. Redline pill covers a host fixed element; Raval tints the page |

## Coverage and category notes

| Cat | Both-evaluated | Gate | Single-reviewer observed mean ×2.5 (informational, not a council score) |
|---|---|---|---|
| F | 5/5 | ✅ | Redline 8.0 · Raval 7.5 |
| R | 5/5 | ✅ | 7.5 · 6.5 |
| U | 5/5 | ✅ | 6.5 · 6.5 |
| V | 5/5 | ✅ | 5.5 · 7.5 |
| B | 4/4 | ✅ | 7.5 · 6.9 |
| A | 1/3 | ❌ provisional | 7.5 · 5.0 (A1 only) |
| P | 2/3 | ❌ provisional | 7.5 · 7.5 |

Evidence levels: F and R rest on runtime traces ×3 plus the T08C/T12C corrections. U, V and B rest on native
screenshots (visual, not blinded). B also uses brand docs and assets (source). No item is rated from
source alone. Weighted item coverage is about 95%, but the per-category gate fails for A and P, so the overall stays withheld.

**What the profile says, as one reviewer's reading:** Redline is stronger on measurement truth,
persistence and keyboard flow, and has the agent-oriented comment/export layer (unique, unweighted).
Its in-page visual system is the weak point: collisions, fragmentation and truncation. Raval has the
more coherent, calmer in-page design. It is weaker on non-separated measurement semantics, lifecycle
after reload, failure disclosure and pointer-free use. The ranges overlap materially, so this
supports no superiority claim.

## Visual critique (from screenshots)

**Redline: what works**
- The ink toolbar with a single red active pill (`toolbar-rest`, `measurement`) is a strong, on-brand
  state signal, and text labels make tools findable.
- The mode-bar microcopy (`hover to inspect · click/Enter to pick A · Esc`) is excellent inline teaching.
- The red selection rectangle plus numbered marker (`t09-saved.png`) puts the brand's own "signature
  styling" into the product.
- Settings and All reviews (`options.png`, `reviews.png`) are tidy, well-spaced dark pages with
  helpful empty states.

**Redline: what's weak**
- *Collisions.* The Markup bar overlaps the main toolbar (`VIS/1-1280x800-light/markup.png`,
  `1-1440x900-dark/markup.png`). The inspector's action row is clipped under the toolbar
  (`T02/t02-boxmodel.png`). The Guides pill sits on the host's fixed chip in every VISC frame.
- *Fragmentation.* Tools are anchored bottom-right, bottom-left, top-right and top-centre, each in a
  different component idiom: labelled toolbar, mono-hint Guides panel with ambiguous red icon toggles,
  glyph/letter Markup bar, and emoji in Settings.
- *Density and truncation.* The inspector shows `f. rgb(37, 99…`, `b… transpare…` and `:root: … inline <…`.
  The hover card ends `margin 0/0/…` and covers the paragraph beneath it. Ruler ticks and guide hints
  are about 8–10px grey mono on ink.
- *Dark pages.* The measurement chip and selector label (`1-1440x900-dark/measurement.png`) almost
  disappear: ink chip on a navy page.

**Raval: what works**
- One white pill toolbar, top-centre, with a single outline-icon family. Popovers reuse the same
  swatch row, segmented control and iOS-style toggles in every mode (`guides.png`, `markup.png`). It reads
  as one designed system.
- Measurement pairs are explicit: A/B lettered badges, a gap chip and a size chip
  (`measurement.png`). White chips stay legible on dark pages.
- The `?` shortcut sheet is well written and well structured.
- Note faces (Hand/Marker/Neat/Script) give the product personality.

**Raval: what's weak**
- Icon-only toolbar: 11 unlabelled glyphs and no tooltip in the hover capture.
- The stale `Click another element to measure` toast lingers in Guides, Annotate and Tokens.
- An orange wash over the whole page during inspect-at-rest alters the host colours being inspected.
- Segmented-control labels are about 9–10px light grey on light grey.
- The intended Neue Plak face never renders by default.

## Typography and brand coherence

- **Redline**: a deliberate system stack (13px UI, mono for metrics) matches the brand doc's
  "preserve system sans; mono for selectors". The R_ mark is consistent across the 16/32/128 icons,
  toolbar, Settings and Reviews (hash-verified against `public/` and `.output/`). The foot survives
  at 16px. Gaps: the brand doc says "light feedback cards", but the runtime comment card is dark;
  emoji appear in Settings; there are four in-page control idioms. The brand is more coherent at the
  asset level than in the in-page UI.
- **Raval**: the shipped mark (white parallelograms on a dark tile) matches the toolbar glyph and
  stays theme-independent at 16px. The `#FF4500` accent is consistent. The main brand-coherence
  defect is that 4 Neue Plak faces ship but stay `unloaded` (font-evidence ×4), so users see system
  type. A second, unshipped orange caliper icon set in `src/assets/icons` is a source-level
  inconsistency. Its Welcome/docs surfaces were not runtime-captured (NE).

## Prioritised findings (advice only, not implemented)

| ID | Pri | Product | Class | Finding | Acceptance (reproducible) |
|---|---|---|---|---|---|
| FND-01 | P1 | Redline | design-inconsistency | In-page surfaces collide with each other and with host fixed content (all 4 captures; markup over toolbar at both widths; inspector actions clipped) | No bounding-rect intersection among Redline surfaces at 1280/1440 × light/dark; all inspector buttons visible; Guides pill offsets from host corner-fixed elements |
| FND-02 | P1 | Raval | product-defect (gate candidate) | Overlap/containment/touching all show `0px` (3/3) | T04: containment shows insets 24/76 or labels "inside"; overlap shows 60.5×60; never a bare 0px |
| FND-11 | P1 | both | harness-limitation | `evidence/brand/raval-icon-*` are not the shipped icons | Copies hash-equal the dist icons (`bca653…`, `15cd29…`, `518c94…`); `assets.json` points to `public/assets/icons` |
| FND-03 | P2 | Raval | product-defect | Post-reload panel shows active while content is dormant (3/3) | After reload, tools respond within 1s or the panel shows inactive; confirm once in headed Chrome |
| FND-04 | P2 | Redline | product-defect | Region PNG 298×198 while label/filename say 300×200 (3/3) | A 300×200 drag gives a 300×200 PNG, or every label states 298×198 before download |
| FND-05 | P2 | Raval | design-inconsistency | Brand font unloaded by default | Neue Plak 400/600 `loaded` at first toolbar paint without forced load |
| FND-06 | P2 | Redline | design-inconsistency | Inspector truncates colour and source values | No ellipsis in value cells at 1280×800 |
| FND-07 | P2 | Redline | design-inconsistency | Modes fragmented over 4 anchors, mixed component kit | Design plan: single anchor; shared icon+label kit for sub-bars; no emoji |
| FND-12 | P2 | both | harness-limitation | T12C hover target offscreen at 1k/10k (y=-1640); `scrollMs` always 0 | Target inside the viewport in every run; scroll cost measured over ≥2 rAF with a nonzero distribution |
| FND-13 | P2 | both | untested-claim | A2, A3 and P2 have no evidence | AX-tree/axe per surface; computed contrast pairs both themes; reduced-motion run; hover→label and click→result latency ×3 |
| FND-08 | P3 | Raval | design-inconsistency | Stale measure hint across modes | Toast cleared within 300ms of a mode change |
| FND-09 | P3 | Raval | product-defect | Token panel silent about unreadable stylesheets (3/3) | Panel shows "N stylesheet(s) couldn't be read" |
| FND-10 | P3 | Raval | capability-gap | Pointer-only selection; icon-only toolbar | T03 completable with zero pointer events; visible tooltip on hover/focus within 500ms |
| FND-14 | P3 | Raval | harness-limitation | T11 Esc and T07 visibility details contradict the screenshots | Assert by page-click delivery/panel state and pixel sampling, not overlay DOM presence |

**Next design plan for Redline (no coding implied):**
1. Consolidate the four in-page anchors into one toolbar with docked sub-bars, and enforce a no-overlap layout rule (FND-01, FND-07).
2. Rework the inspector into a wider, two-column layout that never truncates values (FND-06).
3. Make the shared dark component kit hold up on dark host pages: add a halo or border to chips (V4).
4. Fix the region-capture border loss or relabel it (FND-04).
5. Re-test comment-screenshot capture in headed Chrome.

## Unsupported or overstated assertions in the evidence pack

1. EVIDENCE-AUDIT C2 says the card "over-reports". The post-download card actually reads `300×200 → 298×198px`
   (`T08C/c1-1280x800/t08c-region-card.png`). The over-report holds only for the pre-download label, the hint and the filename.
2. `evidence/brand/assets.json` sources Raval icons from `src/assets/icons`, but the shipped and loaded icons are `public/assets/icons`.
3. The Raval T11 "Esc did not deactivate" result rests on `#raval-overlay-root` DOM removal (`tasks.mjs` ~L1166) and conflicts with T07.
4. VISC fixed only the toolbar frames. Raval `T02/t02-details.png` is also captured mid-fade and remains uncorrected.
5. T12C large-page "active hover" may hover nothing (target offscreen), and `scrollMs=0` is a non-measurement.
6. Canonical `ok` outcomes for Raval T04 `0px` disagree with the overlap/containment ground truth, which the audit did not flag.
7. `provenance.json` "fonts: system-ui only" describes the fixture, not Raval's declared UI webfont.

## Viewed images

I viewed 49 images at native resolution; the full list is in `opus.json → viewedImages`. Matched pairs (Redline/Raval):

- Toolbar rest: 1280-light and 1440-dark.
- Hover-inspect: 1280-light and 1440-dark.
- Measurement, guides and markup: 1280-light and 1440-dark each.
- Redline only: toolbar-hover 1280-dark, toolbar-rest 1440-light, inspect-vars, options, reviews (dark and light runs).
- Raval only: toolbar-hover 1280-light, tokens, shortcuts, loaded-fonts (supplementary).
- Trial frames: T02 details/boxmodel, T04 containment, T06 after-reload, T07 back-in-annotate, T09 saved/note, T08C region card and both region PNGs.
- Icons: 16/32/128 for both products, including Raval's shipped `public/assets/icons` set.

I did not view the dormant frames or 1440-light/1280-dark guides or markup for every state. Treat V ratings as representative-pair judgements.
