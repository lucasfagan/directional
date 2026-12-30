// The next version of First Due (firstdue/next/): how different kinds of driver do, over many towns.
//   node tools/firstdue/next.mjs [--days=60] [--from=1] [--verbose]
// Everyone always arrives. Expect the expert to be nearly spotless, an ordinary driver to file none to two forms, and never touching
// the screen to be a disaster. Crashes cost PAPER seconds each, about what filling in the form takes.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
const require = createRequire(import.meta.url), City = require('../../firstdue/city.js'), Engine = require('../../firstdue/next/engine.js'), Hose = require('../../firstdue/next/hose.js');
const PAPER = 5.5, DRIVERS = {
  expert: {}, ordinary: { react: 0.32, miss: 0.08, shake: 3, speed: 150 }, 'first time': { react: 0.5, miss: 0.25, shake: 7, speed: 95 }, 'first time, horn a lot': { react: 0.5, miss: 0.25, shake: 7, speed: 95, horn: 'often' }, 'all thumbs': { react: 0.7, miss: 0.45, shake: 9, speed: 75 },
  'never honks': { react: 0.32, miss: 0.08, shake: 3, speed: 150, horn: false }, 'hands off': { still: true, horn: false },
};
function run(d, o) {
  const c = City.makeCity(d), w = new Engine.World(c, { bare: true }), f = Engine.bot(w, { ...o, seed: d * 7 + 3 }); let desk = 0, scrapes = 0, near = 0; const hit = [];
  while (!w.done && w.t < 400) {
    if (desk > 0) { desk -= 1 / 60; w.truck.cool = 1.6; w.step({ stop: true }, true); } else w.step(f(), true);
    for (const e of w.events) { if (e.type === 'crash') { desk = PAPER; hit.push(`${w.legs.findLast(g => g.s0 - 60 < w.truck.s)?.theme}:${e.what}${e.car.wall ? '(wall)' : ''}`); } else if (e.type === 'scrape') scrapes++; else if (e.type === 'near') near++; } w.events.length = 0;
  }
  const par = Engine.parFor(c), fire = new Hose.Fire(c, w.t / par), h = Hose.bot(fire, { off: o.react > 0.4 ? 6 : o.react ? 4 : 1.5, react: 0.15 + (o.react || 0.1) / 2 }); while (!fire.done && fire.t < 90) fire.step(1 / 60, h(1 / 60), true);
  return { day: d + 1, ok: w.done === 'arrived', t: w.t, rel: w.t / par, crashes: w.crashes, scrapes, near, honks: w.honks, hose: fire.t, len: w.len, legs: w.legs.map(g => `${g.parts.map(p => p.theme).join('+')} ${Math.round(g.s1 - g.s0)}`), hit, things: w.things.length };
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
if (!isMainThread) parentPort.on('message', j => { if (!j) process.exit(0); parentPort.postMessage(j.name === 'HORN' ? { name: 'HORN', r: horn(j.d) } : { name: j.name, r: run(j.d, DRIVERS[j.name]) }); });
else {
  const arg = (k, v) => { const a = process.argv.find(x => x.startsWith(`--${k}=`)); return a ? +a.split('=')[1] : v; }, days = arg('days', 60), from = arg('from', 1) - 1, jobs = [], all = {};
  for (let d = from; d < from + days; d++) { jobs.push({ d, name: 'HORN' }); for (const name in DRIVERS) jobs.push({ d, name }); }
  await Promise.all(Array.from({ length: Math.max(2, os.cpus().length - 2) }, () => new Promise((ok, no) => { const w = new Worker(fileURLToPath(import.meta.url)), next = () => w.postMessage(jobs.shift() || null); w.on('message', m => { (all[m.name] ||= []).push(m.r); next(); }); w.on('error', no); w.on('exit', ok); next(); })));
  const H = all.HORN, stuck = H.flatMap(h => h.bad); console.log(`the horn opens every jam: ${stuck.length ? 'NO, blocked in ' + stuck.length + ' of ' : 'yes, '}${H.reduce((n, h) => n + h.tries, 0)} tries${stuck.length ? '\n     ' + stuck.slice(0, 6).join('; ') : ''}`);
  const at = (a, q) => a.sort((x, y) => x - y)[Math.floor(q * (a.length - 1))], X = all.expert, spread = f => [0, 0.5, 1].map(q => Math.round(at(X.map(f), q))).join('/');
  console.log(`route length ${spread(r => r.len)}  streets ${spread(r => r.legs.length)}  hazards ${spread(r => r.things)}`);
  for (const name in DRIVERS) { const A = all[name], ok = A.filter(r => r.ok); console.log(`${name.padEnd(24)} arrived ${ok.length}/${A.length}  drive ${at(ok.map(r => r.t), 0.5).toFixed(1)} s (${at(ok.map(r => r.t), 0.1).toFixed(0)}-${at(ok.map(r => r.t), 0.9).toFixed(0)})  crashes 0/1/2/3+ ${[0, 1, 2].map(k => A.filter(r => r.crashes === k).length).join('/')}/${A.filter(r => r.crashes > 2).length}  scrapes ${at(A.map(r => r.scrapes), 0.5)}  close calls ${at(A.map(r => r.near), 0.5)}  honks ${at(A.map(r => r.honks), 0.5)}  hose ${at(ok.map(r => r.hose), 0.5).toFixed(1)} s`); const n = {}; for (const r of A) for (const h of r.hit) n[h] = (n[h] || 0) + 1; if (A.some(r => r.hit.length)) console.log('     hit: ' + Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v}`).join(', ')); for (const r of A) if (!r.ok) console.log('   did not arrive: day', r.day); }
  if (process.argv.includes('--verbose')) for (const r of X) console.log(`#${r.day} ${Math.round(r.len)}: ${r.legs.join(', ')}${r.hit.length ? '  HIT ' + r.hit : ''}`);
}
