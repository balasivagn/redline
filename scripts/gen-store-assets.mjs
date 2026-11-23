// Capture the actual built extension against the project's local fixture.
// No server, real websites, native helper, or existing Chrome profile is used.
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { chromium, chromiumOptions } from './chromium.mjs';
import { BRAND_PATH, BRAND_VIEWBOX } from '../src/ui/shared/brand-path.mjs';

const dest = resolve('docs/chrome-web-store/assets');
const scratch = resolve('.orca-scratch');
mkdirSync(dest, { recursive: true });
mkdirSync(scratch, { recursive: true });
const profile = mkdtempSync(join(scratch, 'store-capture-'));
const ext = resolve('.output/chrome-mv3');
const fixture = readFileSync('tests/e2e/fixture.html', 'utf8');
let context;
try {
  context = await chromium.launchPersistentContext(profile, {
    ...chromiumOptions(), headless: true,
    viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  context.setDefaultTimeout(15000);
  console.log('Isolated capture browser started.');
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 15000 });
  console.log('Extension worker ready.');
  const page = await context.newPage();
  page.on('console', message => console.log('[page]', message.type(), message.text()));
  page.on('pageerror', error => console.log('[page error]', error.message));
  worker.on('console', message => console.log('[worker]', message.text()));
  await page.route('https://redline-demo.test/**', route => route.fulfill({ contentType: 'text/html', body: fixture }));
  await page.goto('https://redline-demo.test/pricing');
  console.log('Fixture ready.');
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://redline-demo.test/*' });
    await globalThis.__redlineTest.toggleTab(tab.id);
  });
  console.log('Extension enabled.');
  const ui = page.locator('redline-ui');
  const expand = async () => {
    const pill = ui.getByRole('button', { name: /Redline: \d+ comments?/ });
    if (await pill.isVisible()) await pill.click();
    await ui.getByRole('toolbar', { name: 'Redline toolbar' }).waitFor();
  };
  await ui.getByRole('button', { name: /Redline: 0 comments/ }).or(ui.getByRole('toolbar', { name: 'Redline toolbar' })).first().waitFor();
  await expand();
  await ui.getByRole('button', { name: 'Pin', exact: true }).click();
  await page.locator('.card--pro h2').click();
  await ui.getByLabel('Comment text').fill('Make the price more prominent than the plan name.');
  // No speech or native messaging required to reproduce these listing screenshots.
  const shot = ui.getByRole('button', { name: 'Screenshot will be attached', exact: true });
  if (await shot.count()) await shot.click();
  await page.mouse.move(20, 440);
  await page.screenshot({ path: join(dest, 'screenshot-01-pin-comment-1280x800.png') });
  await ui.getByRole('button', { name: 'Save', exact: true }).click();
  await ui.getByRole('button', { name: /^Comment 1(?::|$)/ }).waitFor();
  await page.keyboard.press('Escape');
  await expand();
  await ui.getByRole('button', { name: 'Area', exact: true }).click();
  const first = await page.locator('.card--starter').boundingBox();
  const last = await page.locator('.card--business').boundingBox();
  await page.mouse.move(first.x + 10, first.y + first.height - 55);
  await page.mouse.down();
  await page.mouse.move(last.x + last.width - 10, last.y + last.height - 10, { steps: 8 });
  await page.mouse.up();
  await ui.getByLabel('Comment text').fill('Align the buttons across all three cards.');
  await ui.getByRole('button', { name: 'Save', exact: true }).click();
  await ui.getByRole('button', { name: /^Comment 2(?::|$)/ }).waitFor();
  await page.keyboard.press('Escape');
  await expand();
  await ui.getByRole('button', { name: /^List/ }).click();
  await ui.getByTestId('review-row').nth(1).waitFor();
  await ui.locator('button[aria-haspopup="menu"]').first().click();
  await ui.getByRole('menu').waitFor();
  await page.mouse.move(20, 440);
  await page.screenshot({ path: join(dest, 'screenshot-02-review-export-1280x800.png') });
  console.log('Captured 2 real extension screenshots at 1280×800.');
} finally {
  await context?.close();
  rmSync(profile, { recursive: true, force: true });
}

const wordmark = 'data:image/png;base64,' + readFileSync('docs/brand/assets/redline-wordmark-v1.png').toString('base64');
const logo = `<svg viewBox="${BRAND_VIEWBOX}" xmlns="http://www.w3.org/2000/svg" fill="#fff"><path fill-rule="evenodd" d="${BRAND_PATH}"/></svg>`;
const browser = await chromium.launch({ ...chromiumOptions(), headless: true });
try {
  const promos = [
    { name: 'promo-small-440x280', width: 440, height: 280, body: `<main class="small"><img src="${wordmark}" alt="Redline"><div class="rule"></div><p>Pin feedback.<br>Keep the context.</p></main>` },
    { name: 'promo-marquee-1400x560', width: 1400, height: 560, body: `<main class="marquee"><section><img src="${wordmark}" alt="Redline"><div class="rule"></div><p>Pin feedback. Keep the context.</p><span>Review any page. Export for coding agents.</span></section><aside>${logo}</aside></main>` },
  ];
  for (const promo of promos) {
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      *{box-sizing:border-box}body{margin:0;background:#f6f3ee;color:#111214;font-family:Arial,Helvetica,sans-serif}
      img{display:block;width:100%;height:auto}.rule{height:4px;width:40px;background:#e5484d}
      .small{padding:18px 26px}.small img{width:388px;margin-left:-1px}.small .rule{margin:2px 0 15px 15px}
      p{margin:0;letter-spacing:-.025em}.small p{font-size:26px;line-height:1.18;margin-left:15px}
      .marquee{display:flex;align-items:center;gap:50px;padding:64px 70px;height:560px}
      .marquee section{width:830px}.marquee img{width:830px}.marquee .rule{margin:0 0 30px 37px;width:65px;height:6px}
      .marquee p{font-size:40px;margin-left:37px}.marquee span{display:block;font-size:21px;color:#55585e;margin:18px 0 0 37px}
      aside{width:350px;height:360px;background:#111214;display:flex;align-items:center;justify-content:center;border-radius:24px}
      aside svg{width:250px}
    </style></head><body>${promo.body}</body></html>`;
    writeFileSync(join(dest, '..', promo.name + '.html'), html);
    const page = await browser.newPage({ viewport: { width: promo.width, height: promo.height }, deviceScaleFactor: 1 });
    await page.setContent(html);
    await page.locator('img').evaluate(img => img.decode());
    await page.screenshot({ path: join(dest, promo.name + '.png') });
    await page.close();
  }
} finally {
  await browser.close();
}
console.log('Rendered both optional promotional tiles using the selected original wordmark.');
