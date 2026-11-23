// Redline e2e — measure mode acceptance, in real Chromium with the built extension.
// Fixture has fractionally-positioned boxes; all numbers below are derived from real layout,
// nothing is mocked. Covers: entering Measure, hover inspect, picking A/B, the relation
// chooser, pinned guides + chips, document-space geometry under scroll, attaching a
// measurement to a comment, measuring from inside the comment box, and exported values
// (JSON + Markdown) surviving a reload.
// Usage: npx wxt build && node tests/e2e/measure.mjs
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

// Expected values from the fixture's fractional layout (CSS px, document space).
const GAP_AB = 59.75;    // B.left 380.75 − A.right (120.5 + 200.5)
const OFFSET_Y_AB = 50.25; // B.top 190.5 − A.top 140.25
const GAP_CD = 69.5;     // D.left 300.5 − C.right (90.25 + 140.75)
const EPS = 0.51;
const near = (v, want, what) => {
  if (typeof v !== 'number' || Math.abs(v - want) > EPS) throw new Error(`${what}: expected ~${want}, got ${v}`);
};

const results = [];
const step = async (name, fn) => {
  const t = Date.now();
  try { const r = await fn(); results.push(['PASS', name, Date.now() - t]); console.log(`✔ ${name}`); return r; }
  catch (e) { results.push(['FAIL', name, Date.now() - t, e.message]); console.log(`✖ ${name}: ${e.message}`); throw e; }
};

const html = readFileSync(join(here, 'measure-fixture.html'));
const server = createServer((_q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(html); });
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;

const profile = mkdtempSync(join(tmpdir(), 'redline-e2e-measure-'));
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
try {
  const sw = await step('service worker starts', async () =>
    context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 10000 })));
  const logs = [];
  sw.on('console', (m) => logs.push('[sw] ' + m.text()));
  context.on('page', (p) => p.on('console', (m) => logs.push('[page] ' + m.text())));
  process.on('exit', () => { if (process.env.LOGS) console.log(logs.join('\n')); });

  page = await context.newPage();
  page.on('console', (m) => logs.push('[page] ' + m.text()));
  page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
  await page.goto(base + '/measure');
  const ui = page.locator('redline-ui');

  await step('toolbar toggle injects the pill', async () => {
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

  /** In the open pair chooser: check exactly the `wanted` rows, then pin. */
  const pinChooser = async (wanted) => {
    await ui.getByRole('button', { name: /^Pin \d+ measurements?$/ }).waitFor({ timeout: 3000 });
    for (const re of wanted) {
      const row = ui.getByRole('button', { name: re });
      await row.waitFor({ timeout: 3000 });
      if ((await row.getAttribute('aria-pressed')) !== 'true') await row.click();
    }
    for (const row of await ui.locator('button[aria-pressed="true"]').all()) {
      const name = await row.innerText();
      if (!/^(gap|offset)\s/.test(name)) continue; // toolbar mode buttons are aria-pressed too
      if (!wanted.some((re) => re.test(name))) await row.click();
    }
    await ui.getByRole('button', { name: new RegExp(`^Pin ${wanted.length} measurements?$`) }).click();
  };

  await step('enter Measure mode: submode bar, crosshair, events swallowed', async () => {
    await openToolbar();
    await ui.getByRole('button', { name: 'Measure', exact: true }).click();
    await ui.getByText(/hover to inspect · click\/Enter to pick A/).waitFor({ timeout: 3000 });
    const cursor = await page.evaluate(() => document.getElementById('redline-measure-cursor') !== null);
    if (!cursor) throw new Error('crosshair cursor style not injected');
    await page.screenshot({ path: join(artifacts, 'm-1-measure-mode.png') });
  });

  await step('hover inspects: fractional size + box model label', async () => {
    await page.locator('#box-a').hover();
    await ui.getByText(/div#box-a/).waitFor({ timeout: 3000 });
    await ui.getByText(/200\.5×80\.25/).waitFor();
    await ui.getByText(/content \d+(\.\d+)?×\d+(\.\d+)? · pad /).waitFor();
    await page.screenshot({ path: join(artifacts, 'm-2-hover-inspect.png') });
  });

  await step('pick A then B → chooser → pin gap (59.75 px)', async () => {
    await page.locator('#box-a').evaluate((el) => el.style.setProperty('--redline-test-gap', '12.5px'));
    await page.locator('#box-a').hover();
    await page.keyboard.press('Enter');
    await ui.getByRole('button', { name: 'Pin inspect' }).waitFor({ timeout: 3000 });
    await ui.getByRole('button', { name: /CSS variables/ }).click();
    await ui.getByText('--redline-test-gap', { exact: true }).waitFor();
    await ui.getByRole('button', { name: 'Copy JSON', exact: true }).click();
    const inspect = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
    if (inspect.schema !== 'redline/inspect/v1' || !JSON.stringify(inspect).includes('12.5px')) throw new Error('inspector JSON missing computed custom property');
    await page.locator('#box-b').hover();
    await page.keyboard.press('Enter');
    // the chooser's "closest" suggestion should be the gap between the boxes
    const gapRow = ui.getByRole('button', { name: /gap x: B\.left − A\.right = 59\.75/ });
    await gapRow.waitFor({ timeout: 3000 });
    if (!(await gapRow.locator('[data-rl-suggested]').count())) throw new Error('gap row is not marked "closest"');
    await gapRow.click();
    await page.keyboard.press('Enter');
    await ui.getByRole('button', { name: /^Measurement 1: gap x: B\.left − A\.right = 59\.75 px/ }).waitFor({ timeout: 3000 });
    // visible result: the guide label + connector SVG on the page
    await ui.getByText('59.75', { exact: true }).first().waitFor();
    if ((await ui.locator('svg line').count()) < 3) throw new Error('gap guide lines not drawn');
    await page.screenshot({ path: join(artifacts, 'm-3-pinned-gap.png') });
  });

  await step('scroll: pinned guide/chip stays glued to document coordinates', async () => {
    const chip = ui.getByRole('button', { name: /^Measurement 1:/ });
    const before = await chip.boundingBox();
    await page.evaluate(() => window.scrollTo(0, 700));
    await page.waitForTimeout(400);
    const after = await chip.boundingBox();
    if (!before || !after) throw new Error('chip has no box');
    const dy = after.y - before.y;
    if (Math.abs(dy + 700) > 3) throw new Error(`chip moved ${dy}px for a 700px scroll — not document-anchored`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);
    const back = await chip.boundingBox();
    if (!back || Math.abs(back.y - before.y) > 3) throw new Error(`chip did not return (y ${back?.y} vs ${before.y})`);
  });

  await step('measure while scrolled: same fractional result (C→D gap 69.5)', async () => {
    await page.evaluate(() => window.scrollTo(0, 1250));
    await page.waitForTimeout(300);
    await page.locator('#box-c').click();
    await ui.getByRole('button', { name: 'Pin inspect' }).waitFor({ timeout: 3000 });
    await page.locator('#box-d').click();
    await pinChooser([/gap x: B\.left − A\.right = 69\.5/]);
    await ui.getByRole('button', { name: /^Measurement 2: gap x: B\.left − A\.right = 69\.5 px/ }).waitFor({ timeout: 3000 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(artifacts, 'm-4-two-pins.png') });
  });

  await step('Esc leaves measure mode; page never received a click', async () => {
    await page.keyboard.press('Escape');
    await ui.getByRole('toolbar', { name: 'Redline toolbar' }).waitFor({ timeout: 3000 });
    if (await ui.getByText(/hover to inspect/).count()) throw new Error('measure layer still up');
    const clicks = await page.evaluate(() => window.__clicks ?? 0);
    if (clicks) throw new Error(`page received ${clicks} click(s) during measure`);
  });

  await step('comment box: real pointer click attaches the second of 2 choices (Attach ▸)', async () => {
    await ui.getByRole('button', { name: 'Pin' }).click();
    const target = page.locator('#pin-target');
    await target.hover();
    await page.waitForTimeout(150);
    await target.click();
    await ui.getByLabel('Comment text').waitFor({ timeout: 3000 });
    const section = ui.locator('[data-rl-measurements]');
    await section.getByRole('button', { name: /Attach ▸ 2/ }).click();
    // With >=2 rows the picker used to overflow the dialog's top edge and get clipped by its
    // overflow-hidden. It must now render in flow; a real click on the second row attaches M2.
    const rows = section.locator('ul[aria-label="Session measurements to attach"] > li > button');
    await rows.nth(1).waitFor({ timeout: 3000 });
    if ((await rows.count()) !== 2) throw new Error(`expected 2 attach choices, got ${await rows.count()}`);
    if (!(await rows.nth(1).innerText()).includes('69.5')) throw new Error('second attach choice is not the C→D gap');
    await rows.nth(1).click({ timeout: 5000 });
    await ui.getByText('1 attached').waitFor({ timeout: 3000 });
    await section.getByText(/gap x: B\.left − A\.right = 69\.5 px/).waitFor();
    await page.screenshot({ path: join(artifacts, 'm-5-attached.png') });
  });

  await step('measure from inside the comment box (📏 Measure → offset 50.25)', async () => {
    const section = ui.locator('[data-rl-measurements]');
    await section.getByRole('button', { name: /📏 Measure/ }).click();
    await ui.getByText(/hover to inspect · click\/Enter to pick A/).waitFor({ timeout: 3000 });
    await page.locator('#box-a').click();
    await ui.getByRole('button', { name: 'Pin inspect' }).waitFor({ timeout: 3000 });
    await page.locator('#box-b').click();
    await pinChooser([/offset y: B\.top − A\.top = \+50\.25/]);
    // the pin auto-returns to the (still-open) comment box with the evidence attached
    await ui.getByLabel('Comment text').waitFor({ timeout: 3000 });
    await ui.getByText('2 attached').waitFor({ timeout: 3000 });
    await section.getByText(/offset y: B\.top − A\.top = \+50\.25 px/).waitFor();
  });

  await step('save comment with 2 attached measurements', async () => {
    await ui.getByLabel('Comment text').fill('The gap between Alpha and Beta should be 40.');
    await page.keyboard.press('Meta+Enter');
    await ui.getByRole('button', { name: 'Comment 1' }).waitFor({ timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  });

  await step('drawer: 📏2 badge on the row', async () => {
    await openToolbar();
    await ui.getByRole('button', { name: /^List/ }).click();
    await ui.getByTestId('review-row').first().waitFor();
    await ui.getByRole('img', { name: '2 measurements attached' }).waitFor({ timeout: 3000 });
    await page.screenshot({ path: join(artifacts, 'm-6-drawer.png') });
  });

  await step('export JSON: fractional observed values + targets', async () => {
    await ui.locator('button[aria-haspopup="menu"]').first().click();
    await ui.getByRole('menuitem', { name: /JSON/ }).or(ui.getByRole('button', { name: /Copy as JSON/ })).first().click();
    await page.waitForTimeout(300);
    const json = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
    if (json.schema !== 'redline/export/v1') throw new Error('bad export schema');
    const ms = json.pages[0].annotations[0].measurements;
    if (!Array.isArray(ms) || ms.length !== 2) throw new Error('expected 2 measurements, got ' + JSON.stringify(ms));
    const gap = ms.find((m) => m.kind === 'gap');
    const off = ms.find((m) => m.kind === 'offset');
    if (!gap || !off) throw new Error('missing gap/offset kinds: ' + ms.map((m) => m.kind));
    if (gap.schema !== 'redline/measure/v1' || gap.source !== 'dom') throw new Error('gap schema/source wrong');
    near(gap.observed, GAP_CD, 'gap observed');
    if (gap.axis !== 'x' || gap.from.edge !== 'right' || gap.to.edge !== 'left') throw new Error('gap edges wrong: ' + JSON.stringify({ axis: gap.axis, from: gap.from.edge, to: gap.to.edge }));
    near(gap.from.target.pageRect.x, 90.25, 'C pageRect.x');
    near(gap.to.target.pageRect.x, 300.5, 'D pageRect.x');
    if (gap.from.target.selector !== '#box-c' || gap.to.target.selector !== '#box-d') throw new Error('target selectors: ' + gap.from.target.selector + ' / ' + gap.to.target.selector);
    near(off.observed, OFFSET_Y_AB, 'offset observed');
    if (off.axis !== 'y' || off.a.edge !== 'top' || off.b.edge !== 'top') throw new Error('offset edges wrong');
    near(gap.capture.viewport.width, 1280, 'capture viewport width');
    // C→D was pinned while scrolled — the captured scroll must be a real positive offset
    // (exact value depends on where the auto-scrolled pick left window.scrollY).
    if (typeof gap.capture.scroll.y !== 'number' || !(gap.capture.scroll.y > 0)) throw new Error('capture scroll y: expected >0, got ' + gap.capture.scroll.y);
    console.log('   gap observed =', gap.observed, '· offset observed =', off.observed);
  });

  await step('export Markdown: measurements section with real values', async () => {
    await ui.locator('button[aria-haspopup="menu"]').first().click();
    await ui.getByRole('menuitem', { name: /Markdown/ }).or(ui.getByRole('button', { name: /Copy as Markdown/ })).first().click();
    await page.waitForTimeout(300);
    const md = await page.evaluate(() => navigator.clipboard.readText());
    console.log('----- measurements in markdown -----\n' + md.split('\n').filter((l) => /measure|gap|offset|desired|captured/.test(l)).join('\n') + '\n------------------------------------');
    for (const must of ['- measurements:', 'gap x: B.left − A.right = 69.5', 'offset y: B.top − A.top = +50.25', 'captured']) {
      if (!md.includes(must)) throw new Error('markdown missing ' + JSON.stringify(must));
    }
  });

  await step('Attach ▸ list rows are pointer-clickable', async () => {
    // Edit the saved comment, attach the remaining session pin (M1) via a REAL pointer click.
    await page.keyboard.press('Escape'); // close the drawer first
    await ui.getByRole('button', { name: /^Comment 1/ }).click();
    await ui.getByLabel('Comment text').waitFor({ timeout: 3000 });
    const section = ui.locator('[data-rl-measurements]');
    await section.getByRole('button', { name: /Attach ▸ 1/ }).click();
    const row = section.getByRole('button', { name: /gap x: B\.left − A\.right = 59\.75/ });
    await row.waitFor({ timeout: 3000 });
    await row.click({ timeout: 5000 }); // fails when the picker is clipped / not hit-testable
    await ui.getByText('3 attached').waitFor({ timeout: 3000 });
    // keep the saved annotation untouched: cancel returns M1 to the page
    await ui.getByRole('button', { name: 'Cancel' }).click();
    await ui.getByLabel('Comment text').waitFor({ state: 'detached', timeout: 3000 });
  });

  await step('reload: measurements still attached (📏2)', async () => {
    await page.reload();
    await ui.getByRole('button', { name: /Redline: 1 comment/ }).waitFor({ timeout: 8000 });
    await openToolbar();
    await ui.getByRole('button', { name: /^List/ }).click();
    await ui.getByRole('img', { name: '2 measurements attached' }).waitFor({ timeout: 5000 });
    await page.screenshot({ path: join(artifacts, 'm-7-after-reload.png') });
  });
  await step('guides: numeric placement, undo/redo, and reload persistence', async () => {
    await page.keyboard.press('Escape');
    await ui.getByRole('button', { name: 'Measure', exact: true }).click();
    await ui.getByRole('button', { name: 'Open guides', exact: true }).click();
    await ui.getByRole('spinbutton', { name: 'Vertical guide position' }).fill('345');
    await ui.getByRole('button', { name: 'Add vertical guide', exact: true }).click();
    const line = ui.locator('[data-rl-guide]').first();
    await line.waitFor();
    await ui.getByRole('button', { name: 'Undo', exact: true }).click();
    if (await ui.locator('[data-rl-guide]').count()) throw new Error('undo left a guide');
    await ui.getByRole('button', { name: 'Redo', exact: true }).click();
    await line.waitFor();
    await page.waitForTimeout(300);
    await page.reload();
    await ui.getByRole('button', { name: /Redline: 1 comment/ }).waitFor({ timeout: 8000 });
    await openToolbar();
    await ui.getByRole('button', { name: 'Measure', exact: true }).click();
    await ui.locator('[data-rl-guide]').first().waitFor({ timeout: 5000 });
    const x = await ui.locator('[data-rl-guide]').first().evaluate((el) => parseFloat(el.style.left));
    near(x, 345, 'persisted vertical guide x');
  });

  await step('guides: real-mouse place, ruler drag-out, drag snap, right-click delete, ⌘Z isolation', async () => {
    await ui.getByRole('button', { name: 'Open guides', exact: true }).click();
    await ui.locator('[data-rl-guides-panel]').waitFor();
    // writes stay gated until the stored list has loaded — never place before 'ready'
    await ui.locator('[data-rl-guides-panel][data-rl-guides-load="ready"]').waitFor({ timeout: 5000 });
    // the active-tool marker the Overlay's ⌘Z guard checks on the shadow host
    await page.waitForFunction(() => document.querySelector('redline-ui')?.hasAttribute('data-rl-guides-active'));

    const guides = ui.locator('[data-rl-guide]');
    const labelled = (t) => ui.locator('[data-rl-guide]', { hasText: t });
    const m1 = ui.getByRole('button', { name: /^Measurement 1:/ });
    await m1.waitFor({ timeout: 3000 }); // measurement history present to be protected below
    if ((await guides.count()) !== 1) throw new Error(`expected the persisted v@345 guide, got ${await guides.count()}`);

    // real-mouse placement on the capture surface (pointer-events inherited none on the host,
    // re-armed only on our controls — a DOM dispatch would not prove hit-testing).
    await page.mouse.move(650, 700);
    await page.mouse.click(650, 700); // 'both' → h@700 + v@650, away from every fixture edge
    await labelled('700').waitFor();
    await labelled('650').waitFor();

    // ruler drag-out: press inside the top ruler and drag down to ~300
    await page.mouse.move(500, 10);
    await page.mouse.down();
    await page.mouse.move(500, 300, { steps: 8 });
    await page.mouse.up();
    await labelled('300').waitFor();

    // line drag with snapping: drag that guide to just above box-a's top edge (140.25)
    await page.mouse.move(900, 300);
    await page.mouse.down();
    await page.mouse.move(900, 142, { steps: 10 });
    await page.mouse.up();
    await labelled('140.25').waitFor();
    if (await labelled('300').count()) throw new Error('guide drag did not move the line');
    await page.screenshot({ path: join(artifacts, 'm-8-guides.png') });

    // right-click on the v@650 hit strip deletes that guide outright
    await page.mouse.click(650, 450, { button: 'right' });
    await labelled('650').waitFor({ state: 'detached', timeout: 3000 });
    if ((await guides.count()) !== 3) throw new Error(`right-click delete left ${await guides.count()} guides`);

    // one ⌘Z undoes exactly one guide op (the deletion → v@650 returns) and must not touch
    // measurement history — the Overlay's undo is guarded by data-rl-guides-active.
    await page.keyboard.press('Meta+z');
    await labelled('650').waitFor();
    if ((await guides.count()) !== 4) throw new Error(`⌘Z left ${await guides.count()} guides — expected 4`);
    await m1.waitFor({ timeout: 3000 }); // M1 pin survived — measurement undo did not fire

    // persistence round-trip: reload and every line comes back at its document position
    await page.reload();
    await ui.getByRole('button', { name: /Redline: 1 comment/ }).waitFor({ timeout: 8000 });
    await openToolbar();
    await ui.getByRole('button', { name: 'Measure', exact: true }).click();
    await ui.locator('[data-rl-guide]').first().waitFor({ timeout: 5000 });
    const pos = await ui.locator('[data-rl-guide]').evaluateAll((els) =>
      els.map((el) => ({ axis: el.style.width === '1px' ? 'v' : 'h', pos: parseFloat(el.style.width === '1px' ? el.style.left : el.style.top) })),
    );
    if (pos.length !== 4) throw new Error(`expected 4 persisted guides, got ${pos.length}`);
    const xs = pos.filter((p) => p.axis === 'v').map((p) => p.pos);
    const ys = pos.filter((p) => p.axis === 'h').map((p) => p.pos);
    if (xs.length !== 2 || ys.length !== 2) throw new Error('unexpected guide axes: ' + JSON.stringify(pos));
    near(Math.min(...xs), 345, 'persisted v guide 1');
    near(Math.max(...xs), 650, 'persisted v guide 2');
    near(Math.min(...ys), 140.25, 'persisted h guide 1');
    near(Math.max(...ys), 700, 'persisted h guide 2');
    await page.screenshot({ path: join(artifacts, 'm-9-guides-after-reload.png') });
  });
  await step('tool switching: open guides yields to Measure and markup', async () => {
    await ui.getByRole('button', { name: 'Open guides', exact: true }).click();
    await ui.locator('[data-rl-guides-surface]').waitFor();
    await ui.getByRole('button', { name: 'Measure', exact: true }).click();
    await ui.locator('[data-rl-guides-surface]').waitFor({ state: 'detached' });
    await page.locator('#box-a').hover();
    await page.keyboard.press('Enter');
    await ui.getByRole('button', { name: 'Pin inspect', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await ui.getByRole('button', { name: 'Open markup tools', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('redline-ui')?.hasAttribute('data-rl-markup-active'));
    if (await ui.locator('[data-rl-guides-surface]').count()) throw new Error('guides still intercept markup');
    const before = await ui.locator('[data-rl-markup-stroke]').count();
    await page.mouse.move(700, 400);
    await page.mouse.down();
    await page.mouse.move(800, 450, { steps: 5 });
    await page.mouse.up();
    if (await ui.locator('[data-rl-markup-stroke]').count() <= before) throw new Error('markup stroke lost to guides');
    const strokes = await ui.locator('[data-rl-markup-stroke]').count();
    await ui.getByRole('button', { name: 'Open guides', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('redline-ui')?.hasAttribute('data-rl-markup-active'));
    const guidesBefore = await ui.locator('[data-rl-guide]').count();
    await ui.getByRole('spinbutton', { name: 'Vertical guide position' }).fill('900');
    await ui.getByRole('button', { name: 'Add vertical guide', exact: true }).click();
    await page.keyboard.press('Meta+z');
    if (await ui.locator('[data-rl-guide]').count() !== guidesBefore) throw new Error('guides did not own undo');
    if (await ui.locator('[data-rl-markup-stroke]').count() !== strokes) throw new Error('suppressed markup stole guide undo');
  });
} catch (e) {
  if (page) await page.screenshot({ path: join(artifacts, 'measure-fail.png') }).catch(() => {});
  results.push(['FAIL', 'aborted: ' + (e instanceof Error ? e.message : String(e))]);
} finally {
  await context.close();
  server.close();
  console.log('\n' + results.map((r) => `${r[0]}  ${r[1]}${r[3] ? ' — ' + r[3] : ''}`).join('\n'));
  process.exitCode = results.some((r) => r[0] === 'FAIL') ? 1 : 0;
}
