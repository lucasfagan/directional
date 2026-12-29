// First Due, next version: the simulation. A World runs one town at a fixed 60 steps a second.
// The engine drives itself down the street it's on. The driver picks where on the road to be (right, middle, or against
// the traffic), when to turn, and when to spend the horn. Traffic, signals, trains and people carry on around it.
// No DOM: shared by the page and tools/firstdue/next.mjs.

const Engine = (() => {
  'use strict';
  const C = typeof City !== 'undefined' ? City : require('../city.js');
  const { DIRS, LANE, PARK, WALK, clamp, rngOf } = C;
  const TAU = Math.PI * 2, DT = 1 / 60, Q = Math.PI / 2;
  const wrap = a => { a %= TAU; return a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a; };

  // A loaded engine: slow to gather speed, so keeping it is the whole game
  const TRUCK = { L: 50, W: 17, top: 190, accel: 100, corner: 94, ease: 125, brake: 235 };
  const HARD = 92;                               // closing speed that counts as a crash
  const HORN = 430, AIR_S = 2.2, FILL_S = 13;     // how far the horn carries, how long a full tank lasts, how long it takes to fill
  const MOOD = { deaf: 0.13, freeze: 0.13, slow: 0.16 };
  const WORKS = 0.5;                             // share of blocks with something parked in the road
  const MPH = 0.235;
  const SPOTS = { 1: [-12.5, 0, 12.5], 2: [-33, 0, 33] };       // left, middle and right of the street, by lanes each way

  const KINDS = {                                // length, width, height, top speed
    sedan: [22, 11, 9, 100], hatch: [19, 11, 9.5, 98], suv: [24, 12, 11.5, 100], pickup: [25, 12, 11, 98], van: [27, 12, 14, 92],
    taxi: [22, 11, 9, 108], truck: [38, 14, 19, 84], garbage: [38, 15, 19, 66], bus: [54, 15, 18, 78], police: [23, 11, 9, 104],
  };
  const MIX = [['sedan', 30], ['hatch', 18], ['suv', 20], ['pickup', 10], ['van', 8], ['taxi', 9], ['truck', 5], ['garbage', 1.4], ['bus', 4], ['police', 1.2]];
  const PAINT = ['#e9e7e1', '#c9ccd0', '#3a3f47', '#2f5d9e', '#a8332c', '#7a8a94', '#d8d2c0', '#20242b', '#4b7a63', '#b9803a', '#6d5c8a', '#8fb3c9'];
  const VANS = ['#f4f2ec', '#d8a13a', '#4c7fb0', '#b0483c', '#6b8f5e'];

  // ── Overlap of two rotated boxes: how deep, and the way to push a out of b ──
  function overlap(ax, ay, aa, al, aw, bx, by, ba, bl, bw) {
    const ca = Math.cos(aa), sa = Math.sin(aa), cb = Math.cos(ba), sb = Math.sin(ba), dx = ax - bx, dy = ay - by;
    let best = Infinity, nx = 0, ny = 0;
    for (let k = 0; k < 4; k++) {
      const x = k === 0 ? ca : k === 1 ? -sa : k === 2 ? cb : -sb, y = k === 0 ? sa : k === 1 ? ca : k === 2 ? sb : cb;
      const ra = Math.abs(ca * x + sa * y) * al + Math.abs(-sa * x + ca * y) * aw, rb = Math.abs(cb * x + sb * y) * bl + Math.abs(-sb * x + cb * y) * bw;
      const d = dx * x + dy * y, pen = ra + rb - Math.abs(d);
      if (pen <= 0) return null;
      if (pen < best) { best = pen; const s = d < 0 ? -1 : 1; nx = x * s; ny = y * s; }
    }
    return { depth: best, nx, ny };
  }

  class Grid {                                   // spatial hash for things that stay put
    constructor(size) { this.size = size; this.m = new Map(); this.tick = 0; }
    key(i, j) { return (i + 512) * 4096 + j + 512; }
    add(o, x0, y0, x1, y1) {
      const z = this.size;
      for (let i = Math.floor(x0 / z); i <= Math.floor(x1 / z); i++) for (let j = Math.floor(y0 / z); j <= Math.floor(y1 / z); j++) { const k = this.key(i, j); let a = this.m.get(k); if (!a) this.m.set(k, a = []); a.push(o); }
    }
    near(x, y, r, out) {
      const z = this.size, t = ++this.tick; out.length = 0;
      for (let i = Math.floor((x - r) / z); i <= Math.floor((x + r) / z); i++) for (let j = Math.floor((y - r) / z); j <= Math.floor((y + r) / z); j++) {
        const a = this.m.get(this.key(i, j)); if (a) for (const o of a) if (o._t !== t) { o._t = t; out.push(o); }
      }
      return out;
    }
  }

  const headingOf = (seg, dir) => seg.axis === 1 ? (dir > 0 ? 0 : 2) : (dir > 0 ? 1 : 3);
  const laneOff = (seg, lane) => seg.lanes === 2 ? (lane ? 34.5 : 11.5) : LANE / 2;

  class World {
    constructor(city) {
      this.city = city; this.time = 0; this.t = 0; this.events = [];
      this.crashes = 0; this.knocked = 0; this.top = 0; this.done = null;   // 'arrived'
      this.alarm = false; this.air = 1; this.dry = false;
      this.grip = 1 - (1 - city.cond.grip) * 0.6;    // slick, not hopeless
      const R = this.R = rngOf(city.seed ^ 0x51ED);
      const st = city.station;
      // spot: -1 left, 0 middle, 1 right. turn: the way it will go at the next crossing that allows it.
      this.truck = { x: st.x, y: st.y, a: st.a, vx: 0, vy: 0, v: 0, lat: 0, latV: 0, spot: 0, turn: 0, mode: 'station', path: null, u: 0, seg: null, dir: 1, s: 0, cool: 0, slip: 0, braking: false, horn: false, scrape: 0 };
      this.solids = new Grid(160); this.props = new Grid(120); this.parkedGrid = new Grid(120);
      for (const s of city.solids) this.solids.add(s, s.x0, s.y0, s.x1, s.y1);
      for (const t of city.trees) if (t.r) { t.kind = 'tree'; this.solids.add(t, t.x - 3, t.y - 3, t.x + 3, t.y + 3); }
      for (const p of city.props) this.props.add(p, p.x, p.y, p.x, p.y);
      this.free = [];                            // vehicles that have been hit
      this.lanes = city.segs.map(() => [[], [], [], []]);
      for (const n of city.nodes) { n.occ = []; n.walk = []; }
      // No parking at a corner, or across from the station doors
      const clear = p => Math.abs(p.x - st.x) + Math.abs(p.y - st.y) > 150 && !city.nodes.some(n => Math.abs(p.x - n.x) < n.hx + 48 && Math.abs(p.y - n.y) < n.hy + 48);
      this.parked = city.parked.filter(clear).map((p, i) => this.vehicle(R.weigh(MIX.slice(0, 5)), { x: p.x, y: p.y, a: p.a, parked: true, id: 5000 + i }));
      for (const c of this.parked) this.parkedGrid.add(c, c.x - 14, c.y - 14, c.x + 14, c.y + 14);
      this.gates = city.segs.filter(s => s.on && s.railAt >= 0).map(s => ({ seg: s, down: 0, broken: false, q: s.road.c }));
      this.spawnCars(); this.spawnWorks(); this.spawnPeople();
      this.scratch = []; this.scratch2 = []; this.trains = [];
      this.scatter = city.flocks.map(f => ({ ...f, up: 0 }));
      this.nav = navigator(city, false);         // the satnav: knows what's closed, not what's jammed
      const f = st.front, best = [1, -1].map(dir => this.nav.from(f.seg, dir, dir > 0 ? f.s : f.seg.len - f.s));
      this.leave(best[0] <= best[1] ? 1 : -1);
    }

    // Who's at the wheel. Most pull over for a siren. Some are slow about it, some never hear it, and some freeze where they are.
    driver() { const u = this.R.f(); return u < MOOD.deaf ? { mood: 'deaf', react: 99 } : u < MOOD.deaf + MOOD.freeze ? { mood: 'freeze', react: this.R.n(0.2, 0.9) } : { mood: '', react: u < MOOD.deaf + MOOD.freeze + MOOD.slow ? this.R.n(1.1, 2.3) : this.R.n(0.12, 0.8) }; }
    vehicle(kind, o) {
      const [L, W, H, vmax] = KINDS[kind], R = this.R;
      const col = kind === 'taxi' ? '#efb82e' : kind === 'police' ? '#eef0f2' : kind === 'garbage' ? '#5d8a55' : kind === 'bus' ? R.pick(['#c4a02f', '#3f7fae', '#c04a3f']) : kind === 'van' || kind === 'truck' ? R.pick(VANS) : R.pick(PAINT);
      return { kind, L, W, H, col, v: 0, vmax: vmax * R.n(0.86, 1.12), x: 0, y: 0, a: 0, yo: 0, alert: 0, yielding: false, hold: 0, wait: 0, seed: R.i(0, 255),
        ...this.driver(), ...o };
    }

    spawnCars() {
      const { city, R } = this; this.cars = [];
      const busy = { day: 1, dusk: 1.15, night: 0.6, dawn: 0.8 }[city.cond.time];
      for (const seg of city.segs) {
        if (!seg.on || seg.closed || seg === city.station.front.seg) continue;
        for (const dir of [1, -1]) for (let lane = 0; lane < seg.lanes; lane++) {
          const gap = seg.jam ? 42 : (seg.lanes === 2 ? 235 : 390) / busy;
          for (let s = seg.len - 26 - R.f() * gap; s > 24; s -= seg.jam ? R.n(36, 60) : Math.max(60, gap * R.n(0.5, 1.5))) {
            if (seg.railAt >= 0 && Math.abs((dir > 0 ? s : seg.len - s) - seg.railAt) < 50) continue;
            let kind = R.weigh(MIX); if (kind === 'bus' && (seg.lanes === 1 || lane === 0)) kind = 'sedan';
            const c = this.vehicle(kind, { seg, dir, lane, s, id: this.cars.length });
            if (seg.jam && c.L > 40) continue;
            c.v = c.vmax * 0.6; this.pickTurn(c); this.pose(c); this.cars.push(c); this.list(seg, dir, lane).push(c);
          }
        }
      }
    }
    // Vehicles that are staying put: deliveries, bin lorries, breakdowns. No horn moves them. They're always mid-block, with
    // an arrow board you can read from a block away, and there's always a clear way round.
    spawnWorks() {
      const { city } = this, R = rngOf(city.seed ^ 0x3C6EF), goal = city.fire.front.seg; this.works = [];
      for (const seg of city.segs) {
        if (!seg.on || seg.closed || seg.jam || seg === city.station.front.seg || seg.len < 200 || !R.yes(WORKS)) continue;
        const dir = R.yes(0.62) ? 1 : -1, lane = seg.lanes === 2 ? (R.yes(0.6) ? 0 : 1) : 0, s = R.n(92, seg.len - 92), at = dir > 0 ? s : seg.len - s;
        if (seg.railAt >= 0 && Math.abs(at - seg.railAt) < 95 || seg === goal && Math.abs(at - city.fire.front.s) < 95) continue;
        const c = this.vehicle(R.weigh(seg.lanes === 2 ? [['truck', 4], ['van', 2], ['bus', 2], ['garbage', 2]] : [['truck', 3], ['van', 4], ['garbage', 2]]), { seg, dir, lane, s, id: 9000 + seg.id, work: true, vmax: 0 }), l = this.list(seg, dir, lane);
        for (let i = l.length - 1; i >= 0; i--) if (Math.abs(l[i].s - s) < 62) { this.cars.splice(this.cars.indexOf(l[i]), 1); l.splice(i, 1); }
        c.yo = seg.lanes === 2 ? 0 : 1.5; this.pickTurn(c); this.pose(c); this.cars.push(c); this.works.push(c); l.push(c); l.sort((a, b) => b.s - a.s);
        c.pass = seg.lanes === 2 && lane === 0 ? 1 : -1;               // which side of it is open, for someone driving the same way: 1 right, -1 left
      }
    }
    list(seg, dir, lane) { return this.lanes[seg.id][(dir > 0 ? 0 : 2) + lane]; }

    pickTurn(c) {
      const node = this.city.nodes[c.dir > 0 ? c.seg.b : c.seg.a], d = headingOf(c.seg, c.dir), opts = [];
      for (let e = 0; e < 4; e++) {
        const s = node.segs[e];
        if (!s || s.closed || e === (d + 2) % 4) continue;
        const left = e === (d + 3) % 4, right = e === (d + 1) % 4;
        const ok = c.seg.lanes === 1 || (left ? c.lane === 0 : right ? c.lane === 1 : true);
        opts.push([{ seg: s, d: e, left, right }, ok ? (left ? 0.9 : right ? 1.2 : 3.2) : 0.0001]);
      }
      c.node = node;
      c.next = opts.length ? this.R.weigh(opts) : { seg: c.seg, d: (d + 2) % 4, left: true };
      c.next.dir = c.next.d < 2 ? 1 : -1;
      c.next.lane = c.next.seg.lanes === 1 ? 0 : c.next.left ? 0 : c.next.right ? 1 : c.seg.lanes === 2 ? c.lane : this.R.i(0, 1);
    }
    pose(c) {
      const d = headingOf(c.seg, c.dir), [fx, fy] = DIRS[d], off = laneOff(c.seg, c.lane) + c.yo, seg = c.seg;
      const along = c.dir > 0 ? seg.lo + c.s : seg.hi - c.s;
      c.x = (seg.axis === 1 ? along : seg.road.c) - fy * off; c.y = (seg.axis === 1 ? seg.road.c : along) + fx * off;
      c.a = d * Math.PI / 2 + (c.lean || 0);
    }

    // Signals: 13 s cycle. axis is the direction of travel being asked about.
    signal(node, axis) {
      const t = (this.time + node.off) % 13, u = axis === 0 ? t : (t + 6.5) % 13;
      return u < 5.4 ? 'g' : u < 6.5 ? 'a' : 'r';
    }
    // Is a train at, or nearly at, position q along the track?
    trainNear(q, lead) { for (const t of this.trains) { const h = t.head * t.dir, k = q * t.dir; if (h + t.speed * lead > k - 30 && h - t.len < k + 30) return true; } return false; }

    stepTrains() {
      const { rail } = this.city; if (!rail) return;
      const T = rail.train, span = rail.t1 - rail.t0 + T.len, run = span / T.speed, now = this.time;
      this.trains.length = 0;
      for (let n = Math.max(0, Math.floor((now - T.first - run) / T.period)); T.first + n * T.period < now + 0.01; n++) {
        const u = (now - T.first - n * T.period) * T.speed; if (u > span) continue;
        const dir = n % 2 ? -1 : 1, head = dir > 0 ? rail.t0 + u : rail.t1 - u;
        this.trains.push({ n, dir, head, len: T.len, speed: T.speed, lo: dir > 0 ? head - T.len : head, hi: dir > 0 ? head : head + T.len });
      }
      for (const g of this.gates) { const shut = this.trainNear(g.q, 2.3); g.down = clamp(g.down + (shut ? 1.6 : -1.2) * DT, 0, 1); if (!shut && g.down === 0) g.broken = false; }
    }

    // Distance to the nearest thing standing in a car's way (the truck, or a wreck).
    ahead(c, ca, sa) {
      let gap = 999; const p = this.truck;
      let dx = p.x - c.x, dy = p.y - c.y;
      if (dx * dx + dy * dy < 14400) {
        const rel = Math.abs(Math.cos(p.a - c.a)), hl = 25 * rel + 8.5 * Math.sqrt(1 - rel * rel), hw = 8.5 * rel + 25 * Math.sqrt(1 - rel * rel);
        const lon = dx * ca + dy * sa, lat = Math.abs(-dx * sa + dy * ca);
        if (lon > 0 && lat < c.W / 2 + hw + 1.5) gap = Math.min(gap, lon - hl - c.L / 2);
      }
      for (const f of this.free) {
        dx = f.x - c.x; dy = f.y - c.y; if (dx * dx + dy * dy > 10000) continue;
        const lon = dx * ca + dy * sa, lat = Math.abs(-dx * sa + dy * ca);
        if (lon > 0 && lat < c.W / 2 + 9) gap = Math.min(gap, lon - f.L / 2 - c.L / 2);
      }
      return gap;
    }

    // Does this driver hear the siren, and have they reacted yet? The horn gets through to everyone at once.
    hearing(c, ca, sa) {
      const p = this.truck, dx = p.x - c.x, dy = p.y - c.y; let want = false, blast = false; c.risk = false;
      if (this.live && dx < 480 && dx > -480 && dy < 480 && dy > -480) {
        const lon = dx * ca + dy * sa, lat = Math.abs(-dx * sa + dy * ca), pv = p.vx * ca + p.vy * sa;
        if (lat < 62) { if (lon > -430 && lon < 330) want = !(pv > 20 && lon > 34) && !(pv < -20 && lon < -34); }
        else if (Math.abs(c.node.x - p.x) + Math.abs(c.node.y - p.y) < 330) want = true;          // waiting in a side street
        blast = p.horn && want && dx * dx + dy * dy < HORN * HORN;
        if (blast) { if (!c.blast) this.events.push({ type: 'heard', car: c }); c.blast = 2.8; c.alert = Math.max(c.alert, c.react + 0.9); if (c.mood === 'freeze') c.mood = ''; } else if (want) c.alert += DT;
        // Worth a warning: ahead of the engine and not getting out of the way
        c.risk = want && !c.blast && dx * p.vx + dy * p.vy < 0 && (lat < 62 ? c.mood !== '' : c.mood === 'deaf' && c.v > 25 && c.seg.len - c.s < 130);
      }
      c.blast = Math.max(0, (c.blast || 0) - DT);
      if (!want && !c.blast) c.alert = Math.max(0, Math.min(c.alert, c.react + 0.9) - DT);
      c.yielding = c.alert > c.react;
    }
    // Room to pull right over: nothing parked alongside
    kerb(c, ca, sa) { for (const o of this.parkedGrid.near(c.x, c.y, 46, this.scratch2)) if (!o.free) { const dx = o.x - c.x, dy = o.y - c.y, lon = dx * ca + dy * sa, lat = -dx * sa + dy * ca; if (lat > 0 && lat < 34 && lon > -c.L / 2 - 14 && lon < c.L / 2 + 26) return false; } return true; }

    stepCar(c, lead) {
      const d = headingOf(c.seg, c.dir), ca = DIRS[d][0], sa = DIRS[d][1], jam = c.seg.jam;
      if (c.path) return this.stepTurn(c);
      if (c.work) { c.v = 0; return; }
      this.hearing(c, ca, sa);
      const seg = c.seg, half = c.L / 2;
      let vt = jam ? Math.min(c.vmax, 27 + (c.seed % 9)) : c.vmax * (seg.lanes === 2 ? 1.08 : 0.92), gap = 999;
      if (lead) gap = lead.s - lead.L / 2 - c.s - half - 6;
      const line = seg.len - 19 - half - c.s;      // to the stop line
      if (line > -6 && line < 90 && !this.mayEnter(c, line)) gap = Math.min(gap, line);
      if (seg.railAt >= 0) { const at = (c.dir > 0 ? seg.railAt : seg.len - seg.railAt) - 34 - half - c.s; if (at > -4 && at < 90 && this.trainNear(seg.road.c, 3.2)) gap = Math.min(gap, at); }
      gap = Math.min(gap, this.ahead(c, ca, sa) - 7);
      if (this.alarm && seg === this.city.station.front.seg) { const at = (c.dir > 0 ? this.city.station.front.s : seg.len - this.city.station.front.s) - 118 - half - c.s; if (at > -8) gap = Math.min(gap, at); }
      let want = 0;
      if (c.yielding) {
        want = c.mood === 'freeze' ? -2 : jam && !c.blast ? 2 : seg.lanes === 2 ? 5.5 : c.W > 13 ? 4.2 : 6;
        if (c.blast) { if (seg.lanes === 2) want = c.lane ? 6.5 : 10; else if (c.kt !== undefined && c.kt > this.time ? c.kerb : (c.kt = this.time + 0.25, c.kerb = this.kerb(c, ca, sa))) want = 13.5 - (c.W > 13 ? 2 : 0); }
        vt = c.mood === 'freeze' ? 0 : c.yo < want - 0.6 ? Math.min(vt, c.blast ? 44 : 30) : jam && !c.blast ? Math.min(vt, 24) : 0;
      }
      vt = Math.min(vt, Math.max(0, gap) * 2.1);
      c.brake = vt < c.v - 4;
      c.v = vt > c.v ? Math.min(vt, c.v + 85 * DT) : Math.max(vt, c.v - 300 * DT);
      c.want = want;
      const dy = clamp(want - c.yo, -13 * DT, (c.blast ? 58 : c.v > 8 ? 26 : 15) * DT); c.yo += dy;
      c.lean = (c.lean || 0) * 0.86 + clamp(dy / DT / Math.max(34, c.v), -0.3, 0.3) * 0.14;
      c.s += c.v * DT;
      if (c.s >= seg.len) this.enter(c); else this.pose(c);
    }

    mayEnter(c, line) {
      const n = c.node, d = headingOf(c.seg, c.dir), p = this.truck;
      // Keep the crossing clear for the engine. Drivers who haven't noticed the siren don't.
      const dx = n.x - p.x, dy = n.y - p.y, dist = Math.hypot(dx, dy);
      const v = Math.hypot(p.vx, p.vy), near = Math.max(270, v * 1.9);
      if (this.live && dist < near && (dist < 95 || (dx * p.vx + dy * p.vy) > 0.8 * dist * v) && (c.react < 3 || c.blast)) { if (line > 4 || c.v < 30) return false; }
      if (n.sig) { const s = this.signal(n, c.seg.axis); if (s === 'r' || (s === 'a' && line > 24)) return false; }
      const dest = this.list(c.next.seg, c.next.dir, c.next.lane), last = dest[dest.length - 1];
      if (last && last.s - last.L / 2 < c.L + 8) return false;
      for (const o of n.occ) {
        if (o.next === undefined) continue;
        const od = o.path.d;
        if (od === d) { if (o.path.u * o.path.len < c.L * 0.5 + o.L * 0.5 + 10 && o.path.lane === c.lane) return false; continue; }
        if (od === (d + 2) % 4) { if (o.path.left === !!c.next.left) continue; return false; }
        return false;
      }
      if (c.next.left && n.sig) {                    // left turns wait for a gap
        c.wait += DT;
        if (c.wait < 5) for (let l = 0; l < 2; l++) { const os = n.segs[d]; if (!os) break; const ol = this.list(os, d < 2 ? -1 : 1, l)[0]; if (ol && ol.seg.len - ol.s < 95 && ol.v > 12 && !ol.next.left) return false; }
      }
      if (n.walk.length) for (const w of n.walk) if (w.exit === c.next.d) return false;
      return true;
    }
    enter(c) {
      const from = this.list(c.seg, c.dir, c.lane); from.splice(from.indexOf(c), 1);
      const d = headingOf(c.seg, c.dir); this.pose(c);
      const nx = c.next, seg = nx.seg, [ex, ey] = DIRS[nx.d], off = laneOff(seg, nx.lane), start = nx.dir > 0 ? seg.lo : seg.hi;
      const P1 = [(seg.axis === 1 ? start : seg.road.c) - ey * off, (seg.axis === 1 ? seg.road.c : start) + ex * off];
      const Q = d % 2 === nx.d % 2 ? [(c.x + P1[0]) / 2, (c.y + P1[1]) / 2] : d % 2 === 0 ? [P1[0], c.y] : [c.x, P1[1]];
      const straight = d === nx.d, len = straight ? Math.hypot(P1[0] - c.x, P1[1] - c.y) : Math.max(20, (Math.hypot(Q[0] - c.x, Q[1] - c.y) + Math.hypot(P1[0] - Q[0], P1[1] - Q[1])) * 0.82);
      c.path = { x0: c.x, y0: c.y, qx: Q[0], qy: Q[1], x1: P1[0], y1: P1[1], len, u: 0, d, left: !!nx.left, lane: c.lane, straight }; c.wait = 0;
      c.node.occ.push(c); c.yo = 0; c.lean = 0;
    }
    stepTurn(c) {
      const q = c.path, dest = this.list(c.next.seg, c.next.dir, c.next.lane), last = dest[dest.length - 1];
      if (c.blast) c.blast = Math.max(0, c.blast - DT);
      const p = this.truck, px = c.node.x - p.x, py = c.node.y - p.y, rush = this.live && px * px + py * py < (p.horn ? 184900 : 78400);
      let vt = rush ? (p.horn ? 128 : 84) : q.straight ? c.vmax : 52, gap = 999;          // already in the crossing: get out of the way
      if (last) gap = (1 - q.u) * q.len + last.s - last.L / 2 - c.L / 2 - 5;
      for (const o of c.node.occ) if (o !== c && o.path && o.path.d === q.d && o.path.lane === q.lane && o.path.u * o.path.len > q.u * q.len) gap = Math.min(gap, o.path.u * o.path.len - q.u * q.len - (o.L + c.L) / 2 - 4);
      gap = Math.min(gap, this.ahead(c, Math.cos(c.a), Math.sin(c.a)) - 5);
      vt = Math.min(vt, Math.max(0, gap) * 2.4);
      c.brake = vt < c.v - 4;
      c.v = vt > c.v ? Math.min(vt, c.v + (rush ? 170 : 90) * DT) : Math.max(vt, c.v - 300 * DT);
      q.u += c.v * DT / q.len;
      if (q.u >= 1) {
        c.node.occ.splice(c.node.occ.indexOf(c), 1);
        c.path = null; c.seg = c.next.seg; c.dir = c.next.dir; c.lane = c.next.lane; c.s = 0; c.yo = 0;
        this.list(c.seg, c.dir, c.lane).push(c); this.pickTurn(c); this.pose(c); return;
      }
      const u = q.u, v = 1 - u;
      c.x = v * v * q.x0 + 2 * v * u * q.qx + u * u * q.x1; c.y = v * v * q.y0 + 2 * v * u * q.qy + u * u * q.y1;
      c.a = Math.atan2(v * (q.qy - q.y0) + u * (q.y1 - q.qy), v * (q.qx - q.x0) + u * (q.x1 - q.qx));
    }

    // A vehicle that has been hit slides, spins down and stays where it stops.
    knock(c, vx, vy, w) {
      if (!c.free) {
        c.free = true;
        if (c.path) c.node.occ.splice(c.node.occ.indexOf(c), 1);
        else if (!c.parked) { const l = this.list(c.seg, c.dir, c.lane), i = l.indexOf(c); if (i >= 0) l.splice(i, 1); }
        if (!c.parked) this.cars.splice(this.cars.indexOf(c), 1);
        this.free.push(c); c.vx = 0; c.vy = 0; c.w = 0;
      }
      c.vx += vx; c.vy += vy; c.w += w;
    }
    stepFree(c) {
      const f = Math.exp(-(this.grip < 0.75 ? 1.7 : 2.9) * DT);
      c.x += c.vx * DT; c.y += c.vy * DT; c.a += c.w * DT; c.vx *= f; c.vy *= f; c.w *= f * 0.985; c.pinned = false;
      if (Math.abs(c.vx) + Math.abs(c.vy) < 3) return;
      // Whatever it's been knocked into on the way: this is how hydrants go
      if (Math.abs(c.vx) + Math.abs(c.vy) > 26) for (const o of this.props.near(c.x, c.y, 24, this.scratch2)) { if (o.hit) continue; const dx = o.x - c.x, dy = o.y - c.y, ca = Math.cos(c.a), sa = Math.sin(c.a); if (Math.abs(dx * ca + dy * sa) < c.L / 2 + o.r && Math.abs(-dx * sa + dy * ca) < c.W / 2 + o.r) { o.hit = true; if (o.kind !== 'cone') this.knocked++; this.events.push({ type: 'prop', prop: o, vx: c.vx, vy: c.vy, speed: Math.hypot(c.vx, c.vy), by: c }); } }
      for (const s of this.solids.near(c.x, c.y, 16, this.scratch2)) {
        const r = s.kind === 'tree' ? overlap(c.x, c.y, c.a, c.L / 2, c.W / 2, s.x, s.y, 0, 2.5, 2.5) : overlap(c.x, c.y, c.a, c.L / 2, c.W / 2, (s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, 0, (s.x1 - s.x0) / 2, (s.y1 - s.y0) / 2);
        if (r) { c.x += r.nx * r.depth; c.y += r.ny * r.depth; const vn = c.vx * r.nx + c.vy * r.ny; if (vn < 0) { c.vx -= r.nx * vn * 1.2; c.vy -= r.ny * vn * 1.2; } c.pinned = true; }
      }
    }

    // ── People ───────────────────────────────────────────────────
    spawnPeople() {
      const { city, R } = this; this.people = [];
      const k = (city.cond.time === 'night' ? 0.5 : 1) * (city.cond.sky === 'clear' ? 1 : 0.6);
      for (const b of city.blocks) {
        if (b.kind === 'river' || b.kind === 'rail') continue;
        const n = Math.round(({ down: 7, shops: 5, resi: 2, indus: 1, park: 6, plaza: 7, stadium: 6, school: 4 }[b.kind] || 3) * k * R.n(0.6, 1.4));
        for (let q = 0; q < n; q++) this.people.push({ b, u: R.f() * 4, dir: R.yes(0.5) ? 1 : -1, v: R.n(11, 17), inset: R.n(6, 10.5), x: 0, y: 0, a: 0, dx: 0, dy: 0, leap: 0, cross: null, wave: R.yes(0.4), kid: R.yes(0.18), seed: R.i(0, 9999), still: false });
      }
      for (const p of this.people) this.posePerson(p);
    }
    posePerson(p) {
      const b = p.b, x0 = b.cx0 + p.inset, x1 = b.cx1 - p.inset, y0 = b.cy0 + p.inset, y1 = b.cy1 - p.inset, e = Math.floor(p.u) & 3, f = p.u - Math.floor(p.u);
      if (e === 0) { p.x = x0 + (x1 - x0) * f; p.y = y0; } else if (e === 1) { p.x = x1; p.y = y0 + (y1 - y0) * f; } else if (e === 2) { p.x = x1 - (x1 - x0) * f; p.y = y1; } else { p.x = x0; p.y = y1 - (y1 - y0) * f; }
      p.a = (e + (p.dir > 0 ? 0 : 2)) * Math.PI / 2; p.edge = e % 2 ? y1 - y0 : x1 - x0;
    }
    stepPerson(p) {
      const t = this.truck, dx = p.x + p.dx - t.x, dy = p.y + p.dy - t.y, d2 = dx * dx + dy * dy, speed = Math.hypot(t.vx, t.vy);
      p.still = this.live && d2 < 12000 && speed > 20 && !p.cross;
      // Nobody gets hurt: people always jump clear.
      if (d2 < 3400 && speed > 12) {
        const ca = Math.cos(t.a), sa = Math.sin(t.a), lon = dx * ca + dy * sa, lat = -dx * sa + dy * ca, dir = t.vx * ca + t.vy * sa >= 0 ? 1 : -1;
        if (lon * dir > -28 && lon * dir < 50 && Math.abs(lat) < 17) { const s = lat < 0 ? -1 : 1, q = Math.max(190, speed * 1.5) * DT; p.dx -= sa * s * q; p.dy += ca * s * q; p.leap = 0.4; }
      } else if (p.leap <= 0 && (p.dx || p.dy)) { const m = Math.hypot(p.dx, p.dy), q = Math.min(1, 14 * DT / m); p.dx -= p.dx * q; p.dy -= p.dy * q; }
      p.leap = Math.max(0, p.leap - DT);
      if (p.cross) {
        const c = p.cross;
        if (c.waiting) {
          if (c.node.sig && this.signal(c.node, c.axis) === 'r' && this.signal(c.node, 1 - c.axis) === 'g' && !(this.live && d2 < 90000)) { c.waiting = false; c.node.walk.push(c); }
          else { c.waiting += DT; if (c.waiting > 9) p.cross = null; return; }
        }
        c.u += p.v * (this.live && d2 < 60000 ? 3 : 1.35) * DT / c.len;
        p.x = c.x0 + (c.x1 - c.x0) * c.u; p.y = c.y0 + (c.y1 - c.y0) * c.u;
        if (c.u >= 1) { c.node.walk.splice(c.node.walk.indexOf(c), 1); p.b = c.b; p.cross = null; p.u = c.corner + (p.dir > 0 ? 0.001 : -0.001) + (p.dir < 0 && c.corner === 0 ? 4 : 0); this.posePerson(p); }
        return;
      }
      if (p.still) return;
      const before = Math.floor(p.u);
      p.u += p.dir * p.v * DT / p.edge;
      if (Math.floor(p.u) !== before) {
        const corner = (p.dir > 0 ? Math.floor(p.u) : before) & 3;      // 0 NW, 1 NE, 2 SE, 3 SW
        p.u = (p.u + 4) % 4;
        if (this.R.yes(0.45)) this.startCross(p, corner);
      }
      if (!p.cross) this.posePerson(p);
    }
    startCross(p, corner) {
      const { city } = this, b = p.b, east = corner === 1 || corner === 2, south = corner > 1;
      const node = city.nodes[(b.i + (east ? b.w : 0)) * C.NH + b.j + (south ? b.h : 0)], x = east ? b.cx1 - p.inset : b.cx0 + p.inset, y = south ? b.cy1 - p.inset : b.cy0 + p.inset;
      if (!node || !node.sig) return;
      const over = this.R.i(0, 1);                                       // which road to cross: 0 = the north-south one
      const x1 = over === 0 ? 2 * node.x - x : x, y1 = over === 0 ? y : 2 * node.y - y;
      const exit = over === 0 ? (south ? 3 : 1) : (east ? 2 : 0);
      if (!node.segs[exit]) return;
      const spot = C.placeAt(city, x1, y1); if (!spot.block || ['river', 'rail'].includes(spot.block.kind)) return;
      const q = spot.block, nc = (x1 > (q.cx0 + q.cx1) / 2) ? (y1 > (q.cy0 + q.cy1) / 2 ? 2 : 1) : (y1 > (q.cy0 + q.cy1) / 2 ? 3 : 0);
      p.x = x; p.y = y; p.a = Math.atan2(y1 - y, x1 - x);
      p.cross = { node, axis: over, exit, x0: x, y0: y, x1, y1, len: Math.hypot(x1 - x, y1 - y), u: 0, waiting: 0.01, b: q, corner: nc };
    }

    // ── The engine ───────────────────────────────────────────────
    // Out of the station and onto the street, one way or the other
    leave(dir) {
      const p = this.truck, f = this.city.station.front, s = (dir > 0 ? f.s : f.seg.len - f.s) + 62;
      p.out = dir; p.mode = 'path'; p.u = 0; p.path = curve(this.city.station.x, this.city.station.y, this.city.station.a, ...this.spotAt(f.seg, dir, s, 0));
      p.path.next = { seg: f.seg, dir, s };
    }
    spotAt(seg, dir, s, lat) {
      const d = headingOf(seg, dir), [fx, fy] = DIRS[d], along = dir > 0 ? seg.lo + s : seg.hi - s;
      return [(seg.axis === 1 ? along : seg.road.c) - fy * lat, (seg.axis === 1 ? seg.road.c : along) + fx * lat, d * Q];
    }

    // Controls. A nudge moves over by one; a nudge past the edge of the road, or a long swipe, asks for a turn.
    nudge(d) {
      const p = this.truck;
      if (!this.live && this.t === 0) { this.point(d); return 'turn'; }
      if (p.turn === -d) { p.turn = 0; return 'cancel'; }
      if (p.turn === d) return '';
      if (p.spot === d) { p.turn = d; p.spot = 0; return 'turn'; }
      p.spot += d; return 'move';
    }
    turnAt(d) { const p = this.truck; if (!this.live && this.t === 0) { this.point(d); return 'turn'; } if (p.turn === d) return ''; p.turn = d; p.spot = 0; return 'turn'; }
    // Before rolling out: left or right out of the doors
    point(d) { const st = this.city.station, k = (Math.round(st.a / Q) + d + 4) & 3; this.leave(k < 2 ? 1 : -1); }

    // What happens at the next crossing, given the turn asked for
    ahead2() {
      const p = this.truck, on = p.mode === 'street' ? p : p.path.next, node = this.city.nodes[on.dir > 0 ? on.seg.b : on.seg.a], d = headingOf(on.seg, on.dir), open = e => node.segs[e] && node.segs[e].on && !node.segs[e].closed;
      const left = (d + 3) % 4, right = (d + 1) % 4, ways = { l: open(left), r: open(right), s: open(d) };
      let e = p.turn < 0 && ways.l ? left : p.turn > 0 && ways.r ? right : ways.s ? d : -1; const forced = e < 0; if (forced) { e = this.nav.best(node, d); if (e < 0) e = (d + 2) % 4; }
      return { node, d, e, ways, forced, tip: on.seg === this.city.fire.front.seg ? -1 : this.nav.best(node, d), dist: (p.mode === 'street' ? on.seg.len - p.s : on.seg.len - on.s + p.path.len - p.u), seg: on.seg };
    }
    // Where the engine will be after another q units: [x, y, heading]
    future(q) {
      const p = this.truck; let u = q;
      if (p.mode === 'path') { if (p.u + u <= p.path.len) return p.path.at(p.u + u); const n = p.path.next; return this.spotAt(n.seg, n.dir, n.s + p.u + u - p.path.len, p.path.lat || 0); }
      const k = 1 - Math.exp(-u / Math.max(40, p.v) * 3.4), lat = p.lat + (this.aim - p.lat) * k, w = this.way, turning = w.e !== w.d, end = p.seg.len - (turning ? 18 : 0);
      if (p.s + u <= end) return this.spotAt(p.seg, p.dir, p.s + u, lat);
      const o = p.seg.len - 18, c = this.cornerPath(p.seg, p.dir, turning ? o : p.seg.len, lat); const v = p.s + u - end, n = c.next; return v <= c.len ? c.at(v) : this.spotAt(n.seg, n.dir, n.s + v - c.len, c.lat);
    }
    cornerPath(seg, dir, s, lat) {
      const p = this.truck, w = this.way, next = w.node.segs[w.e], nd = w.e < 2 ? 1 : -1, turning = w.e !== w.d, s1 = turning ? 18 : 0, to = turning ? 0 : SPOTS[next.lanes][p.spot + 1];
      const key = `${w.node.id},${w.d},${w.e},${p.spot},${Math.round(lat)}`; if (this._ck === key) return this._cp;
      const c = curve(...this.spotAt(seg, dir, s, lat), ...this.spotAt(next, nd, s1, to)); c.next = { seg: next, dir: nd, s: s1 }; c.turning = turning; c.lat = to; this._ck = key; return this._cp = c;
    }

    // The driver's own foot: ease off for corners, for whatever is in the way, and for trains.
    pace() {
      const p = this.truck, w = this.way, top = TRUCK.top * (0.86 + 0.14 * this.grip), easeB = TRUCK.ease * (0.55 + 0.45 * this.grip), slow = (gap, v = 0) => v + Math.sqrt(2 * easeB * Math.max(0, gap));
      let cap = top; this.block = null; this.why = '';
      const corner = TRUCK.corner * (0.6 + 0.4 * this.grip);
      if (p.mode === 'path') { if (p.path.turning !== false) cap = corner + (p.path.len - p.u < 26 ? 30 : 0); }
      const goal = this.city.fire.front;
      if (p.mode === 'street' && p.seg === goal.seg) { const left = (p.dir > 0 ? goal.s : goal.seg.len - goal.s) - p.s; cap = Math.min(cap, Math.sqrt(2 * easeB * 0.8 * Math.max(0, left)) + 5); }
      else if (w.e !== w.d) cap = Math.min(cap, Math.sqrt(corner * corner + 2 * easeB * Math.max(0, w.dist - 18)));
      if (p.mode === 'street' && p.seg.railAt >= 0) { const at = (p.dir > 0 ? p.seg.railAt : p.seg.len - p.seg.railAt) - 62 - p.s; if (at > -14 && this.trainNear(p.seg.road.c, Math.max(2.4, at / Math.max(60, p.v) + 1.6))) { const c = slow(at); if (c < cap) { cap = c; this.why = 'train'; } } }
      // Look down the path for the first thing in the way
      const reach = Math.min(230, p.v * 1.25 + 40), cars = [];
      for (const c of this.cars) if (Math.abs(c.x - p.x) < 330 && Math.abs(c.y - p.y) < 330) cars.push(c); for (const c of this.free) if (Math.abs(c.x - p.x) < 300 && Math.abs(c.y - p.y) < 300) cars.push(c);
      if (cars.length) scan: for (let q = 8; q <= reach; q += 13) {
        const f = this.future(q + 21), t = Math.min(1.1, q / Math.max(50, p.v)), fx = Math.cos(f[2]), fy = Math.sin(f[2]);
        for (const c of cars) {
          const vx = c.free ? c.vx : Math.cos(c.a) * c.v, vy = c.free ? c.vy : Math.sin(c.a) * c.v, side = c.free || c.path || !c.yielding ? 0 : clamp((c.want || 0) - c.yo, -3, (c.blast ? 58 : 20) * t);
          const x = c.x + vx * t - Math.sin(c.a) * side, y = c.y + vy * t + Math.cos(c.a) * side; if (Math.abs(x - f[0]) > 44 || Math.abs(y - f[1]) > 44) continue;
          if (!overlap(f[0], f[1], f[2], 8, 9, x, y, c.a, c.L / 2, c.W / 2)) continue;
          const vo = vx * fx + vy * fy, s = Math.max(TRUCK.creep || 32, vo > 0 ? slow(q - 6, vo) : slow(q - 6)); if (s < cap) { cap = s; this.block = c; this.why = 'car'; } break scan;
        }
      }
      return cap;
    }

    stepTruck(input) {
      const p = this.truck; this.here = C.placeAt(this.city, p.x, p.y); p.cool = Math.max(0, p.cool - DT); p.scrape = Math.max(0, p.scrape - DT);
      this.way = this.ahead2(); this.aim = p.mode === 'street' ? SPOTS[p.seg.lanes][p.spot + 1] : 0;
      const go = this.live && !this.done;
      // The horn runs on the air tank
      p.horn = go && !!input.horn && !this.dry; if (p.horn) { this.air = Math.max(0, this.air - DT / AIR_S); if (this.air === 0) this.dry = true; } else { this.air = Math.min(1, this.air + DT / FILL_S); if (this.dry && (!input.horn || this.air > 0.3)) this.dry = this.air < 0.12; }
      const cap = go ? input.brake ? 0 : this.pace() : 0, was = p.v;
      if (p.v > cap) p.v = Math.max(cap, p.v - TRUCK.brake * (0.5 + 0.5 * this.grip) * (go && !input.brake ? 1 : 0.8) * DT); else p.v = Math.min(cap, p.v + TRUCK.accel * (0.7 + 0.3 * this.grip) * Math.max(0, 1 - p.v / TRUCK.top) * DT);
      p.braking = was - p.v > 1.1;
      const px = p.x, py = p.y, pa = p.a; let ds = p.v * DT;
      if (p.mode === 'street') {
        const vt = clamp((this.aim - p.lat) * 4.6, -1, 1) === 0 ? 0 : clamp((this.aim - p.lat) * 4.6, -66, 66) * Math.min(1, p.v / 70); p.latV += (vt - p.latV) * Math.min(1, 8 * DT * (0.6 + 0.4 * this.grip)); p.lat += p.latV * DT; p.s += ds;
        const w = this.way, turning = w.e !== w.d, end = p.seg.len - (turning ? 18 : 0);
        if (p.s >= end && p.seg !== this.city.fire.front.seg) { const over = p.s - end; p.path = this.cornerPath(p.seg, p.dir, end, p.lat); if (turning) { p.turn = 0; p.spot = 0; } p.mode = 'path'; p.u = over; p.latV = 0; this._ck = null; }
        else { const [x, y, a] = this.spotAt(p.seg, p.dir, p.s, p.lat); p.x = x; p.y = y; p.a = wrap(a + Math.atan2(p.latV, Math.max(50, p.v)) * 0.95); }
      } else p.u += ds;
      if (p.mode === 'path') {
        if (p.u >= p.path.len) { const n = p.path.next; p.mode = 'street'; p.seg = n.seg; p.dir = n.dir; p.s = n.s + p.u - p.path.len; p.lat = p.path.lat || 0; p.latV = 0; p.path = null; const [x, y, a] = this.spotAt(p.seg, p.dir, p.s, p.lat); p.x = x; p.y = y; p.a = wrap(a); }
        else { const [x, y, a] = p.path.at(p.u); p.x = x; p.y = y; p.a = wrap(a); }
      }
      p.a = wrap(pa + clamp(wrap(p.a - pa), -4.6 * DT, 4.6 * DT));      // 20 tons don't snap round
      p.vx = (p.x - px) / DT; p.vy = (p.y - py) / DT; if (Math.hypot(p.vx, p.vy) > 400) { p.vx = Math.cos(p.a) * p.v; p.vy = Math.sin(p.a) * p.v; }
      p.yaw = wrap(p.a - pa) / DT; p.slip = Math.abs(p.yaw) * p.v > 170 ? 40 : 0;
      this.top = Math.max(this.top, p.v);
      const goal = this.city.fire.front; if (go && p.mode === 'street' && p.seg === goal.seg && (p.dir > 0 ? goal.s : goal.seg.len - goal.s) - p.s < 5) { this.done = 'arrived'; p.v = 0; this.events.push({ type: 'arrive' }); }
    }

    crash(what, x, y, impact, car) {
      const p = this.truck; if (p.cool > 0 || this.done || !this.live) return;
      p.cool = 2.2; p.v = 0; this.crashes++; const dx = x - p.x, dy = y - p.y, ca = Math.cos(p.a), sa = Math.sin(p.a);
      this.events.push({ type: 'crash', what, x, y, impact, n: this.crashes, at: [dx * ca + dy * sa, -dx * sa + dy * ca], col: car ? car.col : null });
    }
    collide() {
      const p = this.truck, hl = TRUCK.L / 2, hw = TRUCK.W / 2;
      const hitCar = c => {
        const dx = c.x - p.x, dy = c.y - p.y; if (dx * dx + dy * dy > 3600) return;
        const r = overlap(p.x, p.y, p.a, hl, hw, c.x, c.y, c.a, c.L / 2, c.W / 2); if (!r) return;
        const cvx = c.free ? c.vx : c.parked ? 0 : Math.cos(c.a) * c.v, cvy = c.free ? c.vy : c.parked ? 0 : Math.sin(c.a) * c.v, hit = Math.max(0, -((p.vx - cvx) * r.nx + (p.vy - cvy) * r.ny));
        const hard = hit > HARD && p.cool <= 0, heavy = c.L > 34 ? 0.6 : 1, tc = Math.cos(p.a), ts = Math.sin(p.a), lo = clamp(dx * tc + dy * ts, -hl, hl), la = clamp((-dx * ts + dy * tc) * 1.5, -hw, hw), sx = p.x + lo * tc - la * ts, sy = p.y + lo * ts + la * tc, first = !c.free;
        // Push it clear of the engine, to whichever side it's already on
        const side = -(c.x - p.x) * Math.sin(p.a) + (c.y - p.y) * Math.cos(p.a) >= 0 ? 1 : -1, ox = -Math.sin(p.a) * side, oy = Math.cos(p.a) * side, push = hard ? 120 : 34;
        this.knock(c, -r.nx * hit * 0.8 * heavy + ox * push, -r.ny * hit * 0.8 * heavy + oy * push, first ? clamp(hit * 0.02 * side, -3, 3) : 0);
        c.x -= r.nx * (r.depth + 0.4); c.y -= r.ny * (r.depth + 0.4);
        if (hard) this.crash(c.kind, sx, sy, hit, c); else if (hit > 10) { p.v *= 1 - Math.min(0.3, hit * 0.004); if (p.scrape <= 0) { p.scrape = 0.2; this.events.push({ type: 'scrape', x: sx, y: sy, impact: hit }); } }
      };
      for (const c of this.parkedGrid.near(p.x, p.y, 44, this.scratch)) if (!c.free) hitCar(c);
      for (let i = this.cars.length - 1; i >= 0; i--) hitCar(this.cars[i]);
      for (const c of this.free) hitCar(c);
      if (p.v > 16) for (const o of this.props.near(p.x, p.y, 32, this.scratch)) {
        if (o.hit) continue;
        const dx = o.x - p.x, dy = o.y - p.y, ca = Math.cos(p.a), sa = Math.sin(p.a);
        if (Math.abs(dx * ca + dy * sa) > hl + o.r || Math.abs(-dx * sa + dy * ca) > hw + o.r) continue;
        o.hit = true; if (o.kind !== 'cone') this.knocked++;
        this.events.push({ type: 'prop', prop: o, vx: p.vx, vy: p.vy, speed: p.v });
      }
      const { rail } = this.city;
      if (rail) for (const t of this.trains) {
        const mid = (t.lo + t.hi) / 2, l = (t.hi - t.lo) / 2, v = rail.axis === 0;
        if (overlap(p.x, p.y, p.a, hl, hw, v ? rail.c : mid, v ? mid : rail.c, 0, v ? rail.train.half : l, v ? l : rail.train.half)) this.crash('train', p.x + Math.cos(p.a) * 20, p.y + Math.sin(p.a) * 20, 200);
      }
    }

    // One tick. live = the run is on: the clock runs, the siren is going and the engine rolls.
    step(input, live) {
      this.live = live && !this.done;
      if (this.alarm && this.live && Math.hypot(this.truck.x - this.city.station.x, this.truck.y - this.city.station.y) > 150) this.alarm = false;
      this.time += DT; if (this.live) this.t += DT;
      this.stepTrains();
      for (const lists of this.lanes) for (const l of lists) for (let i = 0; i < l.length; i++) { const c = l[i], n = l.length; this.stepCar(c, i ? l[i - 1] : null); if (l.length < n) i--; }
      for (const n of this.city.nodes) for (let i = n.occ.length - 1; i >= 0; i--) { const c = n.occ[i]; if (c._n !== this.time) { c._n = this.time; this.stepTurn(c); } }
      for (const c of this.free) this.stepFree(c);
      for (const p of this.people) this.stepPerson(p);
      this.stepTruck(input);
      if (!this.done) this.collide();
      const p = this.truck;
      for (const f of this.scatter) { const d = Math.hypot(f.x - p.x, f.y - p.y); f.up = d < (p.horn ? 300 : 130) ? Math.min(1, f.up + DT * 1.2) : Math.max(0, f.up - DT * 0.12); }
    }
    // Let the town settle before a run. For the last few seconds the station's own signal holds the street clear.
    warm(seconds) { const n = Math.round(seconds / DT); for (let i = 0; i < n; i++) { if (i === n - 240) this.alarm = true; this.step({}, false); } this.events.length = 0; }
  }

  // A smooth path between two poses, measured by length
  function curve(x0, y0, a0, x1, y1, a1) {
    const d = Math.hypot(x1 - x0, y1 - y0), k = d * (Math.abs(wrap(a1 - a0)) > 0.6 ? 0.42 : 0.33), bx = x0 + Math.cos(a0) * k, by = y0 + Math.sin(a0) * k, cx = x1 - Math.cos(a1) * k, cy = y1 - Math.sin(a1) * k, N = 26, P = [[x0, y0, 0]];
    for (let i = 1; i <= N; i++) { const u = i / N, v = 1 - u, x = v * v * v * x0 + 3 * v * v * u * bx + 3 * v * u * u * cx + u * u * u * x1, y = v * v * v * y0 + 3 * v * v * u * by + 3 * v * u * u * cy + u * u * u * y1, q = P[i - 1]; P.push([x, y, q[2] + Math.hypot(x - q[0], y - q[1])]); }
    const len = P[N][2], turn = wrap(a1 - a0);
    return { len, at(s) { s = clamp(s, 0, len); let i = 1; while (i < N && P[i][2] < s) i++; const a = P[i - 1], b = P[i], u = (s - a[2]) / Math.max(1e-6, b[2] - a[2]), h = Math.atan2(b[1] - a[1], b[0] - a[0]), g = i < N ? Math.atan2(P[i + 1][1] - b[1], P[i + 1][0] - b[0]) : a1, e = i > 1 ? Math.atan2(a[1] - P[i - 2][1], a[0] - P[i - 2][0]) : a0; const h0 = h + wrap(e - h) / 2, h1 = h + wrap(g - h) / 2; return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, h0 + wrap(h1 - h0) * u]; }, turn };
  }

  // ── Finding the way ────────────────────────────────────────────
  // Cost to the fire from every crossing and way of arriving. best(node, d): which way to go, arriving at node heading d.
  function navigator(city, knowsJams) {
    const F = city.fire.front, goal = F.seg, N = city.nodes, J = new Float64Array(N.length * 4).fill(1e9), TURN = 170, open = s => s && s.on && !s.closed;
    const id = new Map(N.map((n, i) => [n, i])), cost = s => s.len + 74 + (knowsJams && s.jam ? s.len * 0.9 : 0) + (knowsJams && s.railAt >= 0 ? 110 : 0);
    const via = (i, d, e) => { const s = N[i].segs[e]; if (!open(s) || e === (d + 2) % 4) return 1e9; const up = s.a === i, t = e === d ? 0 : TURN; return s === goal ? t + 74 + (up ? F.s : goal.len - F.s) : t + cost(s) + J[(up ? s.b : s.a) * 4 + e]; };
    for (let again = true, k = 0; again && k < 400; k++) { again = false; for (let i = 0; i < N.length; i++) for (let d = 0; d < 4; d++) { let b = 1e9; for (let e = 0; e < 4; e++) b = Math.min(b, via(i, d, e)); if (b < J[i * 4 + d] - 1e-6) { J[i * 4 + d] = b; again = true; } } }
    return {
      best(node, d) { const i = id.get(node); let b = 1e9, w = -1; for (let e = 0; e < 4; e++) { const c = via(i, d, e); if (c < b - 1e-6) { b = c; w = e; } } return w; },
      from(seg, dir, s) { return seg === goal && (dir > 0 ? F.s : goal.len - F.s) > s ? (dir > 0 ? F.s : goal.len - F.s) - s : (cost(seg) - 74) * (1 - s / seg.len) + 74 + J[(dir > 0 ? seg.b : seg.a) * 4 + headingOf(seg, dir)]; },
      // The crossings from here to the fire, as points
      line(seg, dir, x, y) { const pts = [[x, y]]; let s = seg, d = headingOf(seg, dir), n = N[dir > 0 ? seg.b : seg.a]; for (let k = 0; k < 60 && s !== goal; k++) { pts.push([n.x, n.y]); const e = this.best(n, d); if (e < 0) break; s = n.segs[e]; d = e; n = N[s.a === id.get(n) ? s.b : s.a]; } pts.push(goal.axis === 1 ? [goal.lo + F.s, goal.road.c] : [goal.road.c, goal.lo + F.s]); return pts; },
    };
  }
  // An expert's drive to the fire, in seconds
  function parFor(city) { const nav = navigator(city, true), f = city.station.front; return Math.min(...[1, -1].map(dir => nav.from(f.seg, dir, dir > 0 ? f.s : f.seg.len - f.s))) / PAR_V + 2; }
  const PAR_V = 150;

  // ── A driver for testing, and for ?bot ─────────────────────────
  // o: react (seconds late), slip (chance of missing a hazard), map (knows the jams), horn
  function bot(world, o = {}) {
    const { city } = world, k = { react: 0.1, slip: 0, map: true, horn: true, ...o }, nav = navigator(city, k.map), R = rngOf(k.seed || 7), log = []; let tick = 0, seen = new Map(), horn = false, honk = 0;
    return () => {
      const p = world.truck, w = world.way; log.push([...world.cars, ...world.free].filter(c => Math.abs(c.x - p.x) < 420 && Math.abs(c.y - p.y) < 420).map(c => ({ c, x: c.x, y: c.y, vx: c.free ? c.vx : Math.cos(c.a) * c.v, vy: c.free ? c.vy : Math.sin(c.a) * c.v, risk: c.risk })));
      if (log.length > 90) log.shift(); honk = Math.max(0, honk - DT);
      if (tick++ % 6 || !w) return { horn: honk > 0 };
      const view = log[Math.max(0, log.length - 1 - Math.round(k.react / DT))];
      if (p.mode !== 'street') return { horn: honk > 0 };
      // Turns
      const e = p.seg === city.fire.front.seg ? w.d : nav.best(w.node, w.d), need = e === (w.d + 1) % 4 ? 1 : e === (w.d + 3) % 4 ? -1 : 0;
      if (w.dist < 230 && need !== p.turn) { if (need) world.turnAt(need); else p.turn = 0; }
      // Where on the road: how far each spot is clear, as far as this driver has noticed
      const [fx, fy] = DIRS[w.d], reach = p.v * 1.7 + 70, L = SPOTS[p.seg.lanes], gap = [reach, reach, reach]; let trouble = false;
      for (const q of view) {
        if (!seen.has(q.c)) seen.set(q.c, R.f() < k.slip); if (seen.get(q.c)) continue;
        const x = q.x + q.vx * k.react - p.x, y = q.y + q.vy * k.react - p.y, lon = x * fx + y * fy; if (lon < -20 || lon > reach) continue;
        const side = -x * fy + y * fx + p.lat, v = q.vx * fx + q.vy * fy, meet = v < 0 ? lon * p.v / (p.v - v + 1) : lon, cos = Math.abs(Math.cos(q.c.a - p.a)), hw = q.c.W / 2 * cos + q.c.L / 2 * Math.sqrt(1 - cos * cos), more = q.c.free || !q.c.yielding ? 0 : (q.c.want || 0) - q.c.yo, s = side + (v < 0 ? -more : more);
        for (let i = 0; i < 3; i++) if (Math.abs(s - L[i]) < hw + 10) gap[i] = Math.min(gap[i], Math.max(0, meet - 20));
        if (q.risk && lon < 330) trouble = true;
      }
      if (k.horn && trouble && world.air > 0.35 && !honk) honk = 0.55;
      if (!p.turn) { const val = i => gap[i] - (i === 1 ? 0 : i === 0 ? 46 : 26) - (i === p.spot + 1 ? 0 : 16); let b = p.spot + 1; for (let i = 0; i < 3; i++) if (val(i) > val(b) + 4) b = i; if (b - 1 !== p.spot) p.spot += Math.sign(b - 1 - p.spot); }
      return { horn: honk > 0 };
    };
  }

  return { World, bot, navigator, parFor, overlap, wrap, headingOf, laneOff, DT, TRUCK, MPH, KINDS, SPOTS, MOOD, HARD };
})();

if (typeof module !== 'undefined') module.exports = Engine;
