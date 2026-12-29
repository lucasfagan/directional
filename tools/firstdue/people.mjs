// How hard is First Due for a person? Drives many towns with a driver who reacts late, points roughly and only knows what's on screen.
// Usage: node tools/firstdue/people.mjs [--days=84] ["wheel=1" "react=0.36 wobble=0.15" ...]
// Each quoted argument is one kind of driver (see P for the settings); with none, it runs touch, laptop, clumsy and no-horn drivers.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url), root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function person(Engine, City, world, o) {
  const { city } = world, { look } = Engine.navigator(world), R = City.rngOf(o.seed || 1), { wrap, DT } = Engine, clamp = City.clamp;
  const gauss = () => { let s = 0; for (let i = 0; i < 6; i++) s += R.f(); return (s - 3) / 0.71; };
  const log = [], out = []; let tick = 0, corner = null, wob = 0, stuck = 0, back = 0, ang = null, horn = false, lastD = 0;
  const snap = a => { if (o.wheel) return a; if (o.keys) return Math.round(a / (Math.PI / 4)) * Math.PI / 4; const q = Math.round(a / (Math.PI / 2)) * Math.PI / 2, d = a - q, dead = 0.17, m = Math.PI / 4; return Math.abs(d) < dead ? q : q + Math.sign(d) * (Math.abs(d) - dead) / (m - dead) * m; };
  const past = []; let steer = 0;
  const wrapped = () => { const i = raw(), p = world.truck; if (!o.wheel) return { ...i, help: !!o.help }; past.push(p.a + p.w * 0.12); const a = past[Math.max(0, past.length - 1 - 5)]; if (tick % 6 === 1) { const e = i.ang === null ? 0 : wrap(i.ang - a); steer = Math.abs(e) > (steer ? 0.12 : 0.26) ? Math.sign(e) : 0; } return { wheel: true, gas: i.ang !== null, brake: i.ang === null, steer, horn: i.horn, help: !!o.help }; };
  const raw = () => {
    const p = world.truck, speed = Math.hypot(p.vx, p.vy);
    // what was on screen a moment ago
    log.push(tick % 3 ? null : [...world.cars, ...world.free, ...world.parkedGrid.near(p.x, p.y, Math.max(o.seeX, o.seeY), []).filter(c => !c.free)].filter(c => Math.abs(c.x - p.x) < o.seeX && Math.abs(c.y - p.y) < o.seeY).map(c => ({ x: c.x, y: c.y, L: c.L, W: c.W, a: c.a, vx: c.parked ? 0 : c.free ? c.vx : Math.cos(c.a) * c.v, vy: c.parked ? 0 : c.free ? c.vy : Math.sin(c.a) * c.v })));
    const late = Math.round(o.react / DT), seen = log[Math.max(0, Math.floor((log.length - 1 - late) / 3) * 3)] || [];
    if (tick++ % 6) return { ang, horn };
    if (tick % 18 === 1) wob = gauss() * o.wobble;
    stuck = speed < 12 ? stuck + 1 : 0;
    if (stuck > 9 && back <= 0) { back = 7 + R.i(0, 6); lastD = R.i(0, 3); stuck = 0; }
    if (back > 0) { back--; const L = look(p.x, p.y); const base = p.a + (R.yes(0.5) ? 0 : 0); ang = lastD === 0 && L[0] !== null ? L[1] * Math.PI / 2 : wrap(base + Math.PI + (lastD - 1.5) * 0.5); return { ang, horn }; }
    const L = look(p.x, p.y), h = City.placeAt(city, p.x, p.y);
    if (L[0] === null) { let b = null, bd = 1e9; for (const s of city.segs) if (s.on) { const x = s.axis === 1 ? clamp(p.x, s.lo, s.hi) : s.road.c, y = s.axis === 1 ? s.road.c : clamp(p.y, s.lo, s.hi), d = Math.hypot(x - p.x, y - p.y); if (d < bd) { bd = d; b = [x, y]; } } ang = snap(Math.atan2(b[1] - p.y, b[0] - p.x)); return { ang, horn }; }
    let d = L[1]; const s = h.seg;
    if (s && L[2] !== d && L[2] >= 0) {           // a corner coming up
      const node = city.nodes[(d < 2 ? s.b : s.a)], D = d === 0 ? node.x - p.x : d === 2 ? p.x - node.x : d === 1 ? node.y - p.y : p.y - node.y;
      if (!corner || corner.n !== node.id) corner = { n: node.id, off: gauss() * o.timing, ease: R.yes(o.ease) };
      const lead = o.l0 + speed * (o.l1 + corner.off);
      if (D < lead) d = L[2]; else if (corner.ease && speed > 150 && D < lead + speed * 0.45) { ang = null; return { ang, horn }; }
    }
    const base = d * Math.PI / 2, ca = Math.cos(base), sa = Math.sin(base);
    // sideways distance to the middle of the street being driven
    let lat = 0, half = 30; if (s && s.axis === (d % 2 ? 0 : 1)) { lat = d === 0 ? p.y - s.road.c : d === 2 ? s.road.c - p.y : d === 1 ? s.road.c - p.x : p.x - s.road.c; half = s.lanes === 2 ? 36 : 16; }
    let blocked = [], soon = 1e9;
    const range = Math.min(speed * 1.15 + 34, d % 2 ? o.seeY : o.seeX);
    for (const c of seen) {
      const x = c.x + c.vx * o.react + gauss() * 1.5 - p.x, y = c.y + c.vy * o.react + gauss() * 1.5 - p.y, cos = Math.abs(Math.cos(c.a - base)), sin = Math.sqrt(1 - cos * cos), hl = c.L / 2 * cos + c.W / 2 * sin, hw = c.L / 2 * sin + c.W / 2 * cos;
      const fwd = x * ca + y * sa, side = -x * sa + y * ca, tt = fwd / Math.max(50, speed), sv = -c.vx * sa + c.vy * ca, sd = side + sv * tt;
      if (fwd < 8 || fwd > range + 20) continue;
      blocked.push([Math.min(side, sd) - hw - o.pad, Math.max(side, sd) + hw + o.pad, fwd - hl - 25]);
    }
    const clear = off => { let g = 1e9; for (const [a, b, f] of blocked) if (off > a && off < b) g = Math.min(g, f); return g; };
    const now = clear(0); horn = o.horn && blocked.length > 0;
    let aim = Math.abs(lat) > 7 ? -lat : 0;
    if (now < range) {
      let best = null, bs = -1e9; for (let u = -half - lat; u <= half - lat; u += 6) { const g = Math.min(range, clear(u)), sc = g - Math.abs(u) * 1.1; if (sc > bs) { bs = sc; best = u; soon = g; } }
      aim = best; if (soon < speed * 0.42 && speed > 60) { ang = null; return { ang, horn }; }
    }
    ang = snap(wrap(base + clamp(aim / o.gain, -0.7, 0.7) + wob)); return { ang, horn };
  };
  return wrapped;
}

const P = { react: 0.27, wobble: 0.1, timing: 0.09, ease: 0.6, seeX: 245, seeY: 430, horn: 1, keys: 0, l0: 26, l1: 0.35, gain: 45, pad: 9.5, help: 1, wheel: 0 };
if (!isMainThread) {
  const City = require(path.join(root, 'firstdue/city.js')), Engine = require(path.join(root, 'firstdue/engine.js'));
  parentPort.on('message', job => { if (!job) process.exit(0); const { d, k, o } = job, city = City.makeCity(d), w = new Engine.World(city); w.warm(8); const drive = person(Engine, City, w, { ...o, seed: d * 7 + 3 }), cr = []; let sc = 0;
    while (!w.done && w.t < 150) { const i = drive(); w.step(i, true); for (const e of w.events) if (e.type === 'crash') cr.push(e.what); else if (e.type === 'scrape') sc++; w.events.length = 0; }
    const tot = w.t + cr.length * Engine.CRASH_S; parentPort.postMessage({ k, d, sky: city.cond.sky, par: city.par, t: w.t, done: w.done, cr, sc, tot, sv: w.done === 'arrived' ? Engine.savedFor(tot, city.par) : 0 }); });
} else (async () => {
  const args = process.argv.slice(2), n = (args.find(a => a.startsWith('--days=')) || '--days=84').split('=')[1], sets = args.filter(a => !a.startsWith('--')); if (!sets.length) sets.push('', 'wheel=1', 'react=0.36 wobble=0.15 timing=0.14 ease=0.4', 'horn=0');
  const jobs = [], all = sets.map(() => []); for (let d = 0; d < +n; d++) sets.forEach((s, k) => { const o = { ...P }; for (const a of s.split(' ').filter(Boolean)) { const [q, v] = a.split('='); o[q] = +v; } jobs.push({ d, k, o }); });
  await Promise.all([...Array(Math.max(2, os.cpus().length - 2))].map(() => new Promise((ok, no) => { const w = new Worker(fileURLToPath(import.meta.url)), next = () => w.postMessage(jobs.shift() || null); w.on('message', m => { all[m.k].push(m); next(); }); w.on('error', no); w.on('exit', ok); next(); })));
  const m = a => a.sort((x, y) => x - y)[a.length >> 1];
  sets.forEach((s, k) => { const A = all[k], ok = A.filter(r => r.done === 'arrived'), by = {}; for (const r of A) for (const x of r.cr) by[x] = (by[x] || 0) + 1; const car = Object.entries(by).filter(([x]) => !['building', 'tree', 'water', 'barrier', 'fence', 'train'].includes(x)).reduce((a, [, v]) => a + v, 0);
    console.log(`[${s || 'default'}] arrived ${ok.length}/${A.length}, out ${A.filter(r => r.done === 'wrecked').length}, late ${A.filter(r => !r.done).length} | crashes ${[0, 1, 2, 3, 4, 5].map(q => q + ':' + A.filter(r => r.cr.length === q).length).join(' ')} | total/par ${ok.length ? m(ok.map(r => r.tot / r.par)).toFixed(2) : '-'} | saved ${[5, 4, 3, 2, 1, 0].map(q => q + ':' + ok.filter(r => r.sv === q).length).join(' ')} | scrapes ${m(A.map(r => r.sc))} | hit cars ${car} building ${by.building || 0} tree ${by.tree || 0} train ${by.train || 0} | ${['clear', 'fog', 'rain', 'snow'].map(q => { const g = A.filter(r => r.sky === q); return `${q} ${g.filter(r => r.done === 'arrived').length}/${g.length}`; }).join(' ')}`); });
})();
