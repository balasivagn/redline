// Aggregates trials/**/result.json into a compact machine-readable summary.
// Usage: node aggregate.mjs  → writes trials/summary.json + prints a digest.
import { readdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const TRIALS = join(dirname(fileURLToPath(import.meta.url)), 'trials');
const out = { generatedAt: new Date().toISOString(), products: {} };

for (const product of readdirSync(TRIALS).filter((d) => !d.includes('.'))) {
  out.products[product] = { tasks: {}, totals: { steps: 0, ok: 0, productDefect: 0, harness: 0, capabilityAbsent: 0, ne: 0 } };
  const pdir = join(TRIALS, product);
  for (const task of readdirSync(pdir).sort()) {
    const tdir = join(pdir, task);
    const runs = [];
    for (const run of readdirSync(tdir).sort()) {
      const rf = join(tdir, run, 'result.json');
      if (!existsSync(rf)) continue;
      const r = JSON.parse(readFileSync(rf, 'utf8'));
      runs.push({ run, outcome: r.outcome, steps: r.steps });
      for (const s of r.steps) {
        const t = out.products[product].totals;
        t.steps++;
        if (s.outcome === 'ok') t.ok++;
        else if (s.outcome === 'product-defect') t.productDefect++;
        else if (s.outcome === 'harness') t.harness++;
        else if (s.outcome === 'capability-absent') t.capabilityAbsent++;
        else t.ne++;
      }
    }
    out.products[product].tasks[task] = runs;
  }
}

writeFileSync(join(TRIALS, 'summary.json'), JSON.stringify(out, null, 2));

// compact digest for the report
for (const [product, data] of Object.entries(out.products)) {
  console.log(`\n== ${product} ==  totals: ${data.totals.ok}/${data.totals.steps} ok · defect ${data.totals.productDefect} · harness ${data.totals.harness} · absent ${data.totals.capabilityAbsent} · ne ${data.totals.ne}`);
  for (const [task, runs] of Object.entries(data.tasks)) {
    const per = runs.map((r) => `${r.outcome === 'all-steps-ok' ? 'ok' : 'FAIL'}(${r.steps.filter(s=>s.outcome==='ok').length}/${r.steps.length})`).join(' ');
    console.log(`  ${task}: ${per}`);
    const fails = runs.flatMap((r, i) => r.steps.filter((s) => s.outcome !== 'ok').map((s) => `      r${i + 1} [${s.outcome}] ${s.name}: ${s.error ?? ''}`));
    for (const f of [...new Set(fails)].slice(0, 8)) console.log(f);
  }
}
