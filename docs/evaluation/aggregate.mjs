// Deterministic METHOD v1 calculation. No product assumptions or inferred scores.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const groups = { F: [5, 15], R: [5, 25], U: [5, 20], V: [5, 20], B: [4, 10], A: [3, 5], P: [3, 5] };
const ids = Object.entries(groups).flatMap(([key, [count]]) => Array.from({ length: count }, (_, i) => `${key}${i + 1}`));
const names = ['sol', 'opus', 'gemini'];
const reviews = names.map((name) => JSON.parse(readFileSync(join(here, 'reviews', `${name}.json`), 'utf8')));
const adjudication = JSON.parse(readFileSync(join(here, 'adjudication.json'), 'utf8'));
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const errors = [];
for (let r = 0; r < reviews.length; r++) {
  const items = reviews[r].items;
  if (!Array.isArray(items) || items.length !== ids.length || new Set(items.map((x) => x.id)).size !== ids.length) throw new Error(`${names[r]}: expected exactly 30 distinct criteria`);
  for (const id of ids) {
    const item = items.find((x) => x.id === id);
    if (!item) throw new Error(`${names[r]}: missing ${id}`);
    for (const product of ['redline', 'raval']) {
      const cell = item[product];
      if (!cell || !(cell.rating === null || (Number.isInteger(cell.rating) && cell.rating >= 0 && cell.rating <= 4))) throw new Error(`${names[r]} ${id} ${product}: invalid rating`);
      if (cell.rating !== null && (!Array.isArray(cell.evidence) || !cell.evidence.length || !cell.rationale)) throw new Error(`${names[r]} ${id} ${product}: unsupported rating`);
      for (const path of cell.evidence ?? []) if (!existsSync(resolve(root, path))) errors.push(`${names[r]} ${id} ${product}: missing evidence ${path}`);
    }
  }
}
if (errors.length) throw new Error(errors.join('\n'));
const items = ids.map((id) => {
  const item = { id };
  for (const product of ['redline', 'raval']) {
    const cells = reviews.map((r) => r.items.find((x) => x.id === id)[product]);
    const ratings = cells.map((c) => c.rating).filter((n) => n !== null);
    // A disputed sufficiency claim remains NE until explicitly adjudicated by evidence.
    const disputed = ratings.length > 0 && ratings.length < reviews.length;
    const withheld = adjudication.withhold?.[id] ?? null;
    item[product] = { rating: ratings.length >= 2 && !disputed && !withheld ? median(ratings) : null,
      adjudication: withheld,
      rawRatings: Object.fromEntries(names.map((name, i) => [name, cells[i].rating])),
      range: ratings.length ? [Math.min(...ratings), Math.max(...ratings)] : null,
      disputedSufficiency: disputed, evidence: [...new Set(cells.flatMap((c) => c.evidence ?? []))] };
  }
  return item;
});
const categories = Object.entries(groups).map(([key, [count, weight]]) => {
  const selected = items.filter((x) => x.id.startsWith(key));
  const paired = selected.filter((x) => x.redline.rating !== null && x.raval.rating !== null);
  const coverage = paired.length / count;
  const category = { id: key, weight, supported: paired.length, total: count, pairedCoverage: coverage, qualifies: coverage >= .8 };
  for (const product of ['redline', 'raval']) {
    const observed = paired.length ? paired.reduce((sum, x) => sum + x[product].rating, 0) / paired.length * 2.5 : null;
    category[product] = { score10: coverage >= .8 ? observed : null, observedOnly10: observed };
  }
  return category;
});
const weightedCoverage = categories.reduce((sum, c) => sum + c.weight * c.pairedCoverage, 0);
const overallAllowed = categories.every((c) => c.qualifies) && weightedCoverage >= 90;
const overall = { allowed: overallAllowed, weightedCoveragePercent: weightedCoverage,
  reason: overallAllowed ? 'All METHOD coverage gates met' : 'Overall withheld: every category needs 80% paired support and total weighted support needs 90%; disputed evidence remains NE' };
for (const product of ['redline', 'raval']) overall[product] = overallAllowed ? categories.reduce((sum, c) => sum + c.weight / 100 * c[product].score10, 0) : null;
const result = { protocol: 'v1', generatedAt: new Date().toISOString(), reviewers: names, items, categories, overall,
  limitations: ['Unblinded expert inspection, not a human usability study', 'Category values are ordinal rubric judgments', 'No unknown items imputed or weights renormalized', 'Read reviewer rationale and raw evidence before treating a difference as meaningful'] };
writeFileSync(join(here, 'scorecard.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ categories, overall }, null, 2));
