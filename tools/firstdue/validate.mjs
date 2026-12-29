// Drives the test bot through First Due's towns and reports par, times and crashes.
// Usage: node tools/firstdue/validate.mjs [--days=60] [--from=1] [--skill=1] [--verbose]
// Days are split across CPU cores. Exits 1 if a town can't be built or its par is out of range.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (k, d) => { const a = process.argv.find(a => a.startsWith(`--${k}=`)); return a ? +a.split('=')[1] : d; };

if (!isMainThread) {
  const City = require(path.join(root, 'firstdue/city.js')), Engine = require(path.join(root, 'firstdue/engine.js'));
  for (const d of workerData.days) {
    try {
      const city = City.makeCity(d), w = new Engine.World(city); w.warm(8);
      const drive = Engine.bot(w, workerData.skill), crashes = []; let slowest = 0, still = 0;
      while (!w.done && w.t < 120) {
        w.step(drive(), true); const t = w.truck; still = Math.hypot(t.vx, t.vy) < 6 ? still + 1 : 0; slowest = Math.max(slowest, still);
        for (const e of w.events) if (e.type === 'crash') crashes.push(`${e.what}@${w.t.toFixed(1)}`); w.events.length = 0;
      }
      parentPort.postMessage({ d, town: city.town, sky: `${city.cond.sky}/${city.cond.time}`, grip: city.cond.grip, tries: city.tries, kind: city.fire.g.kind, par: city.par, t: w.t, done: w.done, crashes, still: slowest / 60, at: [Math.round(w.truck.x), Math.round(w.truck.y)] });
    } catch (e) { parentPort.postMessage({ d, error: e.stack }); }
  }
} else {
  const n = arg('days', 60), from = arg('from', 1) - 1, cores = Math.max(1, Math.min(14, os.cpus().length - 3)), all = [];
  const days = Array.from({ length: n }, (_, i) => from + i);
  await Promise.all(Array.from({ length: cores }, (_, c) => new Promise((ok, no) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { days: days.filter((_, i) => i % cores === c), skill: arg('skill', 1) } });
    w.on('message', m => all.push(m)); w.on('error', no); w.on('exit', ok);
  })));
  all.sort((a, b) => a.d - b.d);
  const errors = all.filter(r => r.error || r.par < 23 || r.par > 42);
  if (process.argv.includes('--verbose')) for (const r of all) console.log(r.error ? `#${r.d + 1} ${r.error}` : `#${r.d + 1} ${r.town} ${r.sky} ${r.kind} par ${r.par} time ${r.t.toFixed(1)} (${(r.t / r.par).toFixed(2)}) ${r.done || 'STUCK at ' + r.at} ${r.crashes.join(' ')}${r.still > 3 ? ` stood ${r.still.toFixed(0)}s` : ''}`);
  const ok = all.filter(r => r.done === 'arrived'), med = a => a.sort((x, y) => x - y)[a.length >> 1];
  console.log(`${all.length} towns: ${ok.length} arrived, ${all.filter(r => r.done === 'wrecked').length} wrecked, ${all.filter(r => !r.done && !r.error).length} stuck, ${errors.length} bad`);
  console.log(`median time/par ${med(ok.map(r => r.t / r.par)).toFixed(2)}, crashes per run ${(all.reduce((s, r) => s + (r.crashes || []).length, 0) / all.length).toFixed(2)}, clean runs ${ok.filter(r => !r.crashes.length).length}`);
  for (const sky of ['clear', 'fog', 'rain', 'snow']) { const g = all.filter(r => r.sky?.startsWith(sky)), a = g.filter(r => r.done === 'arrived').map(r => r.t / r.par).sort((x, y) => x - y), q = p => a.length ? a[Math.floor(p * a.length)].toFixed(2) : '-'; console.log(`  ${sky}: ${a.length}/${g.length} arrived, ${g.filter(r => r.done === 'arrived' && !r.crashes.length).length} clean, time/par ${q(0.1)} ${q(0.5)} ${q(0.75)} (10th, 50th, 75th percentile)`); }
  const what = {}; for (const r of all) for (const c of r.crashes || []) { const k = c.split('@')[0]; what[k] = (what[k] || 0) + 1; } console.log('crashed into', JSON.stringify(what));
  for (const e of errors) console.log('BAD', e.d + 1, e.error || `par ${e.par}`);
  process.exit(errors.length ? 1 : 0);
}
