// First Due: the simulation. A World runs one town at a fixed 60 steps a second: the truck,
// traffic that pulls over for the siren, signals, trains, people on the pavements, collisions.
// No DOM: shared by the page and tools/firstdue/validate.mjs (which drives it with bot()).

const Engine = (() => {
  'use strict';
  const C = typeof City !== 'undefined' ? City : require('./city.js');
  const { DIRS, LANE, PARK, WALK, clamp, rngOf } = C;
  const TAU = Math.PI * 2, DT = 1 / 60;
  const wrap = a => { a %= TAU; return a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a; };

  const TRUCK = { L: 50, W: 17, max: 238, accel: 172, brake: 330, softMax: 122 };
  const CRASH_S = 5, MAX_CRASHES = 5;
  const HARD = 140, HARD_CAR = 130;             // closing speed that counts as a crash (walls, vehicles)
  const HORN = 430;                             // how far the air horn carries
  const MPH = 0.235, CORNER = 124;              // the speed it settles to in a square turn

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

  // One tick of the truck's own motion.
  // input: { ang: heading to steer for, or null to brake, cap: speed limit } or, in wheel mode, { wheel: true, gas, brake, steer,
  // hold: heading to settle on while the wheel is centred }. halt > 0 overrides it.
  function roll(p, input, g, soft, halt) {
    const ca = Math.cos(p.a), sa = Math.sin(p.a);
    let vf = p.vx * ca + p.vy * sa, vl = -p.vx * sa + p.vy * ca;
    const top = soft ? TRUCK.softMax : TRUCK.max * (0.88 + 0.12 * g), lat = 430 * (0.45 + 0.55 * g), speed = Math.abs(vf);
    const wMax = Math.min(3.3, lat / Math.max(speed, 1));
    let wt = 0, go = 0, stop = 0;
    if (halt) stop = halt;
    else if (input.wheel) {
      wt = input.steer * wMax * Math.max(input.gas || input.brake ? 0.4 : 0, Math.min(1, speed / 46)) * (vf < -2 ? -1 : 1);
      p.sw = input.steer ? (p.sw || 0) + DT : 0;
      if (!input.steer && input.hold !== undefined && vf > 20) wt = clamp(wrap(input.hold - p.a) * 5, -1, 1) * wMax;
      if (p.sw > 0.16 && !input.brake && vf > 138 * (0.5 + 0.5 * g)) stop = 0.62;        // holding a turn eases off by itself
      else if (input.brake) { if (vf > 6) stop = 1; else go = -1; } else if (input.gas) { if (vf < -6) stop = 1; else go = 1; } else stop = 0.16;
    } else if (input.ang === null || input.ang === undefined) stop = 0.85;
    else {
      const diff = wrap(input.ang - p.a), ad = Math.abs(diff);
      wt = clamp(diff * 7, -1, 1) * wMax;
      // Easing off in corners: the sharper the turn asked for, the lower the speed it settles to
      const cap = ad < 0.42 ? top : ad > 2.3 ? 40 : CORNER * (0.5 + 0.5 * g) + (0.9 - Math.min(ad, 0.9)) * 110;
      if (vf > Math.min(cap, input.cap || 999) + 6) stop = 0.62; else go = ad > 2.3 ? 0.35 : 1;
    }
    p.w += (wt - p.w) * Math.min(1, 11 * DT);
    if (go > 0) vf += go * TRUCK.accel * (0.55 + 0.45 * g) * Math.max(0, 1 - Math.max(0, vf) / top) * 1.18 * DT;
    if (go < 0) vf = Math.max(-72, vf - 120 * DT);
    if (stop) { const b = TRUCK.brake * stop * (0.4 + 0.6 * g) * DT; vf = Math.abs(vf) < b ? 0 : vf - Math.sign(vf) * b; }
    if (vf > top) vf -= (soft ? 210 : 60) * DT;
    p.braking = stop > 0.3 && vf > 8;
    p.a = wrap(p.a + p.w * DT);
    // Tyres: sideways speed bleeds off at a rate set by the road's grip
    vl *= Math.exp(-(g > 0.95 ? 12 : g > 0.85 ? 9.5 : 7) * (soft ? 0.7 : 1) * DT);
    const c2 = Math.cos(p.a), s2 = Math.sin(p.a), wx = ca * vf - sa * vl, wy = sa * vf + ca * vl;
    // Turning swings the nose first; the body keeps its old direction until the tyres catch it
    const f2 = wx * c2 + wy * s2, l2 = -wx * s2 + wy * c2, keep = Math.sign(f2 || 1) * Math.hypot(f2, l2 * 0.75);
    p.slip = Math.abs(l2); p.vx = c2 * keep - s2 * l2; p.vy = s2 * keep + c2 * l2;
    p.x += p.vx * DT; p.y += p.vy * DT;
  }

  class World {
    constructor(city) {
      this.city = city; this.time = 0; this.t = 0; this.events = [];
      this.crashes = 0; this.knocked = 0; this.top = 0; this.done = null;   // 'arrived' | 'wrecked'
      this.alarm = false; this.deaf = -9;
      this.grip = 1 - (1 - city.cond.grip) * 0.6;    // slick, not hopeless
      const R = this.R = rngOf(city.seed ^ 0x51ED);
      const st = city.station;
      this.truck = { x: st.x, y: st.y, a: st.a, vx: 0, vy: 0, w: 0, stun: 0, cool: 0, slip: 0, braking: false, horn: false, scrape: 0 };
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
      this.gates = city.segs.filter(s => s.on && s.railAt >= 0).map(s => ({ seg: s, down: 0, broken: false, q: s.axis === 1 ? s.road.c : s.road.c }));
      this.spawnCars(); this.spawnPeople();
      this.scratch = []; this.scratch2 = []; this.trains = [];
      this.scatter = city.flocks.map(f => ({ ...f, up: 0 }));
    }

    vehicle(kind, o) {
      const [L, W, H, vmax] = KINDS[kind], R = this.R;
      const col = kind === 'taxi' ? '#efb82e' : kind === 'police' ? '#eef0f2' : kind === 'garbage' ? '#5d8a55' : kind === 'bus' ? R.pick(['#c4a02f', '#3f7fae', '#c04a3f']) : kind === 'van' || kind === 'truck' ? R.pick(VANS) : R.pick(PAINT);
      return { kind, L, W, H, col, v: 0, vmax: vmax * R.n(0.86, 1.12), x: 0, y: 0, a: 0, yo: 0, alert: 0, yielding: false, hold: 0, wait: 0, seed: R.i(0, 255),
        react: R.yes(0.11) ? R.n(3.2, 6) : R.n(0.12, 0.85), ...o };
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
      const p = this.truck, dx = p.x - c.x, dy = p.y - c.y; let want = false, blast = false;
      if (this.live && dx < 460 && dx > -460 && dy < 460 && dy > -460) {
        const lon = dx * ca + dy * sa, lat = Math.abs(-dx * sa + dy * ca), pv = p.vx * ca + p.vy * sa;
        if (lat < 62) { if (lon > -430 && lon < 300) want = !(pv > 30 && lon > 34) && !(pv < -30 && lon < -34); }
        else if (Math.abs(c.node.x - p.x) + Math.abs(c.node.y - p.y) < 330) want = true;          // waiting in a side street
        blast = p.horn && want && dx * dx + dy * dy < HORN * HORN;
        if (blast) { if (!c.blast) this.events.push({ type: 'heard', car: c }); c.blast = 2.4; c.alert = Math.max(c.alert, c.react + 0.9); } else if (want) c.alert += DT;
        if (want && !c.blast && c.react > 3 && c.alert < c.react && dx * p.vx + dy * p.vy < 0 && dx * dx + dy * dy < 102400 && (lat < 62 || c.v > 25 && c.seg.len - c.s < 90)) this.deaf = this.time;                 // someone the horn would help with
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
        want = seg.lanes === 2 ? 5.5 : c.W > 13 ? 4.2 : 6;
        if (c.blast) { if (seg.lanes === 2) want = c.lane ? 6.5 : 10; else if (c.kt !== undefined && c.kt > this.time ? c.kerb : (c.kt = this.time + 0.25, c.kerb = this.kerb(c, ca, sa))) want = 13.5 - (c.W > 13 ? 2 : 0); }
        vt = c.yo < want - 0.6 ? Math.min(vt, c.blast ? 44 : 30) : 0;
      }
      vt = Math.min(vt, Math.max(0, gap) * 2.1);
      c.brake = vt < c.v - 4;
      c.v = vt > c.v ? Math.min(vt, c.v + 85 * DT) : Math.max(vt, c.v - 300 * DT);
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
      if (d2 < 2600 && speed > 12) {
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
    // Help for a thumb or a key that's nearly right (input.help). Heading straight along a street settles the engine on
    // its middle; a turn asked for early waits for the crossing, and one asked for early or late still lands in the street.
    assist(input) {
      const p = this.truck, { city } = this, v = Math.hypot(p.vx, p.vy), Q = Math.PI / 2;
      const want = input.wheel ? p.a : input.ang; if (want === null || want === undefined || v < 24) return input;
      const q = Math.round(want / Q) & 3, off = Math.abs(wrap(want - q * Q)), g = 0.5 + 0.5 * this.grip;
      const [fx, fy] = DIRS[q], h = this.here, axis = q % 2 ? 0 : 1;
      // Aim for the middle of a street running along q
      const along = (c, most) => { const e = axis === 1 ? (c - p.y - p.vy * 0.2) * fx : (p.x + p.vx * 0.2 - c) * fy, reach = 46 + v * 0.42; return q * Q + clamp(Math.atan2(e, reach), -most, most); };
      if (input.wheel) {
        if (input.steer || off > 0.5) return input;
        const c = h.seg && h.seg.axis === axis ? h.seg.road.c : h.node && h.node.segs[q] ? h.node.segs[q].road.c : null;
        return { ...input, hold: c === null ? q * Q : along(c, 0.3) };
      }
      if (off > 0.3) return input;
      const mix = a => ({ ...input, ang: wrap(input.ang + wrap(a - input.ang) * (1 - off / 0.3)) });
      if (h.seg && h.seg.axis === axis) return mix(along(h.seg.road.c, Math.abs(wrap(want - p.a)) > 0.5 ? 0.62 : 0.3));
      const seg = h.node ? h.node.segs[q] : null;
      if (h.node) return seg && !seg.closed ? mix(along(seg.road.c, 0.62)) : input;
      if (!h.seg) return input;
      // In a cross street, asking for a turn: which crossing is coming?
      const t = h.seg.axis === 1 ? (p.vx > 0 ? 0 : 2) : (p.vy > 0 ? 1 : 3), [tx, ty] = DIRS[t];
      if (Math.cos(p.a - t * Q) < 0.8) return input;
      const node = city.nodes[t < 2 ? h.seg.b : h.seg.a], back = city.nodes[t < 2 ? h.seg.a : h.seg.b];
      const D = (node.x - p.x) * tx + (node.y - p.y) * ty, gone = (p.x - back.x) * tx + (p.y - back.y) * ty;
      if (gone < 95 && back.segs[q] && !back.segs[q].closed) return input;                    // just past the last one: braking round is up to the driver
      const out = node.segs[q]; if (!out || out.closed) return input;
      const corner = CORNER * g, swing = 40 + Math.min(v, corner + 20) * 0.34 / (0.4 + 0.6 * this.grip);
      if (D > swing + v * 0.95) return input;
      if (D > swing) return { ...input, ang: t * Q + clamp(Math.atan2(h.seg.axis === 1 ? (h.seg.road.c - p.y) * tx : (p.x - h.seg.road.c) * ty, 60 + v * 0.4), -0.3, 0.3), cap: corner + Math.max(0, D - swing) * 1.1 };
      return mix(along(out.road.c, 0.62));
    }
    stepTruck(input) {
      const p = this.truck; this.here = C.placeAt(this.city, p.x, p.y);
      p.stun = Math.max(0, p.stun - DT); p.cool = Math.max(0, p.cool - DT); p.horn = !!input.horn; p.scrape = Math.max(0, p.scrape - DT);
      if (input.help && this.live && !this.done && p.stun <= 0) input = this.assist(input);
      roll(p, input, this.grip, this.here.soft, !this.live || this.done ? 1 : p.stun > 0 ? 0.5 : 0);
      this.top = Math.max(this.top, Math.hypot(p.vx, p.vy));
    }

    crash(what, x, y, impact) {
      const p = this.truck;
      if (p.cool > 0 || this.done || !this.live) return;
      p.cool = 1.6; p.stun = 0.5; this.crashes++;
      this.events.push({ type: 'crash', what, x, y, impact, n: this.crashes });
      if (this.crashes >= MAX_CRASHES) { this.done = 'wrecked'; this.events.push({ type: 'wrecked' }); }
    }
    bounce(r, vx, vy, limit, what, give = 1.02) {  // truck against something; (vx, vy) is the other thing's velocity, give how much of a soft hit the truck feels
      const p = this.truck, vn = (p.vx - vx) * r.nx + (p.vy - vy) * r.ny;
      if (vn >= 0) return 0;
      const hit = -vn, hard = hit > limit, px = p.x - r.nx * 12, py = p.y - r.ny * 12;
      p.vx -= r.nx * vn * (hard ? 1.32 : give); p.vy -= r.ny * vn * (hard ? 1.32 : give);
      if (hard) { p.vx *= 0.45; p.vy *= 0.45; this.crash(what, px, py, hit); }
      else if (hit > 14) {
        p.vx *= 0.985; p.vy *= 0.985;
        if (p.scrape <= 0) { p.scrape = 0.16; this.events.push({ type: 'scrape', x: px, y: py, impact: hit }); }
      }
      return hit;
    }
    collide() {
      const p = this.truck, hl = TRUCK.L / 2, hw = TRUCK.W / 2;
      for (let pass = 0; pass < 2; pass++) for (const s of this.solids.near(p.x, p.y, 32, this.scratch)) {
        const tree = s.kind === 'tree';
        const r = tree ? overlap(p.x, p.y, p.a, hl, hw, s.x, s.y, 0, 2.4, 2.4) : overlap(p.x, p.y, p.a, hl, hw, (s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, 0, (s.x1 - s.x0) / 2, (s.y1 - s.y0) / 2);
        if (!r) continue;
        p.x += r.nx * r.depth; p.y += r.ny * r.depth;
        this.bounce(r, 0, 0, HARD, s.kind);
      }
      const hitCar = c => {
        const dx = c.x - p.x, dy = c.y - p.y; if (dx * dx + dy * dy > 3600) return;
        const r = overlap(p.x, p.y, p.a, hl, hw, c.x, c.y, c.a, c.L / 2, c.W / 2); if (!r) return;
        const cvx = c.free ? c.vx : c.parked ? 0 : Math.cos(c.a) * c.v, cvy = c.free ? c.vy : c.parked ? 0 : Math.sin(c.a) * c.v;
        const share = c.pinned ? 1 : 0.35, before = { x: p.vx, y: p.vy };
        p.x += r.nx * r.depth * share; p.y += r.ny * r.depth * share;
        const hit = this.bounce(r, cvx, cvy, HARD_CAR, c.kind, c.pinned ? 1.02 : c.L > 34 ? 0.55 : 0.3);      // twenty tons: a car it nudges goes flying
        const first = !c.free, lever = ((c.x - p.x) * r.ny - (c.y - p.y) * r.nx) * 0.02, heavy = c.L > 34 ? 0.55 : 1;
        this.knock(c, -r.nx * hit * 1.05 * heavy + (first ? before.x * 0.12 + cvx * 0.4 : 0), -r.ny * hit * 1.05 * heavy + (first ? before.y * 0.12 + cvy * 0.4 : 0), clamp(lever * hit * 0.03, -4, 4));
        c.x -= r.nx * r.depth * (1 - share + 0.02); c.y -= r.ny * r.depth * (1 - share + 0.02);
      };
      for (const c of this.parkedGrid.near(p.x, p.y, 44, this.scratch)) if (!c.free) hitCar(c);
      for (let i = this.cars.length - 1; i >= 0; i--) hitCar(this.cars[i]);
      for (const c of this.free) hitCar(c);
      const speed = Math.hypot(p.vx, p.vy);
      if (speed > 16) for (const o of this.props.near(p.x, p.y, 32, this.scratch)) {
        if (o.hit) continue;
        const dx = o.x - p.x, dy = o.y - p.y, ca = Math.cos(p.a), sa = Math.sin(p.a);
        if (Math.abs(dx * ca + dy * sa) > hl + o.r || Math.abs(-dx * sa + dy * ca) > hw + o.r) continue;
        o.hit = true; if (o.kind !== 'cone') this.knocked++;
        const f = o.kind === 'cone' || o.kind === 'bin' ? 0.99 : 0.93; p.vx *= f; p.vy *= f;
        this.events.push({ type: 'prop', prop: o, vx: p.vx, vy: p.vy, speed });
      }
      const { rail } = this.city;
      if (rail) for (const t of this.trains) {
        const mid = (t.lo + t.hi) / 2, l = (t.hi - t.lo) / 2, v = rail.axis === 0;
        const r = overlap(p.x, p.y, p.a, hl, hw, v ? rail.c : mid, v ? mid : rail.c, 0, v ? rail.train.half : l, v ? l : rail.train.half);
        if (!r) continue;
        p.x += r.nx * r.depth; p.y += r.ny * r.depth;
        const vn = p.vx * r.nx + p.vy * r.ny; if (vn < 0) { p.vx -= r.nx * vn; p.vy -= r.ny * vn; }
        p.vx = p.vx * 0.4 + r.nx * 95 + (v ? 0 : t.dir * 50); p.vy = p.vy * 0.4 + r.ny * 95 + (v ? t.dir * 50 : 0);
        this.crash('train', p.x, p.y, 200);
      }
      for (const g of this.gates) if (g.down > 0.5 && !g.broken) {
        const s = g.seg, along = s.axis === 1 ? p.x : p.y, across = s.axis === 1 ? p.y : p.x;
        if (Math.abs(across - s.road.c) < s.half + 6 && Math.abs(Math.abs(along - s.lo - s.railAt) - 26) < 14 && speed > 20) { g.broken = true; this.events.push({ type: 'gate', x: p.x, y: p.y }); p.vx *= 0.9; p.vy *= 0.9; }
      }
    }

    // One tick. live = the run is on: the clock runs, the siren is going and the truck obeys.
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
      const p = this.truck, z = this.city.fire.zone;
      for (const f of this.scatter) { const d = Math.hypot(f.x - p.x, f.y - p.y); f.up = d < (this.live && p.horn ? 300 : 130) ? Math.min(1, f.up + DT * 1.2) : Math.max(0, f.up - DT * 0.12); }
      if (this.live && p.x > z.x0 && p.x < z.x1 && p.y > z.y0 && p.y < z.y1) { this.done = 'arrived'; this.events.push({ type: 'arrive' }); }
    }
    // Let the town settle before a run. For the last few seconds the station's own signal holds the street clear.
    warm(seconds) { const n = Math.round(seconds / DT); for (let i = 0; i < n; i++) { if (i === n - 240) this.alarm = true; this.step({ ang: null }, false); } this.events.length = 0; }
  }

  // ── Scoring ────────────────────────────────────────────────────
  // The fire grows with the clock: up to five parts of the building are left standing.
  const SAVE_AT = [1.28, 1.5, 1.78, 2.15, 2.7];            // times par
  const savedFor = (seconds, par) => { let n = 5; for (const k of SAVE_AT) if (seconds > par * k) n--; return n; };
  const finalTime = (t, crashes) => t + crashes * CRASH_S;

  // ── Finding the way ────────────────────────────────────────────
  // look(x, y) gives [driving distance left to the fire, way to go, way to go after the next corner]. Directions are 0 E, 1 S, 2 W, 3 N.
  function navigator(world) {
    const { city } = world, F = city.fire.front, goal = F.seg, gs = goal.lo + F.s, cost = city.nodes.map(() => 1e9), via = city.nodes.map(() => -1);
    const id = new Map(city.nodes.map((n, i) => [n, i])), len = s => (s.hi - s.lo + 60) * (s.jam ? 1.5 : 1), open = s => s && s.on && !s.closed, along = (s, x, y) => s.axis === 1 ? x : y;
    cost[goal.a] = gs - goal.lo + 30; cost[goal.b] = goal.hi - gs + 30; via[goal.a] = goal.axis === 1 ? 0 : 1; via[goal.b] = goal.axis === 1 ? 2 : 3;
    for (const done = new Set(); ;) {
      let k = -1; for (let i = 0; i < cost.length; i++) if (!done.has(i) && cost[i] < 1e9 && (k < 0 || cost[i] < cost[k])) k = i; if (k < 0) break; done.add(k);
      for (let d = 0; d < 4; d++) { const s = city.nodes[k].segs[d]; if (!open(s) || s === goal) continue; const o = s.a === k ? s.b : s.a, c = cost[k] + len(s); if (c < cost[o]) { cost[o] = c; via[o] = (d + 2) % 4; } }
    }
    const back = s => s.axis === 1 ? 2 : 3, fwd = s => s.axis === 1 ? 0 : 1;
    const look = (x, y) => {
      const h = C.placeAt(city, x, y); let s = h.seg;
      if (s) {
        const u = along(s, x, y), v = (s.axis === 1 ? y : x) - s.road.c;
        if (s === goal) return [Math.abs(u - gs) + Math.abs(v) * 0.05, u < gs ? fwd(s) : back(s), u < gs ? fwd(s) : back(s)];
        const k = s.jam ? 1.5 : 1, p = (u - s.lo) * k + cost[s.a], q = (s.hi - u) * k + cost[s.b], up = q < p, d = up ? fwd(s) : back(s);
        return [Math.min(p, q) + 30 + Math.max(0, 12 - (d === 0 ? v : d === 2 ? -v : d === 1 ? -v : v)) * 0.12, d, via[up ? s.b : s.a]];
      }
      if (h.node) { const n = h.node, i = id.get(n), d = via[i], s = n.segs[d], j = s ? (s.a === i ? s.b : s.a) : i; const u = d === 0 ? x - n.x : d === 2 ? n.x - x : d === 1 ? y - n.y : n.y - y, w = d % 2 ? Math.abs(x - n.x) : Math.abs(y - n.y); return [cost[i] - u + w * 0.25, d, s === goal ? d : via[j]]; }
      const f = city.station.front.seg, near = Math.hypot(x - city.station.x, y - city.station.y) < 150; if (near) { const e = look(f.axis === 1 ? city.station.x : f.road.c, f.axis === 1 ? f.road.c : city.station.y), off = Math.abs((f.axis === 1 ? y : x) - f.road.c), dir = f.axis === 1 ? (y < f.road.c ? 1 : 3) : (x < f.road.c ? 0 : 2); return [e[0] + off * 1.3, dir, e[1]]; }
      return [null, 0, 0];
    };
    return { look, cost, via };
  }

  // ── A driver for testing ───────────────────────────────────────
  // Knows the driving distance to the fire from every corner. Ten times a second it plays a few dozen steering
  // plans forward with the truck's own physics, against where the traffic is heading, and takes the best one.
  function bot(world, skill = 1) {
    const { city } = world, { look } = navigator(world); let tick = 0, plan = { ang: null }, bad = 0;
    // Off the road (a cut corner, a car park): the last road position plus the way back to it
    const on = { x: world.truck.x, y: world.truck.y, l: 1e4 }, left = (x, y) => { const l = look(x, y)[0]; return l === null ? on.l + 10 + Math.hypot(x - on.x, y - on.y) * 1.2 : l; };
    const near = [], props = [];
    return () => {
      if (tick++ % 6) return plan;
      const p = world.truck, speed = Math.hypot(p.vx, p.vy);
      const reach = 90 + speed * 1.5, cars = [...world.cars, ...world.free, ...world.parkedGrid.near(p.x, p.y, reach, near).filter(c => !c.free)].filter(c => Math.abs(c.x - p.x) < reach + 60 && Math.abs(c.y - p.y) < reach + 60).map(c => ({ c, vx: c.parked || c.free ? 0 : Math.cos(c.a) * c.v, vy: c.parked || c.free ? 0 : Math.sin(c.a) * c.v }));
      const solids = world.solids.near(p.x, p.y, reach, props).slice(), { rail } = city, [L0, dA, dB] = look(p.x, p.y); if (L0 !== null) { on.x = p.x; on.y = p.y; on.l = L0; }
      const here = left(p.x, p.y), A = L0 === null ? Math.atan2(on.y - p.y, on.x - p.x) : dA * Math.PI / 2, B = L0 === null ? A : dB * Math.PI / 2;
      // Things already alongside get no safety margin, or standing next to a car would rule out every plan
      for (const o of cars) o.m = overlap(p.x, p.y, p.a, 28, 11, o.c.x, o.c.y, o.c.a, o.c.L / 2, o.c.W / 2) ? -0.7 : 1.5;
      for (const s of solids) s._m = (s.kind === 'tree' ? overlap(p.x, p.y, p.a, 28, 11, s.x, s.y, 0, 2.5, 2.5) : overlap(p.x, p.y, p.a, 28, 11, (s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, 0, (s.x1 - s.x0) / 2, (s.y1 - s.y0) / 2)) ? -0.7 : 1;
      const hit = (q, t) => {
        for (const { c, vx, vy, m } of cars) { const x = c.x + vx * t, y = c.y + vy * t; if (Math.abs(x - q.x) < 56 && Math.abs(y - q.y) < 56 && overlap(q.x, q.y, q.a, 25 + m, 8.5 + m, x, y, c.a, c.L / 2, c.W / 2)) return true; }
        for (const s of solids) { if (s.kind === 'tree') { if (Math.abs(s.x - q.x) < 32 && Math.abs(s.y - q.y) < 32 && overlap(q.x, q.y, q.a, 25 + s._m, 8.5 + s._m, s.x, s.y, 0, 2.5, 2.5)) return true; } else if (s.x0 < q.x + 30 && s.x1 > q.x - 30 && s.y0 < q.y + 30 && s.y1 > q.y - 30 && overlap(q.x, q.y, q.a, 25 + s._m, 8.5 + s._m, (s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, 0, (s.x1 - s.x0) / 2, (s.y1 - s.y0) / 2)) return true; }
        if (rail) for (const tr of world.trains) { const v = rail.axis === 0, u = v ? q.y : q.x, o = v ? q.x : q.y, m = tr.dir * tr.speed * t; if (Math.abs(o - rail.c) < 36 && u > tr.lo + m - 34 && u < tr.hi + m + 34) return true; }
        return false;
      };
      let best = -1e9, pick = null; const firsts = [A, A + 0.22, A - 0.22, A + 0.5, A - 0.5, null]; if (B !== A) firsts.push(B, B + 0.25, B - 0.25); if (bad > 8) firsts.push(A + 0.9, A - 0.9, A + 1.5, A - 1.5, A + 2.6, A - 2.6);
      // Stopping is only ever planned as a full stop: "wait, then go" would look best at every tick and never leave
      for (const f of firsts) for (const hold of f === null ? [84] : [14, 30, 52]) for (const then of f === null ? [null] : B === A ? [A, null] : [A, B, null]) {
        const q = { x: p.x, y: p.y, a: p.a, vx: p.vx, vy: p.vy, w: p.w }; let crash = 0, n = 0;
        for (; n < 84; n++) { roll(q, { ang: n < hold ? f : then }, world.grip, false, 0); if (n % 5 === 4 && hit(q, n * DT)) { crash = Math.hypot(q.vx, q.vy); break; } }
        // A slow touch only shoves a car aside; a fast one is a crash. Standing still gets dearer the longer it lasts.
        const cost = crash < 55 ? crash * 0.25 : (crash + 40) * (crash > 80 ? 4 : 2) * (1.6 - n / 84);
        const score = (here - left(q.x, q.y)) * skill - cost - (f === null ? 3 + bad * 5 : 0);
        if (score > best) { best = score; pick = f; }
      }
      bad = speed < 10 ? bad + 1 : 0;
      plan = { ang: pick === null ? null : wrap(pick), horn: speed < 70 || cars.some(({ c }) => c.v > 20 && !c.yielding && Math.abs(c.x - p.x) + Math.abs(c.y - p.y) < 190) };
      return plan;
    };
  }

  return { World, bot, navigator, savedFor, finalTime, overlap, wrap, headingOf, laneOff, DT, TRUCK, CRASH_S, MAX_CRASHES, MPH, SAVE_AT, KINDS };
})();

if (typeof module !== 'undefined') module.exports = Engine;
