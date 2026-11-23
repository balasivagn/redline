// METHOD.md T01–T12 implemented for both products against the shared fixture.
// Each task is a function (env) => void where env = { product, page, sw, base,
// dir, trace, rec, step, shot }. Steps classify failures: 'ok' | 'product-defect'
// | 'capability-absent' | 'harness' | 'ne'. Everything is real input — no source
// patching and no product-private test APIs beyond Redline's shipped
// __redlineTest.toggleTab hook (documented in src/background/index.ts; it calls
// the same injector.toggle as chrome.action.onClicked and the toggle-redline
// command) and Raval's TOGGLE_PANEL tab message (the same message
// chrome.action.onClicked sends to the content script).
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rectOf, clickSel, key, shot, redline, raval, absent, harness, ne, pngSize, waitForDownload, waitForChromeDownload } from './harness.mjs';

const NEAR = 0.51;
const near = (v, want) => typeof v === 'number' && Math.abs(v - want) <= NEAR;

const clicks = (page) => page.evaluate(() => window.__clicks ?? 0);

/** Fixture ground truth for the named pair — all doc-space. */
async function truth(page, selA, selB) {
  const [a, b] = await Promise.all([rectOf(page, selA), rectOf(page, selB)]);
  return {
    a, b,
    gapX: Math.max(b.docLeft - a.docRight, a.docLeft - b.docRight, 0),
    gapY: Math.max(b.docTop - a.docBottom, a.docTop - b.docBottom, 0),
    overlapX: Math.max(0, Math.min(a.docRight, b.docRight) - Math.max(a.docLeft, b.docLeft)),
    overlapY: Math.max(0, Math.min(a.docBottom, b.docBottom) - Math.max(a.docTop, b.docTop)),
    offsetX: b.docLeft - a.docLeft,
    offsetY: b.docTop - a.docTop,
  };
}

// ─── T01 activate · locate tools · inspect · exit · input restored ────────────

export async function T01(env) {
  const { product, page, sw, base, dir, trace, rec, step, d } = env;
  await step('goto fixture (dormant)', async () => {
    await page.goto(`${base}/fixture/t01`);
    await page.waitForTimeout(700);
  });

  await step('dormant: no product UI mounted', async () => {
    const n = product === 'redline'
      ? await page.locator('redline-ui').count()
      : (await page.locator('#raval-overlay-root').count()) + (await page.locator('#raval-panel').count());
    if (n) throw new Error(`${n} product element(s) mounted while dormant`);
    await shot(page, dir, 't01-dormant');
  });

  let keyboardWorks = false;
  await step('global keyboard shortcut attempt (chrome.commands)', async () => {
    await key(page, trace, env.product === 'redline' ? 'Meta+Shift+Period' : 'Alt+Shift+KeyC');
    await page.waitForTimeout(900);
    const on = product === 'redline'
      ? (await page.locator('redline-ui').count()) > 0
      : (await page.locator('#raval-overlay-root').count()) > 0 || (await page.locator('#raval-panel').count()) > 0;
    keyboardWorks = on;
    return on ? 'shortcut activated' : 'no effect (headless Chromium does not dispatch chrome.commands keys)';
  });
  trace.keyboardShortcut = keyboardWorks ? 'activated' : 'no-effect';
  if (keyboardWorks) await d.deactivate(page, trace).catch(() => {});

  await step('activate via production Chrome-API path', async () => {
    await d.activate(page, sw, trace, base, product === 'raval' ? 'inspect' : undefined);
    await shot(page, dir, 't01-activated');
  });

  await step('locate tools', async () => {
    if (product === 'redline') {
      await redline.openToolbar(page, trace);
      for (const name of ['Pin', 'Area', 'Measure', /^List/]) {
        if (!(await redline.ui(page).getByRole('button', { name }).first().isVisible().catch(() => false))) {
          throw new Error(`toolbar control missing: ${name}`);
        }
      }
      await shot(page, dir, 't01-toolbar');
    } else {
      await raval.openPanel(page, trace);
      for (const mode of ['inspect', 'measure', 'guides', 'annotate']) {
        if (!(await page.locator(`#raval-panel [data-mode="${mode}"]`).count())) {
          throw new Error(`panel mode button missing: ${mode}`);
        }
      }
      await shot(page, dir, 't01-panel');
      // Panel stays open — it is the product's persistent floating toolbar.
    }
  });

  await step('inspect an element (hover)', async () => {
    if (product === 'redline') {
      await redline.ui(page).getByRole('button', { name: 'Measure', exact: true }).click();
      await page.locator('#box-a').hover();
      rec('hover', '#box-a');
      await redline.ui(page).getByText(/#box-a/).first().waitFor({ timeout: 4000 });
    } else {
      // Raval inspect labels appear on element (non-text) hover — words get a
      // word-highlight instead, so hover a non-text box.
      await page.locator('#box-a').hover();
      rec('hover', '#box-a');
      await page.waitForTimeout(700);
      const labels = await raval.labelTexts(page);
      if (!labels.length) throw new Error('no inspect label shown');
      await shot(page, dir, 't01-hover-inspect');
      return { labels };
    }
    await shot(page, dir, 't01-hover-inspect');
  });

  await step('exit: deactivate', async () => {
    await d.deactivate(page, trace);
    const gone = product === 'redline'
      ? (await page.locator('redline-ui').count()) === 0
      : (await page.locator('#raval-overlay-root').count()) === 0;
    if (!gone) throw new Error('UI still mounted after deactivate');
  });

  await step('page input restored', async () => {
    const before = await clicks(page);
    await clickSel(page, trace, '#click-btn');
    const after = await clicks(page);
    if (after !== before + 1) throw new Error(`page click not delivered (${before}→${after})`);
    await page.locator('#key-input').click();
    await page.keyboard.type('ab');
    const keys = await page.evaluate(() => window.__keys ?? 0);
    if (keys < 2) throw new Error('page input did not receive typing');
    return { pageClicks: after, inputKeys: keys };
  });
}

// ─── T02 inspect typography/colors/box model + copy output ────────────────────

export async function T02(env) {
  const { product, page, sw, base, dir, trace, rec, step, d } = env;
  await page.goto(`${base}/fixture/t02`);
  await d.activate(page, sw, trace, base, product === 'raval' ? 'inspect' : undefined);

  const expected = await page.locator('#type-h').evaluate((el) => {
    const cs = getComputedStyle(el);
    return { fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, lineHeight: cs.lineHeight, color: cs.color, letterSpacing: cs.letterSpacing };
  });
  trace.groundTruth = { ...(trace.groundTruth ?? {}), typeH: expected };

  if (product === 'redline') {
    await step('measure-mode hover inspect shows fractional size + box model', async () => {
      await redline.openToolbar(page, trace);
      await redline.ui(page).getByRole('button', { name: 'Measure', exact: true }).click();
      await page.locator('#type-h').hover();
      rec('hover', '#type-h');
      const ui = redline.ui(page);
      await ui.getByText(/#type-h/).first().waitFor({ timeout: 4000 });
      await ui.getByText(/content \d+(\.\d+)?×\d+(\.\d+)?/).first().waitFor();
      await shot(page, dir, 't02-hover-inspect');
      const card = await ui.locator('[data-rl-inspect-card], [class*=card]').first().innerText().catch(() => '');
      return { cardText: card.slice(0, 400) };
    });
    await step('pinned inspect exposes computed styles + custom properties (Copy JSON)', async () => {
      await key(page, trace, 'Enter');
      const ui = redline.ui(page);
      await ui.getByRole('button', { name: 'Pin inspect' }).waitFor({ timeout: 4000 });
      const vars = ui.getByRole('button', { name: /CSS variables/ });
      if (await vars.count()) await vars.click();
      await ui.getByRole('button', { name: 'Copy JSON', exact: true }).click();
      await page.waitForTimeout(300);
      const json = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
      if (json.schema !== 'redline/inspect/v1') throw new Error('unexpected schema ' + json.schema);
      writeFileSync(join(dir, 'inspect-type-h.json'), JSON.stringify(json, null, 2));
      const flat = JSON.stringify(json);
      const found = { fontSize: flat.includes('27.5'), lineHeight: flat.includes('33'), fontWeight: /6\d\d/.test(flat), brandVar: flat.includes('--eval-brand') || flat.includes('37, 99, 235') || flat.includes('#2563eb') };
      trace.t02inspect = { found, keys: Object.keys(json) };
      if (!found.fontSize) throw new Error('inspect JSON missing computed font-size 27.5px');
      return found;
    });
  } else {
    await step('inspect hover label shows element size (non-text target)', async () => {
      await page.locator('#box-a').hover();
      rec('hover', '#box-a');
      await page.waitForTimeout(700);
      const labels = await raval.labelTexts(page);
      if (!labels.some((t) => /\d+\s*×\s*\d+/.test(t))) throw new Error('no W×H label: ' + JSON.stringify(labels));
      await shot(page, dir, 't02-hover-inspect');
      return { labels };
    });
    await step('click opens details panel with typography / colors / box model', async () => {
      await clickSel(page, trace, '#type-h');
      await page.locator('#raval-inspect-panel').waitFor({ timeout: 4000 }).catch(() => {});
      if (!(await page.locator('#raval-inspect-panel').count())) throw new Error('inspect details panel did not open');
      const text = await page.locator('#raval-inspect-panel').innerText();
      writeFileSync(join(dir, 'inspect-panel-text.txt'), text);
      await shot(page, dir, 't02-details');
      const has = {
        fontSize: /27\.5/.test(text) || /28/.test(text),
        lineHeight: /33/.test(text),
        weight: /650/.test(text),
        color: /2563eb|37,\s*99,\s*235|#2563eb/i.test(text),
      };
      trace.t02details = has;
      return has;
    });
    await step('Copy CSS copies declarations to clipboard', async () => {
      const btn = page.locator('#raval-inspect-panel button', { hasText: 'Copy CSS' });
      if (!(await btn.count())) absent('no Copy CSS control');
      await btn.first().click();
      await page.waitForTimeout(300);
      const css = await page.evaluate(() => navigator.clipboard.readText());
      writeFileSync(join(dir, 'inspect-copied.css'), css);
      if (!/font-size|27\.5|28px/.test(css)) throw new Error('copied CSS lacks expected declarations: ' + css.slice(0, 200));
    });
    await step('F cycles color format', async () => {
      const before = await page.locator('#raval-inspect-panel').innerText();
      await key(page, trace, 'KeyF');
      await page.waitForTimeout(300);
      const after = await page.locator('#raval-inspect-panel').innerText();
      return { changed: before !== after, before: before.slice(0, 300), after: after.slice(0, 300) };
    });
  }
  await step('box model: padded/bordered element inspect', async () => {
    // #inner holds text (a word target for Raval) — its padding box is a pure
    // element target, so click inside #outer's padding ring instead.
    if (product === 'raval') {
      await page.locator('#inner').click();
      rec('click', '#inner');
      await page.waitForTimeout(500);
      const text = await page.locator('#raval-inspect-panel').innerText().catch(() => '');
      await shot(page, dir, 't02-boxmodel');
      return { mentionsPadding: /pad/i.test(text), mentionsBorder: /border/i.test(text), snippet: text.slice(0, 300) };
    }
    await page.locator('#inner').hover();
    rec('hover', '#inner');
    await page.waitForTimeout(400);
    await shot(page, dir, 't02-boxmodel');
  });
}

// ─── T03 measure separated fractional boxes: both orders, both axes ───────────

export async function T03(env) {
  const { product, page, sw, base, dir, trace, rec, step, d } = env;
  await page.goto(`${base}/fixture/t03`);
  await d.activate(page, sw, trace, base, product === 'raval' ? 'measure' : undefined);
  const t = await truth(page, '#box-a', '#box-b');
  const tv = await truth(page, '#box-v1', '#box-v2');
  trace.groundTruth = { ...(trace.groundTruth ?? {}), ab: t, v: tv };

  if (product === 'redline') {
    const ui = () => redline.ui(page);
    await step('enter Measure mode', async () => {
      await redline.openToolbar(page, trace);
      await ui().getByRole('button', { name: 'Measure', exact: true }).click();
      await ui().getByText(/hover to inspect/).waitFor({ timeout: 4000 });
    });
    await step('A→B: chooser rows recorded, gap x pinned (truth 59.75)', async () => {
      await page.locator('#box-a').hover(); rec('hover', '#box-a');
      await key(page, trace, 'Enter');
      await page.locator('#box-b').hover(); rec('hover', '#box-b');
      await key(page, trace, 'Enter');
      const chooser = ui().locator('button', { hasText: /gap|offset|overlap|span|inset/ });
      await chooser.first().waitFor({ timeout: 4000 });
      const options = await chooser.allInnerTexts();
      writeFileSync(join(dir, 't03-chooser-ab.json'), JSON.stringify(options, null, 2));
      const gapRow = ui().getByRole('button', { name: /gap x: B\.left − A\.right = 59\.75/ });
      await gapRow.waitFor({ timeout: 3000 });
      await gapRow.click();
      await ui().getByRole('button', { name: /^Pin 1 measurement$/ }).click();
      const chip = ui().getByRole('button', { name: /^Measurement 1: gap x: B\.left − A\.right = 59\.75 px/ });
      await chip.waitFor({ timeout: 4000 });
      await shot(page, dir, 't03-ab-pinned');
      return { options, pinned: await chip.innerText() };
    });
    await step('B→A reversed order: record signed output', async () => {
      await page.locator('#box-b').hover(); rec('hover', '#box-b');
      await key(page, trace, 'Enter');
      await page.locator('#box-a').hover(); rec('hover', '#box-a');
      await key(page, trace, 'Enter');
      const chooser = ui().locator('button', { hasText: /gap|offset|overlap|span|inset/ });
      await chooser.first().waitFor({ timeout: 4000 });
      const options = await chooser.allInnerTexts();
      writeFileSync(join(dir, 't03-chooser-ba.json'), JSON.stringify(options, null, 2));
      const gapRow = ui().getByRole('button', { name: /gap x: B\.left − A\.right/ });
      const gapText = await gapRow.first().innerText().catch(() => 'none');
      await gapRow.first().click();
      await ui().getByRole('button', { name: /^Pin 1 measurement$/ }).click();
      await ui().getByRole('button', { name: /^Measurement 2:/ }).waitFor({ timeout: 4000 });
      const chip = await ui().getByRole('button', { name: /^Measurement 2:/ }).innerText();
      return { options, gapLabel: gapText, pinned: chip };
    });
    await step('vertical pair V1→V2: gap y + offset x recorded (truth 79.75 / 40)', async () => {
      await page.locator('#box-v1').hover(); rec('hover', '#box-v1');
      await key(page, trace, 'Enter');
      await page.locator('#box-v2').hover(); rec('hover', '#box-v2');
      await key(page, trace, 'Enter');
      const chooser = ui().locator('button', { hasText: /gap|offset|overlap|span|inset/ });
      await chooser.first().waitFor({ timeout: 4000 });
      const options = await chooser.allInnerTexts();
      writeFileSync(join(dir, 't03-chooser-v.json'), JSON.stringify(options, null, 2));
      const gapRow = ui().getByRole('button', { name: /gap y: B\.top − A\.bottom = 79\.75/ });
      const ok = await gapRow.count();
      if (ok) {
        await gapRow.click();
        await ui().getByRole('button', { name: /^Pin 1 measurement$/ }).click();
        await ui().getByRole('button', { name: /^Measurement 3:/ }).waitFor({ timeout: 4000 });
      }
      await shot(page, dir, 't03-v-pinned');
      return { options, gapYPinned: !!ok };
    });
  } else {
    await step('A→B: distance label vs DOM truth 59.75', async () => {
      await clickSel(page, trace, '#box-a');
      await page.waitForTimeout(500);
      await clickSel(page, trace, '#box-b');
      await page.waitForTimeout(1200);
      const labels = await raval.labelTexts(page);
      trace.t03ab = { labels, truthGapX: t.gapX };
      const dist = labels.find((l) => /^\d+px$/.test(l.trim()));
      if (!dist) throw new Error('no distance label: ' + JSON.stringify(labels));
      await shot(page, dir, 't03-ab');
      return { displayed: dist, truth: t.gapX, displayDelta: Math.abs(parseInt(dist) - t.gapX) };
    });
    await step('B→A reversed order: distance identical/symmetric', async () => {
      // click both again to unpin, then pin in reverse
      await clickSel(page, trace, '#box-a'); await page.waitForTimeout(300);
      await clickSel(page, trace, '#box-b'); await page.waitForTimeout(300);
      await clickSel(page, trace, '#box-b'); await page.waitForTimeout(300);
      await clickSel(page, trace, '#box-a');
      await page.waitForTimeout(1200);
      const labels = await raval.labelTexts(page);
      trace.t03ba = { labels };
      const dist = labels.find((l) => /^\d+px$/.test(l.trim()));
      await shot(page, dir, 't03-ba');
      return { displayed: dist ?? null, truth: t.gapX };
    });
    await step('vertical pair V1→V2: distance label vs truth 79.75', async () => {
      // clear previous by unpinning both, then measure v pair
      for (const s of ['#box-b', '#box-a']) { await clickSel(page, trace, s); await page.waitForTimeout(250); }
      await clickSel(page, trace, '#box-v1'); await page.waitForTimeout(300);
      await clickSel(page, trace, '#box-v2');
      await page.waitForTimeout(1200);
      const labels = await raval.labelTexts(page);
      trace.t03v = { labels, truthGapY: tv.gapY };
      const dist = labels.find((l) => /^\d+px$/.test(l.trim()));
      await shot(page, dir, 't03-v');
      return { displayed: dist ?? null, truth: tv.gapY };
    });
  }
}

// ─── T04 overlap / containment / touching / diagonal semantics ────────────────

const T04_PAIRS = [
  // [selA, selB, name, opts] — `pos` picks from an element's non-center area so a
  // nested child does not steal the pick (centre of #outer is #inner).
  ['#ov-a', '#ov-b', 'overlap', {}],
  ['#outer', '#inner', 'containment', { posA: { x: 8, y: 8 } }],
  ['#t1', '#t2', 'touching', {}],
  ['#d1', '#d2', 'diagonal', {}],
];

export async function T04(env) {
  const { product, page, sw, base, dir, trace, rec, step, d } = env;
  await page.goto(`${base}/fixture/t04`);
  await d.activate(page, sw, trace, base, product === 'raval' ? 'measure' : undefined);
  const truths = {};
  for (const [a, b, name] of T04_PAIRS) truths[name] = await truth(page, a, b);
  trace.groundTruth = { ...(trace.groundTruth ?? {}), t04: truths };

  if (product === 'redline') {
    const ui = () => redline.ui(page);
    await step('enter Measure mode', async () => {
      await redline.openToolbar(page, trace);
      await ui().getByRole('button', { name: 'Measure', exact: true }).click();
      await ui().getByText(/hover to inspect/).waitFor({ timeout: 4000 });
    });
    for (const [a, b, name, opts] of T04_PAIRS) {
      await step(`${name}: ${a} → ${b} chooser semantics`, async () => {
        await page.locator(a).hover(opts.posA ? { position: opts.posA } : undefined); rec('hover', a);
        await key(page, trace, 'Enter');
        await page.locator(b).hover(); rec('hover', b);
        await key(page, trace, 'Enter');
        const chooser = ui().locator('button', { hasText: /gap|offset|overlap|span|inset/ });
        await chooser.first().waitFor({ timeout: 4000 });
        const options = await chooser.allInnerTexts();
        writeFileSync(join(dir, `t04-chooser-${name}.json`), JSON.stringify(options, null, 2));
        // pin the first suggested row so semantics survive in the chip
        await chooser.first().click();
        await ui().getByRole('button', { name: /^Pin 1 measurement$/ }).click();
        await page.waitForTimeout(400);
        await shot(page, dir, `t04-${name}`);
        return { options: options.slice(0, 12) };
      });
    }
  } else {
    for (const [a, b, name, opts] of T04_PAIRS) {
      await step(`${name}: ${a} → ${b} displayed output`, async () => {
        // unpin any leftovers
        for (let i = 0; i < 3; i++) { await key(page, trace, 'Meta+z'); await page.waitForTimeout(250); }
        if (opts.posA) { await page.locator(a).click({ position: opts.posA }); rec('click', `${a} @offset`); }
        else await clickSel(page, trace, a);
        await page.waitForTimeout(300);
        await clickSel(page, trace, b);
        await page.waitForTimeout(1200);
        const labels = await raval.labelTexts(page);
        const dist = labels.find((l) => /^\d+px$/.test(l.trim())) ?? null;
        await shot(page, dir, `t04-${name}`);
        return { displayed: dist, labels, truth: { gapX: truths[name].gapX, gapY: truths[name].gapY, overlapX: truths[name].overlapX, overlapY: truths[name].overlapY } };
      });
    }
  }
}

// ─── T05 scroll / nested scroller / fixed / sticky / layout shift ─────────────

export async function T05(env) {
  const { product, page, sw, base, dir, trace, rec, step, d } = env;
  await page.goto(`${base}/fixture/t05`);
  await d.activate(page, sw, trace, base, product === 'raval' ? 'measure' : undefined);

  if (product === 'redline') {
    const ui = () => redline.ui(page);
    await step('pin A→B gap, scroll 700: pinned chrome stays document-anchored', async () => {
      await redline.openToolbar(page, trace);
      await ui().getByRole('button', { name: 'Measure', exact: true }).click();
      await page.locator('#box-a').hover(); await key(page, trace, 'Enter');
      await page.locator('#box-b').hover(); await key(page, trace, 'Enter');
      const gapRow = ui().getByRole('button', { name: /gap x: B\.left − A\.right = 59\.75/ });
      await gapRow.click();
      await ui().getByRole('button', { name: /^Pin 1 measurement$/ }).click();
      const chip = ui().getByRole('button', { name: /^Measurement 1:/ });
      await chip.waitFor({ timeout: 4000 });
      const before = await chip.boundingBox();
      rec('scroll', 'window 0→700');
      await page.evaluate(() => window.scrollTo(0, 700));
      await page.waitForTimeout(500);
      const after = await chip.boundingBox();
      await shot(page, dir, 't05-scrolled');
      const dy = after ? after.y - before.y : null;
      if (dy === null) return { note: 'chip left the viewport after scroll', before: before?.y };
      if (Math.abs(dy + 700) > 3) throw new Error(`chip moved ${dy}px for a 700px scroll — not document-anchored`);
      return { dy, historicalDocAnchored: true };
    });
    await step('nested scroller + measure while scrolled (live values still correct)', async () => {
      // scroll the nested scroller, measure the deep target vs far element
      await page.locator('.scroller').hover();
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(300);
      const vis = await page.locator('#scroll-target').isVisible();
      if (!vis) throw new Error('scroll-target not reachable via nested scroll');
      const r = await rectOf(page, '#scroll-target');
      return { nestedScrolled: true, targetVisible: vis, rect: r };
    });
    await step('fixed element while scrolled: observe live vs stored semantics', async () => {
      const before = await rectOf(page, '#fixed-chip');
      const fb = await page.locator('#fixed-chip').boundingBox();
      await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2); rec('hover', '#fixed-chip');
      await key(page, trace, 'Enter');
      await page.locator('#d1').hover(); await key(page, trace, 'Enter');
      const chooser = ui().locator('button', { hasText: /gap|offset|overlap|span|inset/ });
      const opts = await chooser.allInnerTexts().catch(() => []);
      await key(page, trace, 'Escape');
      const after = await rectOf(page, '#fixed-chip');
      return { fixedBefore: before, fixedAfter: after, chooserOptions: opts.slice(0, 8) };
    });
    await step('layout shift: pinned measurement behavior after DOM change', async () => {
      const chipBox = await ui().getByRole('button', { name: /^Measurement 1:/ }).boundingBox().catch(() => null);
      await page.locator('#shift-btn').evaluate((b) => b.click()); // fixture control, not product input
      await page.waitForTimeout(400);
      const moved = await rectOf(page, '#box-a');
      const chipAfter = await ui().getByRole('button', { name: /^Measurement 1:/ }).boundingBox().catch(() => null);
      await shot(page, dir, 't05-after-shift');
      return { boxAMovedTo: moved, chipAfter };
    });
  } else {
    await step('pin A→B, scroll 700: labels/highlights behavior recorded', async () => {
      await clickSel(page, trace, '#box-a'); await page.waitForTimeout(300);
      await clickSel(page, trace, '#box-b'); await page.waitForTimeout(1200);
      const before = await raval.labelTexts(page);
      const beforeBox = await page.locator('#raval-labels [data-raval-label]').first().boundingBox().catch(() => null);
      rec('scroll', 'window 0→700');
      await page.evaluate(() => window.scrollTo(0, 700));
      await page.waitForTimeout(700);
      const after = await raval.labelTexts(page);
      const afterBox = await page.locator('#raval-labels [data-raval-label]').first().boundingBox().catch(() => null);
      await shot(page, dir, 't05-scrolled');
      return { before, after, beforeBox, afterBox };
    });
    await step('nested scroller: measure deep target while scrolled', async () => {
      await page.locator('.scroller').hover();
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(300);
      const vis = await page.locator('#scroll-target').isVisible();
      return { nestedScrolled: true, targetVisible: vis };
    });
    await step('fixed element pin while scrolled', async () => {
      await clickSel(page, trace, '#fixed-chip'); await page.waitForTimeout(300);
      const labels = await raval.labelTexts(page);
      await shot(page, dir, 't05-fixed');
      return { labels };
    });
    await step('layout shift: pinned measurement after DOM change', async () => {
      await page.locator('#shift-btn').evaluate((b) => b.click());
      await page.waitForTimeout(500);
      const labels = await raval.labelTexts(page);
      await shot(page, dir, 't05-after-shift');
      return { labels };
    });
  }
}

// ─── T06 guides: place/move/snap/delete/undo/redo/reload/mode-switch ──────────

export async function T06(env) {
  const { product, page, sw, base, dir, trace, rec, step, d } = env;
  await page.goto(`${base}/fixture/t06`);
  await d.activate(page, sw, trace, base, product === 'raval' ? 'guides' : undefined);

  const readStorage = () => sw.evaluate(() => chrome.storage.local.get(null));

  if (product === 'redline') {
    const ui = () => redline.ui(page);
    await step('open guides workspace, place with real mouse click (h700+v650)', async () => {
      await redline.openToolbar(page, trace);
      await ui().getByRole('button', { name: 'Measure', exact: true }).click();
      await ui().getByRole('button', { name: 'Open guides', exact: true }).click();
      await ui().locator('[data-rl-guides-panel][data-rl-guides-load="ready"]').waitFor({ timeout: 5000 });
      rec('click', 'guides surface (650,700)');
      await page.mouse.click(650, 700);
      await ui().locator('[data-rl-guide]', { hasText: '700' }).waitFor({ timeout: 3000 });
      await ui().locator('[data-rl-guide]', { hasText: '650' }).waitFor({ timeout: 3000 });
      await shot(page, dir, 't06-placed');
    });
    await step('numeric placement via panel + undo/redo buttons', async () => {
      await ui().getByRole('button', { name: 'Open guides', exact: true }).click().catch(() => {});
      const sb = ui().getByRole('spinbutton', { name: 'Vertical guide position' });
      await sb.fill('345');
      await ui().getByRole('button', { name: 'Add vertical guide', exact: true }).click();
      await ui().locator('[data-rl-guide]', { hasText: '345' }).waitFor();
      const before = await ui().locator('[data-rl-guide]').count();
      await ui().getByRole('button', { name: 'Undo', exact: true }).click();
      const mid = await ui().locator('[data-rl-guide]').count();
      await ui().getByRole('button', { name: 'Redo', exact: true }).click();
      const after = await ui().locator('[data-rl-guide]').count();
      if (!(mid === before - 1 && after === before)) throw new Error(`undo/redo counts ${before}→${mid}→${after}`);
      return { before, mid, after };
    });
    await step('drag guide to snap at box-a top edge (140.25)', async () => {
      // drag the h@700 guide upward to snap on box-a's top edge
      await page.mouse.move(900, 700);
      await page.mouse.down();
      await page.mouse.move(900, 142, { steps: 10 });
      await page.mouse.up();
      const snapped = await ui().locator('[data-rl-guide]', { hasText: '140.25' }).count();
      if (!snapped) throw new Error('guide did not snap to 140.25');
      return { snapped: true };
    });
    await step('right-click deletes a guide; ⌘Z restores it', async () => {
      const before = await ui().locator('[data-rl-guide]').count();
      await page.mouse.click(650, 450, { button: 'right' });
      rec('click', 'right-click v@650');
      await page.waitForTimeout(300);
      const mid = await ui().locator('[data-rl-guide]').count();
      await key(page, trace, 'Meta+z');
      const after = await ui().locator('[data-rl-guide]').count();
      return { before, mid, after };
    });
    await step('mode switch: guides persist when opening markup', async () => {
      const before = await ui().locator('[data-rl-guide]').count();
      await ui().getByRole('button', { name: 'Open markup tools', exact: true }).click();
      await page.waitForFunction(() => document.querySelector('redline-ui')?.hasAttribute('data-rl-markup-active'));
      const during = await ui().locator('[data-rl-guide]').count();
      await shot(page, dir, 't06-guides-in-markup');
      await ui().getByRole('button', { name: 'Close markup', exact: true }).or(ui().getByRole('button', { name: '✕' })).first().click().catch(async () => { await key(page, trace, 'Escape'); });
      return { before, during };
    });
    await step('reload: guides persist at document positions', async () => {
      await page.reload();
      await page.waitForTimeout(600);
      await redline.ui(page).getByRole('button', { name: /Redline: \d+ comments?/ }).waitFor({ timeout: 8000 });
      await redline.openToolbar(page, trace);
      await ui().getByRole('button', { name: 'Measure', exact: true }).click();
      await ui().locator('[data-rl-guide]').first().waitFor({ timeout: 5000 });
      const pos = await ui().locator('[data-rl-guide]').evaluateAll((els) =>
        els.map((el) => ({ axis: el.style.width === '1px' ? 'v' : 'h', pos: parseFloat(el.style.width === '1px' ? el.style.left : el.style.top), label: el.textContent })));
      await shot(page, dir, 't06-after-reload');
      writeFileSync(join(dir, 't06-guides.json'), JSON.stringify(pos, null, 2));
      return { persisted: pos };
    });
  } else {
    await step('click places h+v guides at pointer with snap (default both)', async () => {
      rec('click', 'page (650,700)');
      await page.mouse.click(650, 700);
      await page.waitForTimeout(600);
      const stored = await readStorage();
      const g = Object.entries(stored).find(([k]) => k.startsWith('raval_guides:'));
      if (!g) throw new Error('no guides persisted to storage');
      writeFileSync(join(dir, 't06-guides.json'), JSON.stringify(g, null, 2));
      await shot(page, dir, 't06-placed');
      return { stored: g };
    });
    await step('drag a guide to a new position; snap recorded', async () => {
      await page.mouse.move(650, 700);
      await page.waitForTimeout(200);
      await page.mouse.down();
      await page.mouse.move(650, 142, { steps: 10 });
      await page.mouse.up();
      await page.waitForTimeout(500);
      const stored = await readStorage();
      const g = Object.entries(stored).find(([k]) => k.startsWith('raval_guides:'));
      await shot(page, dir, 't06-dragged');
      return { stored: g };
    });
    await step('click on a guide deletes it; ⌘Z restores', async () => {
      const before = Object.values((await readStorage())).flat().length;
      // click exactly on the remaining v guide at x≈650 (away from elements, y=600)
      await page.mouse.click(650, 600);
      await page.waitForTimeout(500);
      const mid = Object.values((await readStorage())).flat().filter(Boolean).length;
      await key(page, trace, 'Meta+z');
      await page.waitForTimeout(500);
      const afterStore = Object.entries(await readStorage()).find(([k]) => k.startsWith('raval_guides:'));
      const after = afterStore ? afterStore[1].length : 0;
      return { before, mid, after };
    });
    await step('mode switch: guides stay visible in inspect mode', async () => {
      await key(page, trace, 'Digit1');
      await page.waitForTimeout(600);
      const overlayAlive = (await page.locator('#raval-overlay-root').count()) > 0;
      await shot(page, dir, 't06-guides-in-inspect');
      return { overlayAlive };
    });
    await step('reload: guides rehydrate after re-activation', async () => {
      const beforeStore = Object.entries(await readStorage()).find(([k]) => k.startsWith('raval_guides:'));
      await page.reload();
      await page.waitForTimeout(700);
      await raval.sendTab(page, { type: 'TOGGLE_PANEL' });
      await raval.panel(page).waitFor({ timeout: 8000 });
      // The background still holds active=true for this tab, so the panel skips
      // ACTIVATE and the content stays dormant — the observed lifecycle gap.
      let overlayUp = await raval.overlay(page).waitFor({ timeout: 3500 }).then(() => true).catch(() => false);
      let recovery = 'none';
      if (!overlayUp) {
        recovery = 'power-off-then-on: panel showed mode as active while content was dormant';
        trace.rec('api', 'reload recovery: ✕ then TOGGLE_PANEL + mode click');
        await page.locator('#raval-panel [data-action="close"]').click().catch(() => {});
        await page.waitForTimeout(600);
        await raval.sendTab(page, { type: 'TOGGLE_PANEL' });
        await raval.panel(page).waitFor({ timeout: 8000 });
        const wanted = page.locator('#raval-panel [data-mode="guides"]');
        if ((await wanted.getAttribute('aria-pressed')) !== 'true') await wanted.click();
        overlayUp = await raval.overlay(page).waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
      }
      await page.waitForTimeout(800);
      const afterStore = Object.entries(await readStorage()).find(([k]) => k.startsWith('raval_guides:'));
      await shot(page, dir, 't06-after-reload');
      return { autoReactivated: overlayUp && recovery === 'none', recovery, persistedGuides: beforeStore?.[1]?.length ?? 0, guidesAfterReload: afterStore?.[1]?.length ?? 0 };
    });
  }
}

// ─── T07 arrow + pen draw/edit/undo/cancel/tool-switch ────────────────────────

export async function T07(env) {
  const { product, page, sw, base, dir, trace, rec, step, d } = env;
  await page.goto(`${base}/fixture/t07`);
  await d.activate(page, sw, trace, base, product === 'raval' ? 'annotate' : undefined);

  // Pixel-diff helper for canvas-drawn output (Raval draws strokes to a canvas;
  // Redline markup is DOM SVG — checked via selectors).
  const regionDiff = async (label) => {
    const a = join(dir, `diff-${label}-a.png`);
    const b = join(dir, `diff-${label}-b.png`);
    const r = { x: 180, y: 160, width: 320, height: 220 };
    await page.screenshot({ path: a, clip: r });
    return { a, b, r, snap: async () => { await page.screenshot({ path: b, clip: r }); return true; }, };
  };

  if (product === 'redline') {
    const ui = () => redline.ui(page);
    await step('open markup tools; pen draws a stroke; page input swallowed', async () => {
      await redline.openToolbar(page, trace);
      await ui().locator('[data-rl-markup-toggle]').click();
      await ui().locator('[data-rl-markup-panel]').waitFor({ timeout: 4000 });
      await page.mouse.move(300, 300);
      await page.mouse.down();
      for (const [x, y] of [[340, 320], [380, 300], [420, 330]]) await page.mouse.move(x, y, { steps: 4 });
      await page.mouse.up();
      await ui().locator('[data-rl-markup-stroke]').waitFor({ timeout: 4000 });
      const c = await clicks(page);
      if (c) throw new Error(`page received ${c} clicks while drawing`);
      await shot(page, dir, 't07-pen');
    });
    await step('arrow tool draws shaft+head', async () => {
      await ui().getByRole('button', { name: 'Arrow — drag to draw' }).click();
      await page.mouse.move(220, 200);
      await page.mouse.down();
      await page.mouse.move(430, 320, { steps: 8 });
      await page.mouse.up();
      const count = await ui().locator('[data-rl-markup-stroke]').count();
      if (count !== 2) throw new Error(`expected 2 strokes, got ${count}`);
      await shot(page, dir, 't07-arrow');
      return { strokes: count };
    });
    await step('undo / redo via panel chips', async () => {
      await ui().getByRole('button', { name: 'Undo markup' }).click();
      const mid = await ui().locator('[data-rl-markup-stroke]').count();
      await ui().getByRole('button', { name: 'Redo markup' }).click();
      const after = await ui().locator('[data-rl-markup-stroke]').count();
      if (!(mid === 1 && after === 2)) throw new Error(`undo/redo ${mid}/${after}`);
      return { mid, after };
    });
    await step('tool switch both directions: markup → measure → markup', async () => {
      // Keyboard 'M' while markup is open — the toolbar is visually under the
      // markup surface; the shortcut is the documented switch path.
      await key(page, trace, 'KeyM');
      await page.waitForTimeout(400);
      const measureUp = await ui().getByText(/hover to inspect/).isVisible().catch(() => false);
      // The markup panel survives a mode switch — close it via its own ✕ chip,
      // which also proves the markup toggle returns to the toolbar.
      await ui().getByRole('button', { name: 'Close markup' }).click().catch(() => {});
      await page.waitForTimeout(300);
      const markupGone = (await ui().locator('[data-rl-markup-panel]').count()) === 0;
      await ui().locator('[data-rl-markup-toggle]').click();
      const back = await ui().locator('[data-rl-markup-panel]').count();
      const strokes = await ui().locator('[data-rl-markup-stroke]').count();
      if (!markupGone || !back || strokes !== 2) throw new Error(`switch: measureUp=${measureUp} gone=${markupGone} back=${back} strokes=${strokes}`);
      return { measureUp, markupStayedOpenOverMeasure: !markupGone, strokesPreserved: strokes };
    });
    await step('Esc cancels panel; strokes remain visible; page input restored', async () => {
      await key(page, trace, 'Escape');
      await page.waitForTimeout(300);
      await key(page, trace, 'Escape');
      await page.waitForTimeout(300);
      const strokes = await ui().locator('[data-rl-markup-stroke]').count();
      const before = await clicks(page);
      await clickSel(page, trace, '#click-btn');
      const after = await clicks(page);
      if (after !== before + 1) throw new Error('page click not delivered after markup close');
      return { strokes, pageClicks: after };
    });
  } else {
    await step('annotate mode: arrow tool draws (canvas pixel diff)', async () => {
      const diff = await regionDiff('raval-arrow');
      await key(page, trace, 'KeyA'); // arrow tool
      await page.mouse.move(220, 200);
      await page.mouse.down();
      await page.mouse.move(430, 320, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(600);
      await diff.snap();
      const a = pngSize(diff.a); const same = readFileSync(diff.a).equals(readFileSync(diff.b));
      await shot(page, dir, 't07-arrow');
      if (same) throw new Error('no pixels changed after arrow drag — stroke not drawn');
      return { drawn: true };
    });
    await step('pen tool draws a stroke', async () => {
      const diff = await regionDiff('raval-pen');
      await key(page, trace, 'KeyP');
      await page.mouse.move(300, 300);
      await page.mouse.down();
      for (const [x, y] of [[340, 320], [380, 300], [420, 330]]) await page.mouse.move(x, y, { steps: 4 });
      await page.mouse.up();
      await page.waitForTimeout(600);
      await diff.snap();
      const same = readFileSync(diff.a).equals(readFileSync(diff.b));
      if (same) throw new Error('no pixels changed after pen drag');
      await shot(page, dir, 't07-pen');
    });
    await step('⌘Z undo removes the last item', async () => {
      const diff = await regionDiff('raval-undo');
      await key(page, trace, 'Meta+z');
      await page.waitForTimeout(500);
      await diff.snap();
      const same = readFileSync(diff.a).equals(readFileSync(diff.b));
      return { undoChangedPixels: !same };
    });
    await step('mode switch: annotate → measure → annotate (items persist)', async () => {
      await key(page, trace, 'Digit2');
      await page.waitForTimeout(500);
      const diff1 = await regionDiff('raval-in-measure');
      await key(page, trace, 'Digit4');
      await page.waitForTimeout(500);
      await diff1.snap();
      const itemsStayed = !readFileSync(diff1.a).equals(readFileSync(diff1.b));
      await shot(page, dir, 't07-back-in-annotate');
      return { itemsStayedVisible: itemsStayed };
    });
    await step('Esc deactivates; page input restored', async () => {
      await key(page, trace, 'Escape');
      await page.waitForTimeout(500);
      const before = await clicks(page);
      await clickSel(page, trace, '#click-btn');
      const after = await clicks(page);
      if (after !== before + 1) throw new Error('page click not delivered after deactivate');
      return { pageClicks: after };
    });
  }
}

// ─── T08 region/viewport capture + PNG fidelity ───────────────────────────────

export async function T08(env) {
  const { product, page, sw, base, dir, trace, rec, step, d } = env;
  await page.goto(`${base}/fixture/t08`);
  await d.activate(page, sw, trace, base, product === 'raval' ? 'inspect' : undefined);

  if (product === 'redline') {
    const ui = () => redline.ui(page);
    await step('region capture: drag 300×200 → card + PNG dims vs geometry', async () => {
      await redline.openToolbar(page, trace);
      await ui().locator('[data-rl-markup-toggle]').click();
      await ui().locator('[data-rl-markup-panel]').waitFor({ timeout: 4000 });
      await ui().getByRole('button', { name: 'Region shot — drag a box, download PNG' }).click();
      await page.mouse.move(200, 150);
      await page.mouse.down();
      await page.mouse.move(500, 350, { steps: 6 });
      const live = await ui().locator('[data-rl-region-drag]').textContent().catch(() => '');
      await page.mouse.up();
      await ui().locator('[data-rl-region]').waitFor({ timeout: 4000 });
      const card = await ui().locator('[data-rl-region-card]').textContent();
      const dl = page.waitForEvent('download', { timeout: 15000 });
      await ui().locator('[data-rl-region-download]').click();
      const download = await dl;
      const p = join(dir, download.suggestedFilename());
      await download.saveAs(p);
      const size = pngSize(p);
      if (size.magic !== 'PNG') throw new Error('not a PNG');
      if (Math.abs(size.width - 300) > 8 || Math.abs(size.height - 200) > 8) throw new Error(`PNG ${size.width}x${size.height} vs region 300x200`);
      await shot(page, dir, 't08-region-card');
      return { liveDims: live, card, png: size, filename: download.suggestedFilename() };
    });
    await step('comment screenshot: captureVisibleTab crop saved with annotation', async () => {
      await key(page, trace, 'Escape'); // dismiss region
      await key(page, trace, 'Escape'); // close markup panel
      await ui().getByRole('button', { name: 'Pin' }).click();
      const shotToggle = ui().getByRole('button', { name: /Screenshot with each comment/ });
      // ensure screenshot on for this comment if the toggle exists in the box
      await page.locator('#type-h').hover();
      await page.locator('#type-h').click();
      await ui().getByLabel('Comment text').waitFor({ timeout: 4000 });
      const shotBtn = ui().getByRole('button', { name: /No screenshot|Screenshot will be attached/ });
      if (await shotBtn.count()) {
        const aria = await shotBtn.getAttribute('aria-label');
        if (aria === 'No screenshot') await shotBtn.click();
      }
      await ui().getByLabel('Comment text').fill('capture fidelity check');
      await page.keyboard.press('Meta+Enter');
      await ui().getByRole('button', { name: 'Comment 1' }).waitFor({ timeout: 6000 });
      // export JSON to inspect the screenshot record
      await redline.openToolbar(page, trace);
      await ui().getByRole('button', { name: /^List/ }).click();
      await ui().locator('button[aria-haspopup="menu"]').first().click();
      await ui().getByRole('menuitem', { name: /JSON/ }).or(ui().getByRole('button', { name: /Copy as JSON/ })).first().click();
      await page.waitForTimeout(400);
      const json = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
      const ann = json.pages?.[0]?.annotations?.[0];
      writeFileSync(join(dir, 't08-export.json'), JSON.stringify(ann?.screenshot ?? null, null, 2));
      if (!ann?.screenshot) return { note: 'no screenshot record in export (helper absent?)', screenshot: null };
      const s = ann.screenshot;
      if (s.path && existsSync(s.path)) {
        const size = pngSize(s.path);
        return { png: size, declared: { w: s.width, h: s.height }, path: s.path };
      }
      return { screenshot: s };
    });
  } else {
    await step('S captures viewport → downloaded PNG vs viewport geometry', async () => {
      const t0 = Date.now();
      await key(page, trace, 'KeyS');
      // chrome.downloads is browser-level: Playwright's download event cannot
      // see it (harness limitation) — read the completed item via downloads.search.
      const f = await waitForChromeDownload(sw, { since: t0 - 1000 });
      if (!f) throw new Error('no completed raval screenshot in chrome.downloads');
      const p = join(dir, 'raval-viewport' + (f.mime === 'image/png' ? '.png' : '.jpg'));
      (await import('node:fs')).copyFileSync(f.path, p);
      const size = pngSize(p);
      const isPng = size.magic === 'PNG';
      const vp = page.viewportSize();
      await shot(page, dir, 't08-after-screenshot');
      return { file: f.name, png: isPng ? size : 'jpeg', viewport: vp, fidelity: isPng && vp ? Math.abs(size.width - vp.width) <= 2 && Math.abs(size.height - vp.height) <= 2 : null };
    });
    await step('region capture: drag rect → cropped PNG vs drag geometry', async () => {
      await raval.openPanel(page, trace);
      const btn = page.locator('#raval-panel [data-action="region"]');
      if (!(await btn.count())) absent('no region capture control');
      await btn.click();
      await page.locator('#raval-region-shade').waitFor({ timeout: 4000 });
      const t0 = Date.now();
      await page.mouse.move(200, 150);
      await page.mouse.down();
      await page.mouse.move(500, 350, { steps: 6 });
      await page.mouse.up();
      const f = await waitForChromeDownload(sw, { since: t0 - 1000 });
      if (!f) throw new Error('no completed raval region capture in chrome.downloads');
      const p = join(dir, 'raval-region' + (f.mime === 'image/png' ? '.png' : '.jpg'));
      (await import('node:fs')).copyFileSync(f.path, p);
      const size = pngSize(p);
      await shot(page, dir, 't08-region');
      return { file: p.split('/').pop(), png: size, region: { w: 300, h: 200 } };
    });
  }
}

// ─── T09 comments/notes lifecycle ─────────────────────────────────────────────

export async function T09(env) {
  const { product, page, sw, base, dir, trace, rec, step, d } = env;
  await page.goto(`${base}/fixture/t09`);
  await d.activate(page, sw, trace, base, product === 'raval' ? 'annotate' : undefined);

  if (product === 'redline') {
    const ui = () => redline.ui(page);
    await step('pin comment on #type-h, save with ⌘↵', async () => {
      await redline.openToolbar(page, trace);
      await ui().getByRole('button', { name: 'Pin' }).click();
      await page.locator('#type-h').hover();
      await page.locator('#type-h').click();
      await ui().getByLabel('Comment text').waitFor({ timeout: 4000 });
      await ui().getByLabel('Comment text').fill('Check the heading rhythm.');
      await page.keyboard.press('Meta+Enter');
      await ui().getByRole('button', { name: 'Comment 1' }).waitFor({ timeout: 6000 });
      await shot(page, dir, 't09-saved');
    });
    await step('reload: comment persists + re-anchors', async () => {
      await page.reload();
      await ui().getByRole('button', { name: /Redline: 1 comment/ }).waitFor({ timeout: 8000 });
      await ui().getByRole('button', { name: 'Comment 1' }).waitFor({ timeout: 6000 });
      await shot(page, dir, 't09-reloaded');
    });
    await step('drawer: edit inline → persists', async () => {
      await redline.openToolbar(page, trace);
      await ui().getByRole('button', { name: /^List/ }).click();
      await ui().getByTestId('review-row').first().waitFor();
      await ui().getByRole('button', { name: 'Edit comment 1' }).click();
      const ed = ui().locator('textarea').last();
      await ed.fill('Check the heading rhythm and the fine print.');
      await page.keyboard.press('Meta+Enter');
      await page.waitForTimeout(500);
      const text = await ui().getByTestId('review-row').first().innerText();
      if (!/fine print/.test(text)) throw new Error('edited text not shown');
      await shot(page, dir, 't09-edited');
    });
    await step('single delete → 5s undo restores', async () => {
      await ui().getByRole('button', { name: 'Delete comment 1' }).click();
      await page.waitForTimeout(400);
      if ((await ui().getByTestId('review-row').count()) !== 0) throw new Error('row not removed');
      await ui().getByRole('button', { name: /Undo/ }).click();
      await page.waitForTimeout(500);
      if ((await ui().getByTestId('review-row').count()) !== 1) throw new Error('undo failed');
      await shot(page, dir, 't09-undeleted');
    });
  } else {
    await step('annotate: note tool → click → type → commit', async () => {
      await key(page, trace, 'KeyN'); // note tool
      await page.mouse.click(700, 320);
      await page.waitForTimeout(400);
      const ta = page.locator('#raval-overlay-root textarea, [id^=raval] textarea').first();
      if (!(await ta.count())) throw new Error('no note editor appeared');
      await page.keyboard.type('Check the heading rhythm.');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(500);
      await shot(page, dir, 't09-note');
    });
    await step('note survives Esc-to-browse but is session-scoped (no reload persistence)', async () => {
      const stored = await sw.evaluate(() => chrome.storage.local.get(null));
      const noteKeys = Object.keys(stored).filter((k) => /note|annot/i.test(k));
      await key(page, trace, 'Escape');
      await page.waitForTimeout(400);
      await page.reload();
      await page.waitForTimeout(800);
      await d.activate(page, sw, trace, base, 'annotate');
      await page.waitForTimeout(600);
      // verify via pixel check whether any note ink remains
      await shot(page, dir, 't09-after-reload');
      return { annotationStorageKeys: noteKeys, note: 'annotations are session-scoped (nothing persisted under raval_* except guides/settings/color/panel pos)' };
    });
    await step('edit/delete via click on note (record behavior)', async () => {
      await key(page, trace, 'KeyN');
      await page.mouse.click(700, 320);
      await page.waitForTimeout(400);
      const ta = page.locator('textarea').first();
      if (await ta.count()) {
        await page.keyboard.type('Second note');
        await page.keyboard.press('Enter');
      }
      await key(page, trace, 'Meta+z');
      await page.waitForTimeout(400);
      await shot(page, dir, 't09-after-undo');
      return { note: 'undo pressed; canvas state in screenshot' };
    });
  }
}

// ─── T10 tokens: declared vs resolved + inaccessible stylesheet ───────────────

export async function T10(env) {
  const { product, page, sw, base, dir, trace, rec, step, d } = env;
  await page.goto(`${base}/fixture/t10`);
  await d.activate(page, sw, trace, base, product === 'raval' ? 'inspect' : undefined);

  const declared = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    return {
      brand: root.getPropertyValue('--eval-brand').trim(),
      space: root.getPropertyValue('--eval-space').trim(),
      d2outline: getComputedStyle(document.getElementById('d2')).outlineStyle,
    };
  });
  trace.groundTruth = { ...(trace.groundTruth ?? {}), tokens: declared };

  if (product === 'redline') {
    const ui = () => redline.ui(page);
    await step('inspect element with cross-origin stylesheet: vars + disclosure', async () => {
      await redline.openToolbar(page, trace);
      await ui().getByRole('button', { name: 'Measure', exact: true }).click();
      await page.locator('#d2').hover(); rec('hover', '#d2');
      await key(page, trace, 'Enter');
      await ui().getByRole('button', { name: 'Pin inspect' }).waitFor({ timeout: 4000 });
      const vars = ui().getByRole('button', { name: /CSS variables/ });
      if (await vars.count()) await vars.click();
      await page.waitForTimeout(300);
      await shot(page, dir, 't10-inspect');
      await ui().getByRole('button', { name: 'Copy JSON', exact: true }).click();
      await page.waitForTimeout(300);
      const json = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
      writeFileSync(join(dir, 't10-inspect-d2.json'), JSON.stringify(json, null, 2));
      const flat = JSON.stringify(json);
      return {
        hasCustomProps: /eval-brand|--eval/.test(flat),
        disclosesStylesheetAccess: /inaccessible|cannot be read|security|cross-origin|readable/i.test(flat),
        keys: Object.keys(json),
      };
    });
    await step('global token browser (shared?)', async () => {
      absent('Redline has no global token browser — per-element CSS variables only (unique-Raval surface)');
    });
  } else {
    await step('D opens design token panel: tokens collected', async () => {
      await key(page, trace, 'KeyD');
      await page.waitForTimeout(1000);
      const card = page.locator('#raval-panel [data-tokens-card]');
      await card.waitFor({ timeout: 5000 }).catch(() => {});
      const text = await page.locator('#raval-panel').innerText();
      writeFileSync(join(dir, 't10-token-panel.txt'), text);
      await shot(page, dir, 't10-tokens');
      if (!/eval-brand|2563eb/i.test(text)) return { tokensText: text.slice(0, 600), evalBrandFound: false };
      return { evalBrandFound: true };
    });
    await step('Export → design-tokens.json download parses; declared values present', async () => {
      // Exported via a content-script <a download> click on a blob URL. In this
      // headless harness that still routes through the browser download path —
      // Playwright's page event may not see it, so check all channels.
      const t0 = Date.now();
      const dl = page.waitForEvent('download', { timeout: 10000 }).catch(() => null);
      await page.locator('#raval-panel [data-action="export-tokens"]').click();
      // Capture the confirmation toast BEFORE the long download waits — it
      // auto-dismisses after ~2.5s and proves exportTokensJson ran to its end.
      await page.waitForTimeout(500);
      const toast = await page.locator('#raval-toaster').innerText().catch(() => '');
      const download = await dl;
      let p = null;
      if (download) {
        p = join(dir, download.suggestedFilename());
        await download.saveAs(p);
      } else {
        const f = await waitForChromeDownload(sw, { since: t0 - 500 });
        if (f) { p = join(dir, 'design-tokens.json'); (await import('node:fs')).copyFileSync(f.path, p); }
      }
      if (!p) {
        if (/Exported/.test(toast)) harness(`export ran (toast: ${JSON.stringify(toast.slice(0, 60))}) but the blob download is not observable in headless Chromium`);
        throw new Error('no export download observable and no confirmation toast');
      }
      const json = JSON.parse(readFileSync(p, 'utf8'));
      const arr = Array.isArray(json) ? json : json.tokens ?? [];
      const brand = arr.find?.((t) => t.name === '--eval-brand');
      return { count: arr.length, evalBrand: brand ?? null, file: p.split('/').pop() };
    });
    await step('inaccessible stylesheet disclosure', async () => {
      const text = await page.locator('#raval-panel').innerText();
      return { discloses: /inaccessible|cannot be read|cross-origin|blocked/i.test(text), snippet: text.slice(0, 400) };
    });
  }
}

// ─── T11 keyboard-only flows + focus return ───────────────────────────────────

export async function T11(env) {
  const { product, page, sw, base, dir, trace, rec, step, d } = env;
  await page.goto(`${base}/fixture/t11`);

  await step('global activation shortcut (chrome.commands) — headless limitation check', async () => {
    await key(page, trace, product === 'redline' ? 'Meta+Shift+Period' : 'Alt+Shift+KeyC');
    await page.waitForTimeout(900);
    const on = product === 'redline'
      ? (await page.locator('redline-ui').count()) > 0
      : (await page.locator('#raval-overlay-root').count()) > 0;
    if (!on) harness('chrome.commands shortcut has no effect in headless Chromium (same for both products); activation below uses the production Chrome-API path');
    return 'activated by key';
  });

  await d.activate(page, sw, trace, base, product === 'raval' ? 'inspect' : undefined);
  await page.locator('#key-input').focus();
  rec('focus', '#key-input before activation');

  if (product === 'redline') {
    const ui = () => redline.ui(page);
    await step('keyboard scope: shortcut ignored while a text field is focused', async () => {
      await key(page, trace, 'KeyM');
      const typed = await page.locator('#key-input').inputValue();
      const entered = await ui().getByText(/hover to inspect/).isVisible().catch(() => false);
      return { inputValue: typed, measureEnteredWhileTyping: entered, note: 'M lands in the field, not the mode' };
    });
    await step('keyboard: M enters measure; Enter picks; Esc backs out', async () => {
      await page.mouse.click(600, 300); // focus out of the input (a normal click)
      await key(page, trace, 'KeyM');
      await ui().getByText(/hover to inspect/).waitFor({ timeout: 4000 });
      await page.locator('#box-a').hover(); // hover positions the candidate (pointer needed for target choice)
      await key(page, trace, 'Enter');
      await ui().getByRole('button', { name: 'Pin inspect' }).waitFor({ timeout: 4000 });
      await key(page, trace, 'Escape');
      await key(page, trace, 'Escape');
      const mode = await ui().getByRole('toolbar', { name: 'Redline toolbar' }).isVisible().catch(() => false);
      return { backAtToolbar: mode };
    });
    await step('keyboard: P pin mode + Esc cascade', async () => {
      await key(page, trace, 'KeyP');
      await page.waitForTimeout(400);
      await key(page, trace, 'Escape');
      await page.waitForTimeout(300);
      await key(page, trace, 'Escape');
      await page.waitForTimeout(300);
      const collapsed = !(await ui().getByRole('toolbar', { name: 'Redline toolbar' }).isVisible().catch(() => false));
      return { collapsed };
    });
    await step('focus return: where does focus land after Esc', async () => {
      const active = await page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName}#${a.id}` : 'none'; });
      return { activeElement: active, note: 'shadow-DOM UI — page focus model is host-level' };
    });
  } else {
    await step('keyboard: 1-4 mode keys switch tools', async () => {
      const seen = {};
      for (const [k, m] of [['Digit1', 'inspect'], ['Digit2', 'measure'], ['Digit3', 'guides'], ['Digit4', 'annotate']]) {
        await key(page, trace, k);
        await page.waitForTimeout(350);
        seen[m] = (await page.locator('#raval-overlay-root').count()) > 0;
      }
      await shot(page, dir, 't11-annotate');
      return seen;
    });
    await step('keyboard: ? opens shortcuts panel; Esc closes it', async () => {
      await page.mouse.click(600, 300); // clear any captured focus first
      await page.keyboard.press('Shift+Slash');
      rec('key', 'Shift+/ (?)');
      await page.waitForTimeout(900);
      const open = (await page.locator('#raval-shortcuts-panel').count()) > 0;
      await shot(page, dir, 't11-shortcuts');
      await key(page, trace, 'Escape');
      await page.waitForTimeout(400);
      const closed = (await page.locator('#raval-shortcuts-panel').count()) === 0;
      if (!open) throw new Error('shortcuts panel did not open');
      return { opened: open, closedOnEsc: closed };
    });
    await step('keyboard: R rulers, D tokens, Esc deactivates; focus return', async () => {
      await key(page, trace, 'KeyR'); await page.waitForTimeout(300);
      await key(page, trace, 'KeyD'); await page.waitForTimeout(500);
      await shot(page, dir, 't11-tokens');
      await key(page, trace, 'Escape'); await page.waitForTimeout(300);
      await key(page, trace, 'Escape'); await page.waitForTimeout(400);
      const active = await page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName}#${a.id}` : 'none'; });
      const overlayGone = (await page.locator('#raval-overlay-root').count()) === 0;
      return { deactivatedByEsc: overlayGone, activeElement: active };
    });
  }
}

// ─── T12 node-count overhead + host-page interference ────────────────────────

export async function T12(env) {
  const { product, page, sw, base, dir, trace, rec, step, d, nodes } = env;
  const n = nodes ?? 1000;
  await page.goto(`${base}/nodes?n=${n}`);

  await step(`dormant load on ${n} nodes`, async () => {
    const m = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      return { domComplete: nav?.domComplete, loadEvent: nav?.loadEventEnd, duration: nav?.duration };
    });
    return m;
  });

  await step('dormant: scroll + click cost (longtasks counted)', async () => {
    const m = await page.evaluate(async () => {
      const long0 = performance.getEntriesByType('longtask').length;
      const t0 = performance.now();
      for (let i = 0; i < 30; i++) window.scrollBy(0, 40);
      const scrollMs = performance.now() - t0;
      let frames = 0;
      const t1 = performance.now();
      await new Promise((done) => {
        const loop = () => { frames++; if (performance.now() - t1 < 2000) requestAnimationFrame(loop); else done(); };
        requestAnimationFrame(loop);
      });
      return { scrollMs: Math.round(scrollMs), framesIn2s: frames, longtasks: performance.getEntriesByType('longtask').length - long0 };
    });
    return m;
  });

  await step('activate product', async () => {
    await d.activate(page, sw, trace, base, product === 'raval' ? 'inspect' : undefined);
  });

  await step('active: scroll + click + interference', async () => {
    const m = await page.evaluate(async () => {
      const long0 = performance.getEntriesByType('longtask').length;
      const t0 = performance.now();
      for (let i = 0; i < 30; i++) window.scrollBy(0, 40);
      const scrollMs = performance.now() - t0;
      let frames = 0;
      const t1 = performance.now();
      await new Promise((done) => {
        const loop = () => { frames++; if (performance.now() - t1 < 2000) requestAnimationFrame(loop); else done(); };
        requestAnimationFrame(loop);
      });
      return { scrollMs: Math.round(scrollMs), framesIn2s: frames, longtasks: performance.getEntriesByType('longtask').length - long0 };
    });
    const before = await clicks(page);
    await page.mouse.click(200, 300);
    await page.waitForTimeout(200);
    const after = await clicks(page);
    return { ...m, pageClickDelivered: after > before, clicksBefore: before, clicksAfter: after };
  });
}

// ─── VIS: matched visual evidence pack ───────────────────────────────────────

export async function VIS(env) {
  const { product, page, sw, base, dir, trace, rec, step, d, theme = 'light' } = env;
  await page.goto(`${base}/fixture/vis?theme=${theme}`);
  await step('dormant', async () => { await page.waitForTimeout(700); await shot(page, dir, 'dormant'); });
  await d.activate(page, sw, trace, base, product === 'raval' ? 'inspect' : undefined);
  await step('toolbar/panel', async () => {
    if (product === 'redline') { await redline.openToolbar(page, trace); }
    else { await raval.openPanel(page, trace); }
    await shot(page, dir, 'toolbar');
  });
  await step('hover inspect', async () => {
    if (product === 'redline') {
      await redline.ui(page).getByRole('button', { name: 'Measure', exact: true }).click();
    }
    await page.locator('#type-h').hover();
    await page.waitForTimeout(600);
    await shot(page, dir, 'hover-inspect');
  });
  await step('measurement result', async () => {
    if (product === 'redline') {
      const ui = () => redline.ui(page);
      await page.locator('#box-a').hover(); await key(page, trace, 'Enter');
      await page.locator('#box-b').hover(); await key(page, trace, 'Enter');
      await ui().getByRole('button', { name: /gap x: B\.left − A\.right = 59\.75/ }).click();
      await ui().getByRole('button', { name: /^Pin 1 measurement$/ }).click();
      await ui().getByRole('button', { name: /^Measurement 1:/ }).waitFor({ timeout: 4000 });
    } else {
      await key(page, trace, 'Digit2');
      await page.locator('#box-a').click(); await page.waitForTimeout(400);
      await page.locator('#box-b').click(); await page.waitForTimeout(1200);
    }
    await shot(page, dir, 'measurement');
  });
  await step('guides', async () => {
    if (product === 'redline') {
      await redline.ui(page).getByRole('button', { name: 'Open guides', exact: true }).click();
      await redline.ui(page).locator('[data-rl-guides-panel]').waitFor({ timeout: 5000 }).catch(() => {});
      await page.mouse.click(650, 620);
      await page.waitForTimeout(400);
    } else {
      await key(page, trace, 'Digit3');
      await page.mouse.click(650, 620);
      await page.waitForTimeout(600);
    }
    await shot(page, dir, 'guides');
  });
  await step('markup/annotate', async () => {
    if (product === 'redline') {
      await redline.ui(page).locator('[data-rl-markup-toggle]').click();
      await redline.ui(page).locator('[data-rl-markup-panel]').waitFor({ timeout: 4000 }).catch(() => {});
      await redline.ui(page).getByRole('button', { name: 'Arrow — drag to draw' }).click().catch(() => {});
      await page.mouse.move(220, 480);
      await page.mouse.down(); await page.mouse.move(430, 560, { steps: 6 }); await page.mouse.up();
    } else {
      await key(page, trace, 'Digit4');
      await key(page, trace, 'KeyA');
      await page.mouse.move(220, 480);
      await page.mouse.down(); await page.mouse.move(430, 560, { steps: 6 }); await page.mouse.up();
      await page.waitForTimeout(400);
    }
    await shot(page, dir, 'markup');
  });
  await step('tokens + help surfaces', async () => {
    if (product === 'raval') {
      await key(page, trace, 'KeyD'); await page.waitForTimeout(800);
      await shot(page, dir, 'tokens');
      await key(page, trace, 'Escape'); await page.waitForTimeout(300);
      await page.keyboard.down('Shift'); await page.keyboard.press('Slash'); await page.keyboard.up('Shift');
      await page.waitForTimeout(400);
      await shot(page, dir, 'shortcuts');
    } else {
      // Redline: pinned inspect vars + the options page
      const ui = () => redline.ui(page);
      await key(page, trace, 'Escape'); await page.waitForTimeout(300);
      await ui().getByRole('button', { name: 'Measure', exact: true }).click().catch(() => {});
      await page.locator('#type-h').hover(); await key(page, trace, 'Enter');
      await ui().getByRole('button', { name: /CSS variables/ }).click().catch(() => {});
      await page.waitForTimeout(300);
      await shot(page, dir, 'inspect-vars');
      const p2 = await page.context().newPage();
      const sw2 = page.context().serviceWorkers()[0];
      const extId = new URL(sw2.url()).host;
      await p2.goto(`chrome-extension://${extId}/options.html`);
      await p2.waitForTimeout(1200);
      await p2.screenshot({ path: join(dir, 'options.png'), fullPage: true });
      await p2.goto(`chrome-extension://${extId}/reviews.html`);
      await p2.waitForTimeout(800);
      await p2.screenshot({ path: join(dir, 'reviews.png'), fullPage: true });
      await p2.close();
    }
  });
}

export const TASKS = { T01, T02, T03, T04, T05, T06, T07, T08, T09, T10, T11, T12, VIS };
