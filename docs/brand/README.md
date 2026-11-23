# Redline — visual identity v1

An editorial identity for precise, contextual feedback. The geometric R extends into a literal red line: a compact signature for marking up a page.

## Assets

- [Brand board](assets/redline-brand-board-v1.png): palette, typography direction, annotation motif, and illustrative UI styling.
- [Standalone mark](assets/redline-mark-v1.png): red symbol on transparent PNG.
- [Horizontal wordmark](assets/redline-wordmark-v1.png): red symbol and dark lettering on transparent PNG.
- [Generation prompts](PROMPTS.md): exact prompts used with the built-in image generation tool.
- [Production SVG mark](assets/redline-mark.svg): clean, flat reconstruction of the selected R silhouette, generated from the shared source in `src/ui/shared/brand-path.mjs`.
- [Chrome Web Store release assets](../chrome-web-store/README.md): packaged icons, real screenshots, and promotional tiles.

The original PNGs are generated raster design assets. The board is a styling concept, not a screenshot of the shipping extension. Raster generation introduces slight color/edge variation; implementation uses exact tokens. The production SVG reconstruction supplies the extension icons at 16, 32, 48, and 128 px and the in-product mark. The original selected wordmark is retained in the promotional tiles.

## Voice and positioning

Headline: **Make your point. Precisely.**

Supporting line: **Pin feedback. Keep the context.**

Functional description: Review any page with pinned or area comments, optional screenshots, and typed or dictated feedback. Export Markdown or JSON with DOM context for coding agents.

Use short, concrete verbs: Pin, Review, Copy, Export. Describe the actual workflow; avoid suggesting cloud collaboration or automatic fixes.

## Color

| Role | Value | Use |
| --- | --- | --- |
| Redline red | `#E5484D` | Mark, annotation borders, active modes |
| Ink | `#111214` | Toolbar and dark panels |
| Raised ink | `#1B1D21` | Raised controls on dark surfaces |
| Dark border | `#2C2F36` | Separators on dark surfaces |
| Light text | `#ECEEF2` | Text on dark surfaces |
| Muted | `#9AA0AB` | Secondary text on dark surfaces |
| Brand paper | `#F6F3EE` | Marketing backgrounds |
| UI paper | `#FFFFFF` | Existing comment/editor surfaces |
| Paper text | `#17181B` | Body text on light surfaces |

The established colors map to the existing `rl-*` tokens in `src/ui/shared/styles.css`. Brand paper is an additional marketing color, not a replacement for the existing white editor surface. Do not use muted gray for small text on paper; use a darker secondary text color. Keep ordinary small button text on ink/white surfaces; validate contrast before using white text on red.

## Typography

**Selected direction (Bala, 2026-11-03):** the original bold lettering in the first [brand board](assets/redline-brand-board-v1.png). Use that board as the typography reference and retain the accompanying [wordmark](assets/redline-wordmark-v1.png). The later font comparison was exploratory; no alternative typeface was selected.

- Marketing headlines: heavy contemporary grotesk, tight but readable tracking, short lines. The generated wordmark is custom raster lettering, not an identified font file.
- Product UI: preserve the existing system sans stack and px-based sizing (13–14 px body, 11 px metadata).
- Selectors, source paths, and export metadata: existing system monospace.
- Express emphasis through weight, spacing, and one red highlight rather than adding more typefaces.

## Mark and layout

Use the red mark on light or dark surfaces; the SVG can also render white on ink, as in the marquee tile. Keep clear space of at least one stem width around the visible mark. Do not stretch, add effects, or crop the extended foot.

For compact application contexts use the symbol alone. Use the horizontal wordmark where the name needs to be explicit. Test small icons against both light and dark Chrome themes before adopting them.

Use an orderly 4 px spacing grid, 10–14 px product corner radii, thin borders, and generous whitespace. Marketing can use larger typography and whitespace; product overlays must remain compact.

## Signature styling

A thin red selection rectangle paired with a numbered red marker connects the branding to real annotations. Use this sparingly around one important phrase or target. Dark floating toolbars and light feedback cards carry the same identity into product illustrations.

Preserve existing interaction semantics and distinguish active review controls from destructive actions with labels and context.

## Scope

Concepts created using the built-in image generation tool on 2026-11-03. The subsequent release integration adds a shared vector mark to the toolbar, settings and reviews, regenerates manifest icons, and adds tab favicons and store artwork. Application contracts and behavior are unchanged. No commits created.

