// Validates shuttle/quotes.js and reports how even the laps are.
// Usage: node tools/shuttle/validate.mjs [--verbose]
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const QUOTES = require(path.join(root, 'shuttle/quotes.js'));
const E = require(path.join(root, 'shuttle/engine.js'));
const VERBOSE = process.argv.includes('--verbose');
const errors = [];

const SET = E.LEVELS * E.PER_TIER, sets = QUOTES.length / SET;
if (QUOTES.length % SET) errors.push(`${QUOTES.length} quotes is not a whole number of sets of ${SET}`);
if (E.SET_STARTS.length < sets) errors.push(`${sets} sets but only ${E.SET_STARTS.length} SET_STARTS`);
const lastStart = E.SET_STARTS[Math.min(sets, E.SET_STARTS.length) - 1];
const perTier = E.PER_TIER;
const seen = new Set();
for (const [text, author, work] of QUOTES) {
  if (!text || !author || !work) errors.push(`missing field: ${text}`);
  if (/[^\x20-\x7e]/.test(text)) errors.push(`non-ASCII: ${text}`);
  if (/ {2}|^ | $/.test(text)) errors.push(`stray space: ${text}`);
  if (seen.has(text)) errors.push(`duplicate: ${text}`);
  seen.add(text);
  const parts = E.splitQuote(text);
  if (parts.length !== E.LAPS_PER_LEVEL || parts.join(' ') !== text) errors.push(`bad split: ${text}`);
  const c = parts.map(E.effort), spread = Math.max(...c) / Math.min(...c);
  if (spread > 1.6) errors.push(`uneven split ${spread.toFixed(2)}: ${parts.join(' / ')}`);
}
const chars = QUOTES.reduce((s, q) => s + q[0].length, 0);
const mean = QUOTES.reduce((s, q) => s + E.effort(q[0]), 0) / chars;
if (Math.abs(mean - 1) > 0.02) errors.push(`mean effort per character is ${mean.toFixed(4)}, rescale EFFORT_SCALE`);

const days = [];
for (let d = 0; d < lastStart + perTier * (sets + 1); d++) {
  const laps = E.lapsForDay(QUOTES, d);
  const used = new Set(E.quotesForDay(QUOTES, d));
  if (used.size !== E.LEVELS) errors.push(`day ${d}: repeated quote`);
  const upTo = n => laps.filter(l => l.level <= n).reduce((s, l) => s + l.seconds, 0);
  days.push({ d: d + 1, to60: upTo(6), to78: upTo(9), to102: upTo(13), all: upTo(E.LEVELS) });
  if (VERBOSE && d >= lastStart && d < lastStart + perTier) {
    console.log(`\nDay ${d + 1}`);
    for (let L = 1; L <= E.LEVELS; L++) {
      const l = laps.filter(x => x.level === L);
      console.log(`  L${String(L).padEnd(2)} ${String(E.paceFor(L)).padStart(3)} wpm  ${l.map(x => x.seconds.toFixed(1)).join(' ')}s  ${l.map(x => x.text).join(' / ')}  (${l[0].quote[1]})`);
    }
  }
}
const rng = k => `${Math.min(...days.map(x => x[k])).toFixed(0)}-${Math.max(...days.map(x => x[k])).toFixed(0)}s`;
console.log(`\n${QUOTES.length} quotes in ${sets} set(s); newest set fresh from day ${lastStart + 1}. Mean effort per character ${mean.toFixed(4)}.`);
console.log(`Run length by day: through 60 wpm ${rng('to60')}, 78 wpm ${rng('to78')}, 102 wpm ${rng('to102')}, all ${rng('all')}`);
if (errors.length) { console.error(`\n${errors.length} error(s):\n` + errors.map(e => '  ' + e).join('\n')); process.exit(1); }
console.log('OK');
