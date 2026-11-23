import { mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { chromium, chromiumOptions } from './chromium.mjs';
import { BRAND_PATH, BRAND_VIEWBOX } from '../src/ui/shared/brand-path.mjs';

mkdirSync('public/icons', { recursive: true });
mkdirSync('docs/brand/assets', { recursive: true });
mkdirSync('docs/chrome-web-store/assets', { recursive: true });
const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${BRAND_VIEWBOX}" fill="#e5484d"><path fill-rule="evenodd" d="${BRAND_PATH}"/></svg>`;
writeFileSync('docs/brand/assets/redline-mark.svg', mark + '\n');
const browser = await chromium.launch({ ...chromiumOptions(), headless: true });
try {
  for (const size of [16, 32, 48, 128]) {
    // Store artwork fits in the central 96px area. Small toolbar sizes use less
    // padding so the counter and extended foot stay legible.
    const width = size === 128 ? 96 : size - 2 * Math.max(1, Math.round(size / 16));
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(`<html><body style="margin:0;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center"><div style="width:${width}px;line-height:0">${mark}</div></body></html>`);
    await page.screenshot({ path: `public/icons/icon-${size}.png`, omitBackground: true });
    await page.close();
  }
  copyFileSync('public/icons/icon-128.png', 'docs/chrome-web-store/assets/store-icon-128.png');
} finally {
  await browser.close();
}
console.log('Generated Redline SVG master, extension icons (16/32/48/128), and store icon.');
