// Evaluation runner — Redline × Raval runtime comparison (METHOD.md v1).
// Usage:
//   node runner.mjs --product redline --task T03 --repeat 1 --viewport 1280x800
//   node runner.mjs --all [--repeats 3] [--viewport 1280x800]
//   node runner.mjs --visual                    # VIS pack, both viewports, light+dark
//   node runner.mjs --t12 [--repeats 3]         # 100/1000/10000-node overhead + baseline
// Writes trials/<product>/<task>/<repeat>-<viewport>[-<theme>]/{trace,result}.json + *.png.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchProduct, makeTrace, drivers, startFixtureServer, TRIALS } from './harness.mjs';
import { TASKS } from './tasks.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = (name, dflt) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : dflt; };
const flag = (name) => args.includes(`--${name}`);

const PRODUCTS = ['redline', 'raval'];
const parseViewport = (s) => { const [w, h] = String(s).split('x').map(Number); return { width: w, height: h }; };

async function runTrial(product, taskId, { repeat = 1, viewport = '1280x800', theme, nodes } = {}) {
  const vw = parseViewport(viewport);
  const tag = `${taskId}-r${repeat}-${viewport}${theme ? `-${theme}` : ''}${nodes ? `-n${nodes}` : ''}`;
  const dir = join(TRIALS, product, taskId, `${repeat}-${viewport}${theme ? `-${theme}` : ''}${nodes ? `-${nodes}` : ''}`);
  mkdirSync(dir, { recursive: true });
  const { trace, rec, step, counts } = makeTrace(product, taskId, { repeat, viewport, theme: theme ?? 'light', nodes });
  const d = drivers[product];
  let context;
  try {
    const launched = await launchProduct(product, { ...vw, profileTag: tag, downloadDir: join(dir, 'downloads') });
    context = launched.context;
    // NB: never open an extra page here — it becomes the window's active tab and
    // breaks captureVisibleTab (active tab is then url "").
    trace.browserVersion = context.browser()?.version() ?? null;
    trace.extensionId = launched.extId;
    const { page, sw } = launched;
    page.on('console', (m) => trace.console.page.push(`[${m.type()}] ${m.text()}`.slice(0, 300)));
    page.on('pageerror', (e) => trace.console.errors.push(String(e).slice(0, 300)));
    sw.on('console', (m) => trace.console.sw.push(`[${m.type()}] ${m.text()}`.slice(0, 300)));

    const env = { product, page, sw, base: envBase, dir, trace, rec, step, d, theme, nodes };
    await TASKS[taskId](env);
  } catch (e) {
    trace.steps.push({ name: 'TASK-LEVEL', outcome: 'harness', error: String(e).slice(0, 500), ms: 0 });
  } finally {
    trace.counts = counts();
    trace.finishedAt = new Date().toISOString();
    writeFileSync(join(dir, 'trace.json'), JSON.stringify(trace, null, 2));
    writeFileSync(join(dir, 'result.json'), JSON.stringify({
      product, task: taskId, repeat, viewport, theme: theme ?? 'light',
      outcome: trace.steps.every((s) => s.outcome === 'ok') ? 'all-steps-ok' : 'has-failures',
      steps: trace.steps.map((s) => ({ name: s.name, outcome: s.outcome, ms: s.ms, error: s.error })),
      counts: trace.counts,
    }, null, 2));
    await context?.close().catch(() => {});
    console.log(`[${product} ${taskId} r${repeat} ${viewport}${theme ? '/' + theme : ''}${nodes ? ' n' + nodes : ''}] ` +
      trace.steps.map((s) => `${s.outcome === 'ok' ? '✔' : '✖'}`).join(' ') +
      `  (${trace.counts.passed}/${trace.steps.length} ok)`);
    for (const s of trace.steps.filter((s) => s.outcome !== 'ok')) console.log(`    ✖ ${s.name}: ${s.outcome} — ${s.error}`);
  }
}

// The fixture server is shared by every trial in this process.
const { base: envBase, crossBase, close } = await startFixtureServer();
console.log(`fixture: ${envBase}  cross-origin css: ${crossBase}`);

const summary = { runs: [] };
const record = (product, taskId, meta, outcome) => summary.runs.push({ product, task: taskId, ...meta, outcome });

try {
  if (flag('all')) {
    const repeats = Number(arg('repeats', 3));
    const viewport = arg('viewport', '1280x800');
    const tasks = (arg('tasks', 'T01,T02,T03,T04,T05,T06,T07,T08,T09,T10,T11')).split(',');
    for (const product of PRODUCTS) {
      for (let r = 1; r <= repeats; r++) {
        for (const taskId of tasks) {
          await runTrial(product, taskId, { repeat: r, viewport });
        }
      }
    }
  } else if (flag('visual')) {
    for (const product of PRODUCTS) {
      for (const viewport of ['1280x800', '1440x900']) {
        for (const theme of ['light', 'dark']) {
          await runTrial(product, 'VIS', { repeat: 1, viewport, theme });
        }
      }
    }
  } else if (flag('t12')) {
    const repeats = Number(arg('repeats', 3));
    for (const product of PRODUCTS) {
      for (const nodes of [100, 1000, 10000]) {
        for (let r = 1; r <= repeats; r++) {
          await runTrial(product, 'T12', { repeat: r, viewport: '1280x800', nodes });
        }
      }
    }
  } else {
    // single run
    const product = arg('product', 'redline');
    const taskId = arg('task', 'T01');
    const repeat = Number(arg('repeat', 1));
    const viewport = arg('viewport', '1280x800');
    await runTrial(product, taskId, { repeat, viewport, theme: arg('theme'), nodes: arg('nodes') ? Number(arg('nodes')) : undefined });
  }
} finally {
  writeFileSync(join(TRIALS, 'last-run-summary.json'), JSON.stringify(summary, null, 2));
  close();
}
