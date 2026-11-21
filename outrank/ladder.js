// Outrank ladder engine — shared by index.html and tools/outrank/validate.mjs.
// Changing anything here changes every past and future puzzle's card order.

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// Item indices in ladder order: rank 0 is the bottom rung (the `pick` end,
// e.g. the fewest people for "Which has *fewer* people?"), rank n−1 the top.
function rankOrder(cat) {
  const idx = cat.items.map((_, i) => i);
  const dir = cat.pick === 'less' ? 1 : -1;
  idx.sort((a, b) => dir * (cat.items[a][1] - cat.items[b][1]));
  return idx;
}

// The cards in the order they appear. The ladder is filled bottom to top,
// one rung per tap: the two cards on screen always include the item that
// belongs on the next empty rung, and the player taps it. It moves onto the
// rung, the other card stays, and the next card takes the empty slot:
//   • if the card that stayed belongs on the next rung, the new card can be
//     anything above it — it skips g free ranks, where g is geometric
//     (½ chance of 0, ¼ of 1, …), so the card that stayed wins next time;
//   • otherwise the new card is the item for the next rung (the new card wins).
// With a geometric gap, every tap is a fair coin between the card that stayed
// and the new one, whatever happened before. Every item fills its own rung,
// so a perfect round is n − 1 taps (the last card drops onto the top rung).
function buildLadder(cat, seed) {
  const rand = mulberry32(seed);
  const n = cat.items.length;
  const order = rankOrder(cat);
  const used = new Array(n).fill(false);
  const seq = [];
  const take = r => { used[r] = true; seq.push(r); };
  const gap = () => { let g = 0; while (rand() < 0.5) g++; return g; };
  // the g-th unused rank at or above `from` (or the highest unused one)
  const free = (from, g) => { let last = -1;
    for (let r = from; r < n; r++) if (!used[r]) { last = r; if (g-- === 0) return r; }
    return last; };
  take(0); take(free(1, gap()));
  let stay = seq[1];
  for (let k = 0; k < n - 2; k++) { // rung k is filled; `stay` remains on screen
    const next = stay === k + 1 ? free(k + 2, gap()) : k + 1;
    take(next);
    stay = Math.max(stay, next);
  }
  return seq.map(r => order[r]);
}

if (typeof module !== 'undefined') module.exports = { mulberry32, hashStr, rankOrder, buildLadder };
