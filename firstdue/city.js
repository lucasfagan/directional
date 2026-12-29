// First Due: the day's town. makeCity(day) builds streets, blocks, buildings, a river,
// a railway, road works, traffic jams, the station and the fire, all from the day number.
// Pure data, no DOM: shared by the page and tools/firstdue/validate.mjs.
// Changing anything here changes every town, including today's.
//
// Units are world pixels (about 4 to the metre). x runs east, y runs south, z runs up.
// Angles are radians with 0 = east and a quarter turn = south. Directions are 0 E, 1 S, 2 W, 3 N.

const City = (() => {
  'use strict';

  const LAUNCH_UTC = Date.UTC(2026, 11, 26);   // Dec 26, 2026 (Eastern) = run #1
  const LANE = 24, PARK = 13, AVE = 23, WALK = 14;
  const HALF = { S: LANE + PARK, A: AVE * 2 };
  const NV = 13, NH = 14;                      // north-south and east-west roads
  const FRINGE = 460;                          // woods or water past the last road
  const RAIL_HALF = 20;
  const FLOOR = 14;
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

  // Materials, drawn by render.js
  const M = { PLAIN: 0, ASPHALT: 1, GRASS: 2, WALK: 3, WALL: 4, TAR: 5, WATER: 6, EMIT: 7, SHINGLE: 8, DASHX: 9, DASHY: 10,
    GLASS: 11, SHOP: 12, METAL: 13, DIRT: 14, HOUSE: 15, LEAF: 16, SMOKE: 17, BRICK: 18, FIELD: 19, LAMP: 20 };

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

  function mulberry32(a) {
    return () => {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function rngOf(seed) {
    const f = mulberry32(seed >>> 0);
    const R = {
      f, n: (a, b) => a + f() * (b - a), i: (a, b) => a + Math.floor(f() * (b - a + 1)),
      pick: a => a[Math.floor(f() * a.length)], yes: p => f() < p,
      shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(f() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },
      weigh(pairs) { let t = 0; for (const p of pairs) t += p[1]; let r = f() * t; for (const p of pairs) { r -= p[1]; if (r <= 0) return p[0]; } return pairs[0][0]; },
    };
    return R;
  }

  // ── Season, time of day, weather ───────────────────────────────
  // The first few days are set by hand so nobody's first drive is on ice.
  const OPENING = [
    { sky: 'clear', time: 'dusk', cover: true },
    { sky: 'clear', time: 'day', cover: true },
    { sky: 'clear', time: 'night', cover: false },
    { sky: 'snow', time: 'day', cover: true },
    { sky: 'rain', time: 'night', cover: false },
    { sky: 'clear', time: 'night', cover: true },     // New Year's Eve
  ];
  function conditions(day, R) {
    const mo = new Date(LAUNCH_UTC + day * 86400000).getUTCMonth();
    const season = mo === 11 || mo < 2 ? 'winter' : mo < 5 ? 'spring' : mo < 8 ? 'summer' : 'autumn';
    let c = {
      time: R.weigh([['day', 5], ['dusk', 3], ['night', 4], ['dawn', 1.5]]),
      sky: R.weigh({ winter: [['clear', 5], ['snow', 3], ['rain', 1], ['fog', 1]], spring: [['clear', 6], ['rain', 3], ['fog', 1]],
        summer: [['clear', 8], ['rain', 2]], autumn: [['clear', 6], ['rain', 3], ['fog', 1.5]] }[season]),
    };
    c.cover = c.sky === 'snow' || (season === 'winter' && c.sky !== 'rain' && R.yes(0.5));
    if (day >= 0 && day < OPENING.length) c = { ...OPENING[day] };
    c.season = season;
    c.grip = c.sky === 'snow' ? 0.7 : c.sky === 'rain' ? 0.8 : c.cover ? 0.92 : 1;
    const hours = { day: [9, 15], dusk: season === 'summer' ? [19, 20] : [16, 17], night: [20, 23], dawn: [6, 7] }[c.time];
    c.clock = [R.i(...hours), R.i(0, 59)];
    c.wind = R.n(0, Math.PI * 2);
    return c;
  }

  const TOWNS = ['Port Ellery', 'Harlan Bay', 'Mill Harbor', 'Eastwick', 'Stonebridge', 'Calloway', 'New Avon', 'Larkspur', 'Birchfield', 'Quarry Hill',
    'Saltmarsh', 'Ferris Point', 'Dunmore', 'Alder Creek', 'Wexley', 'Copper Falls', 'Merriton', 'Tarrow', 'Old Pike', 'Halloway', 'Juniper', 'Westering',
    'Brannock', 'Lockhaven', 'Pell River', 'Orchard Park', 'Graniteville', 'Marlow', 'Sutter Cove', 'Finchley Falls'];
  const TREES = ['Birch', 'Maple', 'Cedar', 'Elm', 'Walnut', 'Willow', 'Juniper', 'Chestnut', 'Spruce', 'Laurel', 'Hickory', 'Linden', 'Poplar', 'Sycamore', 'Aspen', 'Magnolia', 'Hawthorn', 'Alder'];
  const GRAND = ['Harbor', 'Union', 'Market', 'Liberty', 'Grand', 'Station', 'Franklin', 'Lincoln', 'Mercer', 'Front', 'Canal', 'College'];

  const FIRES = {
    shops: [["Rosa's Bakery", 'Oven fire, smoke from the roof'], ['Golden Wok', 'Grease fire in the kitchen'], ['Elm Street Books', 'Smoke in the stockroom'],
      ['Suds Laundromat', 'Dryer fire, spreading'], ["Pete's Pizza", 'Fire in the oven flue'], ['Paws & Claws Pet Shop', 'Wiring fire, animals inside'],
      ['The Copper Kettle', 'Kitchen fire, diners out'], ['Main Street Hardware', 'Paint store room alight'], ['Bloom Florist', 'Space heater fire'],
      ['Lucky Donuts', 'Fryer fire'], ['Vinyl Revival Records', 'Amplifier caught fire'], ['Needle & Thread', 'Fire in the fabric racks'], ['Corner Drug', 'Electrical fire'], ['Sal\'s Barbershop', 'Smoke from the basement']],
    down: [['Mercantile Building', 'Fire on an upper floor'], ['Hotel Meridian', 'Kitchen fire, guests leaving'], ['Atlas Offices', 'Server room fire'], ['The Gazette Building', 'Press room fire'], ['Regent Apartments', 'Fire on an upper floor'], ['Orpheum Theatre', 'Stage lights fire']],
    resi: [['Two-story house', 'Dryer fire'], ['Two-story house', 'Stove left on'], ['Family home', 'Garage fire'], ['Family home', 'Chimney fire'], ['Family home', 'Attic wiring fire']],
    indus: [['Mattress warehouse', 'Heavy smoke showing'], ['Candle factory', 'Wax fire, spreading'], ['Furniture warehouse', 'Fire in the loading bay'], ['Toy warehouse', 'Fire on the shop floor'], ['Paper mill', 'Dust fire']],
  };
  const FESTIVE = [['Family home', 'Christmas tree fire'], ['Two-story house', 'Christmas lights short'], ['Family home', 'Candle by the curtains']];

  const PAL = {
    brick: ['#a5563f', '#8f4a3b', '#b56d4e', '#9c5b48', '#7f4f49'], stone: ['#cbb894', '#b9a88a', '#dccfb4', '#a9a49b', '#c6b5a2'],
    paint: ['#5b8c8b', '#7793b0', '#cf9259', '#d8ad5c', '#86a273', '#ba7667', '#8b7ba0'], tower: ['#7d94aa', '#8b909c', '#ab9c86', '#6b8798', '#9ea9b0', '#a88672'],
    roof: ['#66646b', '#78726b', '#585e68', '#857d74', '#8d8478'], house: ['#ece3d0', '#cfdad6', '#dcc7a7', '#b9cddb', '#e6d2d0', '#c9d3b3', '#d98f73'],
    shingle: ['#64504c', '#7b4539', '#4f5d6b', '#7a644f', '#465655'], metal: ['#8fa3ad', '#a8a296', '#7c93a0', '#b07f5c', '#90a08a'],
    awning: ['#c43b34', '#2f7d63', '#2f64a8', '#d59a2c', '#7d4a90', '#d8d2c2'], box: ['#b9473a', '#2f6f9e', '#d08a2f', '#4f8a5b', '#8c8f94'],
  };

  const mixSeed = (day, k) => {                 // different for every (day, try) pair
    let h = Math.imul(day + 1, 2654435761) ^ 0x46D1E;
    h = Math.imul(h ^ h >>> 15, 0x85ebca6b) + Math.imul(k + 1, 0xc2b2ae35) | 0;
    return (h ^ h >>> 13) >>> 0;
  };
  function makeCity(day) {
    for (let k = 0; k < 200; k++) {
      const c = tryCity(day, mixSeed(day, k));
      if (c) { c.tries = k + 1; return c; }
    }
    throw new Error('No town for day ' + day);
  }

  function tryCity(day, seed) {
    const cond = conditions(day, rngOf(Math.imul(day + 7, 0x5bd1e995)));
    const R = rngOf(seed);
    const snowy = cond.cover;

    // ── Roads ────────────────────────────────────────────────────
    const nOf = [NV, NH];
    const river = R.yes(0.85) ? { axis: R.yes(0.7) ? 1 : 0 } : null;
    if (river) river.m = R.i(4, nOf[river.axis] - 6);
    const rail = R.yes(0.7) ? { axis: R.i(0, 1) } : null;
    if (rail) {
      rail.m = R.i(2, nOf[rail.axis] - 4);
      if (river && river.axis === rail.axis && Math.abs(river.m - rail.m) < 2) rail.m = river.m > nOf[rail.axis] / 2 ? river.m - 3 : river.m + 3;
      if (rail.m < 1 || rail.m > nOf[rail.axis] - 3) return null;
    }
    const roads = [0, 1].map(axis => {
      const out = [];
      let ave = R.i(1, 3), c = 0;
      for (let k = 0; k < nOf[axis]; k++) {
        const type = k === ave ? 'A' : 'S';
        if (k === ave) ave += R.i(3, 4);
        const half = HALF[type];
        if (k) {
          const inner = river && river.axis === axis && river.m === k - 1 ? 300 : rail && rail.axis === axis && rail.m === k - 1 ? 262 : R.n(178, 262);
          c += out[k - 1].half + WALK * 2 + inner + half;
        }
        out.push({ c: Math.round(c), type, half, k, axis });
      }
      return out;
    });
    const [V, H] = roads;
    const names = R.shuffle(TREES.slice()), grand = R.shuffle(GRAND.slice());
    const ord = n => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');
    V.forEach((r, k) => { r.name = r.type === 'A' && R.yes(0.5) ? grand.pop() + ' Ave' : ord(k + 1) + (r.type === 'A' ? ' Ave' : ' St'); });
    H.forEach(r => { r.name = r.type === 'A' ? grand.pop() + ' Blvd' : names.pop() + ' St'; });
    const W = V[NV - 1].c, HH = H[NH - 1].c;

    // Road segments between neighbouring crossings. seg(axis, k, m) is road k of that axis from crossing m to m + 1.
    const segs = [], segAt = [[], []];
    for (const axis of [0, 1]) for (let k = 0; k < nOf[axis]; k++) {
      segAt[axis][k] = [];
      for (let m = 0; m < nOf[1 - axis] - 1; m++) {
        const r = roads[axis][k], p = roads[1 - axis], lo = p[m].c + p[m].half, hi = p[m + 1].c - p[m + 1].half;
        const s = { id: segs.length, axis, k, m, road: r, half: r.half, lanes: r.type === 'A' ? 2 : 1, lo, hi, len: hi - lo, on: true, closed: false, jam: false, bridge: false, railAt: -1 };
        s.a = axis === 0 ? k * NH + m : m * NH + k;
        s.b = axis === 0 ? k * NH + m + 1 : (m + 1) * NH + k;
        segs.push(s); segAt[axis][k][m] = s;
      }
    }

    // ── Blocks ───────────────────────────────────────────────────
    const own = Array.from({ length: NV - 1 }, () => Array(NH - 1).fill(null));
    const blocks = [];
    const inBand = (b, i, j) => b && (b.axis === 0 ? i === b.m : j === b.m);
    for (let i = 0; i < NV - 1; i++) for (let j = 0; j < NH - 1; j++) {
      const w = inBand(river, i, j), t = inBand(rail, i, j);
      if (w || t) { const b = { i, j, w: 1, h: 1, kind: w ? 'river' : 'rail', both: w && t }; own[i][j] = b; blocks.push(b); }
    }
    if (river) {
      const ax = 1 - river.axis, n = nOf[ax], keep = new Set();
      const want = R.i(3, 4);
      const first = R.i(1, 2);
      for (let q = 0; q < want; q++) keep.add(clamp(first + Math.round(q * (n - 1 - first) / want) + (q ? R.i(-1, 0) : 0), 0, n - 1));
      for (let k = 0; k < n; k++) { const s = segAt[ax][k][river.m]; if (keep.has(k)) { s.bridge = true; } else s.on = false; }
    }
    const canMerge = (i, j, w, h) => {
      if (i < 0 || j < 0 || i + w > NV - 1 || j + h > NH - 1) return false;
      for (let a = i; a < i + w; a++) for (let b = j; b < j + h; b++) if (own[a][b]) return false;
      for (let k = i + 1; k < i + w; k++) if (V[k].type === 'A') return false;
      for (let k = j + 1; k < j + h; k++) if (H[k].type === 'A') return false;
      return true;
    };
    const merge = (i, j, w, h, kind) => {
      const b = { i, j, w, h, kind }; blocks.push(b);
      for (let a = i; a < i + w; a++) for (let c = j; c < j + h; c++) own[a][c] = b;
      for (let k = i + 1; k < i + w; k++) for (let m = j; m < j + h; m++) segAt[0][k][m].on = false;
      for (let k = j + 1; k < j + h; k++) for (let m = i; m < i + w; m++) segAt[1][k][m].on = false;
      return b;
    };
    const place = (w, h, kind) => { for (let t = 0; t < 40; t++) { const i = R.i(0, NV - 1 - w), j = R.i(0, NH - 1 - h); if (canMerge(i, j, w, h)) return merge(i, j, w, h, kind); } return null; };
    place(2, 2, 'park');
    R.yes(0.5) ? place(2, 1, 'park') : place(1, 2, 'park');
    if (R.yes(0.7)) R.yes(0.5) ? place(2, 1, 'stadium') : place(1, 2, 'stadium');
    for (let q = R.i(5, 8); q > 0; q--) R.yes(0.5) ? place(2, 1, null) : place(1, 2, null);
    const singles = R.shuffle(['school', 'church', 'hospital', 'plaza', 'plaza', 'gas', 'gas', 'court', 'construction', 'parking', 'parking', 'pocket', 'pocket']);

    // The rest follow the town: towers in the middle, shops around them, houses outside, sheds by the railway.
    const cx = W * R.n(0.25, 0.75), cy = HH * R.n(0.25, 0.75);
    let home = null;                                 // the station sits well away from downtown
    for (let t = 0; t < 60 && !home; t++) {
      const i = R.i(0, NV - 2), j = R.i(0, NH - 2);
      if (Math.hypot(V[i].c - cx, H[j].c - cy) > Math.max(W, HH) * 0.55 && canMerge(i, j, 1, 1)) home = merge(i, j, 1, 1, 'station');
    }
    if (!home) return null;
    for (const kind of singles) place(1, 1, kind);
    for (let i = 0; i < NV - 1; i++) for (let j = 0; j < NH - 1; j++) if (!own[i][j]) merge(i, j, 1, 1, null);
    const railNear = b => rail && (rail.axis === 0 ? Math.min(Math.abs(b.i - rail.m), Math.abs(b.i + b.w - 1 - rail.m)) : Math.min(Math.abs(b.j - rail.m), Math.abs(b.j + b.h - 1 - rail.m))) <= 1;
    for (const b of blocks) {
      b.cx0 = V[b.i].c + V[b.i].half; b.cx1 = V[b.i + b.w].c - V[b.i + b.w].half;       // curb to curb
      b.cy0 = H[b.j].c + H[b.j].half; b.cy1 = H[b.j + b.h].c - H[b.j + b.h].half;
      b.x0 = b.cx0 + WALK; b.x1 = b.cx1 - WALK; b.y0 = b.cy0 + WALK; b.y1 = b.cy1 - WALK;
      const d = Math.hypot((b.x0 + b.x1) / 2 - cx, ((b.y0 + b.y1) / 2 - cy) * 0.9) / (Math.max(W, HH) * 0.5) + R.n(-0.1, 0.1);
      b.zone = d < 0.24 ? 'down' : railNear(b) && R.yes(0.5) ? 'indus' : d < 0.55 ? 'shops' : 'resi';
      if (!b.kind) b.kind = b.zone;
    }

    // ── Filling blocks ───────────────────────────────────────────
    const buildings = [], trees = [], props = [], deco = [], ground = [], solids = [], parked = [], flocks = [], paths = [], slabs = [];
    const solid = (x0, y0, x1, y1, kind) => solids.push({ x0, y0, x1, y1, kind });
    const box = (x, y, z, sx, sy, sz, col, mat = 0, o = {}) => deco.push({ x, y, z, sx, sy, sz, col, mat, yaw: o.yaw || 0, seed: o.seed || 0, p: o.p || 0, mesh: o.mesh || 0 });
    const flat = (x0, y0, x1, y1, col, mat, z = 2, seed = 0) => ground.push({ x0, y0, x1, y1, col, mat, z, seed });
    const CYL = 2, CONE = 3, GABLE = 1;
    const leaf = () => ({ winter: ['#6d5a49', '#77634f', '#5f5144'], spring: ['#6f9c48', '#83ad52', '#e6a9bd', '#5f8f48'], summer: ['#4c8440', '#5c9445', '#3f763d'], autumn: ['#c97a2c', '#b9512b', '#d8a136', '#7f8a3a'] }[cond.season]);
    const tree = (x, y, big = 1, pine) => {
      pine = pine === undefined ? R.yes(cond.season === 'winter' ? 0.4 : 0.15) : pine;
      const t = { x, y, r: 3, s: R.n(0.8, 1.2) * big, pine, col: pine ? R.pick(['#2f5f46', '#386b4a', '#2a5548']) : R.pick(leaf()), bare: !pine && cond.season === 'winter', seed: R.i(0, 255) };
      trees.push(t); return t;
    };
    const inPath = (x, y, pad) => paths.some(p => x > p.x0 - pad && x < p.x1 + pad && y > p.y0 - pad && y < p.y1 + pad);
    const hitsBuilding = (x, y, pad) => buildings.some(b => x > b.x0 - pad && x < b.x1 + pad && y > b.y0 - pad && y < b.y1 + pad) || solids.some(b => x > b.x0 - pad && x < b.x1 + pad && y > b.y0 - pad && y < b.y1 + pad);
    const frontOf = (b, side, c) => {               // the road segment a block side faces, and how far along it
      const axis = side % 2 ? 1 : 0, k = side === 3 ? b.j : side === 1 ? b.j + b.h : side === 2 ? b.i : b.i + b.w;
      const list = segAt[axis][k], s = list.find(s => s.on && c > s.lo + 40 && c < s.hi - 40);
      return s ? { seg: s, s: c - s.lo, side } : null;
    };
    const building = (b, x0, y0, x1, y1, floors, o) => {
      const g = { x0: Math.round(x0), y0: Math.round(y0), x1: Math.round(x1), y1: Math.round(y1), floors, h: floors * FLOOR + (o.up || 3), seed: R.i(0, 255), block: b, gable: null, ...o };
      if (g.side !== undefined) g.front = frontOf(b, g.side, g.side % 2 ? (g.x0 + g.x1) / 2 : (g.y0 + g.y1) / 2);
      buildings.push(g); solid(g.x0, g.y0, g.x1, g.y1, 'building');
      return g;
    };
    // Lay out lots in rows along the block's long side. each(lot) gets the lot rect and the side it faces.
    const rows = (b, r, lotLo, lotHi, depthMax, each, only) => {
      const hor = r.x1 - r.x0 >= r.y1 - r.y0;
      const u0 = hor ? r.x0 : r.y0, u1 = hor ? r.x1 : r.y1, v0 = hor ? r.y0 : r.x0, v1 = hor ? r.y1 : r.x1;
      const two = !only && v1 - v0 > 120, depth = Math.min(depthMax, two ? (v1 - v0) / 2 - R.n(5, 9) : v1 - v0);
      for (const side of only ? [only.side] : two ? [hor ? 3 : 2, hor ? 1 : 0] : [hor ? 3 : 2]) {
        const low = side === 3 || side === 2;
        const n = Math.max(1, Math.round((u1 - u0) / R.n(lotLo, lotHi)));
        const cuts = Array.from({ length: n + 1 }, (_, q) => q === 0 ? u0 : q === n ? u1 : u0 + (u1 - u0) * (q + R.n(-0.14, 0.14)) / n);
        for (let q = 0; q < n; q++) {
          const a0 = cuts[q], a1 = cuts[q + 1], b0 = low ? v0 : v1 - depth, b1 = low ? v0 + depth : v1;
          each(hor ? { x0: a0, x1: a1, y0: b0, y1: b1, side } : { x0: b0, x1: b1, y0: a0, y1: a1, side });
        }
      }
      return { hor, mid: two ? [v0 + depth, v1 - depth] : null, u0, u1 };
    };
    // A box hung on the front of a building, `off` px along from its middle.
    const onFront = (g, off, along, out, z, h, col, mat, o) => {
      const mx = (g.x0 + g.x1) / 2, my = (g.y0 + g.y1) / 2, s = g.side;
      if (s % 2) box(mx + off, s === 1 ? g.y1 + out / 2 : g.y0 - out / 2, z, along, out, h, col, mat, o);
      else box(s === 0 ? g.x1 + out / 2 : g.x0 - out / 2, my + off, z, out, along, h, col, mat, o);
    };
    const roofStuff = (g, n) => {
      const w = g.x1 - g.x0, d = g.y1 - g.y0, z = g.h;
      for (let q = 0; q < n; q++) {
        const x = g.x0 + 9 + R.f() * Math.max(1, w - 18), y = g.y0 + 9 + R.f() * Math.max(1, d - 18), k = R.f();
        if (k < 0.5) { box(x, y, z, 9, 8, 5, '#b7bcc0', M.PLAIN); box(x, y, z + 5, 6, 6, 0.6, '#4c5157', M.PLAIN, { mesh: CYL }); }
        else if (k < 0.66) box(x, y, z, 11, 9, 2.5, '#7fb0c4', M.PLAIN);
        else if (k < 0.8) box(x, y, z, 10, 12, 11, g.col, M.PLAIN);
        else if (k < 0.9 && g.floors > 2) { for (const [a, c] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) box(x + a, y + c, z, 1.2, 1.2, 9, '#4b3b32', M.PLAIN); box(x, y, z + 9, 13, 13, 11, '#8a6648', M.PLAIN, { mesh: CYL }); box(x, y, z + 20, 14, 14, 5, '#5b463a', M.PLAIN, { mesh: CONE }); }
        else for (let c = 0; c < 3; c++) box(x - 6 + c * 7, y, z, 5, 11, 1.6, '#2c4a78', M.PLAIN);
      }
    };

    const fill = {
      shops(b, r = b, only) {
        const m = rows(b, r, 46, 72, 104, l => {
          const col = R.pick(R.yes(0.55) ? PAL.brick : R.yes(0.5) ? PAL.stone : PAL.paint), floors = R.weigh([[2, 3], [3, 4], [4, 2], [5, 0.7]]);
          const g = building(b, l.x0 + 0.5, l.y0 + 0.5, l.x1 - 0.5, l.y1 - 0.5, floors, { side: l.side, col, roof: R.pick(PAL.roof), mat: M.SHOP, kind: 'shops' });
          const wide = (g.side % 2 ? g.x1 - g.x0 : g.y1 - g.y0);
          const aw = R.pick(PAL.awning);
          if (R.yes(0.75)) onFront(g, 0, wide - 6, 6, 9.5, 1.6, aw, M.PLAIN);
          onFront(g, 0, wide * 0.6, 1.2, 11.6, 4, R.pick(['#f2d27a', '#e8efe9', '#ef8f6b', '#8fd0d8', '#f0b7c4']), M.LAMP, { seed: R.i(0, 255) });
          roofStuff(g, R.i(1, 3));
        }, only);
        if (m.mid && m.mid[1] - m.mid[0] > 30) yard(m);
      },
      down(b, r = b, only) {
        const m = rows(b, r, 74, 112, 108, l => {
          const floors = R.weigh([[5, 3], [6, 3], [7, 3], [8, 2], [10, 1.6], [12, 0.9]]), glass = floors > 6 && R.yes(0.5);
          const inset = R.n(0, 5);
          const g = building(b, l.x0 + inset, l.y0 + 1, l.x1 - inset, l.y1 - 1, floors, { side: l.side, col: R.pick(glass ? PAL.tower : R.yes(0.5) ? PAL.stone : PAL.tower), roof: R.pick(PAL.roof), mat: glass ? M.GLASS : M.SHOP, kind: 'down' });
          if (floors > 7) {                          // a setback crown and a mast
            const x = (g.x0 + g.x1) / 2, y = (g.y0 + g.y1) / 2;
            box(x, y, g.h, (g.x1 - g.x0) * 0.6, (g.y1 - g.y0) * 0.6, 12, g.col, M.WALL, { seed: g.seed });
            box(x, y, g.h + 12, 1.6, 1.6, 26, '#8b8f95', M.PLAIN); box(x, y, g.h + 38, 2.6, 2.6, 2.6, '#ff4433', M.EMIT, { p: 1 });
          } else roofStuff(g, R.i(2, 4));
          onFront(g, 0, 16, 7, 10, 1.6, '#3c4047', M.PLAIN);
        }, only);
        if (m.mid && m.mid[1] - m.mid[0] > 30) yard(m);
      },
      resi(b, r = b, only) {
        flat(b.x0, b.y0, b.x1, b.y1, '', M.GRASS, 2.05);
        const m = rows(b, r, 58, 74, 100, l => {
          const col = R.pick(PAL.house), hor = l.side % 2 === 1, w = Math.min(46, (hor ? l.x1 - l.x0 : l.y1 - l.y0) - 14), d = R.n(30, 38), back = R.n(13, 20);
          const c = hor ? (l.x0 + l.x1) / 2 : (l.y0 + l.y1) / 2, off = R.n(-3, 3);
          let q;
          if (l.side === 3) q = [c - w / 2 + off, l.y0 + back, c + w / 2 + off, l.y0 + back + d]; else if (l.side === 1) q = [c - w / 2 + off, l.y1 - back - d, c + w / 2 + off, l.y1 - back];
          else if (l.side === 2) q = [l.x0 + back, c - w / 2 + off, l.x0 + back + d, c + w / 2 + off]; else q = [l.x1 - back - d, c - w / 2 + off, l.x1 - back, c + w / 2 + off];
          const floors = R.weigh([[1, 2], [2, 3]]);
          const g = building(b, ...q, floors, { side: l.side, col, roof: R.pick(PAL.shingle), mat: M.HOUSE, kind: 'resi', up: 0, gable: R.yes(0.7) ? (hor ? 'x' : 'y') : (hor ? 'y' : 'x') });
          onFront(g, 0, 7, back, 2.1 - 2, 2.2, '#b9b2a6', M.WALK);
          onFront(g, 0, 5, 0.6, 2, 9, R.pick(['#8d3b32', '#2f5d7a', '#3d6b4c', '#5b4636']), M.PLAIN);
          if (R.yes(0.75)) box(g.x0 + (g.x1 - g.x0) * 0.75, g.y0 + (g.y1 - g.y0) * 0.3, g.h, 4, 4, 13, '#8c5646', M.BRICK);
          const bx = l.side === 0 ? l.x0 + 14 : l.side === 2 ? l.x1 - 14 : c + R.n(-14, 14), by = l.side === 1 ? l.y0 + 14 : l.side === 3 ? l.y1 - 14 : c + R.n(-14, 14);
          if (R.yes(0.7)) tree(bx, by, 1.1);
          else if (R.yes(0.35)) { flat(bx - 11, by - 7, bx + 11, by + 7, '#e9e4d8', M.WALK, 2.2); snowy ? flat(bx - 9, by - 5, bx + 9, by + 5, '#dfe9ef', M.PLAIN, 2.4) : flat(bx - 9, by - 5, bx + 9, by + 5, '#49b3cc', M.WATER, 2.4); }
        }, only);
        if (m.mid && m.mid[1] - m.mid[0] > 40) for (let q = 0; q < 8; q++) { const u = R.n(m.u0 + 12, m.u1 - 12), v = R.n(m.mid[0] + 12, m.mid[1] - 12); tree(m.hor ? u : v, m.hor ? v : u); }
      },
      indus(b, r = b, only) {
        flat(b.x0, b.y0, b.x1, b.y1, '#8a857c', M.DIRT, 2.05);
        const m = rows(b, r, 100, 150, 96, l => {
          const floors = R.i(1, 2), col = R.pick(R.yes(0.6) ? PAL.metal : PAL.brick);
          const g = building(b, l.x0 + 5, l.y0 + 3, l.x1 - 5, l.y1 - 3, floors, { side: l.side, col, roof: R.pick(PAL.metal), mat: M.METAL, kind: 'indus', up: 10 });
          for (const o of [-22, 22]) onFront(g, o, 18, 0.8, 1, 13, '#d9d6cc', M.METAL);
          if (R.yes(0.4)) { const x = g.x0 + 14, y = g.y0 + 14; box(x, y, 0, 9, 9, g.h + 34, '#9a5a47', M.BRICK, { mesh: CYL }); box(x, y, g.h + 34, 10, 10, 3, '#efe6d8', M.PLAIN, { mesh: CYL }); g.stack = [x, y, g.h + 38]; }
          roofStuff(g, 2);
        }, only);
        if (m.mid && m.mid[1] - m.mid[0] > 40) for (let q = 0; q < 6; q++) {
          const u = R.n(m.u0 + 24, m.u1 - 24), v = (m.mid[0] + m.mid[1]) / 2 + R.n(-6, 6), x = m.hor ? u : v, y = m.hor ? v : u;
          if (hitsBuilding(x, y, 22)) continue;
          const sx = m.hor ? 34 : 14, sy = m.hor ? 14 : 34; box(x, y, 2, sx, sy, 14, R.pick(PAL.box), M.METAL); solid(x - sx / 2, y - sy / 2, x + sx / 2, y + sy / 2, 'building');
        }
      },
      park(b) {
        flat(b.x0, b.y0, b.x1, b.y1, '', M.GRASS, 2.05);
        const mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2, w = b.x1 - b.x0, h = b.y1 - b.y0;
        const path = (x0, y0, x1, y1) => { paths.push({ x0, y0, x1, y1 }); flat(x0, y0, x1, y1, '#cdbd9b', M.DIRT, 2.2); };
        path(b.x0 - 1, my - 13, b.x1 + 1, my + 13); path(mx - 13, b.y0 - 1, mx + 13, b.y1 + 1);
        path(mx - 46, my - 46, mx + 46, my + 46);
        box(mx, my, 2, 38, 38, 3.5, '#c9c2b4', M.PLAIN, { mesh: CYL }); box(mx, my, 5.6, 32, 32, 0.5, snowy ? '#dce8ee' : '#4fb1c9', snowy ? M.PLAIN : M.WATER, { mesh: CYL });
        box(mx, my, 5, 6, 6, 9, '#b9b2a4', M.PLAIN, { mesh: CYL }); box(mx, my, 14, 12, 12, 2, '#c9c2b4', M.PLAIN, { mesh: CYL });
        solid(mx - 17, my - 17, mx + 17, my + 17, 'building');
        flocks.push({ x: mx + 34, y: my + 30 });
        if (w > 300 && h > 300) {                    // room for a pond and a ball field
          const px = b.x0 + w * 0.24, py = b.y0 + h * 0.25, pw = w * 0.14, ph = h * 0.11;
          for (const [a, c] of [[1, 0.6], [0.85, 0.85], [0.6, 1]]) { flat(px - pw * a, py - ph * c, px + pw * a, py + ph * c, cond.sky === 'snow' ? '#c9dde6' : '#4e9fbd', M.WATER, 2.3 + a * 0.1); solid(px - pw * a, py - ph * c, px + pw * a, py + ph * c, 'water'); }
          const fx = b.x0 + w * 0.76, fy = b.y0 + h * 0.76;
          flat(fx - 58, fy - 58, fx + 58, fy + 58, '#79a653', M.FIELD, 2.25); flat(fx + 2, fy + 2, fx + 46, fy + 46, '#b98a5c', M.DIRT, 2.35); flat(fx + 12, fy + 12, fx + 36, fy + 36, '#79a653', M.FIELD, 2.45);
          for (const [a, c] of [[5, 5], [43, 5], [5, 43], [43, 43]]) flat(fx + a - 2, fy + c - 2, fx + a + 2, fy + c + 2, '#ffffff', M.PLAIN, 2.55);
          paths.push({ x0: fx - 58, y0: fy - 58, x1: fx + 58, y1: fy + 58, soft: 1 }, { x0: px - pw - 8, y0: py - ph - 8, x1: px + pw + 8, y1: py + ph + 8, soft: 1 });
          const qx = b.x0 + w * 0.77, qy = b.y0 + h * 0.23;
          flat(qx - 34, qy - 26, qx + 34, qy + 26, '#d8b36a', M.DIRT, 2.3); paths.push({ x0: qx - 38, y0: qy - 30, x1: qx + 38, y1: qy + 30, soft: 1 });
          box(qx - 14, qy, 2, 14, 14, 14, '#d8493f', M.PLAIN); box(qx + 4, qy, 2, 22, 7, 6, '#f0b93a', M.PLAIN); box(qx + 20, qy + 12, 2, 2, 20, 14, '#3f7fc0', M.PLAIN); solid(qx - 22, qy - 8, qx + 16, qy + 8, 'building');
        }
        for (let q = Math.round(w * h / 1500); q > 0; q--) { const x = R.n(b.x0 + 9, b.x1 - 9), y = R.n(b.y0 + 9, b.y1 - 9); if (!inPath(x, y, 9)) tree(x, y, 1.25); }
      },
      pocket(b) {
        flat(b.x0, b.y0, b.x1, b.y1, '', M.GRASS, 2.05);
        const my = (b.y0 + b.y1) / 2;
        paths.push({ x0: b.x0, y0: my - 13, x1: b.x1, y1: my + 13 }); flat(b.x0 - 1, my - 13, b.x1 + 1, my + 13, '#cdbd9b', M.DIRT, 2.2);
        for (let q = 16; q > 0; q--) { const x = R.n(b.x0 + 9, b.x1 - 9), y = R.n(b.y0 + 9, b.y1 - 9); if (!inPath(x, y, 10)) tree(x, y, 1.2); }
      },
      court(b) {
        flat(b.x0, b.y0, b.x1, b.y1, '#7f8a83', M.DIRT, 2.05);
        const mx = (b.x0 + b.x1) / 2;
        for (const s of [-1, 1]) {
          const y = (b.y0 + b.y1) / 2 + s * (b.y1 - b.y0) / 4;
          flat(mx - 66, y - 34, mx + 66, y + 34, s < 0 ? '#2f7a78' : '#b5563f', M.PLAIN, 2.2);
          for (const q of [[-64, -32, 64, -31], [-64, 31, 64, 32], [-64, -32, -63, 32], [63, -32, 64, 32], [-0.5, -32, 0.5, 32], [-64, -9, -42, -8], [-64, 8, -42, 9], [-43, -9, -42, 9], [42, -9, 64, -8], [42, 8, 64, 9], [42, -9, 43, 9]]) flat(mx + q[0], y + q[1], mx + q[2], y + q[3], '#f2efe6', M.PLAIN, 2.35);
          for (const e of [-1, 1]) { box(mx + e * 66, y, 2, 1.4, 1.4, 18, '#5c6066', M.PLAIN); box(mx + e * 63, y, 15, 1, 11, 7, '#f2efe6', M.PLAIN); box(mx + e * 60, y, 15, 5, 5, 0.8, '#ee6a2c', M.PLAIN, { mesh: CYL }); }
        }
        for (const x of [b.x0 + 8, b.x1 - 8]) for (let y = b.y0 + 14; y < b.y1; y += 34) tree(x, y);
      },
      parking(b) { lot(b, b.x0, b.y0, b.x1, b.y1, 0.62); },
      plaza(b) {
        flat(b.x0, b.y0, b.x1, b.y1, '#cfc3ad', M.WALK, 2.05, 1);
        const mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2;
        box(mx, my, 2, 58, 58, 3, '#b8ad99', M.PLAIN, { mesh: CYL }); box(mx, my, 5, 50, 50, 0.6, snowy ? '#dce8ee' : '#4fb1c9', snowy ? M.PLAIN : M.WATER, { mesh: CYL }); solid(mx - 25, my - 25, mx + 25, my + 25, 'building');
        if (snowy || cond.season === 'winter') {     // the town's winter tree
          for (let q = 0; q < 4; q++) box(mx, my, 6 + q * 12, 38 - q * 9, 38 - q * 9, 18, q % 2 ? '#2f6b4a' : '#2a6043', M.LEAF, { mesh: CONE });
          for (let q = 0; q < 26; q++) { const a = q * 2.4, z = 9 + q * 1.75, rr = 17.5 - q * 0.6; box(mx + Math.cos(a) * rr, my + Math.sin(a) * rr, z, 2, 2, 2, ['#ffcf4a', '#ff5a4a', '#6fd0ff', '#ffffff'][q % 4], M.EMIT, { p: 2, seed: q * 9 }); }
          box(mx, my, 59, 5, 5, 5, '#ffe27a', M.EMIT);
        } else { box(mx, my, 5, 10, 10, 16, '#8f9a94', M.PLAIN); box(mx, my, 21, 6, 6, 14, '#5f8f80', M.PLAIN); box(mx, my, 35, 4, 4, 4, '#5f8f80', M.PLAIN); }
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) { const x = mx + sx * (b.x1 - b.x0) * 0.36, y = my + sy * (b.y1 - b.y0) * 0.36; tree(x, y, 1.1); tree(x - sx * 30, y, 1); }
        for (const s of [-1, 1]) { const x = mx + s * 62; box(x, my, 2, 14, 14, 11, R.pick(PAL.awning), M.PLAIN); box(x, my, 13, 19, 19, 5, '#f0e6d0', M.PLAIN, { mesh: CONE }); solid(x - 7, my - 7, x + 7, my + 7, 'building'); }
        flocks.push({ x: mx - 40, y: my + 42 }, { x: mx + 38, y: my - 44 });
      },
      gas(b) {
        flat(b.x0, b.y0, b.x1, b.y1, '#7a7a7c', M.ASPHALT, 2.05);
        const mx = (b.x0 + b.x1) / 2, top = b.y0 + 4;
        building(b, mx - 46, top, mx + 46, top + 46, 1, { side: 3, col: '#e9e4d8', roof: '#8d8478', mat: M.SHOP, kind: 'shops', up: 2 });
        const y = b.y1 - 62, col = R.pick(['#c93a33', '#2f7fc0', '#2f8f5b', '#e08a2a']);
        for (const sx of [-1, 1]) { for (const sy of [-1, 1]) box(mx + sx * 40, y + sy * 14, 2, 2.4, 2.4, 20, '#d9d9d9', M.PLAIN); box(mx + sx * 20, y, 2, 5, 9, 9, col, M.PLAIN); solid(mx + sx * 20 - 3, y - 5, mx + sx * 20 + 3, y + 5, 'building'); }
        box(mx, y, 22, 96, 42, 4, '#f4f2ec', M.PLAIN); box(mx, y + 21.4, 22, 96, 1, 4, col, M.LAMP); box(mx, y - 21.4, 22, 96, 1, 4, col, M.LAMP);
        for (const x of [b.x0 + 8, b.x1 - 8]) for (let q = b.y0 + 60; q < b.y1; q += 40) tree(x, q, 0.9);
      },
      school(b) {
        flat(b.x0, b.y0, b.x1, b.y1, '', M.GRASS, 2.05);
        const g = building(b, b.x0 + 12, b.y0 + 12, b.x1 - 12, b.y0 + 62, 2, { side: 3, col: '#b5674b', roof: '#8a8178', mat: M.WALL, kind: 'school' });
        building(b, b.x0 + 12, b.y0 + 62, b.x0 + 58, b.y1 - 40, 2, { col: '#b5674b', roof: '#8a8178', mat: M.WALL, kind: 'school' });
        roofStuff(g, 4);
        const x = (b.x0 + b.x1) / 2 + 22, y = b.y1 - 58;
        flat(x - 52, y - 38, x + 52, y + 38, '#6f7a80', M.ASPHALT, 2.2); flat(x - 40, y - 1, x + 40, y + 1, '#f2d24a', M.PLAIN, 2.35); flat(x - 1, y - 28, x + 1, y + 28, '#f2d24a', M.PLAIN, 2.35);
        box(x + 30, y - 18, 2, 1.4, 1.4, 34, '#d9d9d9', M.PLAIN); box(x + 36, y - 18, 28, 11, 0.8, 7, '#3f6fb0', M.PLAIN);
        for (let q = 0; q < 4; q++) tree(b.x0 + 16 + q * 26, b.y1 - 14);
      },
      church(b) {
        flat(b.x0, b.y0, b.x1, b.y1, '', M.GRASS, 2.05);
        const mx = (b.x0 + b.x1) / 2;
        building(b, mx - 26, b.y0 + 24, mx + 26, b.y1 - 62, 2, { side: 1, col: '#e4dccb', roof: '#5a5560', mat: M.HOUSE, kind: 'church', up: 6, gable: 'y' });
        building(b, mx - 13, b.y1 - 62, mx + 13, b.y1 - 36, 4, { side: 1, col: '#e4dccb', roof: '#5a5560', mat: M.HOUSE, kind: 'church' });
        box(mx, b.y1 - 49, 59, 27, 27, 40, '#5a5560', M.SHINGLE, { mesh: CONE }); box(mx, b.y1 - 49, 97, 1.2, 1.2, 10, '#e8c65a', M.PLAIN); box(mx, b.y1 - 49, 103, 6, 1.2, 1.2, '#e8c65a', M.PLAIN);
        flat(mx - 7, b.y1 - 36, mx + 7, b.y1 + 1, '#cdbd9b', M.WALK, 2.2);
        for (let q = 0; q < 24; q++) { const s = q % 2 ? 1 : -1, x = mx + s * (46 + (q % 6 >> 1) * 15), y = b.y0 + 30 + Math.floor(q / 6) * 22; if (x > b.x0 + 6 && x < b.x1 - 6) box(x, y, 2, 5, 2, 6, '#9a9c98', M.PLAIN); }
        for (const s of [-1, 1]) { tree(mx + s * 60, b.y1 - 24, 1.2); tree(mx + s * 84, b.y1 - 50, 1.1); }
      },
      hospital(b) {
        flat(b.x0, b.y0, b.x1, b.y1, '#a9aaa8', M.WALK, 2.05);
        const g = building(b, b.x0 + 10, b.y0 + 8, b.x1 - 10, b.y1 - 66, 5, { side: 1, col: '#e6eaec', roof: '#a9adb0', mat: M.WALL, kind: 'hospital' });
        const mx = (g.x0 + g.x1) / 2, my = (g.y0 + g.y1) / 2;
        box(mx, my, g.h, 52, 52, 1.2, '#5d6a72', M.PLAIN, { mesh: CYL }); box(mx - 9, my, g.h + 1.2, 4, 26, 0.5, '#ffffff', M.PLAIN); box(mx + 9, my, g.h + 1.2, 4, 26, 0.5, '#ffffff', M.PLAIN); box(mx, my, g.h + 1.2, 16, 4, 0.5, '#ffffff', M.PLAIN);
        onFront(g, 0, 60, 16, 12, 2, '#d8443c', M.PLAIN); onFront(g, 0, 12, 1.2, 46, 4, '#ff5148', M.EMIT); onFront(g, 0, 4, 1.2, 42, 12, '#ff5148', M.EMIT);
        for (let x = b.x0 + 20; x < b.x1; x += 34) tree(x, b.y1 - 9, 0.9);
      },
      construction(b) {
        flat(b.x0, b.y0, b.x1, b.y1, '#a98a63', M.DIRT, 2.05);
        const mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2, w = 62, d = 54;
        for (let f = 0; f < 5; f++) { box(mx, my, 2 + f * FLOOR + FLOOR - 1.6, w * 2, d * 2, 1.6, '#b7b1a6', M.PLAIN); for (let a = -2; a <= 2; a++) for (let c = -2; c <= 2; c++) if (Math.abs(a) === 2 || Math.abs(c) === 2) box(mx + a * w / 2.06, my + c * d / 2.06, 2 + f * FLOOR, 3, 3, FLOOR, '#b8763b', M.PLAIN); }
        solid(mx - w, my - d, mx + w, my + d, 'building');
        const tx = b.x1 - 20, ty = b.y0 + 20;        // tower crane
        box(tx, ty, 0, 7, 7, 128, '#e8b52c', M.METAL); box(tx - 48, ty + 30, 128, 128, 4, 4, '#e8b52c', M.METAL, { yaw: -0.55 }); box(tx + 16, ty - 10, 125, 12, 10, 9, '#8c8f94', M.PLAIN, { yaw: -0.55 }); box(tx, ty, 132, 3, 3, 12, '#e8b52c', M.PLAIN); box(tx, ty, 144, 3, 3, 3, '#ff4433', M.EMIT, { p: 1 });
        solid(tx - 5, ty - 5, tx + 5, ty + 5, 'building');
      },
      stadium(b) {
        flat(b.x0, b.y0, b.x1, b.y1, '#b7b0a2', M.WALK, 2.05);
        const x0 = b.x0 + 12, y0 = b.y0 + 12, x1 = b.x1 - 12, y1 = b.y1 - 12, t = 30, hor = x1 - x0 > y1 - y0;
        flat(x0 + t, y0 + t, x1 - t, y1 - t, '#5f9a4a', M.FIELD, 2.2, hor ? 1 : 0);
        for (let q = 0; q < 3; q++) { const o = q * 10, z = 26 - q * 8, col = ['#b34b42', '#d8d2c4', '#3f6c9c'][q], tt = 10; box((x0 + x1) / 2, y0 + o + 5, 0, x1 - x0 - o * 2, tt, z, col, M.PLAIN); box((x0 + x1) / 2, y1 - o - 5, 0, x1 - x0 - o * 2, tt, z, col, M.PLAIN); box(x0 + o + 5, (y0 + y1) / 2, 0, tt, y1 - y0 - o * 2, z, col, M.PLAIN); box(x1 - o - 5, (y0 + y1) / 2, 0, tt, y1 - y0 - o * 2, z, col, M.PLAIN); }
        for (const x of [x0 + 4, x1 - 4]) for (const y of [y0 + 4, y1 - 4]) { box(x, y, 0, 3, 3, 84, '#9aa0a6', M.PLAIN); box(x, y, 80, 18, 18, 7, '#fff6d8', M.LAMP); }
        solid(x0, y0, x1, y1, 'building');
      },
      station(b) {
        flat(b.x0, b.y0, b.x1, b.y1, '', M.GRASS, 2.05);
        const mx = Math.round((b.x0 + b.x1) / 2), y1 = b.y1 - 64;
        const g = building(b, mx - 52, y1 - 58, mx + 52, y1, 2, { side: 1, col: '#a8402f', roof: '#7a736b', mat: M.BRICK, kind: 'station', up: 5 });
        flat(mx - 54, y1, mx + 54, b.y1 + 1, '#b9b5ac', M.WALK, 2.2);
        for (const o of [-32, 0, 32]) { onFront(g, o, 24, 0.8, 2, 20, '#e6e2d8', M.METAL); onFront(g, o, 26, 0.5, 22, 2, '#f2efe6', M.PLAIN); }
        onFront(g, 0, 70, 1.2, 26, 5, '#f4c64a', M.LAMP);
        box(mx + 40, y1 - 44, g.h, 14, 14, 30, '#a8402f', M.BRICK); box(mx + 40, y1 - 44, g.h + 30, 17, 17, 9, '#5b463a', M.SHINGLE, { mesh: CONE });
        box(mx - 48, b.y1 - 14, 2, 1.4, 1.4, 40, '#d9d9d9', M.PLAIN); box(mx - 42, b.y1 - 14, 34, 12, 0.8, 8, '#c93a33', M.PLAIN);
        roofStuff(g, 2);
        for (const s of [-1, 1]) for (let y = b.y0 + 14; y < b.y1; y += 30) if (Math.abs(mx + s * 82 - mx) < (b.x1 - b.x0) / 2 - 4) tree(mx + s * 82, y);
        city.station = { block: b, x: mx, y: b.y1 - 30, a: Math.PI / 2, front: frontOf(b, 1, mx), g };
      },
      rail(b) {
        // Tracks down the middle, a row of buildings either side
        const ax = rail.axis, c = rail.c;
        flat(b.x0, b.y0, b.x1, b.y1, '#8a857c', M.DIRT, 2.03);
        const parts = ax === 0 ? [[{ x0: b.x0, y0: b.y0, x1: c - RAIL_HALF - 6, y1: b.y1 }, 2], [{ x0: c + RAIL_HALF + 6, y0: b.y0, x1: b.x1, y1: b.y1 }, 0]] : [[{ x0: b.x0, y0: b.y0, x1: b.x1, y1: c - RAIL_HALF - 6 }, 3], [{ x0: b.x0, y0: c + RAIL_HALF + 6, x1: b.x1, y1: b.y1 }, 1]];
        for (const [r, side] of parts) fill[b.zone === 'indus' ? 'indus' : b.zone === 'resi' ? 'shops' : b.zone](b, r, { side });
        ax === 0 ? solid(c - RAIL_HALF, b.cy0 + 4, c + RAIL_HALF, b.cy1 - 4, 'fence') : solid(b.cx0 + 4, c - RAIL_HALF, b.cx1 - 4, c + RAIL_HALF, 'fence');
      },
      river(b) {
        const ax = river.axis, q = 34;               // promenade width
        const w = ax === 0 ? { x0: b.x0 + q, x1: b.x1 - q, y0: b.cy0, y1: b.cy1 } : { x0: b.cx0, x1: b.cx1, y0: b.y0 + q, y1: b.y1 - q };
        flat(b.x0, b.y0, b.x1, b.y1, '', M.GRASS, 2.05);
        b.water = w;
        solid(w.x0, w.y0, w.x1, w.y1, 'water');
        const long = ax === 0 ? [b.y0, b.y1] : [b.x0, b.x1];
        if (!b.both) for (let u = long[0] + 16; u < long[1] - 10; u += 32) for (const s of [0, 1]) { const v = ax === 0 ? (s ? b.x1 - 10 : b.x0 + 10) : (s ? b.y1 - 10 : b.y0 + 10); ax === 0 ? tree(v, u, 1) : tree(u, v, 1); }
        if (b.both) rail.axis === 0 ? solid(rail.c - RAIL_HALF, b.cy0 + 4, rail.c + RAIL_HALF, b.cy1 - 4, 'fence') : solid(b.cx0 + 4, rail.c - RAIL_HALF, b.cx1 - 4, rail.c + RAIL_HALF, 'fence');
      },
    };
    const yard = m => { const v = (m.mid[0] + m.mid[1]) / 2; for (let u = m.u0 + 24; u < m.u1 - 16; u += 40) if (R.yes(0.6)) { const x = m.hor ? u : v, y = m.hor ? v : u; if (!hitsBuilding(x, y, 5)) tree(x, y, 0.9); } };
    const lot = (b, x0, y0, x1, y1, full) => {
      flat(x0, y0, x1, y1, '#74757a', M.ASPHALT, 2.05);
      const n = Math.floor((x1 - x0 - 20) / 18), bays = y1 - y0 > 200 ? [[y0 + 4, 1], [(y0 + y1) / 2 - 30, 1], [(y0 + y1) / 2 + 2, -1], [y1 - 32, -1]] : [[y0 + 4, 1], [y1 - 32, -1]];
      for (const [y, up] of bays) for (let q = 0; q <= n; q++) {
        const x = x0 + 10 + q * 18; flat(x - 0.6, y, x + 0.6, y + 28, '#e9e6da', M.PLAIN, 2.2);
        if (q < n && R.yes(full)) parked.push({ x: x + 9, y: y + 14 + R.n(-1.5, 1.5), a: Math.PI / 2 * (R.yes(0.5) ? 1 : -1) + R.n(-0.04, 0.04) });
      }
    };

    const city = { day, seed, cond, V, H, W, HH, segs, segAt, blocks, buildings, trees, props, deco, ground, solids, parked, flocks, paths, slabs, river, rail, M };
    city.town = TOWNS[((day * 7 + 3) % TOWNS.length + TOWNS.length) % TOWNS.length];
    if (rail) { const r = roads[rail.axis]; rail.c = Math.round((r[rail.m].c + r[rail.m].half + r[rail.m + 1].c - r[rail.m + 1].half) / 2); for (let k = 0; k < nOf[1 - rail.axis]; k++) { const s = segAt[1 - rail.axis][k][rail.m]; if (s.on) s.railAt = rail.c - s.lo; } }
    blocks.sort((a, b) => (a.kind === 'river' ? -1 : 0) - (b.kind === 'river' ? -1 : 0));
    for (const b of blocks) fill[b.kind](b);
    if (river) for (let k = 0; k < nOf[1 - river.axis]; k++) {      // where a road stops at the river, the banks and water carry on through
      const s = segAt[1 - river.axis][k][river.m]; if (s.on) continue;
      const bl = blocks.find(b => b.kind === 'river').water, v = river.axis === 0, c = s.road.c, h = s.half + 1, a0 = v ? bl.x0 : bl.y0, a1 = v ? bl.x1 : bl.y1;
      const r = (u0, u1) => v ? [u0, c - h, u1, c + h] : [c - h, u0, c + h, u1];
      slabs.push(r(s.lo, s.hi)); flat(...r(s.lo + WALK, s.hi - WALK), '', M.GRASS, 2.05); flat(...r(a0, a1), '#3f8fb3', M.WATER, 2.3); solid(...r(a0, a1), 'water');
      if (rail && rail.axis === 1 - river.axis) continue;
      for (const u of [s.lo + 24, s.hi - 24]) tree(v ? u : c, v ? c : u, 1);
    }
    for (const b of blocks) b.soft = ['resi', 'park', 'pocket', 'school', 'church', 'station', 'river'].includes(b.kind);
    if (!city.station || !city.station.front) return null;

    // ── Crossings ────────────────────────────────────────────────
    const nodes = [];
    for (let i = 0; i < NV; i++) for (let j = 0; j < NH; j++) nodes.push({ id: i * NH + j, i, j, x: V[i].c, y: H[j].c, hx: V[i].half, hy: H[j].half, segs: [null, null, null, null], deg: 0, off: R.n(0, 14) });
    for (const s of segs) if (s.on) { const [da, db] = s.axis === 0 ? [1, 3] : [0, 2]; nodes[s.a].segs[da] = s; nodes[s.b].segs[db] = s; nodes[s.a].deg++; nodes[s.b].deg++; }
    if (nodes.some(n => n.deg === 1)) return null;      // 0 is the middle of a big park
    city.nodes = nodes;

    // ── The fire ─────────────────────────────────────────────────
    const st = city.station;
    const open = g => g.front && g.front.seg.on && !g.front.seg.bridge && g.front.seg.railAt < 0 && g.front.s > 62 && g.front.s < g.front.seg.len - 62;
    const far = R.shuffle(buildings.filter(g => FIRES[g.kind] && open(g) && g.floors <= 8 && Math.hypot(g.x0 - st.x, g.y0 - st.y) > 1900));
    const kinds = R.shuffle([['shops', 5], ['down', 3], ['indus', 3], ['resi', 4]].flatMap(([k, n]) => Array(n).fill(k)));
    let fire = null, plain = null;
    for (const kind of new Set(kinds)) {             // settle on a kind of building first, or houses always win
      for (const g of far.filter(g => g.kind === kind).slice(0, 25)) {
        const r = route(city, st.front, g.front);
        if (r && r.par > 27 && r.par < 42) { fire = g; plain = r; break; }
      }
      if (fire) break;
    }
    if (!fire) return null;
    const f = fire.front, along = f.seg.lo + f.s, wide = Math.max(56, (f.side % 2 ? fire.x1 - fire.x0 : fire.y1 - fire.y0) / 2 + 22);
    const rd = f.seg.road.c, hf = f.seg.half + WALK;
    city.fire = { g: fire, front: f, zone: f.seg.axis === 1 ? { x0: along - wide, x1: along + wide, y0: rd - hf, y1: rd + hf } : { y0: along - wide, y1: along + wide, x0: rd - hf, x1: rd + hf } };
    city.fire.x = (fire.x0 + fire.x1) / 2; city.fire.y = (fire.y0 + fire.y1) / 2;
    const mo = new Date(LAUNCH_UTC + day * 86400000), festive = (mo.getUTCMonth() === 11 && mo.getUTCDate() > 10) || (mo.getUTCMonth() === 0 && mo.getUTCDate() < 7);
    const what = R.pick(festive && fire.kind === 'resi' ? FESTIVE : FIRES[fire.kind]);
    const mFrom = f.seg.m + 1;
    const cross = f.seg.axis === 1 ? [V[f.seg.m].name, V[f.seg.m + 1].name] : [H[f.seg.m].name, H[f.seg.m + 1].name];
    const odd = f.side === 1 || f.side === 0 ? 1 : 0;
    city.incident = { name: what[0], cause: what[1], address: `${mFrom * 100 + Math.floor(f.s / f.seg.len * 49) * 2 + odd} ${f.seg.road.name}`, cross };

    // ── Road works and jams: the obvious way is blocked ──────────
    const degOpen = n => n.segs.filter(s => s && !s.closed).length;
    const canClose = s => s.on && !s.closed && !s.jam && s !== f.seg && s !== st.front.seg && s.railAt < 0 && s.len > 150 && degOpen(nodes[s.a]) > 2 && degOpen(nodes[s.b]) > 2;
    const close = s => { s.closed = true; if (!route(city, st.front, f)) s.closed = false; return s.closed; };
    const mids = plain.segs.slice(1, -1).filter(canClose);
    if (mids.length < 2) return null;
    close(R.pick(mids));
    let best = route(city, st.front, f);
    const again = best.segs.slice(2, -2).filter(canClose);
    if (again.length && R.yes(0.7)) close(R.pick(again));
    const others = R.shuffle(segs.filter(canClose));
    for (let q = 0, n = 0; q < others.length && n < 4; q++) if (canClose(others[q]) && close(others[q])) n++;
    best = route(city, st.front, f);
    const jam = s => { if (s.on && !s.closed && s !== f.seg && s !== st.front.seg) s.jam = true; };
    const inner = best.segs.slice(2, -1).filter(s => !s.closed);
    if (inner.length) jam(R.pick(inner));
    const pool = R.shuffle(segs.filter(s => s.on && !s.closed && (s.lanes === 2 || s.bridge)));
    for (let q = 0; q < 11 && q < pool.length; q++) jam(pool[q]);
    best = route(city, st.front, f);
    if (!best || best.par < 30 || best.par > 47) return null;
    city.route = best; city.par = Math.round(best.par * { clear: 0.8, fog: 0.8, rain: 0.83, snow: 0.86 }[cond.sky] * 10) / 10;   // wet and icy roads are slower

    // ── Street furniture and parked cars ─────────────────────────
    const prop = (kind, x, y, o) => props.push({ id: props.length, kind, x, y, r: { lamp: 1.6, signal: 1.8, hydrant: 2.2, bin: 2.4, mail: 2.4, bench: 3, cone: 2, meter: 1.4, sign: 1.4 }[kind] || 2, ...o });
    const z = city.fire.zone, inZone = (x, y) => x > z.x0 - 30 && x < z.x1 + 30 && y > z.y0 - 30 && y < z.y1 + 30;
    const nearStation = (x, y) => Math.abs(x - st.x) < 62 && Math.abs(y - st.y) < 130;
    for (const s of segs) {
      if (!s.on) continue;
      const at = (u, v) => s.axis === 1 ? [s.lo + u, s.road.c + v] : [s.road.c + v, s.lo + u];
      const nearRail = u => s.railAt >= 0 && Math.abs(u - s.railAt) < 54;
      for (const side of [-1, 1]) {
        const edge = side * (s.half + 4);
        for (let u = 34, q = 0; u < s.len - 20; u += 88, q++) { const [x, y] = at(u, edge); if (!nearRail(u) && !nearStation(x, y)) prop('lamp', x, y, { a: s.axis === 1 ? (side < 0 ? 1 : 3) : (side < 0 ? 0 : 2), lit: 1 }); }
        if (!s.bridge) {
          const [hx, hy] = at(R.n(50, s.len - 50), edge); if (R.yes(0.5) && !nearStation(hx, hy)) prop('hydrant', hx, hy);
          for (let q = R.i(1, 3); q > 0; q--) { const u = R.n(30, s.len - 30), [x, y] = at(u, side * (s.half + 6)); if (!nearRail(u) && !nearStation(x, y)) prop(R.pick(['bin', 'mail', 'bench', 'meter', 'meter', 'sign']), x, y, { a: s.axis === 1 ? 0 : 1 }); }
          if (R.yes(0.45)) for (let u = 70; u < s.len - 50; u += 88) { const [x, y] = at(u + 8, side * (s.half + 6)); if (!nearRail(u) && !nearStation(x, y) && !inZone(x, y)) tree(x, y, 0.75, false); }
        }
        if (s.lanes === 1 && !s.bridge && !s.closed) for (let u = 44; u < s.len - 44; u += 28) {
          const [x, y] = at(u, side * (LANE + PARK / 2 + 0.5));
          if (R.yes(0.5) && !nearRail(u) && !inZone(x, y) && !nearStation(x, y)) parked.push({ x, y, a: (s.axis === 1 ? 0 : Math.PI / 2) + (side > 0 ? 0 : Math.PI) + R.n(-0.03, 0.03) });
        }
      }
      if (s.closed) {
        for (const e of [0, 1]) {
          const u = e ? s.len - 34 : 34, [x, y] = at(u, 0), t = 3, L = s.half;
          s.axis === 1 ? solid(x - t, y - L, x + t, y + L, 'barrier') : solid(x - L, y - t, x + L, y + t, 'barrier');
          for (let v = -L + 8; v < L; v += 18) { const [bx, by] = at(u, v); box(bx, by, 7, s.axis === 1 ? 2 : 16, s.axis === 1 ? 16 : 2, 5, Math.round((v + L) / 18) % 2 ? '#f4f0e6' : '#ee6a2c', M.PLAIN); box(bx, by, 0, 3, 3, 7, '#4a4d52', M.PLAIN); box(bx, by, 12, 3, 3, 3, '#ffb12a', M.EMIT, { p: 1, seed: Math.round(v + L) * 3 }); }
          for (let v = -L + 6; v < L; v += 13) { const [px, py] = at(u + (e ? 11 : -11), v); prop('cone', px, py); }
        }
        const [mx, my] = at(s.len / 2, 0), h = s.axis === 1;
        flat(mx - (h ? 40 : 18), my - (h ? 18 : 40), mx + (h ? 40 : 18), my + (h ? 18 : 40), '#7b5f43', M.DIRT, 0.5);
        box(mx, my + 2, 2, h ? 24 : 15, h ? 15 : 24, 9, '#e8b52c', M.PLAIN); box(mx - 4, my, 11, 11, 11, 8, '#e8b52c', M.PLAIN); box(mx, my, 1, h ? 28 : 18, h ? 18 : 28, 5, '#33363a', M.PLAIN); box(mx + 14, my - 10, 12, 26, 3, 3, '#e8b52c', M.PLAIN, { yaw: -0.6 });
        solid(mx - 14, my - 14, mx + 14, my + 14, 'building');
      }
    }
    for (const n of nodes) {
      n.sig = n.segs.filter(s => s && !s.closed).length > 2;
      if (n.sig) for (const [sx, sy, a] of [[1, 1, 3], [-1, 1, 0], [-1, -1, 1], [1, -1, 2]]) prop('signal', n.x + sx * (n.hx + 4), n.y + sy * (n.hy + 4), { a, node: n.id });
    }

    // ── The edge of town ─────────────────────────────────────────
    const sea = R.yes(0.5) ? R.i(0, 3) : -1, e0 = -HALF.S - WALK, B = { x0: V[0].c - V[0].half - WALK, x1: W + V[NV - 1].half + WALK, y0: H[0].c - H[0].half - WALK, y1: HH + H[NH - 1].half + WALK };
    city.bounds = B; city.sea = sea;
    const strips = [{ x0: B.x1, y0: B.y0 - FRINGE, x1: B.x1 + FRINGE, y1: B.y1 + FRINGE }, { x0: B.x0 - FRINGE, y0: B.y1, x1: B.x1 + FRINGE, y1: B.y1 + FRINGE }, { x0: B.x0 - FRINGE, y0: B.y0 - FRINGE, x1: B.x0, y1: B.y1 + FRINGE }, { x0: B.x0 - FRINGE, y0: B.y0 - FRINGE, x1: B.x1 + FRINGE, y1: B.y0 }];
    strips.forEach((s, side) => {
      const wet = side === sea;
      flat(s.x0, s.y0, s.x1, s.y1, wet ? '#d9c89c' : '', wet ? M.DIRT : M.GRASS, wet ? 1.02 : 1);
      const gap = 22, q = side === 0 ? { ...s, x0: s.x0 + gap } : side === 1 ? { ...s, y0: s.y0 + gap } : side === 2 ? { ...s, x1: s.x1 - gap } : { ...s, y1: s.y1 - gap };
      solid(q.x0, q.y0, q.x1, q.y1, wet ? 'water' : 'fence');
      if (wet) flat(side === 0 ? q.x0 + 14 : q.x0, side === 1 ? q.y0 + 14 : q.y0, side === 2 ? q.x1 - 14 : q.x1, side === 3 ? q.y1 - 14 : q.y1, '#3f8fb3', M.WATER, 1.2);
      else for (let n = Math.round((q.x1 - q.x0) * (q.y1 - q.y0) / 3600); n > 0; n--) {
        const x = R.n(q.x0 + 12, q.x1 - 12), y = R.n(q.y0 + 12, q.y1 - 12);
        if (rail && Math.abs((rail.axis === 0 ? x : y) - rail.c) < 40) continue;
        if (river && inRiver(city, x, y, 20)) continue;
        trees.push({ x, y, r: 0, s: R.n(1, 1.6), pine: R.yes(0.55), col: R.pick(['#2f5f46', '#386b4a', '#2a5548', '#46704a']), bare: false, seed: R.i(0, 255) });
      }
    });
    for (const t of trees) if (!t.pine && t.r === 0) { t.col = R.pick(leaf()); t.bare = cond.season === 'winter'; }
    if (river) {                                     // the river carries on past the last road, under the woods' edge
      const bl = blocks.find(b => b.kind === 'river').water, v0 = river.axis === 0 ? bl.x0 : bl.y0, v1 = river.axis === 0 ? bl.x1 : bl.y1;
      city.water = { axis: river.axis, v0, v1 };
      for (const [a, b] of [[-FRINGE, (river.axis === 0 ? B.y0 : B.x0)], [(river.axis === 0 ? B.y1 : B.x1), (river.axis === 0 ? HH : W) + FRINGE + 60]]) river.axis === 0 ? flat(v0, a - 80, v1, b, '#3f8fb3', M.WATER, 1.3) : flat(a - 80, v0, b, v1, '#3f8fb3', M.WATER, 1.3);
    }

    // ── Trains ───────────────────────────────────────────────────
    if (rail) {
      const freight = R.yes(0.4);
      rail.train = { freight, speed: freight ? 200 : 290, len: freight ? 13 * 58 : 6 * 66, unit: freight ? 58 : 66, period: R.n(24, 32), first: R.n(3, 14), half: 8.5 };
      rail.t0 = -FRINGE; rail.t1 = (rail.axis === 0 ? HH : W) + FRINGE;
    }
    return city;
  }

  function inRiver(city, x, y, pad = 0) {
    const r = city.river; if (!r) return false;
    const b = city.blocks.find(b => b.kind === 'river').water, v = r.axis === 0 ? x : y;
    return v > (r.axis === 0 ? b.x0 : b.y0) - pad && v < (r.axis === 0 ? b.x1 : b.y1) + pad;
  }

  // ── Fastest legal route ──────────────────────────────────────────
  // Dijkstra over (crossing, direction of travel). Times are for a very good drive; par comes from this.
  const V_ROAD = { S: 196, A: 208 }, TURN_S = 1.0, JAM_V = 118, RAIL_S = 0.8, START_S = 2.6;
  const segTime = (s, part = 1) => s.len * part / (s.jam ? JAM_V : V_ROAD[s.road.type]) + (s.railAt >= 0 && part === 1 ? RAIL_S : 0);
  function route(city, from, to) {
    const { nodes } = city;
    const cost = new Float64Array(nodes ? nodes.length * 4 : NV * NH * 4).fill(Infinity), prev = {}, N = nodes || tempNodes(city);
    const heap = [];
    const push = (c, id, p) => { if (c >= cost[id]) return; cost[id] = c; prev[id] = p; heap.push([c, id]); };
    const f = from.seg, plus = f.axis === 0 ? 1 : 0;
    push(segTime(f, 1 - from.s / f.len), f.b * 4 + plus, { seg: f, from: -1 });
    push(segTime(f, from.s / f.len), f.a * 4 + plus + 2, { seg: f, from: -1 });
    let best = null;
    while (heap.length) {
      let bi = 0; for (let i = 1; i < heap.length; i++) if (heap[i][0] < heap[bi][0]) bi = i;
      const [c, id] = heap.splice(bi, 1)[0];
      if (c > cost[id]) continue;
      if (best && c >= best.c) break;
      const n = N[id >> 2], d = id & 3;
      for (let e = 0; e < 4; e++) {
        const s = n.segs[e];
        if (!s || !s.on || s.closed || e === (d + 2) % 4) continue;
        const turn = e === d ? 0 : TURN_S, nn = s.a === n.id ? s.b : s.a;
        if (s === to.seg) { const part = s.a === n.id ? to.s / s.len : 1 - to.s / s.len, t = c + turn + segTime(s, part); if (!best || t < best.c) best = { c: t, id, seg: s }; }
        push(c + turn + segTime(s) + (n.hx + n.hy) / 200, nn * 4 + e, { seg: s, from: id });
      }
    }
    if (!best) return null;
    const segsOut = [best.seg], stops = [];
    for (let id = best.id; id >= 0;) { stops.unshift(N[id >> 2]); segsOut.unshift(prev[id].seg); id = prev[id].from; }
    const pt = o => o.seg.axis === 1 ? [o.seg.lo + o.s, o.seg.road.c] : [o.seg.road.c, o.seg.lo + o.s];
    return { par: best.c + START_S, segs: segsOut, stops, pts: [pt(from), ...stops.map(n => [n.x, n.y]), pt(to)] };
  }
  const tempNodes = () => { throw new Error('nodes first'); };

  // Where a point is: which road or block. Used for the street sign and for how the ground grips.
  function placeAt(city, x, y) {
    const near = (list, v) => { let b = 0; for (let k = 1; k < list.length; k++) if (Math.abs(list[k].c - v) < Math.abs(list[b].c - v)) b = k; return b; };
    const { V, H } = city, i = near(V, x), j = near(H, y);
    const span = (list, v) => { let m = 0; while (m < list.length - 2 && v > list[m + 1].c) m++; return m; };
    const onV = Math.abs(x - V[i].c) <= V[i].half, onH = Math.abs(y - H[j].c) <= H[j].half;
    if (onV && onH) return { road: true, node: city.nodes[i * NH + j] };
    if (onV) { const s = city.segAt[0][i][span(H, y)]; if (s.on) return { road: true, seg: s }; }
    if (onH) { const s = city.segAt[1][j][span(V, x)]; if (s.on) return { road: true, seg: s }; }
    const a = span(V, x), b = span(H, y);
    const bl = city.blocks.find(q => a >= q.i && a < q.i + q.w && b >= q.j && b < q.j + q.h);
    const out = !bl || x < V[0].c - V[0].half || y < H[0].c - H[0].half || x > V[NV - 1].c + V[NV - 1].half || y > H[NH - 1].c + H[NH - 1].half;
    if (out) return { road: false, soft: false };
    const inside = x > bl.x0 && x < bl.x1 && y > bl.y0 && y < bl.y1;
    const soft = inside && bl.soft && !city.paths.some(p => !p.soft && x > p.x0 && x < p.x1 && y > p.y0 && y < p.y1);
    return { road: false, block: bl, soft };
  }

  return { makeCity, placeAt, route, rngOf, mulberry32, clamp, inRiver, M, DIRS, LANE, PARK, AVE, WALK, HALF, NV, NH, FRINGE, RAIL_HALF, FLOOR, LAUNCH_UTC };
})();

if (typeof module !== 'undefined') module.exports = City;
