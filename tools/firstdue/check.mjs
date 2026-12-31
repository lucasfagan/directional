// First Due: how different kinds of driver do, over many towns.
//   node tools/firstdue/check.mjs [--days=60] [--from=1] [--verbose]
// Everyone always arrives. Expect the expert to be nearly spotless, an ordinary driver to file up to two forms, a first-timer to file
// one or two and miss a turn, and never touching the screen to be a disaster. Crashes cost PAPER seconds each, about what filling in
// the form takes. Two things have to say "yes": the horn opens every jam, and the way back after any missed turns is sound.
// And every town should have a clean way through at top speed, corners included, for a thumb that moves the engine 130 a second.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
const require = createRequire(import.meta.url), City = require('../../firstdue/city.js'), Engine = require('../../firstdue/engine.js'), Hose = require('../../firstdue/hose.js');
const PAPER = 5.5, DRIVERS = {
  expert: {}, ordinary: { react: 0.32, miss: 0.08, shake: 3, speed: 150, lost: 0.05 }, 'first time': { react: 0.5, miss: 0.25, shake: 7, speed: 95, lost: 0.15 }, 'first time, horn a lot': { react: 0.5, miss: 0.25, shake: 7, speed: 95, lost: 0.15, horn: 'often' }, 'all thumbs': { react: 0.7, miss: 0.45, shake: 9, speed: 75, lost: 0.35 },
  'never honks': { react: 0.32, miss: 0.08, shake: 3, speed: 150, lost: 0.05, horn: false }, 'hands off': { still: true, horn: false },
};
function run(d, o) {
  const c = City.makeCity(d), w = new Engine.World(c, { bare: true }), f = Engine.bot(w, { ...o, seed: d * 7 + 3 }); let desk = 0, scrapes = 0, near = 0; const hit = [];
  while (!w.done && w.t < 400) {
    if (desk > 0) { desk -= 1 / 60; w.truck.cool = 1.6; w.step({ stop: true }, true); } else w.step(f(), true);
    for (const e of w.events) { if (e.type === 'crash') { desk = PAPER; hit.push(`${w.legs.findLast(g => g.s0 - 60 < w.truck.s)?.theme}:${e.what}${e.car.wall ? '(wall)' : ''}`); } else if (e.type === 'scrape') scrapes++; else if (e.type === 'near') near++; } w.events.length = 0;
  }
  const par = Engine.parFor(c), fire = new Hose.Fire(c, w.t / par), h = Hose.bot(fire, { off: o.react > 0.4 ? 6 : o.react ? 4 : 1.5, react: 0.15 + (o.react || 0.1) / 2 }); while (!fire.done && fire.t < 90) fire.step(1 / 60, h(1 / 60), true);
  return { day: d + 1, ok: w.done === 'arrived', t: w.t, rel: w.t / par, crashes: w.crashes, misses: w.misses, total: w.t + fire.t, scrapes, near, honks: w.honks, hose: fire.t, len: w.len, legs: w.legs.map(g => `${g.parts.map(p => p.theme).join('+')} ${Math.round(g.s1 - g.s0)}`), hit, things: w.things.length };
}
// Honk at every solid jam, from far and near, in each lane, then stay in that lane. The horn has to open it every time.
function horn(d) {
  const c = City.makeCity(d), n = new Engine.World(c, { bare: true }).walls.length, bad = []; let tries = 0;
  for (let i = 0; i < n; i++) for (const far of [120, 300, 380, 470]) for (const lane of [-24, 0, 24]) {
    const w = new Engine.World(c, { bare: true }), t = w.truck, q = w.walls[i]; w.step({}, true); t.s = q.s - far; t.v = far < 150 ? 80 : 200; t.lat = t.want = lane; w.air = 1; for (const x of w.things) if (!x.wall && x.m < q.s) x.gone = true;
    w.step({ horn: true, want: lane }, true); let hit = false; for (let k = 0; k < 900 && t.s < q.end + 60 && !hit; k++) { w.events.length = 0; w.step({ want: lane }, true); hit = w.events.some(e => e.type === 'crash'); } tries++; if (hit) bad.push(`#${d + 1} from ${far}, lane ${lane}`);
  }
  return { tries, bad };
}
// Miss corners at random. Every street on the new way has to be open, the engine can never jump, nothing solid can be left where it's
// going, it can't come out shorter, and it always arrives.
function lost(d) {
  const c = City.makeCity(d), bad = []; let tries = 0, extra = []; const why = (q, k) => bad.push(`#${d + 1} try ${k}: ${q}`);
  for (let k = 0; k < 12; k++) {
    const w = new Engine.World(c), f = Engine.bot(w, { seed: k }), clean = w.len, t = w.truck, pick = new Map(); let r = (d + 1) * 7919 + k * 104729, said = new Set(); const rnd = () => (r = Math.imul(r ^ r >>> 15, 0x2C1B3C6D) + 0x9E3779B9 | 0, (r >>> 0) / 4294967296); tries++;
    while (!w.done && w.t < 300) {
      const i = f(), n = w.next(); if (n) { if (!pick.has(n.b)) pick.set(n.b, rnd() < (k < 4 ? 0.3 : k < 8 ? 0.6 : 0.9)); if (pick.get(n.b) && n.gap < 120) i.want = -n.turn * 24; } const x = t.x, y = t.y; w.step(t.cool > 1.5 ? { stop: true } : i, true);
      if (Math.hypot(t.x - x, t.y - y) > 9 && !said.has('jump')) { said.add('jump'); why(`jumps ${Math.hypot(t.x - x, t.y - y).toFixed(1)} at ${w.t.toFixed(1)}`, k); }
      if (w.events.some(e => e.type === 'missed')) {
        for (const g of w.legs) for (let q = 0; q < g.nodes.length - 1; q++) { const a = g.nodes[q].n, b = g.nodes[q + 1].n, s = a.segs[g.d]; if (!s || !s.on || s.closed || (s.a === a.id ? s.b : s.a) !== b.id) why('sends the engine down a closed street', k); }
        for (const g of w.legs) if (g.s1 - g.s0 < 25) why('a leg with no length', k); if (w.aside.some(o => w.inWay(o.x, o.y, w.turns.length - 1))) why('something left in the way', k); if (w.waiting.some(o => o.to < 40 && w.inWay(o.cx, o.cy, 0))) why('a waiting car in the way', k);
        const e = w.route.at(w.len)[0] - w.plan.pts.at(-1)[0], h = w.route.at(w.len)[1] - w.plan.pts.at(-1)[1]; if (Math.hypot(e, h) > 1) why('does not end at the fire', k); if (w.len < clean + 5) why('a short cut', k);
      } w.events.length = 0;
    }
    if (w.done !== 'arrived') why('never arrives', k); if (w.misses) extra.push((w.len - clean) / w.misses);
    // The same corners missed again from a saved run has to come out the same
    const z = new Engine.World(c, { bare: true }); z.resume({ turns: w.turns, s: w.len - 300, t: 1, crashes: 0, honks: 0 }); if (Math.abs(z.len - w.len) > 0.5) why('resumes somewhere else', k);
  }
  return { tries, bad, extra };
}
// Is there a clean line through the whole town, turning lanes included? Everything is met at its m, so this is a walk over (s, lat).
function clean(d) {
  const c = City.makeCity(d), w = new Engine.World(c, { bare: true }), out = {}, X = Array.from({ length: 60 }, (_, i) => i - 29.5), DS = 2, corners = w.route.bends.slice(1).map((b, k) => [b.s, w.legs[k].turn]);
  const B = w.things.filter(t => !t.wall).map(t => { const r = (25 + t.hl) / (1 - t.r); return [t.m - r, t.m + r, t.lat0, 8.5 + t.hw - 4, t]; });
  for (const speed of [90, 130, 215]) {
    let on = X.map(x => Math.abs(x) < 1), stuck = null; const reach = speed / Engine.TRUCK.top * DS; let give = 0;
    for (let q = 0; q < w.len && !stuck; q += DS) { give += reach; const n = Math.floor(give); give -= n; let next = on; for (let i = 0; i < n; i++) next = next.map((v, j) => v || next[j - 1] || next[j + 1]).map(Boolean);
      for (const [a, b, lat, half] of B) if (q > a && q < b) next = next.map((v, j) => v && Math.abs(X[j] - lat) > half); for (const [s, t] of corners) if (s >= q && s < q + DS) next = next.map((v, j) => v && X[j] * t > 11); if (!next.some(Boolean)) stuck = q; on = next; }
    out[speed] = stuck === null ? null : `#${d + 1} at ${stuck}, ${w.legs.findLast(g => g.s0 - 60 < stuck).theme}`;
  } return out;
}
if (!isMainThread) parentPort.on('message', j => { if (!j) process.exit(0); parentPort.postMessage(j.name === 'HORN' ? { name: 'HORN', r: horn(j.d) } : j.name === 'LOST' ? { name: 'LOST', r: lost(j.d) } : j.name === 'CLEAN' ? { name: 'CLEAN', r: clean(j.d) } : { name: j.name, r: run(j.d, DRIVERS[j.name]) }); });
else {
  const arg = (k, v) => { const a = process.argv.find(x => x.startsWith(`--${k}=`)); return a ? +a.split('=')[1] : v; }, days = arg('days', 60), from = arg('from', 1) - 1, jobs = [], all = {};
  for (let d = from; d < from + days; d++) { jobs.push({ d, name: 'HORN' }, { d, name: 'LOST' }, { d, name: 'CLEAN' }); for (const name in DRIVERS) jobs.push({ d, name }); }
  await Promise.all(Array.from({ length: Math.max(2, os.cpus().length - 2) }, () => new Promise((ok, no) => { const w = new Worker(fileURLToPath(import.meta.url)), next = () => w.postMessage(jobs.shift() || null); w.on('message', m => { (all[m.name] ||= []).push(m.r); next(); }); w.on('error', no); w.on('exit', ok); next(); })));
  const H = all.HORN, stuck = H.flatMap(h => h.bad); console.log(`the horn opens every jam: ${stuck.length ? 'NO, blocked in ' + stuck.length + ' of ' : 'yes, '}${H.reduce((n, h) => n + h.tries, 0)} tries${stuck.length ? '\n     ' + stuck.slice(0, 6).join('; ') : ''}`);
  const G = all.LOST, wrong = G.flatMap(h => h.bad), ex = G.flatMap(h => h.extra).sort((a, b) => a - b); console.log(`the way back is sound: ${wrong.length ? 'NO, ' + wrong.length + ' problems in ' : 'yes, '}${G.reduce((n, h) => n + h.tries, 0)} tries, ${Math.round(ex[0])}/${Math.round(ex[ex.length >> 1])}/${Math.round(ex.at(-1))} longer per miss${wrong.length ? '\n     ' + wrong.slice(0, 8).join('; ') : ''}`);
  for (const v of [90, 130, 215]) { const no = all.CLEAN.map(r => r[v]).filter(Boolean); console.log(`a clean way through at top speed, moving ${v} a second: ${all.CLEAN.length - no.length}/${all.CLEAN.length}${no.length ? '   ' + no.slice(0, 5).join('; ') : ''}`); }
  const at = (a, q) => a.sort((x, y) => x - y)[Math.floor(q * (a.length - 1))], X = all.expert, spread = f => [0, 0.5, 1].map(q => Math.round(at(X.map(f), q))).join('/');
  console.log(`route length ${spread(r => r.len)}  streets ${spread(r => r.legs.length)}  hazards ${spread(r => r.things)}`);
  for (const name in DRIVERS) { const A = all[name], ok = A.filter(r => r.ok); console.log(`${name.padEnd(24)} arrived ${ok.length}/${A.length}  drive ${at(ok.map(r => r.t), 0.5).toFixed(1)} s (${at(ok.map(r => r.t), 0.1).toFixed(0)}-${at(ok.map(r => r.t), 0.9).toFixed(0)})  crashes 0/1/2/3+ ${[0, 1, 2].map(k => A.filter(r => r.crashes === k).length).join('/')}/${A.filter(r => r.crashes > 2).length}  misses 0/1/2+ ${[0, 1].map(k => A.filter(r => r.misses === k).length).join('/')}/${A.filter(r => r.misses > 1).length}  scrapes ${at(A.map(r => r.scrapes), 0.5)}  close calls ${at(A.map(r => r.near), 0.5)}  honks ${at(A.map(r => r.honks), 0.5)}  hose ${at(ok.map(r => r.hose), 0.5).toFixed(1)}  all ${at(ok.map(r => r.total + 5), 0.5).toFixed(0)} s`); const n = {}; for (const r of A) for (const h of r.hit) n[h] = (n[h] || 0) + 1; if (A.some(r => r.hit.length)) console.log('     hit: ' + Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v}`).join(', ')); for (const r of A) if (!r.ok) console.log('   did not arrive: day', r.day); }
  if (process.argv.includes('--verbose')) for (const r of X) console.log(`#${r.day} ${Math.round(r.len)}: ${r.legs.join(', ')}${r.hit.length ? '  HIT ' + r.hit : ''}`);
}
