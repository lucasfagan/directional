// Validates outrank/categories.js and reports on ladders and the daily schedule.
// Usage: node tools/outrank/validate.mjs [--verbose]
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CATEGORIES = require(path.join(root, 'outrank/categories.js'));
const { buildLadder, hashStr, rankOrder } = require(path.join(root, 'outrank/ladder.js'));

const VERBOSE = process.argv.includes('--verbose');
const THEMES = ['geo', 'science', 'history', 'culture', 'words', 'food', 'sports'];
const FORMATS = ['people', 'num', 'int', 'year', 'lat', 'lon', 'km2', 'mi2', 'm', 'ft', 'km', 'kg',
  'kmh', 'degc', 'days', 'au', 'ly', 'acres', 'utc', 'ago', 'permil', 'pct', 'atomic'];
const PER_DAY = 3; // keep in sync with PER_DAY in outrank/index.html
const SIMS = 2000;

const errors = [], warnings = [];
const err = (c, m) => errors.push(`${c}: ${m}`);
const warn = (c, m) => warnings.push(`${c}: ${m}`);

const ids = new Set();
for (const c of CATEGORIES) {
  const id = c.id || '(missing id)';
  if (!c.id) err(id, 'missing id');
  if (ids.has(c.id)) err(id, 'duplicate id');
  ids.add(c.id);
  for (const f of ['title', 'q', 'lo', 'hi', 'emoji', 'source', 'url']) if (!c[f]) err(id, `missing ${f}`);
  if (!THEMES.includes(c.theme)) err(id, `unknown theme "${c.theme}"`);
  if (!['less', 'more'].includes(c.pick)) err(id, `pick must be less|more`);
  if (!FORMATS.includes(c.fmt)) err(id, `unknown fmt "${c.fmt}"`);
  if (!/\*[^*]+\*/.test(c.q || '')) warn(id, 'question has no *emphasised* word');
  if (!Array.isArray(c.items)) { err(id, 'items missing'); continue; }
  if (c.items.length < 15 || c.items.length > 20) err(id, `${c.items.length} items (want 15–20)`);
  const names = new Set();
  for (const it of c.items) {
    if (!Array.isArray(it) || typeof it[0] !== 'string' || !Number.isFinite(it[1])) { err(id, `bad item ${JSON.stringify(it)}`); continue; }
    const key = it[0].toLowerCase();
    if (names.has(key)) err(id, `duplicate item "${it[0]}"`);
    names.add(key);
    if (it[2] !== undefined && typeof it[2] !== 'string') err(id, `note must be a string: ${it[0]}`);
  }
  // Neighbour gaps
  const sorted = [...c.items].sort((a, b) => a[1] - b[1]);
  for (let i = 1; i < sorted.length; i++) {
    const [an, av] = sorted[i - 1], [bn, bv] = sorted[i];
    if (c.minGap !== undefined) {
      if (bv - av < c.minGap - 1e-9) err(id, `"${an}" (${av}) and "${bn}" (${bv}) closer than minGap ${c.minGap}`);
    } else {
      if (av <= 0) { err(id, `non-positive value for "${an}" needs minGap instead of a ratio`); continue; }
      const r = (bv - av) / av, min = c.minRatio ?? 0.03;
      if (r < min - 1e-9) err(id, `"${an}" (${av}) and "${bn}" (${bv}) differ by ${(r * 100).toFixed(1)}% < ${(min * 100).toFixed(1)}%`);
    }
  }
}

// Ladder simulation
const report = [];
for (const c of CATEGORIES) {
  if (!Array.isArray(c.items) || c.items.length < 2) continue;
  const n = c.items.length;
  const order = rankOrder(c);
  const rankOf = new Map(order.map((idx, r) => [idx, r]));
  let taps = 0, misplaced = 0, minTaps = Infinity, newIsTarget = 0, steps = 0, sameSideRun = 0;
  for (let s = 0; s < SIMS; s++) {
    const seq = buildLadder(c, (hashStr(c.id) ^ Math.imul(s + 1, 2654435761)) >>> 0);
    const t = seq.length - 1;
    taps += t; minTaps = Math.min(minTaps, t);
    // Replay: the tapped (lower-rank) card must fill rung k−2; did the card already on screen win?
    let slots = [seq[0], seq[1]], longest = 0, run = 0, lastSide = -1;
    for (let k = 2; k <= seq.length; k++) {
      const side = rankOf.get(slots[0]) < rankOf.get(slots[1]) ? 0 : 1;
      if (rankOf.get(slots[side]) !== k - 2) misplaced++;
      run = side === lastSide ? run + 1 : 1; lastSide = side; longest = Math.max(longest, run);
      if (k === seq.length) break;
      slots[side] = seq[k];
      steps++;
      if (rankOf.get(seq[k]) < rankOf.get(slots[1 - side])) newIsTarget++;
    }
    sameSideRun = Math.max(sameSideRun, longest);
  }
  const avg = taps / SIMS;
  report.push({ id: c.id, n, avg, minTaps, newPct: steps ? newIsTarget / steps : 0, sameSideRun });
  if (misplaced) err(c.id, `${misplaced} taps put a card on the wrong rung`);
  if (minTaps !== n - 1) err(c.id, `some ladders only ${minTaps} taps of ${n - 1}`);
}

// Schedule
const days = Math.floor(CATEGORIES.length / PER_DAY);
for (let d = 0; d < days; d++) {
  const cats = CATEGORIES.slice(d * PER_DAY, d * PER_DAY + PER_DAY);
  const counts = {};
  cats.forEach(c => counts[c.theme] = (counts[c.theme] || 0) + 1);
  if (!counts.geo) err(`day ${d + 1}`, 'no geography category');
  for (const [t, k] of Object.entries(counts)) if (k > (t === 'geo' ? 2 : 1)) err(`day ${d + 1}`, `${k} ${t} categories`);
}
if (CATEGORIES.length % PER_DAY) warn('schedule', `${CATEGORIES.length % PER_DAY} categories left over (not a full day)`);

// Output
if (VERBOSE) {
  console.log('id                         items  avg taps  min  old wins   max same-side');
  for (const r of report) console.log(`${r.id.padEnd(26)} ${String(r.n).padStart(5)}  ${r.avg.toFixed(1).padStart(8)}  ${String(r.minTaps).padStart(3)}  ${(r.newPct * 100).toFixed(0).padStart(9)}%  ${String(r.sameSideRun).padStart(13)}`);
  console.log('');
}
const totalAvg = report.reduce((a, r) => a + r.avg, 0) / report.length;
const totalNew = report.reduce((a, r) => a + r.newPct, 0) / report.length;
console.log(`${CATEGORIES.length} categories → ${days} days. Avg perfect round ${totalAvg.toFixed(1)} taps; the card already on screen wins ${(totalNew * 100).toFixed(0)}% of the time.`);
const themeCounts = {};
CATEGORIES.forEach(c => themeCounts[c.theme] = (themeCounts[c.theme] || 0) + 1);
console.log('Themes: ' + Object.entries(themeCounts).map(([t, k]) => `${t} ${k}`).join(', '));
for (const w of warnings) console.log('WARN  ' + w);
for (const e of errors) console.log('ERROR ' + e);
if (errors.length) { console.log(`\n${errors.length} error(s).`); process.exit(1); }
console.log('OK');
