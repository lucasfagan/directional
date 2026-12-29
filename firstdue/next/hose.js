// First Due, next version: the fire itself. The front of the building is a grid of windows; fire climbs from one to the
// next until water cools it. Water only works at the seat of the fire, on the sill. No DOM.

const Hose = (() => {
  'use strict';
  const C = typeof City !== 'undefined' ? City : require('../city.js');
  const { DIRS, clamp, rngOf, FLOOR } = C;
  const FLY = 0.34, RATE = 48;                   // seconds for water to reach the wall, blobs a second
  const COOL = 0.64, REACH = 9, SEAT = 7;         // how fast a direct hit cools a window, and how close a hit has to be

  const BACKUP = 28;

  // Where the front wall is, and how to look at it
  function wallOf(city) {
    const g = city.fire.g, sd = g.side, [ox, oy] = DIRS[sd], x = sd === 0 ? g.x1 : sd === 2 ? g.x0 : (g.x0 + g.x1) / 2, y = sd === 1 ? g.y1 : sd === 3 ? g.y0 : (g.y0 + g.y1) / 2;
    return { x, y, ox, oy, tx: -oy, ty: ox, wide: sd % 2 ? g.x1 - g.x0 : g.y1 - g.y0, h: g.h, roof: g.h + (g.gable ? 13 : 1) };
  }

  class Fire {
    // late: how long after the alarm the engine got here, as a share of an expert's time. 1 is quick, 2 is slow.
    constructor(city, late) {
      const g = city.fire.g, w = this.wall = wallOf(city), R = this.R = rngOf(city.seed ^ 0x0F19E), floors = Math.max(1, Math.round(w.h / FLOOR));
      this.cols = clamp(Math.round(Math.min(w.wide, 78) / 14), 3, 5); this.rows = clamp(floors + (g.gable ? 1 : 0), 2, 4); this.t = 0; this.blobs = []; this.owed = 0; this.done = false; this.hits = 0; this.hiss = 0;
      const span = Math.min(w.wide, 78), gap = span / this.cols, fh = (g.gable ? w.h + 9 : Math.max(w.h, 24)) / Math.max(floors + (g.gable ? 1 : 0), this.rows), from = [R.i(0, this.cols - 1), 0]; this.cells = [];
      for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) this.cells.push({ c, r, x: (c + 0.5) * gap - span / 2, z: r * fh + Math.min(4.5, fh * 0.3), w: Math.min(gap * 0.66, 13), h: Math.min(fh * 0.58, 9), heat: 0, pre: 0, wet: 0, char: 0, seed: R.i(0, 999), far: Math.abs(c - from[0]) * 1.15 + Math.max(0, r) * 0.7 + R.f() * 0.6 });
      const n = this.cells.length, share = clamp(0.34 + (late - 0.9) * 0.55, 0.3, 0.95), lit = Math.max(Math.min(4, n), Math.round(n * share));
      [...this.cells].sort((a, b) => a.far - b.far).slice(0, lit).forEach((c, i) => { c.heat = 1 - 0.45 * i / lit; c.char = 0.3 * c.heat; });
      this.top = Math.max(...this.cells.map(c => c.z + c.h)); this.halfW = span / 2; this.start = lit; this.cool = COOL * Math.pow(n / 9, 0.55); this.aim = { x: 0, z: 10 };
    }
    get burning() { return this.cells.filter(c => c.heat > 0).length; }
    get saved() { return 1 - this.cells.reduce((s, c) => s + c.char, 0) / this.cells.length; }

    step(dt, aim, on) {
      this.t += dt; if (aim) this.aim = { x: aim.x, z: aim.z };
      const help = Math.min(0.24, Math.max(0, this.t - BACKUP) * 0.06);      // a second engine turns up and starts on it too
      // Spread: up fastest, sideways slower, down hardly at all
      for (const c of this.cells) {
        c.wet = Math.max(0, c.wet - dt);
        if (c.heat > 0) { c.heat = Math.min(1, c.heat + (0.085 - help) * dt); if (c.heat <= 0) { c.heat = 0; c.wet = 99; } c.char = Math.min(1, c.char + 0.03 * c.heat * dt); }
        else if (!c.wet && !help) { let p = 0; for (const o of this.cells) if (o.heat > 0.35) { const dc = Math.abs(o.c - c.c), dr = c.r - o.r; if (dc + Math.abs(dr) === 1) p += dr === 1 ? 0.085 * o.heat : dr === -1 ? 0.01 : 0.04 * o.heat; } c.pre += p * dt; if (c.pre > 1) { c.heat = 0.3; c.pre = 0; } }
      }
      // Water in the air
      if (on && !this.done) { this.owed += RATE * dt; while (this.owed >= 1) { this.owed--; const a = this.R.f() * 6.28, r = this.R.f() * 2.6; this.blobs.push({ t: 0, x: this.aim.x + Math.cos(a) * r, z: Math.max(0.5, this.aim.z + Math.sin(a) * r), q: this.R.f() }); } }
      this.landed = []; this.hiss = Math.max(0, this.hiss - dt * 4);
      for (let i = this.blobs.length - 1; i >= 0; i--) { const b = this.blobs[i]; b.t += dt / FLY; if (b.t < 1) continue; this.blobs.splice(i, 1); this.land(b); }
      if (!this.done && !this.cells.some(c => c.heat > 0)) this.done = true;
    }
    land(b) {
      let good = 0;
      for (const c of this.cells) {
        const e = Math.max(0, 1 - Math.abs(b.x - c.x) / REACH) * Math.max(0, 1 - Math.abs(b.z - c.z - 1.5) / SEAT); if (e <= 0) continue;
        if (c.heat > 0) { c.heat -= this.cool * Math.min(1, e * 1.7) / RATE; good = Math.max(good, e); if (c.heat <= 0) { c.heat = 0; c.pre = 0; c.wet = 7; this.out = c; } } else { c.wet = Math.max(c.wet, 4); c.pre = 0; }
      }
      this.landed.push({ x: b.x, z: b.z, good }); if (good > 0.25) { this.hits++; this.hiss = 1; }
    }
    // Is the nozzle pointed at the seat of a fire?
    get on() { return this.cells.some(c => c.heat > 0 && Math.abs(this.aim.x - c.x) < REACH * 0.62 && Math.abs(this.aim.z - c.z - 1.5) < SEAT * 0.6); }
  }

  // For testing: works through the windows, hottest neighbourhood first. o.off: how far off its aim is. o.high: aims at the flames, not the seat.
  function bot(fire, o = {}) {
    const k = { off: 1.5, react: 0.25, high: 0, seed: 5, ...o }, R = rngOf(k.seed); let at = null, wait = 0, x = 0, z = 14, jx = 0, jz = 0, t = 0;
    return dt => {
      if (!at || at.heat <= 0) { wait += dt; if (wait > k.react) { wait = 0; const L = fire.cells.filter(c => c.heat > 0); at = L.sort((a, b) => a.r * 9 + Math.abs(a.x - x) * 0.25 - b.r * 9 - Math.abs(b.x - x) * 0.25)[0] || null; } }
      if ((t += dt) > 0.35) { t = 0; jx = (R.f() - 0.5) * 2 * k.off; jz = (R.f() - 0.5) * 2 * k.off; }
      if (at) { const q = Math.min(1, dt * 9); x += (at.x + jx - x) * q; z += (at.z + 1.5 + k.high + jz - z) * q; } return { x, z };
    };
  }
  return { Fire, bot, wallOf, FLY, BACKUP };
})();

if (typeof module !== 'undefined') module.exports = Hose;
