// Correction-pass runner — writes to trials-corrections/ (canonical trials/ untouched).
// Usage:
//   node runner-corrections.mjs --t08 [--repeats 3]
//   node runner-corrections.mjs --t12 [--repeats 3] [--nodes 100,1000,10000]
//   node runner-corrections.mjs --vis                      # both viewports × light/dark
//   node runner-corrections.mjs --product raval --task T08C --repeat 1
// Dir naming: trials-corrections/<product>/<task>/c<repeat>-<viewport>[-<theme>][-n<nodes>]/
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchProduct, makeTrace, drivers, startFixtureServer } from './harness.mjs';
import { CORRECTION_TASKS } from './tasks-corrections.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const C_TRIALS = join(here, 'trials-corrections');
const args = process.argv.slice(2);
const arg = (name, dflt) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : dflt; };
const flag = (name) => args.includes(`--${name}`);
const PRODUCTS = ['redline', 'raval'];
const parseViewport = (s) => { const [w, h] = String(s).split('x').map(Number); return { width: w, height: h }; };

async function runTrial(product, taskId, { repeat = 1, viewport = '1280x800', theme, nodes } = {}) {
  const vw = parseViewport(viewport);
  const tag = `${taskId}-c${repeat}-${viewport}${theme ? `-${theme}` : ''}${nodes ? `-n${nodes}` : ''}`;
  const dir = join(C_TRIALS, product, taskId, `c${repeat}-${viewport}${theme ? `-${theme}` : ''}${nodes ? `-n${nodes}` : ''}`);
  mkdirSync(dir, { recursive: true });
  const { trace, rec, step, counts } = makeTrace(product, taskId, { repeat, viewport, theme: theme ?? 'light', nodes, pass: 'corrections' });
  const d = drivers[product];
  let context;
  try {
    const launched = await launchProduct(product, { ...vw, profileTag: tag, downloadDir: join(dir, 'downloads') });
    context = launched.context;
    trace.browserVersion = context.browser()?.version() ?? null;
    trace.extensionId = launched.extId;
    const { page, sw } = launched;
    page.on('console', (m) => trace.console.page.push(`[${m.type()}] ${m.text()}`.slice(0, 300)));
    page.on('pageerror', (e) => trace.console.errors.push(String(e).slice(0, 300)));
    sw.on('console', (m) => trace.console.sw.push(`[${m.type()}] ${m.text()}`.slice(0, 300)));
    const env = { product, page, sw, base: envBase, dir, trace, rec, step, d, theme, nodes };
    await CORRECTION_TASKS[taskId](env);
  } catch (e) {
    trace.steps.push({ name: 'TASK-LEVEL', outcome: 'harness', error: String(e).slice(0, 500), ms: 0 });
  } finally {
    trace.counts = counts();
    trace.finishedAt = new Date().toISOString();
    writeFileSync(join(dir, 'trace.json'), JSON.stringify(trace, null, 2));
    writeFileSync(join(dir, 'result.json'), JSON.stringify({
      product, task: taskId, repeat, viewport, theme: theme ?? 'light', pass: 'corrections',
      outcome: trace.steps.every((s) => s.outcome === 'ok') ? 'all-steps-ok' : 'has-failures',
      steps: trace.steps.map((s) => ({ name: s.name, outcome: s.outcome, ms: s.ms, error: s.error, detail: s.detail })),
      counts: trace.counts,
    }, null, 2));
    await context?.close().catch(() => {});
    console.log(`[${product} ${taskId} c${repeat} ${viewport}${theme ? '/' + theme : ''}${nodes ? ' n' + nodes : ''}] ` +
      trace.steps.map((s) => `${s.outcome === 'ok' ? '✔' : '✖'}`).join(' ') +
      `  (${trace.counts.passed}/${trace.steps.length} ok)`);
    for (const s of trace.steps.filter((s) => s.outcome !== 'ok')) console.log(`    ✖ ${s.name}: ${s.outcome} — ${s.error}`);
  }
}

const { base: envBase, close } = await startFixtureServer();
console.log(`fixture: ${envBase}`);
const summary = { runs: [] };

try {
  if (flag('t08')) {
    const repeats = Number(arg('repeats', 3));
    for (const product of PRODUCTS)
      for (let r = 1; r <= repeats; r++)
        await runTrial(product, 'T08C', { repeat: r, viewport: '1280x800' });
  } else if (flag('t12')) {
    const repeats = Number(arg('repeats', 3));
    const nodeCounts = (arg('nodes', '100,1000,10000')).split(',').map(Number);
    for (const product of PRODUCTS)
      for (const nodes of nodeCounts)
        for (let r = 1; r <= repeats; r++)
          await runTrial(product, 'T12C', { repeat: r, viewport: '1280x800', nodes });
  } else if (flag('vis')) {
    for (const product of PRODUCTS)
      for (const viewport of ['1280x800', '1440x900'])
        for (const theme of ['light', 'dark'])
          await runTrial(product, 'VISC', { repeat: 1, viewport, theme });
  } else {
    const product = arg('product', 'redline');
    const taskId = arg('task', 'T08C');
    await runTrial(product, taskId, {
      repeat: Number(arg('repeat', 1)),
      viewport: arg('viewport', '1280x800'),
      theme: arg('theme'),
      nodes: arg('nodes') ? Number(arg('nodes')) : undefined,
    });
  }
} finally {
  writeFileSync(join(C_TRIALS, 'last-run-summary.json'), JSON.stringify(summary, null, 2));
  close();
}
