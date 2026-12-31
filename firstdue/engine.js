// First Due: the drive. The officer has the route and calls the turns; the driver has to make them. The driver does two things:
// slide left and right across the road, and sound the horn. At a corner the officer has called, being on that side of the road
// (the blue lane) takes the turn, and anything else goes straight on. Then the officer works out a new way: see reroute().
//
// Everything on the route lives in route coordinates: s is how far along it is, lat how far right of the middle of the road.
// Every hazard is placed by where the engine will MEET it (m), and moves as a share of the engine's own movement. So everyone
// meets the same gaps, however fast they get there, and there's always a way through.
// No DOM: shared by the page and tools/firstdue/check.mjs.

const Engine = (() => {
  'use strict';
  const C = typeof City !== 'undefined' ? City : require('./city.js');
  const { DIRS, WALK, clamp, rngOf } = C;
  const TAU = Math.PI * 2, DT = 1 / 60, Q = Math.PI / 2, MPH = 0.235;
  const wrap = a => { a %= TAU; return a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a; };
  const lerp = (a, b, k) => a + (b - a) * k;

  // Clean driving builds speed, from base up to top over BUILD seconds
  const TRUCK = { L: 50, W: 17, base: 184, top: 254, accel: 135, corner: 116, ease: 175 }, BUILD = 18;
  const ROOM = 29.5, LANES = [-24, 0, 24];       // how far from the middle the engine can go; where things stand
  const SKIM = 4.5;                              // clip something by less than this and it's a scrape, not a crash
  const HORN = 370, JAM = 520, BLAST = 0.7, REFILL = 3.2;   // how far the horn carries, how long a blast lasts, seconds until the next one
  const SEE = 620, BEND = 40;                    // when hazards start moving; the radius of a turn
  const SIDE = 11, LATE = 26, STUBBORN = 3;      // how far over counts as the turning lane; how far past a corner you can still take it; misses in a row before the officer takes the wheel
  const AROUND = 300, BLUE = 330;                // a new way is at least this much longer than the old one; how long the blue lane is

  const KINDS = {                                // length, width, height
    sedan: [22, 11, 9], hatch: [19, 11, 9.5], suv: [24, 12, 11.5], pickup: [25, 12, 11], van: [27, 12, 14], taxi: [22, 11, 9],
    truck: [38, 14, 19], garbage: [38, 15, 19], bus: [54, 15, 18], police: [23, 11, 9],
    dig: [56, 20, 9], cart: [17, 15, 14], crates: [13, 13, 10], glass: [6, 34, 15], sofa: [10, 34, 10], ducks: [7, 30, 5],
  };
  const MIX = [['sedan', 30], ['hatch', 18], ['suv', 20], ['pickup', 10], ['van', 8], ['taxi', 9], ['truck', 5], ['garbage', 1.4], ['bus', 3], ['police', 1.2]];
  const PAINT = ['#e9e7e1', '#c9ccd0', '#3a3f47', '#2f5d9e', '#a8332c', '#7a8a94', '#d8d2c0', '#20242b', '#4b7a63', '#b9803a', '#6d5c8a', '#8fb3c9'];
  const VANS = ['#f4f2ec', '#d8a13a', '#4c7fb0', '#b0483c', '#6b8f5e'];
  const STILL = new Set(['dig', 'cart', 'crates', 'glass', 'sofa', 'ducks']);      // no engine, so the horn does nothing (except to ducks)

  // ── The route ──────────────────────────────────────────────────
  // One way to the fire for everybody: about a minute's worth of streets with four to six turns, none of them close together.
  const LONG = 7300, TURNS = 5;
  function pickRoute(city) {
    const F = city.fire.front, S = city.station.front, N = city.nodes, R = rngOf(city.seed ^ 0x2B0AD), open = s => s && s.on && !s.closed && s !== S.seg, far = (s, n) => s.a === n.id ? s.b : s.a; let best = null;
    // Cheapest way from any of the starts to a crossing (or to the fire, when to is null), keeping off the crossings in used
    const search = (starts, to, w, bend, used) => {
      const cost = new Float64Array(N.length * 4).fill(Infinity), prev = {}, heap = [], push = (c, id, p) => { if (c < cost[id]) { cost[id] = c; prev[id] = p; heap.push([c, id]); } }; let end = null; for (const id of starts) push(1, id, -1);
      while (heap.length) {
        let bi = 0; for (let i = 1; i < heap.length; i++) if (heap[i][0] < heap[bi][0]) bi = i;
        const [c, id] = heap.splice(bi, 1)[0]; if (c > cost[id]) continue; if (end && c >= end.c) break; const n = N[id >> 2], d = id & 3; if (to === n.id) { end = { c, id, d }; break; }
        for (let e = 0; e < 4; e++) { const s = n.segs[e]; if (!open(s) || e === (d + 2) % 4) continue; const t = c + (e === d ? 0 : bend); if (s === F.seg) { if (to === null && (!end || t < end.c)) end = { c: t, id, d: e }; continue; } const o = far(s, n); if (!used.has(o)) push(t + s.len * w[s.id] + 80, o * 4 + e, id); }
      }
      if (!end) return null; const ids = []; for (let id = end.id; id >= 0; id = prev[id]) ids.unshift(id); return { ids, d: end.d };
    };
    for (let k = 0; k < 420; k++) {
      const w = city.segs.map(() => R.n(0.6, 1.7)), bend = R.n(60, 520), plus = S.seg.axis === 0 ? 1 : 0, starts = R.yes(0.5) ? [S.seg.b * 4 + plus] : [S.seg.a * 4 + plus + 2], via = R.yes(0.8) ? R.i(0, N.length - 1) : null;
      let one = null; if (via !== null) { if (N[via].deg < 3 || !(one = search(starts, via, w, bend, new Set()))) continue; } const two = search(one ? [one.ids[one.ids.length - 1]] : starts, null, w, bend, new Set(one ? one.ids.slice(0, -1).map(i => i >> 2) : [])); if (!two) continue;
      const stops = one ? [...one.ids.slice(0, -1), ...two.ids] : two.ids; if (new Set(stops.map(i => i >> 2)).size < stops.length) continue;
      const st = city.station, goal = F.seg.axis === 1 ? [F.seg.lo + F.s, F.seg.road.c] : [F.seg.road.c, F.seg.lo + F.s], pts = [[st.x, st.y], [st.x, S.seg.road.c]], ds = [1, stops[0] & 3];
      stops.forEach((id, i) => { const n = N[id >> 2], out = i + 1 < stops.length ? stops[i + 1] & 3 : two.d; if (out !== (id & 3)) { pts.push([n.x, n.y]); ds.push(out); } }); pts.push(goal);
      const legs = []; for (let i = 1; i < pts.length - 1; i++) legs.push(Math.abs(pts[i + 1][0] - pts[i][0]) + Math.abs(pts[i + 1][1] - pts[i][1])); const all = legs.reduce((a, b) => a + b, 0);
      const past = stops.filter((id, i) => { const out = i + 1 < stops.length ? stops[i + 1] & 3 : two.d; return out !== (id & 3) && !open(N[id >> 2].segs[id & 3]); }).length;      // corners with no street straight on can't be missed
      const bad = past * 0.9 + Math.max(0, 780 - legs[0]) / 45 + Math.abs(all - LONG) / 700 + Math.abs(legs.length - 1 - TURNS) * 0.8 + legs.reduce((q, l) => q + Math.max(0, 900 - l) / 120 + Math.max(0, l - 1750) / 250, 0);
      if (!best || bad < best.bad) best = { bad, pts, ds, legs, all, stops: stops.map(i => N[i >> 2]) };
    }
    return best;
  }

  // Straights joined by quarter circles. at(s, lat) is where that is in town: [x, y, heading]
  function layPath(pts, ds) {
    const P = []; let s = 0; const legs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [fx, fy] = DIRS[ds[i]], full = Math.abs(pts[i + 1][0] - x0) + Math.abs(pts[i + 1][1] - y0), a = i ? BEND : 0, b = i < pts.length - 2 ? BEND : 0, len = full - a - b;
      P.push({ s, len, x: x0 + fx * a, y: y0 + fy * a, a: ds[i] * Q, fx, fy, r: 0 }); if (i) legs.push({ i: i - 1, s0: s, s1: s + len, x: x0, y: y0, d: ds[i], off: s - a }); s += len;
      if (b) { const t = (ds[i + 1] - ds[i] + 4) % 4 === 1 ? 1 : -1, l = BEND * Q; P.push({ s, len: l, x: pts[i + 1][0] - fx * BEND, y: pts[i + 1][1] - fy * BEND, a: ds[i] * Q, fx, fy, r: BEND, t }); s += l; }
    }
    let last = 0;
    const at = (q, lat = 0) => {
      while (last > 0 && P[last].s > q) last--; while (last < P.length - 1 && P[last].s + P[last].len < q) last++; const p = P[last], u = q - p.s;
      if (!p.r) return [p.x + p.fx * u - p.fy * lat, p.y + p.fy * u + p.fx * lat, p.a];
      const a = p.a + p.t * u / p.r, k = lat - p.r * p.t, rx = -p.fy * p.r * p.t, ry = p.fx * p.r * p.t; return [p.x + rx - Math.sin(a) * k, p.y + ry + Math.cos(a) * k, a];
    };
    return { P, len: s, legs, at, bends: P.filter(p => p.r) };
  }

  // ── What's on each street ──────────────────────────────────────
  // Every street between two turns has its own problem. k runs from 0 (the first street) to 1 (the last).
  // How hard it is. g0 and g1: road between one thing and the next, on the first street and the last. tail: clear road before a
  // corner, to get across in. last: how often the last thing before a corner stands in the turning lane. easy: how long it starts gently.
  const D = { g0: 226, g1: 130, tail: 92, dense: 0.34, easy: 440, last: 0.75 };
  const THEMES = ['queue', 'works', 'oncoming', 'vans', 'market', 'traffic'];
  // extra: the legs of a detour, which only ever get a little ordinary traffic
  function fillStreets(world, extra) {
    const { city } = world, legs = extra || world.legs, R = rngOf(city.seed ^ 0x57EE7 ^ (extra ? Math.imul(world.turns.length + 1, 7919) : 0)), gags = R.shuffle(['glass', 'ducks', 'sofa', 'back']), list = [], walls = []; let id = extra ? 1000 * (world.turns.length + 1) : 0;
    const add = (kind, m, lat, o = {}) => {
      const [L, W, H] = KINDS[kind], cross = o.cross, c = { id: id++, kind, L, W, H, m, lat0: lat, r: 0.16, da: 0, seed: R.i(0, 255), col: '', off: 0, offT: 0, wait: 0, still: STILL.has(kind), hl: L / 2, hw: W / 2, v: 0, free: false, blast: 0, ...o };
      c.col = kind === 'taxi' ? '#efb82e' : kind === 'police' ? '#eef0f2' : kind === 'garbage' ? '#5d8a55' : kind === 'bus' ? R.pick(['#c4a02f', '#3f7fae', '#c04a3f']) : kind === 'van' || kind === 'truck' ? R.pick(VANS) : R.pick(PAINT);
      if (cross && !c.still) { c.hl = W / 2; c.hw = L / 2; } if (c.still) c.r = 0; list.push(c); return c;
    };
    const order = R.shuffle(THEMES.slice()); if (order.indexOf('queue') > 1) { order.splice(order.indexOf('queue'), 1); order.splice(R.i(0, 1), 0, 'queue'); }      // the horn gets its first real job early on
    // One problem per street. A very long street gets two, and one that's over in a moment gets none of its own.
    const parts = [], tight = ['queue', 'market', 'vans']; let easy = 0;
    if (extra) { for (const g of legs) if (g.s1 - g.s0 > 520) parts.push({ g, from: g.s0 + 250, to: g.s1 - 200, theme: 'traffic', light: true }); easy = 1e4; }
    else for (const g of legs) { const from = g.s0 + (g.i ? 265 : 360), to = g.i === legs.length - 1 ? g.s1 - 250 : g.s1 - D.tail, cut = to - from > 1650 ? 2 : 1; for (let q = 0; q < cut; q++) parts.push({ g, from: from + (to - from) * q / cut + (q ? 190 : 0), to: from + (to - from) * (q + 1) / cut }); }
    if (!extra) for (const p of parts) { if (easy < D.easy) { p.theme = 'easy'; easy += Math.max(0, p.to - p.from); continue; } if (p.to - p.from < 260) { p.theme = 'traffic'; continue; } if (!order.length) order.push(...R.shuffle(THEMES.slice())); let j = 0; if (p.g.bridge) { j = order.findIndex(t => !tight.includes(t)); if (j < 0) { p.theme = 'traffic'; continue; } } p.theme = order.splice(j, 1)[0]; }
    parts.forEach((part, i) => {
      const { g, theme } = part, k = !extra && parts.length > 1 ? i / (parts.length - 1) : 0, end = part.to; let m = part.from, was = [0, 1, 2], prevFree = null; if (!g.theme || part.theme !== 'easy') g.theme = theme; (g.parts ||= []).push(part);
      const car = () => R.weigh(MIX), small = () => R.weigh(MIX.slice(0, 4)), gap = () => lerp(D.g0, D.g1, k) * R.n(0.94, 1.12);
      // Keep clear of the railway, and keep things that don't move out of the crossings
      const fit = still => { for (let again = true; again;) { again = false; if (g.rail && Math.abs(m - g.rail) < 125) { m = g.rail + 126; again = true; } if (still) for (const n of g.nodes) if (Math.abs(m - n.s) < n.half + 38) { m = n.s + n.half + 39; again = true; } } return m < end; };
      // Which of the three to block, so there's always a way through, and usually a reason to move
      const pick = n => {
        const sets = n === 1 ? [[0], [1], [2]] : [[0, 1], [1, 2], [0, 2]], home = g.turn && !extra && end - m < 210 && R.yes(D.last) ? 1 + g.turn : -1, ok = sets.filter(q => { const free = [0, 1, 2].filter(x => !q.includes(x)); return free.some(f => was.some(p => Math.abs(p - f) < 2)); });
        const c = R.weigh(ok.map(q => [q, (prevFree !== null && q.includes(prevFree) ? 4 : 1) * (home < 0 ? 1 : q.includes(home) ? 8 : 1)])), free = [0, 1, 2].filter(x => !c.includes(x)); was = free; prevFree = R.pick(free); return c;
      };
      const next = () => { m += gap(); };
      const row = (q, kind, o) => q.forEach((x, j) => { const c = add(typeof kind === 'function' ? kind() : kind, m + (j ? R.n(-13, 13) : 0), LANES[x] + R.n(-1.5, 1.5) + (x - 1) * 1.5, o); if (c.kind === 'bus' && q.length > 1) { Object.assign(c, { kind: 'van', L: 27, W: 12, H: 14, hl: 13.5, hw: 6, col: R.pick(VANS) }); } });
      const traffic = (to, dense = D.dense + 0.6 * k) => { while (m < to && fit(false)) { row(pick(R.yes(dense) ? 2 : 1), car); next(); } };
      const wall = () => {
        m += 90; if (!fit(true) || m + 130 > end) return false; const w = { id: walls.length, s: m, cars: [], open: 0, honked: false, called: false }, deep = R.i(2, 3);
        for (let y = 0; y < deep; y++) for (let x = 0; x < 3; x++) { const c = add(small(), m + y * 34 + R.n(-3, 3), LANES[x] + R.n(-1, 1), { r: 0.03, wall: w }); c.wait = y * 0.10; w.cars.push(c); }
        w.end = m + deep * 34; walls.push(w); m = w.end + 230; was = [0, 1, 2]; prevFree = null; return true;
      };
      const crosser = kind => {                  // something slow, on its way across. Go round behind it.
        if (!fit(true)) return; const q = R.yes(0.5) ? 1 : -1;
        if (kind === 'back') add('truck', m, 23, { da: Q, cross: true, r: 0, slide: [0.05, 1], back: true }); else add(kind, m, q * 12.5, { cross: true, da: q > 0 ? 0 : Math.PI, dir: q, slide: [0.112, q] });
        was = kind === 'back' ? [0] : [q > 0 ? 0 : 2]; prevFree = was[0]; m += gap() + 45;
      };
      if (theme === 'easy') { row([1], small); prevFree = 2; m += 300; if (fit(false)) { row([2, 1], small); was = [0]; prevFree = 0; m += 290; } traffic(end, 0.1); }
      if (part.light) traffic(end, 0); else if (theme === 'traffic') { const half = m + (end - m) * 0.5; traffic(half); if (gags.length) crosser(gags.pop()); traffic(end); }
      if (theme === 'queue') { row(pick(1), car); m += 170; wall(); const n = m; traffic(end - n > 760 ? n + 260 : end); if (end - n > 760 && wall()) traffic(end); }
      if (theme === 'works') { let q = R.i(0, 1); while (fit(true)) { const two = R.yes(0.45 + 0.4 * k), z = two ? (q ? [1, 2] : [0, 1]) : [1]; row(z, 'dig'); if (z.length === 2) list[list.length - 1].m = list[list.length - 2].m; was = [0, 1, 2].filter(x => !z.includes(x)); q = 1 - q; m += gap() + 62; } }
      if (theme === 'oncoming') {                // the left side comes at you, the other two are ordinary traffic, and never both blocked
        let u = m + 60; while (u < end - 30) { if (!(g.rail && Math.abs(u - g.rail) < 125)) add(car(), u, LANES[0] - 1.5 + R.n(-1.5, 1.5), { r: -0.42, da: Math.PI }); u += lerp(250, 150, k) * R.n(0.7, 1.35); }
        let q = R.i(1, 2); while (fit(false)) { row([q], car); q = R.yes(0.78) ? 3 - q : q; m += gap() * 0.94; }
      }
      if (theme === 'vans') { const half = m + (end - m) * 0.45; let gag = true; while (fit(true)) { if (gag && m > half && gags.length) { gag = false; crosser(gags.pop()); continue; } row(R.yes(0.35 + 0.35 * k) ? R.pick([[0, 1], [1, 2], [0, 2]]) : pick(1), () => R.weigh([['van', 6], ['truck', 4], ['pickup', 1]]), { r: 0, parked2: true }); m += gap(); } }
      if (theme === 'market') { const half = m + (end - m) * 0.5; let gag = true; while (fit(true)) { if (gag && m > half && gags.length) { gag = false; crosser(gags.pop()); continue; } row(pick(R.yes(0.35 + 0.4 * k) ? 2 : 1), () => R.yes(0.7) ? 'cart' : 'crates'); m += gap() * 0.92; } }
    });
    return { list, walls };
  }

  // ── The town ───────────────────────────────────────────────────
  class Grid {                                   // spatial hash for things that stay put
    constructor(size) { this.size = size; this.m = new Map(); this.tick = 0; }
    key(i, j) { return (i + 512) * 4096 + j + 512; }
    add(o, x, y) { const z = this.size, k = this.key(Math.floor(x / z), Math.floor(y / z)); let a = this.m.get(k); if (!a) this.m.set(k, a = []); a.push(o); }
    near(x, y, r, out) { const z = this.size; out.length = 0; for (let i = Math.floor((x - r) / z); i <= Math.floor((x + r) / z); i++) for (let j = Math.floor((y - r) / z); j <= Math.floor((y + r) / z); j++) { const a = this.m.get(this.key(i, j)); if (a) for (const o of a) out.push(o); } return out; }
  }

  class World {
    constructor(city, o = {}) {
      this.city = city; this.time = 0; this.t = 0; this.events = []; this.crashes = 0; this.honks = 0; this.knocked = 0; this.top = 0; this.done = null; this.air = 1; this.blast = 0; this.flow = 0; this.live = false; this.here = { road: true };
      this.grip = 1 - (1 - city.cond.grip) * 0.75; const route = pickRoute(city), R = this.R = rngOf(city.seed ^ 0x51ED); this.mid = city.segs.map(() => 1);
      this.plan = this.first = { pts: route.pts, ds: route.ds }; this.turns = []; this.misses = 0; this.row = 0; this.grab = false; this.survey(); this.legs.forEach((g, i) => { g.o = i; }); if (this.legs[0].s1 < 480) this.route.bends[1].auto = true;      // auto: a corner right outside the station is the officer's. turns: what happened at each corner so far, 1 made and 0 missed
      const { list, walls } = fillStreets(this); this.things = list; this.walls = walls; this.free = []; this.aside = []; this.upset = []; this.scratch = [];
      this.truck = { x: 0, y: 0, a: 0, vx: 0, vy: 0, v: 0, s: 0, lat: 0, latV: 0, want: 0, cool: 0, scrape: 0, slip: 0, braking: false, horn: false, jx: 0, jy: 0, ja: 0 };
      this.cars = []; this.parkedGrid = new Grid(120); this.props = new Grid(120); this.people = []; this.scatter = city.flocks.map(f => ({ ...f, up: 0 })); this.bare = !!o.bare; this.waiting = []; this.dressed = new Set();
      if (!o.bare) this.dress();
      this.gates = city.segs.filter(s => s.on && s.railAt >= 0).map(s => ({ seg: s, down: 0, broken: false })); this.trains = []; this.rails = this.legs.filter(g => g.rail).map(g => this.railAt(g, R.yes(0.5) ? 1 : -1));
      this.calls = this.script(); this.said = 0; for (const c of this.things) this.pose(c); this.stepTruck({}, true);
    }
    railAt(g, dir) { return { s: g.rail, gate: this.gates.find(q => q.seg === g.railSeg), u: 0, on: false, dir, n: g.i + this.turns.length * 50, at: g.d % 2 ? g.x : g.y }; }

    // Lay the path for the plan, and see what each leg runs over: crossings, the railway, a bridge
    survey() {
      const { city, plan } = this; this.route = layPath(plan.pts, plan.ds); const legs = this.legs = this.route.legs; this.len = this.route.len; const roads = d => d % 2 ? city.V : city.H, onRoute = this.onRoute = new Map();
      for (const g of legs) {
        const h = g.d % 2 === 0, at = h ? g.y : g.x; g.road = roads(g.d).reduce((a, b) => Math.abs(b.c - at) < Math.abs(a.c - at) ? b : a); g.half = g.road.half; g.nodes = []; g.turn = 0;
        const along = v => (v - (h ? g.x : g.y)) * (h ? DIRS[g.d][0] : DIRS[g.d][1]) + g.off, inside = q => q > g.s0 - 60 && q < g.s1 + 60;
        for (const n of city.nodes) if (Math.abs((h ? n.y : n.x) - g.road.c) < 1) { const q = along(h ? n.x : n.y); if (inside(q)) { g.nodes.push({ n, s: q, half: h ? n.hx : n.hy }); onRoute.set(n, onRoute.get(n) || g.d % 2); } } g.nodes.sort((a, b) => a.s - b.s);
        for (const s of city.segs) if (s.on && s.road === g.road) { const q = along((s.lo + s.hi) / 2); if (q < g.s0 - 20 || q > g.s1 + 20) continue; if (s.bridge) g.bridge = [Math.min(along(s.lo), along(s.hi)), Math.max(along(s.lo), along(s.hi))]; if (s.railAt >= 0) { g.rail = along(s.lo + s.railAt); g.railSeg = s; } }
      }
      legs.forEach((g, i) => { if (legs[i + 1]) g.turn = (legs[i + 1].d - g.d + 4) % 4 === 1 ? 1 : -1; });
    }

    // ── Corners ──────────────────────────────────────────────────
    // The next one: { b: the bend, k: the leg it ends, gap, turn, road, lined: in the lane for it, blocks: crossings before it }, or null on the last street
    next() {
      const p = this.truck; for (let k = 0; k < this.legs.length - 1; k++) { const b = this.route.bends[k + 1]; if (b.ok || p.s >= b.s + b.len) continue; const g = this.legs[k]; return { b, k, gap: b.s - p.s, turn: b.t, road: this.legs[k + 1].road.name, lined: this.grab || !!b.auto || b.t * p.want > SIDE && b.t * p.lat > 2, blocks: g.nodes.filter(c => c.s > p.s + 20 && c.s < b.s - 20).length }; } return null;
    }
    corner() {
      const p = this.truck, n = this.next(); if (!n || n.gap > 0) return; const { b, k } = n, turn = how => {
        // A late one starts from where the engine is, and settles onto the curve
        const [x, y] = this.where(b), [u, v, a] = this.route.at(p.s, p.lat); p.jx = x - u; p.jy = y - v; p.ja = wrap(b.a - a); b.ok = true; this.turns.push(1); this.row = 0; if (!this.legs[k + 1].detour) this.grab = false; this.events.push({ type: how, turn: b.t });
      };
      if (n.lined) return turn('turned'); if (-n.gap < LATE) return;
      if (this.row < STUBBORN && this.reroute(k)) { this.row++; this.misses++; this.turns.push(0); const q = this.next(); this.events.push({ type: 'missed', turn: b.t, leg: this.legs[k].o, next: q }); return; }
      const enough = this.row >= STUBBORN; p.v = Math.min(p.v, 62); this.flow = 0; if (enough) this.grab = true; turn('forced'); this.events[this.events.length - 1].grab = enough;      // no road that way, or the officer has had enough and drives until you're back on the route
    }
    // Straight on past a bend: where the engine is while it hasn't turned yet
    where(b) { const p = this.truck, [x, y] = this.route.at(b.s, p.lat), u = p.s - b.s; return [x + b.fx * u, y + b.fy * u]; }
    straight(k) { const [x, y] = this.plan.pts[k + 2], n = this.city.nodes.find(n => Math.abs(n.x - x) < 1 && Math.abs(n.y - y) < 1), s = n && n.segs[this.plan.ds[k + 1]]; return s && s.on && !s.closed && s !== this.city.station.front.seg ? n : null; }

    // Missed the corner at the end of leg k. Find the cheapest way from the next crossing back onto the old route, or into the
    // fire's own street from another side. It always costs something, so a miss is never a short cut. Depends only on the town and
    // which corners were missed, so everyone who goes wrong in the same place gets the same way back.
    reroute(k) {
      const { city, plan, legs, len } = this, N = city.nodes, S = city.station.front.seg, F = city.fire.front, n0 = this.straight(k); if (!n0) return false;
      const d0 = plan.ds[k + 1], b = this.route.bends[k + 1], open = s => s && s.on && !s.closed && s !== S, farOf = (s, n) => s.a === n.id ? s.b : s.a, bend = 190, left = len - b.s - BEND, joins = new Map();
      for (const g of legs) if (g.i > k) for (const c of g.nodes) if (c.s < g.s1 - 5 || g.i === legs.length - 1 && c.s < g.s1) { if (!joins.has(c.n.id)) joins.set(c.n.id, []); joins.get(c.n.id).push({ g, s: c.s, rem: len - c.s }); }
      const cost = new Float64Array(N.length * 4).fill(Infinity), far = new Float64Array(N.length * 4), prev = {}, heap = [], push = (c, l, id, p) => { if (c < cost[id]) { cost[id] = c; far[id] = l; prev[id] = p; heap.push([c, id]); } }; let best = null;
      const offer = (c, l, o) => { const v = c + (l < left + AROUND ? 5000 + (left + AROUND - l) : 0); if (!best || v < best.v) best = { v, ...o }; };
      const go = (id, e) => { const n = N[id >> 2], s = n.segs[e], turn = e === (id & 3) ? 0 : bend; if (s === F.seg) { const w = s.axis === 1 ? n.x : n.y, l = Math.abs(s.lo + F.s - w); offer(cost[id] + turn + l, far[id] + l, { id, d: e }); return; } const l = s.len + 80; push(cost[id] + turn + l + (s.railAt >= 0 ? 400 : 0), far[id] + l, farOf(s, n) * 4 + e, id); };
      const start = n0.id * 4 + d0; cost[start] = 0; prev[start] = -1; go(start, d0); cost[start] = -1;
      while (heap.length) {
        let bi = 0; for (let i = 1; i < heap.length; i++) if (heap[i][0] < heap[bi][0]) bi = i; const [c, id] = heap.splice(bi, 1)[0]; if (c > cost[id]) continue; if (best && c > best.v) break; const n = N[id >> 2], d = id & 3;
        for (const j of joins.get(n.id) || []) if (d !== (j.g.d + 2) % 4) offer(c + (d === j.g.d ? 0 : bend) + j.rem, far[id] + j.rem, { id, d: j.g.d, j });
        for (let e = 0; e < 4; e++) if (e !== (d + 2) % 4 && open(n.segs[e])) go(id, e);
      }
      if (!best) return false; const ids = []; for (let id = best.id; id >= 0 && id !== start; id = prev[id]) ids.unshift(id);
      const pts = plan.pts.slice(0, k + 2), ds = plan.ds.slice(0, k + 2), stops = ids.length ? ids : [start]; stops.forEach((id, i) => { const out = i + 1 < stops.length ? stops[i + 1] & 3 : best.d; if (out !== (id & 3)) { const n = N[id >> 2]; pts.push([n.x, n.y]); ds.push(out); } });
      const j = best.j, from = pts.length - 2; if (j) { pts.push(...plan.pts.slice(j.g.i + 2)); ds.push(...plan.ds.slice(j.g.i + 2)); } else pts.push(plan.pts[plan.pts.length - 1]);

      // Same streets behind, new ones to get back, then the old ones again, further along
      const cut = b.s + 1, old = legs, was = this.route.bends; this.plan = { pts, ds }; this.survey(); const shift = this.len - len, keep = j ? j.s + BEND + 215 : Infinity;
      this.legs.forEach((g, i) => { const same = i <= k ? old[i] : j && i >= from ? old[j.g.i + i - from] : null; g.o = same ? same.o : old[k].o; g.theme = same ? same.theme : 'easy'; g.parts = same ? same.parts : []; g.fresh = i > k && !same; g.detour = g.fresh || !!same && !!same.detour; }); this.route.bends.forEach((q, i) => { if (i <= k) q.ok = was[i].ok; });
      const things = [], walls = []; for (const w of this.walls) if (w.s < cut) walls.push(w); else if (w.s > keep) { w.s += shift; w.end += shift; walls.push(w); } else w.lost = true;
      for (const c of this.things) { if (c.m < cut) things.push(c); else if (c.wall ? !c.wall.lost : c.m > keep) { c.m += shift; things.push(c); } else if (!c.free && !c.gone && c.x !== undefined) { c.gap = -1; c.v = 0; this.aside.push(c); } }
      const more = fillStreets(this, this.legs.filter(g => g.fresh)); this.walls = walls; this.things = [...things, ...more.list]; for (const c of more.list) this.pose(c);
      this.aside = this.aside.filter(c => !this.inWay(c.x, c.y, k));
      const p = this.truck; this.rails = [...this.rails.filter(r => r.s < cut), ...this.rails.filter(r => j && r.s > j.s).map(r => Object.assign(r, { s: r.s + shift }))]; for (const g of this.legs) if (g.rail > cut && (g.i === k || g.fresh || g.i === from) && g.rail > p.s + 900 && !this.rails.some(r => Math.abs(r.s - g.rail) < 5)) this.rails.push(this.railAt(g, 1));
      this.calls = this.script().filter(c => c.s > p.s); this.said = 0; if (!this.bare) this.sides(); return true;
    }
    inWay(x, y, k = 0, past = 0) { return this.legs.some(g => { if (g.i < k) return false; const [fx, fy] = DIRS[g.d], dx = x - g.x, dy = y - g.y, u = dx * fx + dy * fy + g.off, v = -dx * fy + dy * fx; return Math.abs(v) < 50 && u > g.s0 - 60 && u < g.s1 + 50 + past; }); }

    // Pick a run up again where it was left: turns is what happened at each corner, s how far along
    resume(o) {
      const p = this.truck; for (const t of o.turns) { const n = this.next(); if (!n) break; p.s = n.b.s + LATE; if (t || !this.reroute(n.k)) { if (this.row >= STUBBORN) this.grab = true; n.b.ok = true; this.turns.push(1); this.row = 0; if (!this.legs[n.k + 1].detour) this.grab = false; } else { this.turns.push(0); this.misses++; this.row++; } }
      p.s = Math.min(o.s, this.len - 40); p.lat = p.want = 0; const n = this.next(); if (n && n.gap < 60) p.s = Math.max(0, n.b.s - 60); Object.assign(this, { t: o.t, crashes: o.crashes, honks: o.honks, top: o.top || 0 }); const clear = p.s + 300;
      for (const w of this.walls) if (w.s < clear) w.broken = w.honked = true; for (const c of this.things) if (c.m < clear || c.wall && c.wall.broken) c.gone = true; this.rails = this.rails.filter(r => r.s > p.s + 900); this.calls = this.script().filter(c => c.s > p.s); this.said = 0; this.events.length = 0; this.stepTruck({}, true); if (!this.bare) this.sides();
    }

    // Car parks, pavements, and the side streets that stop for the siren
    dress() {
      const { city, R } = this;
      const veh = (kind, x, y, a, o) => { const [L, W, H] = KINDS[kind]; return { kind, L, W, H, x, y, a, v: 0, seed: R.i(0, 255), col: kind === 'taxi' ? '#efb82e' : kind === 'police' ? '#eef0f2' : kind === 'garbage' ? '#5d8a55' : kind === 'bus' ? '#3f7fae' : kind === 'van' || kind === 'truck' ? R.pick(VANS) : R.pick(PAINT), ...o }; };
      city.parked.forEach(p => { if (!C.placeAt(city, p.x, p.y).road) this.parkedGrid.add(veh(R.weigh(MIX.slice(0, 5)), p.x, p.y, p.a, { parked: true }), p.x, p.y); });
      this.sides();
      for (const p of city.props) this.props.add(p, p.x, p.y);
      const k = (city.cond.time === 'night' ? 0.5 : 1) * (city.cond.sky === 'clear' ? 1 : 0.6);
      for (const b of city.blocks) { if (b.kind === 'river' || b.kind === 'rail') continue; const n = Math.round(({ down: 9, shops: 7, resi: 3, indus: 1, park: 6, plaza: 7, stadium: 6, school: 4 }[b.kind] || 3) * k * R.n(0.6, 1.4)); for (let q = 0; q < n; q++) { const p = { b, u: R.f() * 4, dir: R.yes(0.5) ? 1 : -1, v: R.n(11, 17), inset: R.n(6, 10.5), x: 0, y: 0, a: 0, dx: 0, dy: 0, leap: 0, cross: null, wave: R.yes(0.4), kid: R.yes(0.18), seed: R.i(0, 9999), still: false }; this.people.push(p); this.posePerson(p); } }
    }

    // Cars held at every crossing on the way, and at the one after each corner in case it's missed. Anyone the engine might come
    // up behind is already over on the kerb.
    sides() {
      const { city } = this, used = new Set(), on = new Set(); for (const g of this.legs) { for (const { n } of g.nodes) used.add(n); const last = g.nodes[g.nodes.length - 1], s = last && last.n.segs[g.d]; if (s && s.on && g.turn) used.add(city.nodes[s.a === last.n.id ? s.b : s.a]); }
      for (const g of this.legs) for (const s of city.segs) if (s.on && s.road === g.road) { const m = (s.lo + s.hi) / 2, h = g.d % 2 === 0, q = (m - (h ? g.x : g.y)) * (h ? DIRS[g.d][0] : DIRS[g.d][1]); if (q > -20 && q < g.s1 - g.s0 + 100) on.add(s); }
      for (const n of used) { if (this.dressed.has(n)) continue; this.dressed.add(n); const R = rngOf(city.seed ^ Math.imul(n.id + 1, 40503)); for (let e = 0; e < 4; e++) { const s = n.segs[e]; if (!s || s.closed || on.has(s) || s === city.station.front.seg) continue; const [ox, oy] = DIRS[e], hold = e % 2 ? n.hy : n.hx; let u = hold + 22;
        for (let q = R.weigh([[0, 1], [1, 3], [2, 3], [3, 1]]); q > 0; q--) { const k = R.weigh(MIX), [L, W, H] = KINDS[k]; u += L / 2; const x = n.x + ox * u, y = n.y + oy * u; this.waiting.push({ kind: k, L, W, H, x, y, cx: x, cy: y, sx: oy, sy: -ox, off: 24, a: ((e + 2) % 4) * Q, v: 0, seed: R.i(0, 255), amb: true, col: k === 'taxi' ? '#efb82e' : k === 'police' ? '#eef0f2' : k === 'garbage' ? '#5d8a55' : k === 'bus' ? '#3f7fae' : k === 'van' || k === 'truck' ? R.pick(VANS) : R.pick(PAINT) }); u += L / 2 + R.n(6, 11); } } }
      for (const c of this.waiting) { const over = this.inWay(c.cx, c.cy, 0, 330) ? 43 : 24; if (c.to === undefined) c.off = over; c.to = over; c.x = c.cx + c.sx * c.off; c.y = c.cy + c.sy * c.off; }
    }

    // The officer's side of it: where to turn, and what's round the corner. Sorted by where it's said.
    script() {
      const L = this.legs, out = [], st = L[0], first = (st.d - 1 + 4) % 4 === 1 ? 1 : -1; out.push({ s: 0, kind: 'out', turn: first, road: st.road.name });
      L.forEach((g, i) => { const n = L[i + 1]; if (i && !g.detour) out.push({ s: g.s0 + 12, kind: 'street', theme: g.theme, last: !n }); if (n) out.push({ s: Math.max(g.s0 + (g.detour ? 6 : 130), g.s1 - 460), kind: 'turn', turn: g.turn, road: n.road.name, again: g.detour, at: g.s1 }); else out.push({ s: Math.max(g.s0 + 200, g.s1 - 620), kind: 'last' }); }); for (const r of this.rails || []) out.push({ s: r.s - 640, kind: 'train', at: r.s });
      for (const w of this.walls) out.push({ s: w.s - 470, kind: 'wall', wall: w }); for (const c of this.things) if (c.cross) out.push({ s: c.m - 430, kind: c.back ? 'back' : c.kind });
      return out.sort((a, b) => a.s - b.s);
    }

    // Green for the engine, red for everyone else
    signal(node, axis) { const r = this.onRoute.get(node); if (r !== undefined && Math.hypot(node.x - this.truck.x, node.y - this.truck.y) < 700) return (r === 0) === (axis === 1) ? 'g' : 'r'; const t = (this.time + node.off) % 13, u = axis === 0 ? t : (t + 6.5) % 13; return u < 5.4 ? 'g' : u < 6.5 ? 'a' : 'r'; }

    pose(c) {
      const g = c.m - this.truck.s, q = Math.min(g, SEE); c.s = c.r ? c.m - c.r * q : c.m; let lat = c.lat0;
      if (c.slide) lat = c.back ? c.lat0 + Math.max(0, Math.min(q, 420)) * c.slide[0] : c.lat0 - c.slide[1] * c.slide[0] * Math.min(q, 480); else if (!c.still && Math.abs(lat) > 12 && !c.wall && !c.parked2) lat -= Math.sign(lat) * 4.5 * clamp((g - 170) / 200, 0, 1);        // edging over for the siren
      c.lat = lat + c.off; const [x, y, a] = this.route.at(c.s, c.lat); c.x = x; c.y = y; c.a = a + c.da + (c.lean || 0); c.gap = g;
    }
    stepThing(c) {
      if (c.wait > 0 && c.go) c.wait -= DT; if (c.offT !== c.off && !(c.wait > 0)) { const d = clamp(c.offT - c.off, -78 * DT, 78 * DT); c.off += d; c.lean = (c.lean || 0) * 0.8 + clamp(d / DT / 150, -0.42, 0.42) * 0.2 * (c.da > 2 ? -1 : 1); } else if (c.lean) c.lean *= 0.85;
      c.blast = Math.max(0, c.blast - DT); this.pose(c); c.v = c.still || c.parked2 || c.wall ? 0 : 60; c.brake = c.wall || c.gap < 260;
    }

    honk() {
      const p = this.truck; if (this.air < 1 || !this.live) return false; this.air = 0; this.blast = BLAST; this.honks++;
      // Everyone gets out of the lane the engine is in: cars in the middle go to whichever side it isn't on. A solid jam hears
      // it as one, from as far off as the officer calls it, so there's no row that didn't get the message.
      const away = p.want > 7 ? -1 : 1, jam = w => w.end - p.s > 0 && w.s - p.s < JAM;
      for (const c of this.things) {
        const g = c.s - p.s; if (g < -10 || (c.wall ? !jam(c.wall) : g > HORN) || c.free || c.gone) continue; if (c.kind === 'ducks') { c.gone = true; this.events.push({ type: 'fly', x: c.x, y: c.y, a: c.a }); continue; } if (c.still) continue;
        const edge = this.bridged(c.s) ? 30.5 : 42; c.blast = 2.4; c.go = true; if (!c.wall) c.wait = Math.max(0, g / 2600); this.events.push({ type: 'heard', car: c });
        if (c.back) { c.offT = 46 - c.lat0; continue; } if (Math.abs(c.lat0) > 12) { c.offT = Math.sign(c.lat0) * edge - c.lat0; continue; }
        const full = q => this.things.some(o => o !== c && o.still && !o.gone && Math.abs(o.s - c.s) < 60 && o.lat * q > 10); c.offT = (full(away) && !full(-away) ? -away : away) * 22.5 - c.lat0;
      }
      for (const w of this.walls) if (jam(w)) w.honked = true;
      return true;
    }
    bridged(s) { return this.legs.some(g => g.bridge && s > g.bridge[0] - 10 && s < g.bridge[1] + 10); }

    // The driver's own foot: ease off for corners, a train, a wall of traffic and the fire. Never for anything you could steer round.
    pace() {
      const p = this.truck, slow = (gap, v = 0) => Math.sqrt(v * v + 2 * TRUCK.ease * Math.max(0, gap)), top = lerp(TRUCK.base, TRUCK.top, clamp(this.flow / BUILD, 0, 1)) * (0.88 + 0.12 * this.grip), corner = TRUCK.corner * (0.8 + 0.2 * this.grip); let cap = top;
      for (const b of this.route.bends) { if (p.s > b.s + b.len - 14) continue; const n = b.ok ? null : this.next(); if (b.ok || !n || n.lined || !n.gap || n.gap < 260 && !this.straight(n.k)) cap = Math.min(cap, slow(b.s - p.s, corner)); break; }      // and only for a corner it's lined up for, or can't miss
      cap = Math.min(cap, slow(this.len - p.s - 3) + 4);
      for (const w of this.walls) { const g = w.s - p.s - 42; if (w.open > 0.7 || g < -30 || g > 320 || w.broken) continue; cap = Math.min(cap, slow(g - 46, this.air < 1 && !w.honked ? 8 : 46)); }      // and wait for the horn if it's still filling
      for (const r of this.rails) if (r.shut && r.s - p.s > 40) cap = Math.min(cap, slow(r.s - p.s - 72));
      return cap;
    }

    stepTrains() {
      const { rail } = this.city; this.trains.length = 0; if (!rail) return; const T = rail.train, p = this.truck;
      for (const r of this.rails) {
        // It goes by just ahead of you: the tail clears when you're 190 away
        const g = r.s - p.s, full = T.len + 1500; if (g < 900 && g > -200) { r.on = true; r.u = Math.max(r.u + (this.live ? 0.35 * T.speed * DT : 0), 1500 + T.len + 40 - (g - 190) * 1.5); }
        if (!r.on || r.u > full + 1400) continue; const head = r.at - r.dir * 1500 + r.dir * r.u, near = r.u > 900 && r.u < 1500 + T.len + 24; r.shut = near && g > 0; this.trains.push({ n: r.n, dir: r.dir, head, len: T.len, speed: T.speed, lo: r.dir > 0 ? head - T.len : head, hi: r.dir > 0 ? head : head + T.len });
        if (r.gate) r.gate.down = clamp(r.gate.down + (near ? 1.8 : -2.6) * DT, 0, 1);
      }
    }

    // ── People ───────────────────────────────────────────────────
    posePerson(p) {
      const b = p.b, x0 = b.cx0 + p.inset, x1 = b.cx1 - p.inset, y0 = b.cy0 + p.inset, y1 = b.cy1 - p.inset, e = Math.floor(p.u) & 3, f = p.u - Math.floor(p.u);
      if (e === 0) { p.x = x0 + (x1 - x0) * f; p.y = y0; } else if (e === 1) { p.x = x1; p.y = y0 + (y1 - y0) * f; } else if (e === 2) { p.x = x1 - (x1 - x0) * f; p.y = y1; } else { p.x = x0; p.y = y1 - (y1 - y0) * f; }
      p.a = (e + (p.dir > 0 ? 0 : 2)) * Q; p.edge = e % 2 ? y1 - y0 : x1 - x0;
    }
    stepPerson(p) {
      const t = this.truck, dx = p.x + p.dx - t.x, dy = p.y + p.dy - t.y, d2 = dx * dx + dy * dy; if (d2 > 500000) return; p.still = this.live && d2 < 14000 && t.v > 20;
      if (d2 < 3400 && t.v > 12) { const ca = Math.cos(t.a), sa = Math.sin(t.a), lon = dx * ca + dy * sa, lat = -dx * sa + dy * ca; if (lon > -28 && lon < 50 && Math.abs(lat) < 17) { const s = lat < 0 ? -1 : 1, q = Math.max(190, t.v * 1.5) * DT; p.dx -= sa * s * q; p.dy += ca * s * q; p.leap = 0.4; } }      // nobody gets hurt
      else if (p.leap <= 0 && (p.dx || p.dy)) { const m = Math.hypot(p.dx, p.dy), q = Math.min(1, 14 * DT / m); p.dx -= p.dx * q; p.dy -= p.dy * q; }
      p.leap = Math.max(0, p.leap - DT); if (p.still) return; p.u = (p.u + p.dir * p.v * DT / p.edge + 4) % 4; this.posePerson(p);
    }

    // ── The engine ───────────────────────────────────────────────
    stepTruck(input, first) {
      const p = this.truck, go = this.live && !this.done; p.cool = Math.max(0, p.cool - DT); p.scrape = Math.max(0, p.scrape - DT);
      if (go && input.horn) this.honk(); this.blast = Math.max(0, this.blast - DT); p.horn = this.blast > 0; if (!p.horn) this.air = Math.min(1, this.air + DT / REFILL);
      const cap = go && !input.stop ? Math.min(this.pace(), input.brake ? 60 : 999) : 0, was = p.v; p.v = p.v > cap ? Math.max(cap, p.v - (go ? 260 : 330) * DT) : Math.min(cap, p.v + TRUCK.accel * (0.75 + 0.25 * this.grip) * Math.max(0.12, 1 - p.v / (TRUCK.top + 40)) * DT); p.braking = was - p.v > 1;
      if (go && p.v > 90 && p.cool <= 0) this.flow += DT;
      // Sideways: to wherever the thumb is, or for as long as a key is held
      if (go && input.push) p.want = clamp(p.want + input.push * 104 * DT, -ROOM, ROOM); else if (go && input.want !== undefined) p.want = clamp(input.want, -ROOM, ROOM);
      const vt = clamp((p.want - p.lat) * 13, -215, 215) * clamp(p.v / 60, 0, 1); p.latV += (vt - p.latV) * Math.min(1, 26 * DT * Math.pow(this.grip, 2.2)); p.lat = clamp(p.lat + p.latV * DT, -ROOM, ROOM);
      const px = p.x, py = p.y, pa = p.a; p.s = Math.min(this.len, p.s + p.v * DT); if (go) this.corner(); const [x, y, a] = this.place(); p.x = x; p.y = y; p.a = wrap(a + Math.atan2(p.latV, Math.max(120, p.v)) * 0.55); if (first) return;
      p.vx = (x - px) / DT; p.vy = (y - py) / DT; p.slip = Math.abs(wrap(p.a - pa)) / DT * p.v > 330 ? 40 : 0; this.top = Math.max(this.top, p.v);
      if (go) while (this.said < this.calls.length && this.calls[this.said].s <= p.s) { const c = this.calls[this.said++]; if (!(c.kind === 'wall' && c.wall.honked)) this.events.push({ type: 'call', call: c }); }
      if (go && p.s >= this.len - 5) { this.done = 'arrived'; p.v = 0; this.events.push({ type: 'arrive' }); }
    }

    // Where the engine is: on the path, straight on past a corner it hasn't taken yet, or swinging wide round one it has
    place() {
      const p = this.truck, b = this.route.bends.find(b => p.s > b.s && p.s < b.s + b.len); if (b && !b.ok && b !== this.route.bends[0]) { const [x, y] = this.where(b); return [x, y, b.a]; }
      const w = b ? Math.sin((p.s - b.s) / b.len * Math.PI) ** 2 * Math.max(0, b.t * p.lat) * 0.7 : 0, [x, y, a] = this.route.at(p.s, p.lat - (b ? b.t * w : 0)), f = Math.exp(-9 * DT); p.jx *= f; p.jy *= f; p.ja *= f; return [x + p.jx, y + p.jy, a + p.ja];
    }

    crash(c) {
      const p = this.truck; p.cool = 2; p.v = 0; p.latV = 0; this.flow = 0; this.crashes++; const la = clamp((c.lat - p.lat) * 0.6, -8, 8), ca = Math.cos(p.a), sa = Math.sin(p.a), x = p.x + ca * 25 - sa * la, y = p.y + sa * 25 + ca * la;
      this.events.push({ type: 'crash', what: c.kind, x, y, impact: 150, n: this.crashes, at: [25, la], col: c.still ? null : c.col, car: c });
      for (const w of this.walls) if (c.wall === w) { w.broken = true; for (const o of w.cars) if (o !== c && !o.free) { o.go = true; o.offT = (Math.abs(o.lat0) > 12 ? Math.sign(o.lat0) * 42 : (o.lat0 >= p.lat ? 1 : -1) * 22.5) - o.lat0; } }      // they've seen enough
    }
    // What happens to the thing that was hit
    strike(c, hard) {
      const p = this.truck; if (c.still) { c.gone = true; this.events.push({ type: 'smash', what: c.kind, x: c.x, y: c.y, a: c.a, vx: p.vx, vy: p.vy }); if (c.kind === 'glass' || c.kind === 'sofa') for (const q of [-1, 1]) { const [x, y] = this.route.at(c.s + 12, c.lat + q * 27); this.upset.push({ x, y, seed: c.seed + q, kind: c.kind }); } return; }
      const side = c.lat >= p.lat ? 1 : -1, ca = Math.cos(p.a), sa = Math.sin(p.a), f = hard ? 150 : 60, o = hard ? 95 : 70; c.free = true; c.vx = ca * f - sa * o * side; c.vy = sa * f + ca * o * side; c.w = side * (hard ? 2.6 : 1.4); this.free.push(c);
    }
    collide() {
      const p = this.truck;
      for (const c of this.things) {
        if (c.free || c.gone || c.gap > 260 || c.gap < -200) continue; const ds = c.s - p.s, along = Math.abs(ds) < 25 + c.hl, ov = 8.5 + c.hw - Math.abs(p.lat - c.lat), was = c.abreast; c.abreast = along;
        if (!along) { if (was && ds < 0 && !c.touched && c.close < 5 && !c.wall && p.v > 90) { this.flow += 1; this.events.push({ type: 'near', x: c.x, y: c.y, side: Math.sign(c.lat - p.lat), what: c.kind }); } continue; }
        c.close = Math.min(c.close === undefined ? 99 : c.close, -ov); if (ov <= 0) continue; const side = p.lat >= c.lat ? 1 : -1;
        if (p.cool > 0) { this.strike(c, false); continue; }
        if (!was && ds > 0 && ov > SKIM && p.v > 34) { this.strike(c, true); this.crash(c); return; }
        c.touched = true; if (!c.still) { c.off -= side * (ov + 0.3); c.offT = c.off; } else { p.lat = clamp(p.lat + side * ov, -ROOM, ROOM); p.latV = 0; if (8.5 + c.hw - Math.abs(p.lat - c.lat) > 1) this.strike(c, false); }
        if (p.scrape <= 0) { p.scrape = 0.24; p.v *= 0.9; this.flow *= 0.7; this.events.push({ type: 'scrape', x: (p.x + c.x) / 2, y: (p.y + c.y) / 2, impact: 40 }); }
      }
      // Cars shoved over the kerb, and the engine itself, take the street furniture with them
      if (p.v > 16) for (const o of this.props.near(p.x, p.y, 34, this.scratch)) { if (o.hit || o.kind === 'signal') continue; const dx = o.x - p.x, dy = o.y - p.y, ca = Math.cos(p.a), sa = Math.sin(p.a); if (Math.abs(dx * ca + dy * sa) < 25 + o.r && Math.abs(-dx * sa + dy * ca) < 8.5 + o.r) this.topple(o, p.vx, p.vy, p.v); }
    }
    topple(o, vx, vy, speed, by) { o.hit = true; this.knocked++; this.events.push({ type: 'prop', prop: o, vx, vy, speed, by }); }
    stepFree(c) {
      const f = Math.exp(-2.6 * DT); c.x += c.vx * DT; c.y += c.vy * DT; c.a += c.w * DT; c.vx *= f; c.vy *= f; c.w *= f * 0.985; const v = Math.abs(c.vx) + Math.abs(c.vy); if (v < 26) return;
      for (const o of this.props.near(c.x, c.y, 24, this.scratch)) if (!o.hit && o.kind !== 'signal' && Math.hypot(o.x - c.x, o.y - c.y) < c.L / 2) this.topple(o, c.vx, c.vy, v, c);
      for (const b of this.city.buildings) if (c.x > b.x0 - 8 && c.x < b.x1 + 8 && c.y > b.y0 - 8 && c.y < b.y1 + 8) { c.vx *= -0.3; c.vy *= -0.3; c.x += c.vx * DT * 3; c.y += c.vy * DT * 3; break; }
    }

    // What the engine is about to hit if nobody does anything: { gap, c } or null
    danger() {
      const p = this.truck, nx = this.next(), edge = nx ? nx.b.s : Infinity; let best = null; for (const c of this.things) { if (c.free || c.gone || c.gap < 0 || c.gap > 420 || c.m > edge) continue; const gap = c.s - p.s - 25 - c.hl, t = gap / Math.max(60, p.v * (1 - c.r)); if (gap < 0 || t > 1.5) continue; const lat = c.slide ? lerp(c.lat, c.lat0 + c.off, clamp(1 - c.gap / 300, 0, 1)) : c.offT !== c.off ? c.lat0 + c.offT : c.lat; if (Math.abs(p.want - lat) < 8.5 + c.hw - 1 && (!best || gap < best.gap)) best = { gap, c }; } return best;
    }

    // One tick. live = the clock is running and the engine rolls
    step(input, live) {
      this.live = live && !this.done; this.time += DT; if (this.live) this.t += DT; this.stepTruck(input);
      for (const c of this.things) if (!c.free && !c.gone && c.m - this.truck.s < 1300 && c.m - this.truck.s > -500) this.stepThing(c);
      for (const w of this.walls) { let k = 1; for (const c of w.cars) if (!c.free) k = Math.min(k, c.offT ? Math.abs(c.off / c.offT) : 0); w.open = k; }
      if (this.live) this.collide(); for (const c of this.free) this.stepFree(c); this.stepTrains(); for (const p of this.people) this.stepPerson(p);
      const p = this.truck; this.cars.length = 0; for (const c of this.things) if (!c.free && !c.gone && Math.abs(c.gap) < 1300) this.cars.push(c); for (const c of this.waiting) if (Math.abs(c.x - p.x) < 1000 && Math.abs(c.y - p.y) < 1000) { if (c.off !== c.to) { c.off += clamp(c.to - c.off, -60 * DT, 60 * DT); c.x = c.cx + c.sx * c.off; c.y = c.cy + c.sy * c.off; } this.cars.push(c); } for (const c of this.aside) if (Math.abs(c.x - p.x) < 1000 && Math.abs(c.y - p.y) < 1000) this.cars.push(c);
      for (const f of this.scatter) { const d = Math.hypot(f.x - p.x, f.y - p.y); f.up = d < (p.horn ? 300 : 130) ? Math.min(1, f.up + DT * 1.2) : Math.max(0, f.up - DT * 0.12); }
    }
  }

  // ── A driver for testing, and for ?bot ─────────────────────────
  // react: seconds behind what's on the road. miss: chance of not noticing something until it's close. shake: how far off its thumb lands.
  // lost: chance of not taking in a turn until it's close. speed: how fast the thumb moves. horn: true (when it's packed), 'often' (whenever it's ready) or false.
  function bot(world, o = {}) {
    const k = { react: 0.12, miss: 0, shake: 0, speed: 260, lost: 0, horn: true, still: false, look: 330, seed: 7, ...o }, R = rngOf(k.seed), seen = new Map(), told = new Map(); let want = 0, aim = 0, n = 0, honk = 0;
    return () => {
      const p = world.truck, out = { want, horn: false }; if (n++ % 3 === 0 && !k.still) {
        const back = p.v * k.react, L = []; for (const c of world.things) { if (c.free || c.gone) continue; const g = c.s - p.s - c.hl - 25; if (g < -c.hl * 2 - 52 || g > k.look - back) continue; if (!seen.has(c)) seen.set(c, { late: R.f() < k.miss, at: world.t }); const q = seen.get(c); if (q.late && g > p.v * 0.62) continue; if (world.t - q.at < k.react) continue; L.push([Math.max(0, g), c.slide ? lerp(c.lat, c.lat0 + c.off, 0.75) : c.offT !== c.off ? c.lat0 + c.offT : c.lat, c.hw + 8.5]); }
        const nx = world.next(); let pull = 0; if (nx) { if (!told.has(nx.b)) told.set(nx.b, R.f() < k.lost); if (nx.gap < (told.get(nx.b) ? 95 : 430) - back) pull = 40 + 330 * clamp(1 - nx.gap / 330, 0, 1); }
        let best = null; for (let x = -28; x <= 28; x += 4) { let clear = 600, tight = 0; for (const [g, lat, w] of L) { const d = Math.abs(x - lat) - w; if (d < 1.5) clear = Math.min(clear, g); else if (d < 6 && g < 200) tight += (6 - d) * 2; } let v = Math.min(clear, k.look) - tight - Math.abs(x - p.lat) * 1.1 - Math.abs(x) * 0.25 + (pull && nx.turn * x > 15 ? pull : 0); for (const [g, lat, w] of L) if (g < p.v * 0.3 && (Math.sign(lat - p.lat) !== Math.sign(lat - x) || Math.abs(x - lat) < w + 1)) v -= 400; if (!best || v > best.v) best = { v, x, clear }; }
        if (Math.abs(best.x - aim) > 3) { aim = best.x; want = aim; out.want = aim + (R.f() - 0.5) * 2 * k.shake; want = out.want; }
      }
      const step = k.speed * DT; out.want = p.want + clamp(want - p.want, -step, step);
      const w = world.walls.find(w => !w.honked && !w.broken && w.s - p.s > 0 && w.s - p.s < 350); honk = w ? honk + DT : 0; if (k.horn && world.air >= 1 && (honk > k.react + 0.1 || k.horn === 'often' && world.t > 3)) out.horn = true;
      return out;
    };
  }
  // An expert's drive to the fire, in seconds
  function parFor(city) { const w = new World(city, { bare: true }), f = bot(w); while (!w.done && w.t < 150) { w.step(w.truck.cool > 1.5 ? { stop: true } : f(), true); w.events.length = 0; } return w.t; }

  return { World, bot, parFor, wrap, DT, TRUCK, MPH, KINDS, ROOM, HORN, THEMES, SIDE, BLUE, BEND };
})();

if (typeof module !== 'undefined') module.exports = Engine;
