// The next version of First Due (firstdue/next/): how different kinds of driver do, over many towns.
//   node tools/firstdue/next.mjs [--days=60] [--from=1]
// Expect everyone to arrive, an expert's time/par near 1.00, and a clear order: expert, ordinary, careless, no horn, never changes lane.
// Crashes cost PAPER seconds each, about what filling in the form takes. An ordinary driver should get through most towns with none or one.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
const require = createRequire(import.meta.url), City = require('../../firstdue/city.js'), Engine = require('../../firstdue/next/engine.js'), Hose = require('../../firstdue/next/hose.js');
const PAPER = 5.5, DRIVERS = {
  expert: {}, ordinary: { react: 0.35, slip: 0.12, map: false }, careless: { react: 0.55, slip: 0.3, map: false }, 'no horn': { react: 0.35, slip: 0.12, map: false, horn: false },
  'never changes lane': { stay: true, map: false },
};
function run(d, o) {
  const c = City.makeCity(d), w = new Engine.World(c); w.warm(8); const f = Engine.bot(w, { ...o, seed: d * 7 + 3 }); let crashes = 0, moves = 0, honks = 0, sum = 0, n = 0, desk = 0, was = false;
  while (!w.done && w.t < 240) {
    const spot = w.truck.spot, i = f(); if (i.horn && !was) honks++; was = i.horn; if (w.truck.spot !== spot) moves++;
    if (desk > 0) { desk -= 1 / 60; w.truck.cool = 1.6; w.step({ brake: true }, true); } else w.step(i, true);
    n++; sum += w.truck.v; for (const e of w.events) if (e.type === 'crash') { crashes++; desk = PAPER; } w.events.length = 0;
  }
  const par = Engine.parFor(c), fire = new Hose.Fire(c, w.t / par), h = Hose.bot(fire, { off: o.react > 0.5 ? 6 : o.react ? 4 : 1.5, react: 0.15 + (o.react || 0.1) / 2 }); while (!fire.done && fire.t < 90) fire.step(1 / 60, h(1 / 60), true);
  return { day: d + 1, ok: w.done === 'arrived', t: w.t, rel: w.t / par, crashes, moves, honks, v: sum / n, hose: fire.t };
}
if (!isMainThread) parentPort.on('message', j => { if (!j) process.exit(0); parentPort.postMessage({ name: j.name, r: run(j.d, DRIVERS[j.name]) }); });
else {
  const arg = (k, v) => { const a = process.argv.find(x => x.startsWith(`--${k}=`)); return a ? +a.split('=')[1] : v; }, days = arg('days', 60), from = arg('from', 1) - 1, jobs = [], all = {};
  for (let d = from; d < from + days; d++) for (const name in DRIVERS) jobs.push({ d, name });
  await Promise.all(Array.from({ length: Math.max(2, os.cpus().length - 2) }, () => new Promise((ok, no) => { const w = new Worker(fileURLToPath(import.meta.url)), next = () => w.postMessage(jobs.shift() || null); w.on('message', m => { (all[m.name] ||= []).push(m.r); next(); }); w.on('error', no); w.on('exit', ok); next(); })));
  const at = (a, q) => a.sort((x, y) => x - y)[Math.floor(q * (a.length - 1))];
  for (const name in DRIVERS) { const A = all[name], ok = A.filter(r => r.ok); console.log(`${name.padEnd(24)} arrived ${ok.length}/${A.length}  drive ${at(ok.map(r => r.t), 0.5).toFixed(1)} s  time/par ${at(ok.map(r => r.rel), 0.5).toFixed(2)} (${at(ok.map(r => r.rel), 0.1).toFixed(2)}-${at(ok.map(r => r.rel), 0.9).toFixed(2)})  crashes 0/1/2/3+ ${[0, 1, 2].map(k => A.filter(r => r.crashes === k).length).join('/')}/${A.filter(r => r.crashes > 2).length}  lane changes ${at(ok.map(r => r.moves), 0.5)}  honks ${at(ok.map(r => r.honks), 0.5)}  speed ${Math.round(at(ok.map(r => r.v), 0.5))}  hose ${at(ok.map(r => r.hose), 0.5).toFixed(1)} s`); for (const r of A) if (!r.ok) console.log('   did not arrive: day', r.day); }
}
