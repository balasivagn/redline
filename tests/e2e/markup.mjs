// Markup + region-capture browser acceptance in Playwright Chromium with the built extension.
// Usage: npx wxt build && node tests/e2e/markup.mjs
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, chromiumOptions } from '../../scripts/chromium.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const ext = join(root, '.output/chrome-mv3');
const artifacts = join(here, 'artifacts/markup');
mkdirSync(artifacts, { recursive: true });

const results = [];
const step = async (name, fn) => {
  const t = Date.now();
  try {
    const r = await fn();
    results.push(['PASS', name, Date.now() - t]);
    console.log(`✔ ${name}`);
    return r;
  } catch (e) {
    results.push(['FAIL', name, Date.now() - t, e.message]);
    console.log(`✖ ${name}: ${e.message}`);
    throw e;
  }
};

const fixture = `<!doctype html><html><body style="margin:0;font-family:sans-serif">
<div style="height:2200px;padding:60px">
  <h1>Markup fixture</h1>
  <div class="card" style="width:560px;padding:24px;border:1px solid #ddd;border-radius:8px;background:#fff">
    <h2 style="margin:0 0 8px">Pricing</h2>
    <p style="margin:0 0 16px">Region capture target content.</p>
    <button id="btn" onclick="window.__clicks=(window.__clicks||0)+1">Page button</button>
  </div>
</div></body></html>`;

const server = createServer((_q, r) => {
  r.writeHead(200, { 'content-type': 'text/html' });
  r.end(fixture);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;

const profile = mkdtempSync(join(tmpdir(), 'redline-markup-'));
const context = await chromium.launchPersistentContext(profile, {
  ...chromiumOptions(),
  headless: process.env.HEADED ? false : true,
  viewport: { width: 1280, height: 860 },
  deviceScaleFactor: 1,
  acceptDownloads: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});

const pngSize = (file) => {
  const b = readFileSync(file);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), magic: b.subarray(1, 4).toString() };
};

try {
  const sw = await step('service worker starts', async () => context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 10000 })));
  const logs = [];
  context.on('page', (p) => p.on('console', (m) => logs.push('[page] ' + m.text())));
  process.on('exit', () => {
    if (process.env.LOGS) console.log(logs.join('\n'));
  });

  const page = await context.newPage();
  await page.goto(base + '/page');
  const ui = page.locator('redline-ui');

  await step('toolbar toggle mounts the pill', async () => {
    await sw.evaluate(async () => {
      const [t] = await chrome.tabs.query({ url: 'http://127.0.0.1/*' });
      await globalThis.__redlineTest.toggleTab(t.id);
    });
    await ui.getByRole('button', { name: /Redline: \d+ comments?/ }).or(ui.getByRole('toolbar', { name: 'Redline toolbar' })).first().waitFor({ timeout: 5000 });
  });

  await step('markup toggle opens the panel and marks the host', async () => {
    await ui.locator('[data-rl-markup-toggle]').click();
    await ui.locator('[data-rl-markup-panel]').waitFor({ timeout: 3000 });
    const marked = await page.evaluate(() => document.querySelector('redline-ui').hasAttribute('data-rl-markup-active'));
    if (!marked) throw new Error('host marker missing');
  });

  await step('pen draws a stroke; page does not receive the pointer events', async () => {
    await page.mouse.move(300, 300);
    await page.mouse.down();
    for (const [x, y] of [[340, 320], [380, 300], [420, 330]]) await page.mouse.move(x, y, { steps: 4 });
    await page.mouse.up();
    await page.locator('[data-rl-markup-stroke]').waitFor({ timeout: 3000 });
    const clicks = await page.evaluate(() => window.__clicks ?? 0);
    if (clicks) throw new Error('page received pointer input while drawing');
  });

  await step('arrow tool draws a shaft + head in a chosen color', async () => {
    await ui.getByRole('button', { name: 'Markup color #4c9aff' }).click();
    await ui.getByRole('button', { name: 'Arrow — drag to draw' }).click();
    await page.mouse.move(220, 200);
    await page.mouse.down();
    await page.mouse.move(430, 320, { steps: 8 });
    await page.mouse.up();
    const count = await page.locator('[data-rl-markup-stroke]').count();
    if (count !== 2) throw new Error(`expected 2 strokes, got ${count}`);
    const d = await page.locator('[data-rl-markup-stroke]').nth(1).getAttribute('d');
    if ((d.match(/M/g) || []).length !== 2) throw new Error('arrow has no head subpath');
  });

  await step('region drag confirms selection with numeric dims + card', async () => {
    await ui.getByRole('button', { name: 'Region shot — drag a box, download PNG' }).click();
    await page.mouse.move(200, 150);
    await page.mouse.down();
    await page.mouse.move(500, 350, { steps: 6 });
    const live = await ui.locator('[data-rl-region-drag]').textContent();
    if (!live.includes('300') || !live.includes('200')) throw new Error(`live dims wrong: ${live}`);
    await page.mouse.up();
    await ui.locator('[data-rl-region]').waitFor({ timeout: 3000 });
    const card = await ui.locator('[data-rl-region-card]').textContent();
    if (!card.includes('300×200')) throw new Error(`card dims wrong: ${card}`);
  });

  let shotPath;
  await step('download produces a PNG of the exact region with markup composited', async () => {
    const dl = page.waitForEvent('download', { timeout: 15000 }).catch(async (e) => {
      const card = await ui.locator('[data-rl-region-card]').textContent().catch(() => '<no card>');
      throw new Error(`no download: ${e.message.split('\n')[0]} — card=${card}`);
    });
    await ui.locator('[data-rl-region-download]').click();
    const download = await dl;
    if (!/^redline-region-300x200-.*\.png$/.test(download.suggestedFilename())) throw new Error('bad filename ' + download.suggestedFilename());
    shotPath = join(artifacts, download.suggestedFilename());
    await download.saveAs(shotPath);
    const { width, height, magic } = pngSize(shotPath);
    if (magic !== 'PNG') throw new Error('not a PNG');
    // dsf=1: output ≈ region minus the outline stroke
    if (Math.abs(width - 300) > 8 || Math.abs(height - 200) > 8) throw new Error(`PNG dims ${width}x${height}`);
    // preview must carry the arrow color — decode it in the page
    const found = await page.evaluate(async () => {
      const src = document.querySelector('redline-ui').shadowRoot.querySelector('[data-rl-region-preview]').src;
      const img = new Image();
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
        img.src = src;
      });
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < data.length; i += 4) {
        if (Math.abs(data[i] - 0x4c) < 40 && Math.abs(data[i + 1] - 0x9a) < 40 && Math.abs(data[i + 2] - 0xff) < 40) return true;
      }
      return false;
    });
    if (!found) throw new Error('arrow color not composited into the PNG');
  });

  await step('Esc clears the region, then closes the panel; strokes stay visible', async () => {
    await page.keyboard.press('Escape');
    if (await ui.locator('[data-rl-region]').count()) throw new Error('region not cleared');
    await page.keyboard.press('Escape');
    if (await ui.locator('[data-rl-markup-panel]').count()) throw new Error('panel still open');
    const strokes = await page.locator('[data-rl-markup-stroke]').count();
    if (strokes !== 2) throw new Error(`passive strokes lost: ${strokes}`);
  });

  await step('closed markup restores page input', async () => {
    await page.locator('#btn').click();
    const clicks = await page.evaluate(() => window.__clicks ?? 0);
    if (clicks !== 1) throw new Error('page click not delivered');
  });

  await page.screenshot({ path: join(artifacts, 'markup-final.png') });
  console.log(`\n${results.length}/${results.length} steps passed — PNG at ${shotPath}`);
} finally {
  await context.close();
  server.close();
}
