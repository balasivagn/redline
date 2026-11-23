// Redline e2e — design-pass panel layout acceptance, in real Chromium with the built
// extension. Asserts that the main toolbar anchor, workspace palettes, measure controls,
// the list drawer and the inspector never have positive-area intersections, and that the
// inspector's actions stay pointer- and keyboard-reachable — at 1280×800 and 1440×900,
// all four pill corners, drawer open, plus a short viewport.
// Artifacts go to .orca-scratch/design-pass/layout/ (never docs/evaluation).
// Usage: npx wxt build && node tests/e2e/layout.mjs
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, chromiumOptions } from '../../scripts/chromium.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const ext = join(root, '.output/chrome-mv3');
const artifacts = join(root, '.orca-scratch/design-pass/layout');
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

// Four quadrant pick targets so the inspector's preferred dock visits every corner.
const fixture = `<!doctype html><html><body style="margin:0;font:14px system-ui;height:2000px">
<div id="q-tl" style="position:absolute;left:8%;top:12%;width:180px;height:70px;background:#dbeafe;padding:6px">Quad TL</div>
<div id="q-tr" style="position:absolute;left:74%;top:14%;width:170px;height:80px;background:#dcfce7;padding:6px">Quad TR</div>
<div id="q-bl" style="position:absolute;left:10%;top:68%;width:160px;height:75px;background:#fee2e2;padding:6px">Quad BL</div>
<div id="q-br" style="position:absolute;left:72%;top:70%;width:190px;height:70px;background:#fef3c7;padding:6px">Quad BR</div>
<div style="position:absolute;left:40%;top:42%;width:220px;height:120px;background:#f3e8ff;padding:10px" id="center">Center</div>
</body></html>`;

const server = createServer((_q, r) => {
  r.writeHead(200, { 'content-type': 'text/html' });
  r.end(fixture);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;

const profile = mkdtempSync(join(tmpdir(), 'redline-layout-'));
const context = await chromium.launchPersistentContext(profile, {
  ...chromiumOptions(),
  headless: process.env.HEADED ? false : true,
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  permissions: ['clipboard-read', 'clipboard-write'],
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});

// ─── helpers ────────────────────────────────────────────────────────────────
const area = (b) => b.width * b.height;
const intersect = (a, b) => {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};

let page;
try {
  const sw = await step('service worker starts', async () => context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 10000 })));
  const logs = [];
  sw.on('console', (m) => logs.push('[sw] ' + m.text()));
  context.on('page', (p) => p.on('console', (m) => logs.push('[page] ' + m.text())));
  page = await context.newPage();
  page.on('console', (m) => logs.push('[page] ' + m.text()));
  page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
  process.on('exit', () => {
    if (process.env.LOGS) console.log(logs.join('\n'));
  });
  await page.goto(base + '/layout');
  const ui = page.locator('redline-ui');

  await step('toolbar toggle mounts the pill', async () => {
    await sw.evaluate(async () => {
      const [t] = await chrome.tabs.query({ url: 'http://127.0.0.1/*' });
      await globalThis.__redlineTest.toggleTab(t.id);
    });
    await ui.getByRole('button', { name: /Redline: \d+ comments?/ }).or(ui.getByRole('toolbar', { name: 'Redline toolbar' })).first().waitFor({ timeout: 5000 });
  });

  const openToolbar = async () => {
    const pill = ui.getByRole('button', { name: /Redline: \d+ comments?/ });
    if (await pill.isVisible().catch(() => false)) await pill.click();
    await ui.getByRole('toolbar', { name: 'Redline toolbar' }).waitFor({ timeout: 5000 });
  };

  /** Drag the expanded toolbar to a corner via its real pointer path (snap on release). */
  const dragPillTo = async (corner) => {
    const grip = ui.getByRole('button', { name: 'Collapse toolbar' });
    const b = await grip.boundingBox();
    if (!b) throw new Error('toolbar grip has no box');
    const vp = page.viewportSize();
    const tx = corner.endsWith('l') ? 50 : vp.width - 50;
    const ty = corner.startsWith('t') ? 50 : vp.height - 50;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move((b.x + tx) / 2, (b.y + ty) / 2, { steps: 6 });
    await page.mouse.move(tx, ty, { steps: 6 });
    await page.mouse.up();
    await ui.locator(`[data-rl-corner="${corner}"]`).waitFor({ timeout: 5000 });
    await page.waitForTimeout(250); // repack + slide transition
  };

  const settle = (ms = 250) => page.waitForTimeout(ms);

  /** boundingBoxes of the named panels (skipping absent/hidden locators). */
  const collect = async (named) => {
    const out = {};
    for (const [name, loc] of Object.entries(named)) {
      const box = await loc.boundingBox().catch(() => null);
      if (box) out[name] = box;
    }
    return out;
  };

  const L = {
    toolbar: () => ui.getByRole('toolbar', { name: 'Redline toolbar' }),
    drawer: () => ui.locator('aside[aria-label="Redline comments"]'),
    measureBar: () => ui.locator('[data-rl-measure-bar]'),
    inspector: () => ui.locator('[data-rl-inspector]'),
    guidesPanel: () => ui.locator('[data-rl-guides-panel]'),
    guidesToggle: () => ui.locator('[data-rl-guides-toggle]'),
    markupPanel: () => ui.locator('[data-rl-markup-panel]'),
    markupToggle: () => ui.locator('[data-rl-markup-toggle]'),
  };

  /** Every pair of measured panels must have zero positive-area intersection. */
  const assertNoOverlap = (boxes, label) => {
    const names = Object.keys(boxes);
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        const ov = intersect(boxes[names[i]], boxes[names[j]]);
        if (ov > 0.5) throw new Error(`${label}: ${names[i]} ∩ ${names[j]} = ${ov.toFixed(1)}px²`);
      }
    }
    // every panel stays inside the viewport
    const vp = page.viewportSize();
    for (const [n, b] of Object.entries(boxes)) {
      if (b.x < -0.5 || b.y < -0.5 || b.x + b.width > vp.width + 0.5 || b.y + b.height > vp.height + 0.5) {
        throw new Error(`${label}: ${n} escapes the viewport ${JSON.stringify(b)}`);
      }
    }
  };

  const shot = (name) => page.screenshot({ path: join(artifacts, `${name}.png`) });

  const drawer = L.drawer();
  const openDrawer = async () => {
    await ui.getByRole('button', { name: /^List/ }).click();
    await ui.locator('aside[aria-label="Redline comments"]:not([aria-hidden="true"])').waitFor({ timeout: 3000 });
    await settle();
  };
  const closeDrawer = async () => {
    await ui.locator('aside[aria-label="Redline comments"]').getByRole('button', { name: 'Close list' }).click();
    await settle(200);
  };
  const openGuides = async () => {
    await ui.locator('[data-rl-guides-toggle]').click();
    await ui.locator('[data-rl-guides-panel]').waitFor({ timeout: 3000 });
    await settle();
  };
  const closeGuides = async () => {
    await ui.locator('[data-rl-guides-panel]').getByRole('button', { name: 'Close guides' }).click();
    await ui.locator('[data-rl-guides-panel]').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
    await settle(200);
  };
  const openMarkup = async () => {
    await ui.locator('[data-rl-markup-toggle]').click();
    await ui.locator('[data-rl-markup-panel]').waitFor({ timeout: 3000 });
    await settle();
  };
  const closeMarkup = async () => {
    await ui.locator('[data-rl-markup-panel]').getByRole('button', { name: 'Close markup' }).click();
    await settle(200);
  };
  const enterMeasure = async () => {
    await ui.getByRole('button', { name: 'Measure', exact: true }).click();
    await ui.locator('[data-rl-measure-bar]').waitFor({ timeout: 3000 });
    await settle();
  };
  /** Pick A for the inspector; the click must also produce a clickable card. */
  const pickA = async (sel) => {
    await page.locator(sel).click();
    await ui.getByRole('button', { name: 'Pin inspect' }).waitFor({ timeout: 3000 });
    await settle();
  };

  const CORNERS = ['br', 'tr', 'bl', 'tl'];
  const viewports = [
    { w: 1280, h: 800, tag: '1280x800', corners: CORNERS },
    { w: 1440, h: 900, tag: '1440x900', corners: CORNERS },
    { w: 1280, h: 420, tag: '1280x420-short', corners: ['br', 'tl'] },
  ];

  for (const vp of viewports) {
    await step(`viewport ${vp.tag}`, async () => {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await settle(400);
    });
    for (const corner of vp.corners) {
      const tag = `${vp.tag}-${corner}`;
      await step(`${tag}: toolbar anchor dragged to ${corner}`, async () => {
        await openToolbar();
        await dragPillTo(corner);
      });

      await step(`${tag}: toolbar + drawer + guides palette — no intersections`, async () => {
        await openDrawer();
        await openGuides();
        const boxes = await collect({ toolbar: L.toolbar(), drawer: L.drawer(), guidesPanel: L.guidesPanel(), markupToggle: L.markupToggle() });
        if (!boxes.guidesPanel) throw new Error('guides panel missing');
        assertNoOverlap(boxes, tag);
        await shot(`${tag}-drawer-guides`);
        await closeGuides();
        await closeDrawer();
      });

      await step(`${tag}: toolbar + markup palette — no intersections`, async () => {
        await openMarkup();
        const boxes = await collect({ toolbar: L.toolbar(), markupPanel: L.markupPanel(), guidesToggle: L.guidesToggle() });
        if (!boxes.markupPanel) throw new Error('markup panel missing');
        assertNoOverlap(boxes, tag);
        await shot(`${tag}-markup`);
        await closeMarkup();
      });

      await step(`${tag}: measure bar + expanded inspector — no intersections`, async () => {
        await enterMeasure();
        // Pick the element in the toolbar's own quadrant — the inspector's preferred dock
        // lands opposite, and the packer must keep it off the toolbar and the bar.
        const pickSel = { br: '#q-br', tr: '#q-tr', bl: '#q-bl', tl: '#q-tl' }[corner];
        await pickA(pickSel);
        const boxes = await collect({
          toolbar: L.toolbar(),
          measureBar: L.measureBar(),
          inspector: L.inspector(),
          guidesToggle: L.guidesToggle(),
          markupToggle: L.markupToggle(),
        });
        for (const need of ['toolbar', 'measureBar', 'inspector']) if (!boxes[need]) throw new Error(`${need} missing`);
        assertNoOverlap(boxes, tag);
        // The action footer must be inside the card and inside the viewport.
        const pinBtn = ui.getByRole('button', { name: 'Pin inspect' });
        const pb = await pinBtn.boundingBox();
        const ib = boxes.inspector;
        if (!pb || pb.x < ib.x - 0.5 || pb.y < ib.y - 0.5 || pb.x + pb.width > ib.x + ib.width + 0.5 || pb.y + pb.height > ib.y + ib.height + 0.5) {
          throw new Error('inspector action footer outside the card bounds');
        }
        await shot(`${tag}-measure-inspector`);
      });

      await step(`${tag}: inspector actions reachable (real click + Enter)`, async () => {
        const pinBtn = ui.getByRole('button', { name: 'Pin inspect' });
        await pinBtn.click({ timeout: 5000 }); // fails if another panel covers the action
        await ui.getByRole('button', { name: /^Measurement \d+:/ }).first().waitFor({ timeout: 3000 });
        // keyboard reachability: pick again, focus the action, activate with Enter
        const pickSel = { br: '#q-tl', tr: '#q-bl', bl: '#q-tr', tl: '#q-br' }[corner];
        await pickA(pickSel);
        const pin2 = ui.getByRole('button', { name: 'Pin inspect' });
        await pin2.focus();
        await page.keyboard.press('Enter');
        await page.waitForTimeout(300);
        const chips = await ui.getByRole('button', { name: /^Measurement \d+:/ }).count();
        if (chips < 2) throw new Error('Enter did not activate Pin inspect');
      });

      await step(`${tag}: leave measure mode`, async () => {
        await page.keyboard.press('Escape');
        await settle(200);
        if (await ui.locator('[data-rl-measure-bar]').count()) throw new Error('measure bar still mounted');
      });
    }
  }

  console.log(`\n${results.filter((r) => r[0] === 'PASS').length}/${results.length} steps passed`);
} catch (e) {
  if (page) await page.screenshot({ path: join(artifacts, 'fail.png') }).catch(() => {});
  throw e;
} finally {
  await context.close();
  server.close();
  console.log('\n' + results.map((r) => `${r[0]}  ${r[1]}${r[3] ? ' — ' + r[3] : ''}`).join('\n'));
  process.exitCode = results.some((r) => r[0] === 'FAIL') ? 1 : 0;
}
