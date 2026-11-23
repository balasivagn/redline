// Shared harness for the Redline × Raval runtime evaluation (METHOD.md v1).
// Each trial gets a fresh, isolated browser profile; only one extension is loaded
// per context. All scripted inputs and wall-clock step timings are recorded.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, chromiumOptions } from '../../../../scripts/chromium.mjs';
import { startFixtureServer } from './fixture.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(here, '../../../..');
export const SCRATCH = join(ROOT, '.orca-scratch/evaluation/runtime');
export const TRIALS = join(here, 'trials');

export const EXT = {
  redline: join(ROOT, '.output/chrome-mv3'),
  raval: join(SCRATCH, 'raval/apps/extension/dist'),
};

export const PRODUCTS = {
  redline: {
    name: 'Redline',
    version: '0.1.0',
    shortcut: 'Meta+Shift+Period', // manifest: toggle-redline (Command+Shift+Period on mac)
    uiHost: 'redline-ui',
  },
  raval: {
    name: 'Raval',
    version: '0.4.0',
    shortcut: 'Alt+Shift+KeyC', // manifest: toggle-raval (Alt+Shift+C)
    uiHost: '#raval-panel, #raval-overlay-root',
  },
};

/** Wait for the extension's MV3 service worker (can take a few seconds after launch). */
export async function waitForServiceWorker(context, ms = 30000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const w = context.serviceWorkers()[0];
    if (w) return w;
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

/**
 * Launch an isolated persistent context for a product.
 * @returns {Promise<{context, page, sw, extId}>}
 */
export async function launchProduct(product, { width = 1280, height = 800, dpr = 1, profileTag = 'run', downloadDir } = {}) {
  const profile = mkdtempSync(join(SCRATCH, 'profiles', `${product}-${profileTag}-`));
  if (downloadDir) {
    // Route browser-level chrome.downloads (used by Raval — invisible to
    // Playwright's renderer download events) into the trial directory.
    mkdirSync(join(profile, 'Default'), { recursive: true });
    writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify({
      download: { default_directory: downloadDir, prompt_for_download: false },
    }));
  }
  const context = await chromium.launchPersistentContext(profile, {
    ...chromiumOptions(),
    headless: true,
    viewport: { width, height },
    deviceScaleFactor: dpr,
    permissions: ['clipboard-read', 'clipboard-write'],
    acceptDownloads: true,
    args: [
      `--disable-extensions-except=${EXT[product]}`,
      `--load-extension=${EXT[product]}`,
      '--font-render-hinting=none',
    ],
  });
  const sw = await waitForServiceWorker(context);
  if (!sw) throw new Error(`[${product}] extension service worker never appeared — extension failed to load`);
  const extId = new URL(sw.url()).host;
  const page = await context.newPage();
  return { context, page, sw, extId, profile };
}

/** Input/action trace collector. */
export function makeTrace(product, task, meta) {
  const t0 = Date.now();
  const trace = {
    product, task, ...meta, startedAt: new Date(t0).toISOString(),
    browserVersion: null, inputs: [], steps: [], console: { page: [], sw: [], errors: [] },
  };
  const rec = (type, detail) => trace.inputs.push({ t: Date.now() - t0, type, detail });
  trace.rec = rec;
  const step = async (name, fn, { keepGoing = true } = {}) => {
    const s = { name, outcome: 'ok', ms: 0 };
    const t = Date.now();
    try {
      const detail = await fn();
      if (detail !== undefined) s.detail = detail;
    } catch (e) {
      s.outcome = e.classification ?? 'product-defect';
      s.error = String(e.message ?? e).split('\n')[0].slice(0, 400);
    } finally {
      s.ms = Date.now() - t;
      trace.steps.push(s);
    }
    if (s.outcome !== 'ok' && !keepGoing) throw new Error(`step ${name} failed: ${s.error}`);
    return s;
  };
  return { trace, rec, step, counts: () => ({
    inputs: trace.inputs.length,
    clicks: trace.inputs.filter((i) => i.type === 'click').length,
    keys: trace.inputs.filter((i) => i.type === 'key').length,
    passed: trace.steps.filter((s) => s.outcome === 'ok').length,
    failed: trace.steps.filter((s) => s.outcome !== 'ok').length,
  }) };
}

export function fail(msg, classification = 'product-defect') {
  const e = new Error(msg);
  e.classification = classification;
  throw e;
}
export const absent = (msg) => fail(msg, 'capability-absent');
export const harness = (msg) => fail(msg, 'harness');
export const ne = (msg) => fail(msg, 'ne');

export function pngSize(file) {
  const b = readFileSync(file);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), magic: b.subarray(1, 4).toString() };
}

/**
 * Browser-level chrome.downloads (used by Raval) bypass Playwright's page
 * download events but DO complete — poll chrome.downloads.search in the SW for
 * the newest finished item whose basename matches `re`, then read its path.
 * Returns {path, filename} — caller copies the file into evidence.
 */
export async function waitForChromeDownload(sw, { since = 0, timeout = 15000, mime } = {}) {
  // Playwright reroutes downloads to an artifacts GUID path — the suggested
  // filename is lost, so match by completion time (+ optional mime).
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const found = await sw.evaluate(async ([sinceMs, wantMime]) => {
      const items = await chrome.downloads.search({});
      const done = items
        .filter((i) => i.state === 'complete' && i.exists && new Date(i.startTime).getTime() >= sinceMs && (!wantMime || i.mime === wantMime))
        .sort((a, b) => new Date(b.startTime) - new Date(a.startTime));
      return done[0] ? { path: done[0].filename, mime: done[0].mime } : null;
    }, [since, mime ?? null]);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 300));
  }
  return null;
}

/** Wait for a file matching `re` to appear (complete, not a partial .crdownload). */
export async function waitForDownload(dir, re, timeout = 15000) {
  const { readdirSync } = await import('node:fs');
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => re.test(f) && !f.endsWith('.crdownload')) : [];
    if (files.length) return join(dir, files[0]);
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

/** DOM ground truth: getBoundingClientRect + document coords for a selector. */
export async function rectOf(page, sel) {
  return page.locator(sel).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return {
      left: r.left, top: r.top, right: r.right, bottom: r.bottom,
      width: r.width, height: r.height,
      docLeft: r.left + window.scrollX, docTop: r.top + window.scrollY,
      docRight: r.right + window.scrollX, docBottom: r.bottom + window.scrollY,
    };
  });
}

export async function clickSel(page, trace, sel, opts = {}) {
  trace.rec('click', `sel:${sel}${opts.button ? `(${opts.button})` : ''}`);
  await page.locator(sel).click(opts);
}
export async function key(page, trace, k) {
  trace.rec('key', k);
  await page.keyboard.press(k);
}
export async function shot(page, dir, name) {
  const p = join(dir, `${name}.png`);
  await page.screenshot({ path: p });
  return p;
}

// ─── Product drivers ──────────────────────────────────────────────────────────

export const redline = {
  host: 'redline-ui',
  ui: (page) => page.locator('redline-ui'),

  async activate(page, sw, trace, base) {
    trace.rec('api', 'chrome: __redlineTest.toggleTab (same injector.toggle as action click / toggle-redline command)');
    await sw.evaluate(async () => {
      const [t] = await chrome.tabs.query({ url: 'http://127.0.0.1/*' });
      await globalThis.__redlineTest.toggleTab(t.id);
    });
    await redline.ui(page).getByRole('button', { name: /Redline: \d+ comments?/ })
      .or(redline.ui(page).getByRole('toolbar', { name: 'Redline toolbar' })).first().waitFor({ timeout: 8000 });
  },

  async deactivate(page, trace) {
    const ui = redline.ui(page);
    const tb = ui.getByRole('toolbar', { name: 'Redline toolbar' });
    if (!(await tb.isVisible().catch(() => false))) {
      const pill = ui.getByRole('button', { name: /Redline: \d+ comments?/ });
      if (await pill.isVisible().catch(() => false)) { trace.rec('click', 'pill'); await pill.click(); }
    }
    const close = ui.getByRole('button', { name: 'Turn Redline off for this site' });
    if (await close.isVisible().catch(() => false)) { trace.rec('click', 'toolbar ✕'); await close.click(); }
    await page.waitForFunction(() => !document.querySelector('redline-ui'), null, { timeout: 5000 });
  },

  async openToolbar(page, trace) {
    const ui = redline.ui(page);
    const pill = ui.getByRole('button', { name: /Redline: \d+ comments?/ });
    if (await pill.isVisible().catch(() => false)) { trace.rec('click', 'pill'); await pill.click(); }
    await ui.getByRole('toolbar', { name: 'Redline toolbar' }).waitFor({ timeout: 5000 });
  },
};

export const raval = {
  host: '#raval-overlay-root',
  overlay: (page) => page.locator('#raval-overlay-root'),
  panel: (page) => page.locator('#raval-panel'),
  labels: (page) => page.locator('[data-raval-label]'),
  // Live labels render into #raval-labels; pinned/persisted ones into #raval-persist-labels.
  labelTexts: async (page) => page.locator('[data-raval-label]').allInnerTexts(),

  /** Send a tab message, retrying while the content script is still starting
   *  (same 10 s readiness window Raval's own ensureContentScript uses). */
  async sendTab(page, msg, timeout = 12000) {
    const sw = page.context().serviceWorkers()[0];
    const deadline = Date.now() + timeout;
    for (;;) {
      try {
        return await sw.evaluate(async (m) => {
          const [t] = await chrome.tabs.query({ url: 'http://127.0.0.1/*' });
          return await chrome.tabs.sendMessage(t.id, m);
        }, msg);
      } catch (e) {
        if (Date.now() > deadline) throw e;
        await new Promise((r) => setTimeout(r, 300));
      }
    }
  },

  async activate(page, sw, trace, base, mode = 'inspect') {
    // Same path as chrome.action.onClicked → TOGGLE_PANEL → the panel shows tool
    // buttons. Opening the panel already ACTIVATEs in the saved mode, and picking
    // the currently-active tool puts it down ('browse'), so only click when the
    // wanted mode is not the pressed one.
    trace.rec('api', 'chrome.tabs.sendMessage TOGGLE_PANEL (same message as action.onClicked)');
    await raval.sendTab(page, { type: 'TOGGLE_PANEL' });
    await raval.panel(page).waitFor({ timeout: 8000 });
    const wanted = page.locator(`#raval-panel [data-mode="${mode}"]`);
    await wanted.waitFor({ timeout: 5000 });
    if ((await wanted.getAttribute('aria-pressed')) !== 'true') {
      trace.rec('click', `panel [data-mode="${mode}"]`);
      await wanted.click();
    } else {
      trace.rec('note', `mode "${mode}" already active — no click (clicking it would toggle browse)`);
    }
    await raval.overlay(page).waitFor({ timeout: 8000 });
    // NB: the panel is Raval's persistent floating toolbar — its ✕ button is the
    // product's power switch (hidePanel → DEACTIVATE), so it stays open.
  },

  async pickMode(page, trace, mode) {
    const wanted = page.locator(`#raval-panel [data-mode="${mode}"]`);
    if ((await wanted.getAttribute('aria-pressed')) === 'true') return;
    trace.rec('click', `panel [data-mode="${mode}"]`);
    await wanted.click();
    await raval.overlay(page).waitFor({ timeout: 8000 });
  },

  async openPanel(page, trace) {
    // TOGGLE_PANEL toggles — only send when the panel is not already open.
    if (await raval.panel(page).isVisible().catch(() => false)) return;
    trace.rec('api', 'chrome.tabs.sendMessage TOGGLE_PANEL');
    await raval.sendTab(page, { type: 'TOGGLE_PANEL' });
    await raval.panel(page).waitFor({ timeout: 8000 });
  },

  async deactivate(page, trace) {
    await key(page, trace, 'Escape'); // dismissTopmost → deactivate when nothing else open
    const gone = await page.waitForFunction(() => !document.getElementById('raval-overlay-root'), null, { timeout: 1500 }).then(() => true).catch(() => false);
    if (!gone) {
      // e.g. browse mode ignores Esc. The panel's ✕ is the product's power
      // switch — click it if the panel is open, else send the same DEACTIVATE
      // message the background forwards on the toggle-off path.
      const closeBtn = page.locator('#raval-panel [data-action="close"]');
      if (await closeBtn.count()) {
        trace.rec('click', 'panel ✕ (power off)');
        await closeBtn.click();
      } else {
        trace.rec('api', 'chrome.tabs.sendMessage DEACTIVATE (same message as toggle-off)');
        await raval.sendTab(page, { type: 'DEACTIVATE' });
      }
      await page.waitForFunction(() => !document.getElementById('raval-overlay-root'), null, { timeout: 5000 });
    }
  },
};

export const drivers = { redline, raval };

export { startFixtureServer };
