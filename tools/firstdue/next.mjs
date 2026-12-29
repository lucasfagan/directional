// The next version of First Due (firstdue/next/): how different kinds of driver do, over many towns.
//   node tools/firstdue/next.mjs [--days=60] [--from=1]
// Expect everyone to arrive, an expert's time/par near 0.95, and a clear order: expert, ordinary, slow, horn only, lazy.
// "Hard slowdowns" is the number to keep low: losing 40% of the speed behind something, which is what stop-and-go feels like.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
const require = createRequire(import.meta.url), City = require('../../firstdue/city.js'), Engine = require('../../firstdue/next/engine.js'), Hose = require('../../firstdue/next/hose.js');
const DRIVERS = {
  expert: {}, ordinary: { react: 0.35, slip: 0.15, map: false }, slow: { react: 0.6, slip: 0.35, map: false }, 'slow, no horn': { react: 0.8, slip: 0.5, map: false, horn: false },
  'horn only': { lazy: true, toot: true }, 'lazy (never moves over)': { lazy: true },
};
function lazy(w, o) {
  const nav = Engine.navigator(w.city, false);
  return () => { const p = w.truck, y = w.way; if (y && p.mode === 'street' && y.dist < 230) { const e = p.seg === w.city.fire.front.seg ? y.d : nav.best(y.node, y.d), need = [0, 1, 0, -1][(e - y.d + 4) % 4]; if (need) w.turnAt(need); else p.turn = 0; } return { horn: !!o.toot && w.air > 0.3 && w.cars.some(q => q.risk && Math.hypot(q.x - p.x, q.y - p.y) < 260) }; };
}
function run(d, o) {
  const c = City.makeCity(d), w = new Engine.World(c); w.warm(8); const f = o.lazy ? lazy(w, o) : Engine.bot(w, { ...o, seed: d * 7 + 3 }); let crashes = 0, drops = 0, hi = 0, held = 0, n = 0;
  while (!w.done && w.t < 200) { w.step(f(), true); n++; const t = w.truck; if (t.v > hi || t.mode !== 'street') hi = t.v; else if (hi > 90 && t.v < hi * 0.6 && !t.turn && w.why === 'car') { drops++; hi = t.v; } if (w.why === 'car' && t.v < 100) held++; for (const e of w.events) if (e.type === 'crash') crashes++; w.events.length = 0; }
  const par = Engine.parFor(c), fire = new Hose.Fire(c, w.t / par), h = Hose.bot(fire, { off: o.react > 0.5 ? 6 : o.react ? 4 : 1.5, react: 0.15 + (o.react || 0.1) / 2 }); while (!fire.done && fire.t < 90) fire.step(1 / 60, h(1 / 60), true);
  return { day: d + 1, ok: w.done === 'arrived', t: w.t, rel: w.t / par, crashes, drops, held: held / n, hose: fire.t };
}
if (!isMainThread) parentPort.on('message', j => { if (!j) process.exit(0); parentPort.postMessage({ name: j.name, r: run(j.d, DRIVERS[j.name]) }); });
else {
  const arg = (k, v) => { const a = process.argv.find(x => x.startsWith(`--${k}=`)); return a ? +a.split('=')[1] : v; }, days = arg('days', 60), from = arg('from', 1) - 1, jobs = [], all = {};
  for (let d = from; d < from + days; d++) for (const name in DRIVERS) jobs.push({ d, name });
  await Promise.all(Array.from({ length: Math.max(2, os.cpus().length - 2) }, () => new Promise((ok, no) => { const w = new Worker(fileURLToPath(import.meta.url)), next = () => w.postMessage(jobs.shift() || null); w.on('message', m => { (all[m.name] ||= []).push(m.r); next(); }); w.on('error', no); w.on('exit', ok); next(); })));
  const at = (a, q) => a.sort((x, y) => x - y)[Math.floor(q * (a.length - 1))];
  for (const name in DRIVERS) { const A = all[name], ok = A.filter(r => r.ok); console.log(`${name.padEnd(24)} arrived ${ok.length}/${A.length}  drive ${at(ok.map(r => r.t), 0.5).toFixed(1)} s  time/par ${at(ok.map(r => r.rel), 0.5).toFixed(2)} (${at(ok.map(r => r.rel), 0.1).toFixed(2)}-${at(ok.map(r => r.rel), 0.9).toFixed(2)})  no crash ${A.filter(r => !r.crashes).length}  hard slowdowns ${at(ok.map(r => r.drops), 0.5)}  held up ${Math.round(at(ok.map(r => r.held), 0.5) * 100)}%  hose ${at(ok.map(r => r.hose), 0.5).toFixed(1)} s`); for (const r of A) if (!r.ok) console.log('   did not arrive: day', r.day); }
}
