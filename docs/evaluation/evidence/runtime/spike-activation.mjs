// Spike: which activation paths work in headless Chromium for each product?
// Reports: chrome.commands shortcut keypress, and the documented Chrome-API path.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, chromiumOptions } from '../../../../scripts/chromium.mjs';
import { startFixtureServer } from './fixture.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../../../..');
const EXT = {
  redline: join(root, '.output/chrome-mv3'),
  raval: join(root, '.orca-scratch/evaluation/runtime/raval/apps/extension/dist'),
};
const SHORTCUT = { redline: 'Meta+Shift+Period', raval: 'Alt+Shift+KeyC' };

const { base, close } = await startFixtureServer();

for (const product of ['redline', 'raval']) {
  const profile = mkdtempSync(join(tmpdir(), `eval-spike-${product}-`));
  const context = await chromium.launchPersistentContext(profile, {
    ...chromiumOptions(),
    headless: true,
    viewport: { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${EXT[product]}`, `--load-extension=${EXT[product]}`],
  });
  let sw = null;
  for (let i = 0; i < 40 && !sw; i++) {
    sw = context.serviceWorkers()[0] ?? null;
    if (!sw) await new Promise((r) => setTimeout(r, 500));
  }
  if (!sw) console.error(`[${product}] no service worker — extension may not have loaded; ext=${EXT[product]}`);
  const page = await context.newPage();
  const logs = [];
  page.on('console', (m) => logs.push(m.text()));
  await page.goto(`${base}/fixture/spike`);

  const r = { product };
  if (product === 'redline') {
    const ui = page.locator('redline-ui');
    // dormant check
    await page.waitForTimeout(600);
    r.dormantMounted = (await ui.count()) > 0;
    // 1. real chrome.commands shortcut
    await page.keyboard.press(SHORTCUT.redline);
    await page.waitForTimeout(900);
    r.shortcutActivated = (await ui.count()) > 0;
    // 2. Chrome-API path: the shipped test hook = same injector.toggle as action click/command
    if (!r.shortcutActivated) {
      await sw.evaluate(async () => {
        const [t] = await chrome.tabs.query({ url: 'http://127.0.0.1/*' });
        await globalThis.__redlineTest.toggleTab(t.id);
      });
      await ui.first().waitFor({ timeout: 5000 }).catch(() => {});
      r.apiActivated = (await ui.count()) > 0;
    }
  } else {
    const ov = page.locator('#raval-overlay-root');
    await page.waitForTimeout(600);
    r.dormantMounted = (await ov.count()) > 0;
    r.dormantContentScript = await page.evaluate(() => typeof chrome !== 'undefined' && !!chrome.runtime?.id);
    // 1. real chrome.commands shortcut
    await page.keyboard.press(SHORTCUT.raval);
    await page.waitForTimeout(1200);
    r.shortcutActivated = (await ov.count()) > 0;
    // 2. Chrome-API path: chrome.tabs.sendMessage TOGGLE_PANEL (what action.onClicked sends)
    if (!r.shortcutActivated) {
      await sw.evaluate(async () => {
        const [t] = await chrome.tabs.query({ url: 'http://127.0.0.1/*' });
        await chrome.tabs.sendMessage(t.id, { type: 'TOGGLE_PANEL' });
      });
      await page.locator('#raval-panel').waitFor({ timeout: 5000 }).catch(() => {});
      r.panelOpened = (await page.locator('#raval-panel').count()) > 0;
      // then pick Inspect via the panel button (real UI click)
      const btn = page.locator('#raval-panel [data-mode="inspect"]');
      if (await btn.count()) {
        await btn.click();
        await ov.waitFor({ timeout: 5000 }).catch(() => {});
        r.apiActivated = (await ov.count()) > 0;
      }
    }
    // also try: does pressing the digit key activate? (should NOT — dormant script has no key listener)
    r.interestingLogs = logs.slice(0, 8);
  }
  console.log(JSON.stringify(r, null, 2));
  await context.close();
}
close();
