// Correction tasks for the Redline × Raval runtime evaluation — second pass.
// Addresses weaknesses found in the canonical pass (EVIDENCE-AUDIT.md):
//   T08C — chrome.downloads is baselined by item ID before every action; only a
//          NEW completed download counts. Exact dims recorded, no tolerance.
//   T12C — comparable modes only: dormant → passive/browse → active
//          inspect-hover (Redline Measure hover ≡ Raval Inspect hover), same
//          nodes page, same coordinates. Longtasks measured with a buffered
//          PerformanceObserver (getEntriesByType('longtask') alone is unreliable).
//   VISC — toolbar/panel captured in BOTH defined pointer states (rest/away and
//          hover) after fonts.ready + animation settle, so an auto-dim or an
//          entry animation cannot bias a visual pair.
//   FONT — runtime font-load evidence: document.fonts faces/status, font
//          resource-timing entries, computed font stack on the product surface.
// Same production activation paths and drivers as tasks.mjs; no product patching.
import { writeFileSync, mkdirSync, existsSync, readFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { rectOf, clickSel, key, shot, redline, raval, absent, harness, ne, pngSize, waitForDownload, waitForChromeDownload } from './harness.mjs';

const clicks = (page) => page.evaluate(() => window.__clicks ?? 0);

// ─── chrome.downloads helpers (ID-baselined) ─────────────────────────────────

async function downloadsSnapshot(sw) {
  return sw.evaluate(() => chrome.downloads.search({}).then((items) =>
    items.map((i) => ({ id: i.id, state: i.state, filename: i.filename, mime: i.mime, exists: i.exists, startTime: i.startTime }))));
}

/** Wait for a completed download whose ID was not in `baselineIds`. */
async function waitForNewDownload(sw, baselineIds, { timeout = 15000, mime } = {}) {
  const deadline = Date.now() + timeout;
  let lastSeen = [];
  while (Date.now() < deadline) {
    const items = await downloadsSnapshot(sw);
    lastSeen = items;
    const fresh = items
      .filter((i) => !baselineIds.has(i.id) && i.state === 'complete' && i.filename && (!mime || i.mime === mime))
      .sort((a, b) => new Date(b.startTime) - new Date(a.startTime));
    if (fresh[0]) return { item: fresh[0], all: items };
    await new Promise((r) => setTimeout(r, 250));
  }
  return { item: null, all: lastSeen };
}

// ─── shared measurement phase ────────────────────────────────────────────────

/** Inject a buffered longtask observer + support flag. Idempotent. */
async function installLongtaskObserver(page) {
  return page.evaluate(() => {
    if (window.__ltInstalled) return { supported: window.__ltSupported, prior: window.__lt?.length ?? 0 };
    window.__lt = [];
    window.__ltInstalled = true;
    try {
      window.__ltSupported = PerformanceObserver.supportedEntryTypes?.includes('longtask') ?? false;
      if (window.__ltSupported) {
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) window.__lt.push({ duration: e.duration, startTime: e.startTime });
        }).observe({ type: 'longtask', buffered: true });
      }
    } catch { window.__ltSupported = false; }
    return { supported: window.__ltSupported, prior: window.__lt.length };
  });
}

/** One measured interaction phase: 30×40px scroll, 2 s rAF count, click at (200,300), longtasks via observer. */
async function measurePhase(page, { clickX = 200, clickY = 300, rec }) {
  const m = await page.evaluate(async () => {
    const lt0 = window.__lt?.length ?? 0;
    const legacyLong0 = performance.getEntriesByType('longtask').length;
    const t0 = performance.now();
    for (let i = 0; i < 30; i++) window.scrollBy(0, 40);
    const scrollMs = performance.now() - t0;
    let frames = 0;
    const t1 = performance.now();
    await new Promise((done) => {
      const loop = () => { frames++; if (performance.now() - t1 < 2000) requestAnimationFrame(loop); else done(); };
      requestAnimationFrame(loop);
    });
    return {
      scrollMs: Math.round(scrollMs), framesIn2s: frames,
      longtasksObserved: (window.__lt?.length ?? 0) - lt0,
      legacyGetEntriesByType: performance.getEntriesByType('longtask').length - legacyLong0,
    };
  });
  const before = await clicks(page);
  rec?.('click', `page (${clickX},${clickY})`);
  await page.mouse.click(clickX, clickY);
  await page.waitForTimeout(250);
  const after = await clicks(page);
  return { ...m, pageClickDelivered: after > before, clicksBefore: before, clicksAfter: after };
}

// ─── T08C capture fidelity, ID-baselined downloads ───────────────────────────

export async function T08C(env) {
  const { product, page, sw, base, dir, trace, rec, step, d } = env;
  await page.goto(`${base}/fixture/t08`);
  await d.activate(page, sw, trace, base, product === 'raval' ? 'inspect' : undefined);

  if (product === 'raval') {
    await step('viewport capture (S): NEW completed download, exact 1280×800 PNG', async () => {
      const baseline = new Set((await downloadsSnapshot(sw)).map((i) => i.id));
      trace.t08c = { baselineIds: [...baseline] };
      await key(page, trace, 'KeyS');
      const { item, all } = await waitForNewDownload(sw, baseline);
      trace.t08c.afterViewport = all;
      if (!item) throw new Error(`no NEW completed download after S (baseline ${baseline.size}, saw ${all.length})`);
      const p = join(dir, 'raval-viewport.png');
      copyFileSync(item.filename, p);
      const size = pngSize(p);
      const vp = page.viewportSize();
      await shot(page, dir, 't08c-after-viewport');
      return {
        downloadId: item.id, file: item.filename.split('/').pop(), png: size,
        requested: vp, exactMatch: size.width === vp.width && size.height === vp.height,
      };
    });
    await step('region capture: drag 300×200 → NEW completed download, exact crop dims', async () => {
      await raval.openPanel(page, trace);
      const btn = page.locator('#raval-panel [data-action="region"]');
      if (!(await btn.count())) absent('no region capture control');
      await btn.click();
      await page.locator('#raval-region-shade').waitFor({ timeout: 4000 });
      // Baseline AFTER the viewport download above completed — only a fresh ID counts.
      const baseline = new Set((await downloadsSnapshot(sw)).map((i) => i.id));
      await page.mouse.move(200, 150);
      await page.mouse.down();
      await page.mouse.move(500, 350, { steps: 6 });
      await page.mouse.up();
      const { item, all } = await waitForNewDownload(sw, baseline);
      trace.t08c.regionBaselineIds = [...baseline];
      trace.t08c.afterRegion = all;
      if (!item) {
        await shot(page, dir, 't08c-region-nodownload');
        throw new Error(`no NEW completed download after region drag (baseline ${baseline.size}, saw ${all.length})`);
      }
      const ext = item.mime === 'image/png' ? '.png' : item.mime === 'image/jpeg' ? '.jpg' : '.bin';
      const p = join(dir, `raval-region${ext}`);
      copyFileSync(item.filename, p);
      const size = pngSize(p);
      await shot(page, dir, 't08c-region');
      return {
        downloadId: item.id, file: item.filename.split('/').pop(), mime: item.mime, png: size,
        requested: { w: 300, h: 200 },
        exactMatch: size.width === 300 && size.height === 200,
        delta: { w: size.width - 300, h: size.height - 200 },
      };
    });
  } else {
    const ui = () => redline.ui(page);
    await step('region capture: drag 300×200 → card declaration vs exact PNG dims', async () => {
      await redline.openToolbar(page, trace);
      await ui().locator('[data-rl-markup-toggle]').click();
      await ui().locator('[data-rl-markup-panel]').waitFor({ timeout: 4000 });
      await ui().getByRole('button', { name: 'Region shot — drag a box, download PNG' }).click();
      let downloadEvents = 0;
      page.on('download', () => downloadEvents++);
      await page.mouse.move(200, 150);
      await page.mouse.down();
      await page.mouse.move(500, 350, { steps: 6 });
      const live = await ui().locator('[data-rl-region-drag]').textContent().catch(() => '');
      await page.mouse.up();
      await ui().locator('[data-rl-region]').waitFor({ timeout: 4000 });
      const card = await ui().locator('[data-rl-region-card]').textContent();
      const eventsBefore = downloadEvents;
      const dl = page.waitForEvent('download', { timeout: 15000 });
      await ui().locator('[data-rl-region-download]').click();
      const download = await dl;
      const p = join(dir, download.suggestedFilename());
      await download.saveAs(p);
      const size = pngSize(p);
      if (size.magic !== 'PNG') throw new Error('not a PNG');
      await shot(page, dir, 't08c-region-card');
      const exact = size.width === 300 && size.height === 200;
      return {
        liveDims: live, cardDeclared: card, filename: download.suggestedFilename(),
        pageDownloadEvents: { before: eventsBefore, after: downloadEvents },
        requested: { w: 300, h: 200 }, png: size,
        exactMatch: exact,
        delta: { w: size.width - 300, h: size.height - 200 },
        note: exact ? 'exact' : 'declared geometry over-reports actual PNG — 1px selection border excluded per edge (observed product behavior, recorded without tolerance)',
      };
    });
    await step('comment screenshot: captureVisibleTab crop saved with annotation', async () => {
      await key(page, trace, 'Escape');
      await key(page, trace, 'Escape');
      await ui().getByRole('button', { name: 'Pin' }).click();
      await page.locator('#type-h').hover();
      await page.locator('#type-h').click();
      await ui().getByLabel('Comment text').waitFor({ timeout: 4000 });
      const shotBtn = ui().getByRole('button', { name: /No screenshot|Screenshot will be attached/ });
      let toggleState = 'absent';
      if (await shotBtn.count()) {
        toggleState = await shotBtn.getAttribute('aria-label');
        if (toggleState === 'No screenshot') { await shotBtn.click(); toggleState = 'enabled-by-harness'; }
      }
      await ui().getByLabel('Comment text').fill('capture fidelity check');
      await page.keyboard.press('Meta+Enter');
      await ui().getByRole('button', { name: 'Comment 1' }).waitFor({ timeout: 6000 });
      await redline.openToolbar(page, trace);
      await ui().getByRole('button', { name: /^List/ }).click();
      await ui().locator('button[aria-haspopup="menu"]').first().click();
      await ui().getByRole('menuitem', { name: /JSON/ }).or(ui().getByRole('button', { name: /Copy as JSON/ })).first().click();
      await page.waitForTimeout(400);
      const json = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
      const ann = json.pages?.[0]?.annotations?.[0];
      writeFileSync(join(dir, 't08c-export.json'), JSON.stringify(ann?.screenshot ?? null, null, 2));
      if (!ann?.screenshot) {
        ne(`screenshot toggle state "${toggleState}" but annotation has no screenshot record — capture-with-comment path unverified`);
      }
      const s = ann.screenshot;
      if (s.path && existsSync(s.path)) {
        const size = pngSize(s.path);
        return { toggleState, png: size, declared: { w: s.width, h: s.height } };
      }
      return { toggleState, screenshot: s };
    });
  }
}

// ─── T12C comparable-mode overhead + interference ────────────────────────────

export async function T12C(env) {
  const { product, page, sw, base, dir, trace, rec, step, d, nodes } = env;
  const n = nodes ?? 1000;
  const HOVER_SEL = '#n50'; // exists at every size; lands at the same coordinates

  await page.goto(`${base}/nodes?n=${n}`);
  const ltInstall = await installLongtaskObserver(page);
  trace.longtaskSupport = ltInstall;

  await step(`dormant load on ${n} nodes`, async () => {
    const m = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      return { domComplete: nav?.domComplete, loadEvent: nav?.loadEventEnd, duration: nav?.duration };
    });
    await shot(page, dir, 't12c-dormant');
    return m;
  });

  await step('dormant phase: scroll + rAF + click + longtasks (observer)', async () => {
    return measurePhase(page, { rec });
  });

  await step('passive state: product present, no capture mode', async () => {
    if (product === 'redline') {
      // Activated with toolbar open but no tool mode — nearest analogue to
      // Raval's panel-open/browse state (UI mounted, no page interception).
      await d.activate(page, sw, trace, base);
      await redline.openToolbar(page, trace);
      trace.t12c = { passiveMode: 'toolbar-open-no-mode' };
    } else {
      await d.activate(page, sw, trace, base, 'inspect');
      // Put Raval into browse — panel open, overlay on but non-intercepting.
      const wanted = page.locator('#raval-panel [data-mode="browse"]');
      if ((await wanted.getAttribute('aria-pressed')) !== 'true') {
        rec('click', 'panel [data-mode="browse"]');
        await wanted.click();
        await page.waitForTimeout(400);
      }
      trace.t12c = { passiveMode: 'browse' };
    }
    await page.waitForTimeout(600);
    await shot(page, dir, 't12c-passive');
  });

  await step('passive phase: scroll + rAF + click + longtasks', async () => {
    return measurePhase(page, { rec });
  });

  await step('active state: inspect-hover goal on same node/coords', async () => {
    const box = await page.locator(HOVER_SEL).boundingBox();
    if (product === 'redline') {
      await redline.ui(page).getByRole('button', { name: 'Measure', exact: true }).click();
      await redline.ui(page).getByText(/hover to inspect/).waitFor({ timeout: 4000 });
    } else {
      const wanted = page.locator('#raval-panel [data-mode="inspect"]');
      if ((await wanted.getAttribute('aria-pressed')) !== 'true') {
        rec('click', 'panel [data-mode="inspect"]');
        await wanted.click();
      }
      await raval.overlay(page).waitFor({ timeout: 8000 });
    }
    await page.locator(HOVER_SEL).hover();
    rec('hover', HOVER_SEL);
    await page.waitForTimeout(600);
    trace.t12c.activeMode = product === 'redline' ? 'measure-hover' : 'inspect-hover';
    trace.t12c.hoverTarget = { selector: HOVER_SEL, box };
    await shot(page, dir, 't12c-active-hover');
    return { hoverTarget: HOVER_SEL, box };
  });

  await step('active phase: scroll + rAF + click + longtasks', async () => {
    return measurePhase(page, { rec });
  });
}

// ─── VISC paired pointer-state toolbar captures + font evidence ──────────────

const NEUTRAL = { x: 400, y: 380 }; // fixture dead space at both viewports

async function fontEvidence(page, product) {
  return page.evaluate((prod) => {
    const faces = [];
    document.fonts.forEach((f) => faces.push({ family: f.family, status: f.status, weight: f.weight }));
    const fontResources = performance.getEntriesByType('resource')
      .filter((r) => /\.(ttf|otf|woff2?)/i.test(r.name))
      .map((r) => ({ name: r.name.slice(0, 160), duration: Math.round(r.duration), transferSize: r.transferSize, initiatorType: r.initiatorType }));
    // resolve the product surface element for a computed font stack
    let el = null;
    if (prod === 'raval') el = document.getElementById('raval-panel');
    else {
      const host = document.querySelector('redline-ui');
      el = host?.shadowRoot?.querySelector('[role="toolbar"]') ?? host?.shadowRoot?.firstElementChild ?? null;
    }
    const cs = el ? getComputedStyle(el) : null;
    return {
      fontsReadyStatus: document.fonts.status,
      declaredFaces: faces,
      checks: {
        'Neue Plak Text 13px': document.fonts.check('13px "Neue Plak Text"'),
        'Neue Plak 13px': document.fonts.check('13px "Neue Plak"'),
        'JetBrains Mono 12px': document.fonts.check('12px "JetBrains Mono"'),
        'system-ui 13px': document.fonts.check('13px system-ui'),
      },
      surfaceSelector: prod === 'raval' ? '#raval-panel' : 'redline-ui [role=toolbar]',
      surfaceFontFamily: cs?.fontFamily ?? null,
      surfaceFontSize: cs?.fontSize ?? null,
      fontResources,
      runningAnimations: document.getAnimations().length,
    };
  }, product);
}

export async function VISC(env) {
  const { product, page, sw, base, dir, trace, rec, step, d, theme = 'light' } = env;
  await page.goto(`${base}/fixture/vis?theme=${theme}`);

  await step('dormant (fonts.ready + settled)', async () => {
    await page.evaluate(() => document.fonts.ready.then(() => {}));
    await page.waitForTimeout(700);
    await shot(page, dir, 'dormant');
  });

  await d.activate(page, sw, trace, base, product === 'raval' ? 'inspect' : undefined);

  await step('toolbar/panel — REST state (pointer parked at neutral, settled)', async () => {
    if (product === 'redline') await redline.openToolbar(page, trace);
    else await raval.openPanel(page, trace);
    await page.evaluate(() => document.fonts.ready.then(() => {}));
    // let entry animations finish; park pointer on fixture dead space
    await page.mouse.move(NEUTRAL.x, NEUTRAL.y);
    rec('pointer', `neutral (${NEUTRAL.x},${NEUTRAL.y})`);
    await page.waitForTimeout(1200); // > panel-in 250ms + any dim timeout
    const state = await page.evaluate((prod) => {
      const el = prod === 'raval' ? document.getElementById('raval-panel')
        : document.querySelector('redline-ui')?.shadowRoot?.querySelector('[role="toolbar"]');
      if (!el) return null;
      return {
        opacity: getComputedStyle(el).opacity,
        filter: getComputedStyle(el).filter,
        animations: el.getAnimations({ subtree: true }).map((a) => a.playState),
      };
    }, product);
    trace.visc = { ...(trace.visc ?? {}), restState: state };
    await shot(page, dir, 'toolbar-rest');
    return state;
  });

  await step('toolbar/panel — HOVER state (pointer over surface)', async () => {
    const sel = product === 'raval' ? '#raval-panel' : 'redline-ui';
    await page.locator(sel).first().hover({ position: { x: 20, y: 15 } }).catch(async () => {
      // shadow-DOM host fallback: move to its box directly
      const b = await page.locator(sel).first().boundingBox();
      if (b) await page.mouse.move(b.x + Math.min(20, b.width / 2), b.y + Math.min(15, b.height / 2));
    });
    rec('pointer', 'over product surface');
    await page.waitForTimeout(600);
    const state = await page.evaluate((prod) => {
      const el = prod === 'raval' ? document.getElementById('raval-panel')
        : document.querySelector('redline-ui')?.shadowRoot?.querySelector('[role="toolbar"]');
      if (!el) return null;
      return {
        opacity: getComputedStyle(el).opacity,
        filter: getComputedStyle(el).filter,
        animations: el.getAnimations({ subtree: true }).map((a) => a.playState),
      };
    }, product);
    trace.visc.hoverState = state;
    await shot(page, dir, 'toolbar-hover');
    return state;
  });

  await step('runtime font evidence', async () => {
    const info = await fontEvidence(page, product);
    // Force-load every declared-but-unloaded face to distinguish lazy loading
    // from an unresolvable URL, then re-measure.
    const afterLoad = await page.evaluate(async () => {
      const tried = [];
      const pending = [];
      document.fonts.forEach((f) => {
        if (f.status === 'unloaded') { tried.push(`${f.family}/${f.weight}`); pending.push(f.load().then(() => `${f.family}/${f.weight}:ok`).catch((e) => `${f.family}/${f.weight}:fail:${e}`)); }
      });
      const settled = await Promise.all(pending);
      const after = [];
      document.fonts.forEach((f) => after.push({ family: f.family, weight: f.weight, status: f.status }));
      return { tried, settled, after };
    });
    info.forcedLoad = afterLoad;
    // actual rendered font: width probe distinctness + a recapture if faces loaded
    const rendered = await page.evaluate(() => {
      const ctx = document.createElement('canvas').getContext('2d');
      const s = 'Raval inspect measure guides';
      ctx.font = '13px "Neue Plak Text"'; const a = ctx.measureText(s).width;
      ctx.font = '13px -apple-system'; const b = ctx.measureText(s).width;
      return { neuePlakTextWidth: a, appleSystemWidth: b, distinctFace: a !== b, checkNow: document.fonts.check('13px "Neue Plak Text"') };
    });
    info.renderedProbe = rendered;
    writeFileSync(join(dir, 'font-evidence.json'), JSON.stringify(info, null, 2));
    const anyLoaded = afterLoad.after.some((f) => f.status === 'loaded');
    if (anyLoaded && info.declaredFaces.some((f) => f.status === 'unloaded')) {
      await page.waitForTimeout(300);
      await shot(page, dir, 'toolbar-loaded-fonts'); // intended rendering, fonts forced
    }
    return {
      facesDeclared: info.declaredFaces,
      facesLoadedAtCapture: info.declaredFaces.filter((f) => f.status === 'loaded').map((f) => f.family),
      forcedLoad: afterLoad,
      renderedProbe: rendered,
      surfaceFont: info.surfaceFontFamily,
      fontResourcesSeen: info.fontResources.length,
    };
  });

  await step('hover inspect (unchanged VIS surface, for pairing)', async () => {
    if (product === 'redline') {
      await redline.ui(page).getByRole('button', { name: 'Measure', exact: true }).click();
    }
    await page.locator('#type-h').hover();
    rec('hover', '#type-h');
    await page.waitForTimeout(600);
    await shot(page, dir, 'hover-inspect');
  });
}

export const CORRECTION_TASKS = { T08C, T12C, VISC };
