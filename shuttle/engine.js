// Shuttle: typing-effort model, lap splitting, pace schedule, daily quote picks.
// Shared by the page and tools/shuttle/validate.mjs. Changing any of this
// changes the beep times for every puzzle.

const LAPS_PER_LEVEL = 3;
const LEVELS         = 20;
const START_WPM      = 30;
const STEP_WPM       = 6;
const REACT_S        = 0.35;    // flat allowance per lap for reacting to the beep
const EFFORT_SCALE   = 0.9634;  // makes an average character in the pool cost exactly 1 (validator checks)

// ── Effort ─────────────────────────────────────────────────────
// Estimated cost of each keystroke on QWERTY, relative to an average one.
// Two phrases of the same length are not equally hard, so beeps are timed
// from this rather than from raw length.
const ROWS = ['`1234567890-=', 'qwertyuiop[]\\', "asdfghjkl;'", 'zxcvbnm,./'];
const SHIFTED = { '!': '1', '@': '2', '#': '3', '$': '4', '%': '5', '^': '6', '&': '7', '*': '8', '(': '9', ')': '0',
  '_': '-', '+': '=', ':': ';', '"': "'", '<': ',', '>': '.', '?': '/' };
const KEYS = {};
ROWS.forEach((row, r) => [...row].forEach((k, i) => {
  const col = r === 0 ? i - 1 : i;                      // number row sits one key left
  const f = col <= 0 ? 0 : col === 1 ? 1 : col === 2 ? 2 : col <= 4 ? 3 : col <= 6 ? 4 : col === 7 ? 5 : col === 8 ? 6 : 7;
  KEYS[k] = { row: r, finger: f, hand: f < 4 ? 0 : 1 };
}));

function keyOf(ch) {
  const low = ch.toLowerCase();
  const shift = low !== ch || ch in SHIFTED;
  return { k: KEYS[SHIFTED[ch] || low] || null, shift, id: SHIFTED[ch] || low };
}

function charCost(prev, ch) {
  if (ch === ' ') return 0.9;
  const { k, shift, id } = keyOf(ch);
  if (!k) return 2;
  let c = 1;
  if (k.row === 0) c += 0.6;
  else if (k.row === 1) c += 0.04;
  else if (k.row === 3) c += 0.14;
  if (k.finger === 0 || k.finger === 7) c += 0.18;      // pinkies
  if (!/[a-z]/i.test(ch)) c += 0.25;                    // punctuation
  if (shift) c += 0.9;
  if (prev && prev !== ' ') {
    const p = keyOf(prev);
    if (p.k) {
      if (p.id === id) c -= 0.1;                        // double letter
      else if (p.k.finger === k.finger) c += 0.4;       // same finger, different key
      else if (p.k.hand !== k.hand) c -= 0.1;           // alternating hands
    }
  }
  return c;
}

function effort(text) {
  let t = 0;
  for (let i = 0; i < text.length; i++) t += charCost(text[i - 1], text[i]);
  return t * EFFORT_SCALE;
}

// ── Pace ───────────────────────────────────────────────────────
const paceFor = level => START_WPM + (level - 1) * STEP_WPM;   // level is 1-based
// Standard WPM (5 characters a word), applied to effort instead of length.
const lapSeconds = (phrase, level) => REACT_S + effort(phrase) * 12 / paceFor(level);

// ── Splitting a quote into laps ────────────────────────────────
// Cut at word breaks so the laps cost as close to the same as possible,
// with a small nudge toward cutting after punctuation.
function splitQuote(text) {
  const words = text.split(' ');
  const n = words.length;
  const target = effort(text) / LAPS_PER_LEVEL;
  let best = null;
  for (let a = 1; a < n - 1; a++) for (let b = a + 1; b < n; b++) {
    const parts = [words.slice(0, a), words.slice(a, b), words.slice(b)].map(w => w.join(' '));
    let score = 0;
    parts.forEach((p, i) => {
      score += (effort(p) - target) ** 2;
      if (i < 2) {
        if (/[,.;:?!]$/.test(p)) score -= 5;
        if (/(^| )-$/.test(p)) score -= 5;
      }
      if (i && /^- /.test(p)) score += 100;             // don't start a lap on a dash
    });
    if (!best || score < best.score) best = { score, parts };
  }
  return best.parts;
}

// ── Daily set ──────────────────────────────────────────────────
// QUOTES is sets of 200: 20 tiers (one per level, rising effort) of PER_TIER quotes
// (one per day), so level N is about equally long every day. Set 1 started on day 0
// and keeps its original rotation until set 2 starts, so days already played never
// change. Each later set plays fresh from its SET_STARTS day for PER_TIER days; after
// that, every tier rotates through all started sets' quotes for that tier, each tier
// shifted differently so the mixes don't repeat.
const PER_TIER   = 10;
const SET_STARTS = [0, 23];     // day index each set starts (set 2: Dec 15, 2026)

function quotesForDay(quotes, d) {
  const setSize = LEVELS * PER_TIER, sets = Math.floor(quotes.length / setSize);
  let s = 0;
  while (s + 1 < sets && SET_STARTS[s + 1] !== undefined && d >= SET_STARTS[s + 1]) s++;
  if (s === 0) {                                        // set 1's original rotation
    const cycle = Math.floor(d / PER_TIER);
    return Array.from({ length: LEVELS }, (_, t) => quotes[t * PER_TIER + (d + cycle * (t * 3 + 1)) % PER_TIER]);
  }
  const k = d - SET_STARTS[s];
  if (k < PER_TIER) return Array.from({ length: LEVELS }, (_, t) => quotes[s * setSize + t * PER_TIER + k]);
  const j = k - PER_TIER, n = (s + 1) * PER_TIER, cycle = Math.floor(j / n);
  return Array.from({ length: LEVELS }, (_, t) => {
    const i = (j + cycle * (t * 3 + 1)) % n;
    return quotes[Math.floor(i / PER_TIER) * setSize + t * PER_TIER + i % PER_TIER];
  });
}

function lapsForDay(quotes, d) {
  const laps = [];
  quotesForDay(quotes, d).forEach((q, i) => {
    splitQuote(q[0]).forEach((text, k) => laps.push({ text, level: i + 1, part: k, quote: q, seconds: lapSeconds(text, i + 1) }));
  });
  return laps;
}

if (typeof module !== 'undefined') module.exports = { LAPS_PER_LEVEL, LEVELS, PER_TIER, SET_STARTS, START_WPM, STEP_WPM, REACT_S, EFFORT_SCALE, charCost, effort, paceFor, lapSeconds, splitQuote, quotesForDay, lapsForDay };
