// Redline e2e — save → navigate → return persistence, in real Chromium with the built
// extension. Reproduces the report: "clicked Save, navigated away, came back — comment gone".
// Distinguishes two cases:
//   A) navigation AFTER the save completed (pin visible) — must always persist.
//   B) navigation while the save is still in flight — a plain in-flight save may legitimately
//      be lost in transit, but must never be stored under the WRONG page (save identity).
//      With the screenshot toggle ON the box saves text first, so that comment MUST land
//      in storage under the original page — a missing save fails this suite.
// Also reloads and checks the All pages (reviews.html) surface.
// Usage: npx wxt build && node tests/e2e/nav-save.mjs
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, mkdtempSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const ext = join(root, '.output/chrome-mv3');
if (!existsSync(join(ext, 'manifest.json'))) {
  console.error('Built extension not found at .output/chrome-mv3 — run `npx wxt build` first.');
  process.exit(2);
}
const artifacts = join(here, 'artifacts');
mkdirSync(artifacts, { recursive: true });

const results = [];
const step = async (name, fn) => {
  const t = Date.now();
  try { const r = await fn(); results.push(['PASS', name, Date.now() - t]); console.log(`✔ ${name}`); return r; }
  catch (e) { results.push(['FAIL', name, Date.now() - t, e.message]); console.log(`✖ ${name}: ${e.message}`); throw e; }
};

// fixture server — same page on every path; the pathname is what makes A and B distinct pages
const html = readFileSync(join(here, 'nav-fixture.html'));
const server = createServer((_q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(html); });
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;

// browser with extension (same executable fallback as run.mjs)
const profile = mkdtempSync(join(tmpdir(), 'redline-e2e-nav-'));
let executablePath;
if (!existsSync(chromium.executablePath())) {
  const cache = join(homedir(), 'Library/Caches/ms-playwright');
  for (const d of readdirSync(cache).filter((n) => /^chromium-\d+$/.test(n)).sort().reverse()) {
    const app = readdirSync(join(cache, d, 'chrome-mac-arm64')).find((n) => n.endsWith('.app'));
    if (app) { executablePath = join(cache, d, 'chrome-mac-arm64', app, 'Contents/MacOS', app.replace(/\.app$/, '')); break; }
  }
}
const context = await chromium.launchPersistentContext(profile, {
  ...(executablePath ? { executablePath } : { channel: 'chromium' }),
  headless: process.env.HEADED ? false : true,
  viewport: { width: 1280, height: 860 },
  permissions: ['clipboard-read', 'clipboard-write'],
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let page;
let dumpStorage = async () => ({});
try {
  const sw = await step('service worker starts', async () =>
    context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 10000 })));
  const extId = new URL(sw.url()).host;
  const logs = [];
  sw.on('console', (m) => logs.push('[sw] ' + m.text()));
  context.on('page', (p) => p.on('console', (m) => logs.push('[page] ' + m.text())));
  process.on('exit', () => { if (process.env.LOGS) console.log(logs.join('\n')); });

  // What the background actually persisted: storage key → [{pageKey, text}] per record.
  dumpStorage = () =>
    sw.evaluate(async () => {
      const all = await chrome.storage.local.get(null);
      const out = {};
      for (const [k, v] of Object.entries(all)) {
        if (!k.startsWith('page:')) continue;
        out[k] = (v?.annotations ?? []).map((a) => ({ id: a.id, pageKey: a.pageKey, number: a.number, text: a.comment?.text }));
      }
      return out;
    });
  const dumpAndLog = async (label) => {
    const dump = await dumpStorage();
    console.log(`   storage ${label}:\n` + JSON.stringify(dump, null, 2).split('\n').map((l) => '   ' + l).join('\n'));
    return dump;
  };

  page = await context.newPage();
  page.on('console', (m) => logs.push('[page] ' + m.text()));
  page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
  await page.goto(base + '/page-a');
  const ui = page.locator('redline-ui');

  await step('toolbar toggle injects the pill on page A', async () => {
    await sw.evaluate(async () => {
      const [t] = await chrome.tabs.query({ url: 'http://127.0.0.1/*' });
      await globalThis.__redlineTest.toggleTab(t.id);
    });
    await ui.getByRole('button', { name: /Redline: 0 comments/ }).or(ui.getByRole('toolbar', { name: 'Redline toolbar' })).first().waitFor({ timeout: 5000 });
  });

  const openToolbar = async () => {
    const pill = ui.getByRole('button', { name: /Redline: \d+ comments?/ });
    if (await pill.isVisible().catch(() => false)) await pill.click();
    await ui.getByRole('toolbar', { name: 'Redline toolbar' }).waitFor();
  };

  const pinComment = async (text) => {
    await openToolbar();
    await ui.getByRole('button', { name: 'Pin' }).click();
    const target = page.locator('#target');
    await target.hover();
    await page.waitForTimeout(150);
    await target.click();
    const box = ui.getByLabel('Comment text');
    await box.waitFor({ timeout: 3000 });
    await box.fill(text);
    await box.focus();
    return box;
  };

  await step('pin + save a comment on page A (save completes)', async () => {
    const box = await pinComment('persist me across navigation');
    await page.keyboard.press('Enter'); // enterToSave
    await ui.getByRole('button', { name: 'Comment 1' }).waitFor({ timeout: 5000 });
  });

  const pillCount = (n) => ui.getByRole('button', { name: new RegExp(`Redline: ${n} comments?`) });

  await step('A → B → A (after save): comment is still on page A', async () => {
    await page.goto(base + '/page-b');
    await pillCount(0).waitFor({ timeout: 8000 }); // B has none; must NOT inherit A's comment
    await page.screenshot({ path: join(artifacts, 'nav-1-page-b.png') });
    await page.goto(base + '/page-a');
    await pillCount(1).waitFor({ timeout: 8000 });
    await ui.getByRole('button', { name: 'Comment 1' }).waitFor({ timeout: 5000 });
    // original text, intact — not just "a pin exists"
    await openToolbar();
    await ui.getByRole('button', { name: /^List/ }).click();
    await ui.getByTestId('review-row').first().waitFor();
    const rowText = await ui.getByTestId('review-row').first().innerText();
    if (!rowText.includes('persist me across navigation')) throw new Error('comment text changed/lost: ' + rowText);
    await page.screenshot({ path: join(artifacts, 'nav-2-back-on-a.png') });
    await page.keyboard.press('Escape');
  });

  await step('reload on A: comment persists', async () => {
    await page.reload();
    await pillCount(1).waitFor({ timeout: 8000 });
    await ui.getByRole('button', { name: 'Comment 1' }).waitFor({ timeout: 5000 });
  });

  await step('storage: saved under page A\'s key with the original text', async () => {
    const dump = await dumpAndLog('after A→B→A');
    const recordKey = `page:${base}/page-a`;
    const rec = dump[recordKey];
    if (!rec || rec.length !== 1) throw new Error(`expected 1 annotation under ${recordKey}, got ` + JSON.stringify(dump));
    if (rec[0].text !== 'persist me across navigation') throw new Error('stored text differs: ' + rec[0].text);
    if (rec[0].pageKey !== `${base}/page-a`) throw new Error(`annotation.pageKey is ${rec[0].pageKey} (stored under ${recordKey})`);
    for (const [k, anns] of Object.entries(dump)) {
      for (const a of anns) if (a.pageKey !== k.slice(5)) throw new Error(`storage key/annotation pageKey mismatch in ${k}: ${a.pageKey}`);
    }
  });

  await step('All pages (reviews.html) lists the comment', async () => {
    const p2 = await context.newPage();
    await p2.goto(`chrome-extension://${extId}/reviews.html`);
    await p2.waitForTimeout(1200);
    const row = p2.getByRole('button', { name: /^\/page-a/ });
    await row.waitFor({ timeout: 5000 });
    await row.click();
    await p2.getByText('persist me across navigation').first().waitFor({ timeout: 5000 });
    await p2.screenshot({ path: join(artifacts, 'nav-3-reviews.png'), fullPage: true });
    await p2.close();
  });

  const raceCheck = async (path, text, note) => {
    // Let any in-flight ann/save land, then look at the truth in storage.
    const deadline = Date.now() + 4000;
    let dump = {};
    while (Date.now() < deadline) {
      dump = await dumpStorage();
      if ((dump[`page:${base}${path}`] ?? []).length) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    await dumpAndLog(note);
    const everywhere = Object.values(dump).flat().filter((a) => a.text === text);
    const wrongKey = Object.entries(dump).some(([k, anns]) => anns.some((a) => a.text === text && a.pageKey !== k.slice(5)));
    const storedAs = Object.entries(dump).filter(([, anns]) => anns.some((a) => a.text === text)).map(([k]) => k);
    if (wrongKey) throw new Error(`save identity bug: "${text}" stored under the wrong page key: ${JSON.stringify(storedAs)}`);
    if (everywhere.length === 0) console.log(`   RESULT: in-flight save was lost in transit (${note})`);
    else console.log(`   RESULT: in-flight save landed under ${storedAs.join(', ')}`);
    return { landed: everywhere.length > 0, storedAs };
  };

  await step('navigate away while the save is in flight (before completion)', async () => {
    await page.goto(base + '/page-b');
    await pillCount(0).waitFor({ timeout: 8000 });
    await pinComment('racing save — clicked then navigated');
    // Click Save and leave immediately: the pin never gets a chance to appear.
    await ui.getByRole('button', { name: 'Save' }).click();
    await page.goto(base + '/page-a', { waitUntil: 'commit' });
    const { landed } = await raceCheck('/page-b', 'racing save — clicked then navigated', 'after racing save on B');
    const onA = (await dumpStorage())[`page:${base}/page-a`] ?? [];
    if (onA.length !== 1) throw new Error(`page A record changed by the racing save: ${JSON.stringify(onA)}`);
    await page.goto(base + '/page-b');
    await pillCount(landed ? 1 : 0).waitFor({ timeout: 8000 });
    if (landed) await page.screenshot({ path: join(artifacts, 'nav-4-race-landed.png') });
  });

  await step('racing save WITH screenshot must persist under the original page', async () => {
    await page.goto(base + '/page-c');
    await pillCount(0).waitFor({ timeout: 8000 });
    // Turn 📷 on: the comment-box save then runs the ~1 s capture transaction. The save is
    // text-first, so navigating immediately must still store the comment under page C.
    await openToolbar();
    await ui.getByRole('button', { name: 'Screenshot with each comment, currently off' }).click();
    await pinComment('racing save with screenshot');
    await ui.getByRole('button', { name: 'Save' }).click();
    await page.goto(base + '/page-a', { waitUntil: 'commit' });
    const { landed, storedAs } = await raceCheck('/page-c', 'racing save with screenshot', 'after racing screenshot save on C');
    const requiredKey = `page:${base}/page-c`;
    if (!landed || !storedAs.includes(requiredKey)) {
      await page.screenshot({ path: join(artifacts, 'nav-5-race-lost.png') });
      throw new Error(`screenshot-on immediate-navigation save missing from storage — required "racing save with screenshot" under ${requiredKey}, storedAs=${JSON.stringify(storedAs)}`);
    }
    await page.goto(base + '/page-c');
    await pillCount(1).waitFor({ timeout: 8000 });
    await ui.getByRole('button', { name: 'Comment 1' }).waitFor({ timeout: 5000 });
  });
} catch (e) {
  if (page) await page.screenshot({ path: join(artifacts, 'nav-fail.png') }).catch(() => {});
  try {
    const dump = await dumpStorage();
    console.log('\n----- storage dump on failure -----\n' + JSON.stringify(dump, null, 2) + '\n-----------------------------------');
  } catch {}
  results.push(['FAIL', 'aborted: ' + (e instanceof Error ? e.message : String(e))]);
} finally {
  await context.close();
  server.close();
  console.log('\n' + results.map((r) => `${r[0]}  ${r[1]}${r[3] ? ' — ' + r[3] : ''}`).join('\n'));
  process.exitCode = results.some((r) => r[0] === 'FAIL') ? 1 : 0;
}
