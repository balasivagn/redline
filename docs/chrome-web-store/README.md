# Chrome Web Store release assets — Redline 0.1.0

The selected first brand board is integrated into the extension. The red R is reconstructed as a clean vector for small sizes; promotional tiles retain the original generated wordmark.

## Upload files

| Destination | File | Dimensions |
| --- | --- | --- |
| Extension package | `../../.output/redline-0.1.0-chrome.zip` | MV3 ZIP |
| Store icon | [store-icon-128.png](assets/store-icon-128.png) | 128 × 128, transparent PNG |
| Screenshot 1 | [Pin a comment](assets/screenshot-01-pin-comment-1280x800.png) | 1280 × 800, opaque PNG |
| Screenshot 2 | [Review and export](assets/screenshot-02-review-export-1280x800.png) | 1280 × 800, opaque PNG |
| Optional small promotional tile | [promo-small-440x280.png](assets/promo-small-440x280.png) | 440 × 280, opaque PNG |
| Optional marquee promotional tile | [promo-marquee-1400x560.png](assets/promo-marquee-1400x560.png) | 1400 × 560, opaque PNG |

A separate `../../.output/redline-0.1.0-store-assets.zip` contains this guide and the five listing PNGs. Extract it and upload the PNGs to their respective listing fields. Only the extension ZIP goes into the dashboard's package upload.

Requirements verified against Google's [listing documentation](https://developer.chrome.com/docs/webstore/cws-dashboard-listing) and [image guidelines](https://developer.chrome.com/docs/webstore/images) on 2026-11-03: a store icon and at least one screenshot are required; both promotional tiles are optional.

## What's packaged in the extension

- New red R icons at 16, 32, 48, and 128 px, already referenced by the manifest and toolbar action.
- Transparent padding around the 128 px icon, with the visible mark contained within the central 96 px region.
- Shared vector mark in the collapsed pill, expanded toolbar, Settings heading, and All reviews heading.
- 32 px favicons for Settings and All reviews.
- Existing system UI typography; the approved wordmark is preserved in store artwork.
- No marketing PNGs or font downloads added to the runtime bundle.

The vector master is [redline-mark.svg](../brand/assets/redline-mark.svg). Its canonical geometry is `src/ui/shared/brand-path.mjs`.

## Reproduce

Run from the repository root with dependencies installed:

```sh
bun run assets:icons
npx tsc --noEmit
npx vitest run
npx wxt build
bun run assets:store
npx wxt zip
```

The scripts use installed Playwright Chromium, with a fallback to the project's cached Chrome for Testing on macOS. To select another installation, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`.

Store screenshots are captured from the actual production extension running against `tests/e2e/fixture.html`, routed entirely within an isolated Playwright context as `https://redline-demo.test/pricing`. They use sample review comments, no live website or private user data, and do not require the voice helper. The temporary browser profile is removed after capture. The promotional tiles use HTML layouts and the selected original wordmark; they do not pretend to be product screenshots.

## Submission status

The artwork and package are prepared locally. Nothing has been uploaded or submitted to the Chrome Web Store. Complete the dashboard listing text, privacy disclosures/policy URL, permission justifications, and review instructions before submitting. Native voice requires a separate helper installation; disclose that in the listing and reviewer instructions.

No product contracts or permissions were changed by this asset integration.
