// First Due, next version: the game around the simulation. Controls, the camera behind the engine, the HUD,
// paperwork, the hose and the results. A test page: it posts nothing and keeps its scores apart from the daily game's.

(() => {
  'use strict';
  const PARAMS = new URLSearchParams(location.search), TEST = PARAMS.has('test');      // ?test&day=N picks a town and saves nothing. &bot plays by itself.
  const TZ = 'America/New_York', STORE = 'firstdue_next_v1', SETTINGS = 'firstdue_next_settings';
  const TOUCH = matchMedia('(pointer: coarse)').matches;
  const { World, MPH, DT, TRUCK, wrap } = Engine, DIRS = City.DIRS;
  const WARM = 8;                                // seconds the town runs before the engine leaves

  const $ = id => document.getElementById(id), $$ = q => [...document.querySelectorAll(q)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const del = k => { try { localStorage.removeItem(k); } catch {} };
  const history = () => { const h = get(STORE, []); return Array.isArray(h) ? h : []; };
  const settings = Object.assign({ sound: true, taught: {} }, get(SETTINGS, {}));
  const clampN = City.clamp;
  const mmss = s => { const t = Math.round(s * 10); return `${Math.floor(t / 600)}:${String(Math.floor(t / 10) % 60).padStart(2, '0')}.${t % 10}`; };
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  function tzNow() {
    const o = {}; new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date()).forEach(p => { if (p.type !== 'literal') o[p.type] = +p.value; });
    return o;
  }
  function today() {
    if (PARAMS.has('day') && TEST) return Math.max(0, parseInt(PARAMS.get('day'), 10) - 1 || 0);
    const t = tzNow(); return Math.max(0, Math.floor((Date.UTC(t.year, t.month - 1, t.day) - City.LAUNCH_UTC) / 86400000));
  }

  // ── State ──────────────────────────────────────────────────────
  // run.phase: count, drive (which includes paperwork), swing (the camera turns to the fire), hose, out
  let day = today(), city = null, world = null, run = null, state = 'load', paused = false, par = 40, parHose = 9;
  const prev = { x: 0, y: 0, a: 0 }, setState = s => { state = s; document.body.dataset.state = s; };

  function loadTown(d) {
    const same = city && city.day === d; if (same) for (const p of city.props) p.hit = false; else city = City.makeCity(d);
    world = new World(city); world.warm(WARM); same ? Render.reset(world) : Render.load(world);
    const t = world.truck; Object.assign(prev, { x: t.x, y: t.y, a: t.a }); cam.set = false; if (!same) mini = null;
    if (!same) { par = Engine.parFor(city); const f = new Hose.Fire(city, 1), b = Hose.bot(f, { off: 1.5, react: 0.15 }); while (!f.done && f.t < 60) f.step(DT, b(DT), true); parHose = f.t; }
  }

  function begin(kind, d) {
    Sound.wake(); Sound.on = settings.sound; $$('.overlay').forEach(o => o.classList.remove('open')); Paper.close();
    loadTown(d);
    run = { day: d, kind, phase: 'count', count: 3, countT: 0, path: [], crashAt: [], paper: 0, forms: [], wait: 0, form: null, scene: 0, fire: null, bot: null, hosebot: null, lesson: null, tries: {}, pace: 1 };
    const f = city.station.front; run.best = [1, -1].map(q => [world.nav.from(f.seg, q, q > 0 ? f.s : f.seg.len - f.s), q]).sort((a, b) => a[0] - b[0])[0][1]; world.leave(run.best); lesson(null);
    if (TEST && PARAMS.has('bot')) run.bot = Engine.bot(world, { react: 0.3, slip: +PARAMS.get('slip') || 0.1, map: false });
    keys.clear(); drop(); setHorn(false); paused = false; aim.x = 0; aim.z = 12; aim.px = null;
    setState('drive'); hud(true); Sound.start(); Sound.sfx.tones(); shout('<b>3</b>Which way?', 900);
  }

  // ── Input ──────────────────────────────────────────────────────
  // The engine drives itself. A swipe (or an arrow key) always means one lane over, and nothing else. Turning is the two
  // buttons at the bottom (or A and D). Pulling down brakes.
  const keys = new Set(), swipe = { id: null, x: 0, y: 0, far: 0, dir: 0, stage: 0, brake: false }, aim = { x: 0, z: 12, px: null, py: 0 }; let horn = false;
  const KEY = { ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd', ArrowLeft: 'l', ArrowRight: 'r', KeyA: 'tl', KeyD: 'tr', Space: 'horn' };
  const steerable = () => state === 'drive' && !paused && run && (run.phase === 'drive' || run.phase === 'count') && !Paper.up;
  const leaving = () => run && run.phase === 'count' && !run.back;
  // Out of the doors, left and right are as you see them from the street
  function pickSide(d) { if (world.truck.out === d) return; world.leave(d); Object.assign(prev, { x: world.truck.x, y: world.truck.y, a: world.truck.a }); Sound.sfx.turn(); }
  function move(d) { if (!steerable()) return; if (leaving()) return pickSide(d); if (world.nudge(d) === 'move') Sound.sfx.lane(); }
  function turn(d) {
    if (!steerable()) return; if (leaving()) return pickSide(d); const r = world.turnAt(d);
    if (r === 'none') { shout(`No ${d < 0 ? 'left' : 'right'} turn here`, 800); Sound.sfx.dry(); } else r === 'turn' ? Sound.sfx.turn() : Sound.sfx.lane();
  }
  const straight = () => { if (steerable() && world.truck.turn) { world.truck.turn = 0; Sound.sfx.lane(); } };
  const input = () => ({ horn: horn || keys.has('horn'), brake: keys.has('d') || swipe.brake });

  const stage = $('stage'), NEAR = 26;
  stage.addEventListener('pointerdown', e => {
    if (state !== 'drive' || e.button > 0) return; e.preventDefault(); Sound.wake();
    if (hosing()) { swipe.id = e.pointerId; point(e); return; }
    if (swipe.id !== null) return; Object.assign(swipe, { id: e.pointerId, x: e.clientX, y: e.clientY, far: e.clientX, dir: 0, stage: 0, brake: false }); try { stage.setPointerCapture(e.pointerId); } catch {}
  });
  stage.addEventListener('pointermove', e => {
    if (state !== 'drive') return; if (hosing()) { if (e.pointerId === swipe.id || e.pointerType === 'mouse') point(e); return; }
    if (e.pointerId !== swipe.id) return; const s = swipe, dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (s.stage === 0) {
      if (Math.abs(dy) > 38 && Math.abs(dy) > Math.abs(dx) * 1.3) { s.brake = dy > 0; return; }
      s.brake = false; if (Math.abs(dx) >= NEAR && Math.abs(dx) > Math.abs(dy) * 0.8) { s.dir = Math.sign(dx); s.stage = 1; s.far = e.clientX; move(s.dir); }
      return;
    }
    if ((e.clientX - s.far) * s.dir > 0) s.far = e.clientX;
    if ((s.far - e.clientX) * s.dir > NEAR + 8) { s.dir = -s.dir; s.far = e.clientX; move(s.dir); }                     // back the other way without lifting
  });
  function drop(e) { if (e && e.pointerId !== swipe.id) return; swipe.id = null; swipe.brake = false; }
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(t, drop);
  for (const t of ['touchstart', 'touchmove']) stage.addEventListener(t, e => { if (state === 'drive') e.preventDefault(); }, { passive: false });
  stage.addEventListener('contextmenu', e => e.preventDefault());
  // At the fire: the water lands a little above a finger, so the finger doesn't hide it
  const hosing = () => run && (run.phase === 'hose' || run.phase === 'swing');
  function point(e) { const r = stage.getBoundingClientRect(); aim.px = (e.clientX - r.left) / r.width; aim.py = (e.clientY - r.top - (e.pointerType === 'mouse' ? 0 : 64)) / r.height; }

  const hb = $('horn'), setHorn = v => { if (v && !horn && run && world.air < 0.12) Sound.sfx.dry(); horn = v; hb.classList.toggle('on', v); };
  hb.addEventListener('pointerdown', e => { e.preventDefault(); setHorn(true); try { hb.setPointerCapture(e.pointerId); } catch {} });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) hb.addEventListener(t, () => setHorn(false));
  hb.addEventListener('touchstart', e => e.preventDefault(), { passive: false }); hb.addEventListener('contextmenu', e => e.preventDefault());

  for (const [id, d] of [['t-left', -1], ['t-right', 1]]) { const b = $(id); b.addEventListener('pointerdown', e => { e.preventDefault(); Sound.wake(); turn(d); }); b.addEventListener('click', e => { if (!e.pointerType && !e.detail) turn(d); }); b.addEventListener('touchstart', e => e.preventDefault(), { passive: false }); b.addEventListener('contextmenu', e => e.preventDefault()); }
  addEventListener('keydown', e => {
    const open = document.querySelector('.overlay.open');
    if (open) { if (e.key === 'Escape') { open.id === 'm-pause' ? unpause() : open.classList.remove('open'); } return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (state === 'drive') {
      if (e.key === 'Escape') { pause(); return; }
      if (Paper.up) { if (Paper.key(e)) e.preventDefault(); return; }
      if (e.code === 'KeyP') { pause(); return; }
      const k = KEY[e.code]; if (!k) return; e.preventDefault(); if (e.repeat || keys.has(k)) return; keys.add(k); if (hosing()) return;
      if (k === 'u') straight(); if (k === 'l' || k === 'r') move(k === 'l' ? -1 : 1); if (k === 'tl' || k === 'tr') turn(k === 'tl' ? -1 : 1);
    } else if (state === 'start' && e.key === 'Enter' && !e.target.closest('button, a')) { e.preventDefault(); $('btn-go').click(); }
  });
  addEventListener('keyup', e => { const k = KEY[e.code]; if (k) keys.delete(k); });
  addEventListener('blur', () => { keys.clear(); setHorn(false); });

  function pause() { if (state !== 'drive' || paused || !run || run.phase === 'out' || run.phase === 'swing') return; paused = true; keys.clear(); setHorn(false); drop(); Sound.pause(); $('m-pause').classList.add('open'); }
  function unpause() { $('m-pause').classList.remove('open'); if (!paused) return; paused = false; Sound.wake(); if (run && run.phase === 'drive' && !Paper.up) { run.phase = 'count'; run.count = 3; run.countT = 0; run.back = true; shout('<b>3</b>', 700); Sound.sfx.tick(); } }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); Sound.pause(); } else if (!paused) Sound.resume(); });

  // ── The loop ───────────────────────────────────────────────────
  let last = 0, acc = 0, slow = 0, frames = 0;
  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;
    if (!world || paused || document.hidden) return;
    acc = Math.min(acc + dt * (run ? run.pace : 1), 0.12); if (run) teach(dt);
    while (acc >= DT) { acc -= DT; step(); }
    draw(dt, acc / DT);
    // If the phone can't keep up, drop the supersampling
    frames++; slow = slow * 0.97 + dt * 0.03; if (frames > 90 && slow > 0.0225 && Render.quality === 2) { Render.setQuality(1); frames = -300; slow = 0.016; }
  }

  const clock = () => run ? world.t + (run.fire ? run.fire.t : 0) : 0;
  function step() {
    const t = world.truck; prev.x = t.x; prev.y = t.y; prev.a = t.a;
    if (!run) { world.step({}, false); world.events.length = 0; return; }
    if (run.phase === 'count') {
      run.countT += DT; const every = run.back ? 0.6 : 0.8;
      if (run.countT >= every) { run.countT = 0; run.count--; if (run.count > 0) { shout(`<b>${run.count}</b>${run.back ? '' : 'Which way?'}`, 700); Sound.sfx.tick(); } else { run.phase = 'drive'; shout('<b>Go</b>', 600); Sound.sfx.go(); } }
      if (!run.back) world.step({}, false); world.events.length = 0; return;
    }
    if (run.phase === 'drive') {
      const busy = run.wait > 0 || Paper.up; if (!busy && world.t >= run.path.length * 0.2) run.path.push([Math.round(t.x), Math.round(t.y)]);
      if (busy) { t.cool = 1.6; run.paper += DT; if (run.wait > 0 && (run.wait -= DT) <= 0) Paper.open({ ...run.form, seed: city.seed, n: world.crashes }, filed); if (run.bot && Paper.up) Paper.auto(); Paper.step(DT); }
      world.step(busy ? { brake: true } : run.bot ? run.bot() : input(), true);
      for (const e of world.events) happen(e); world.events.length = 0; return;
    }
    world.step({}, false); world.events.length = 0;
    run.scene += DT; const f = run.fire;
    if (run.phase === 'swing') { if (run.scene > 1.25) { run.phase = 'hose'; shout(TOUCH ? '<b>Water on</b>Drag to aim at the bottom of the flames' : '<b>Water on</b>Aim at the bottom of the flames', 2200); } return; }
    if (run.phase === 'hose') {
      if (run.hosebot) { const a = run.hosebot(DT); aim.x = a.x; aim.z = a.z; }
      else { if (aim.px !== null) { const q = Render.pick(aim.px, aim.py, f.wall); if (q) { aim.x = q.x; aim.z = q.z; } } const kx = (keys.has('r') || keys.has('tr') ? 1 : 0) - (keys.has('l') || keys.has('tl') ? 1 : 0), kz = (keys.has('u') ? 1 : 0) - (keys.has('d') ? 1 : 0); if (kx || kz) { aim.px = null; aim.x += kx * DT * f.wall.wide * 0.6; aim.z += kz * DT * 30; } }
      aim.x = clampN(aim.x, -f.wall.wide / 2 - 10, f.wall.wide / 2 + 10); aim.z = clampN(aim.z, 1, f.top + 16);
      const n = f.burning; f.step(DT, aim, true); if (f.burning < n) Sound.sfx.douse();
      if (!run.missed && f.t > 5 && f.burning >= f.start && !f.hiss) { run.missed = true; shout('Lower. Hit where the flames start', 1800); }
      if (f.done) finish(); return;
    }
    f.step(DT, null, false); f.t = run.hose; if (!run.shown && run.scene > 2.7) { run.shown = true; showResult(run.entry); }
  }

  function happen(e) {
    Render.event(e); const S = Sound.sfx;
    if (e.type === 'crash') { S.crash(); drop(); lesson(null); const t = world.truck; run.crashAt.push([Math.round(t.x), Math.round(t.y)]); run.form = e; run.wait = 0.55; shout('<b>Crash</b>', 700, true); }
    else if (e.type === 'scrape') S.scrape(); else if (e.type === 'gate') S.gate();
    else if (e.type === 'prop') { S.prop(e.prop.kind); if (e.by && e.prop.kind === 'hydrant' && run.wait > 0) run.form = { ...run.form, what: 'hydrant' }; }      // the water department wants its own form
    else if (e.type === 'arrive') { drop(); lesson(null); setHorn(false); const t = world.truck; run.path.push([Math.round(t.x), Math.round(t.y)]); run.phase = 'swing'; run.scene = 0; run.fire = new Hose.Fire(city, world.t / par); if (run.bot) run.hosebot = Hose.bot(run.fire, { off: 3, react: 0.3 }); S.arrive(); shout('<b>On scene</b>', 1100); aim.x = 0; aim.z = 12; aim.px = null; }
  }
  function filed(secs) { run.forms.push({ what: run.form.what, secs }); run.form = null; world.truck.cool = 1.6; shout('<b>Filed</b>', 600); }
  // Each control is taught once, the first time it's needed: the town slows right down until you've done it.
  const LESSON = {
    move: d => ['Road works. Change lane.', TOUCH ? `Swipe ${d < 0 ? 'left' : 'right'}` : `Press ${d < 0 ? '←' : '→'}`, d < 0 ? '👈' : '👉'],
    horn: () => ['Car in your lane', TOUCH ? 'Hold the horn' : 'Hold Space', '👇'],
    turn: d => ['Your street is coming up', TOUCH ? `Tap Turn ${d < 0 ? 'left' : 'right'}` : `Press ${d < 0 ? 'A' : 'D'}`, d < 0 ? '↰' : '↱'],
  };
  function lesson(kind, d = 0) {
    const el = $('lesson'); document.body.dataset.teach = kind ? kind + (kind === 'turn' ? d : '') : ''; el.hidden = !kind; if (run) { run.lesson = kind ? { kind, d, t: 0, spot: world.truck.spot, honk: 0 } : null; run.pace = 1; } if (!kind) return;
    const [a, b, i] = LESSON[kind](d); el.innerHTML = `<i class="${kind}" style="--d:${d}">${i}</i><small>${a}</small><b>${b}</b>`; run.tries[kind] = (run.tries[kind] || 0) + 1; run.pace = 0.14; $('shout').classList.remove('on');
  }
  function teach(dt) {
    if (run.bot && !PARAMS.has('teach') || run.phase !== 'drive' || run.wait > 0 || Paper.up) return; const p = world.truck, w = world.way, L = run.lesson, K = settings.taught;
    if (L) {
      L.t += dt; if (p.horn) L.honk += dt; const done = L.kind === 'move' ? p.spot !== L.spot : L.kind === 'horn' ? L.honk > 0.25 : p.turn === L.d, moot = L.kind === 'horn' && p.spot !== L.spot || L.kind === 'turn' && p.mode !== 'street';
      if (done) { K[L.kind] = true; set(SETTINGS, settings); lesson(null); } else if (moot || L.t > 7) lesson(null); return;
    }
    if (p.mode !== 'street' || world.t < 1 || !world.look) return; const can = k => !K[k] && (run.tries[k] || 0) < 2, need = turnFor(w), b = world.block, look = world.look;
    if (can('turn') && need && p.turn !== need && w.dist < 250 && w.dist > 90) return lesson('turn', need);
    if (b.c && b.c.work && can('move') && b.gap < 210 && b.gap > 60) { const side = [-1, 1].filter(q => Math.abs(p.spot + q) < 2).sort((x, y) => look[y + p.spot + 1].gap - look[x + p.spot + 1].gap)[0]; if (look[side + p.spot + 1].gap > 60) return lesson('move', side); }
    if (b.c && !b.c.work && can('horn') && b.gap < 190 && b.gap > 60 && world.air > 0.5) return lesson('horn');
  }
  const turnFor = w => w.tip < 0 ? 0 : [0, 1, 0, -1][(w.tip - w.d + 4) % 4];

  function finish() {
    const f = run.fire; run.phase = 'out'; run.scene = 0; run.hose = f.t; const total = Math.round(clock() * 10) / 10;
    run.entry = { dayIndex: run.day, total, drive: world.t - run.paper, paper: run.paper, hose: f.t, crashes: world.crashes, forms: run.forms.map(x => x.what), lit: f.start, cells: f.cells.length, saved: Math.round(f.saved * 100), top: Math.round(world.top * MPH), knocked: world.knocked, par: par + parHose, at: Date.now() };
    Sound.sfx.win(); shout(`<b>${mmss(total)}</b>Fire out`, 2600); if (!TEST && run.kind !== 'train') { const h = history(); h.unshift(run.entry); set(STORE, h.slice(0, 200)); }
  }

  let shoutT; function shout(html, ms, bad) { const s = $('shout'); s.innerHTML = html; s.classList.toggle('low', !!run && run.phase === 'hose'); s.classList.toggle('bad', !!bad); s.classList.add('on'); clearTimeout(shoutT); shoutT = setTimeout(() => s.classList.remove('on'), ms); }

  // ── The camera ─────────────────────────────────────────────────
  // Behind and above the engine, looking where it's about to go. At the station it stands in the street; at the fire it stands with the hose.
  const cam = { eye: [0, 0, 100], at: [0, 0, 0], fov: 1, yaw: 0, lat: 0, set: false };
  function goal(tx, ty, ta) {
    const tall = innerHeight > innerWidth * 1.05, fov = tall ? 1.06 : 0.80, p = world.truck;
    if (run && run.fire) {
      const w = run.fire.wall, half = run.fire.halfW + 11, hf = Math.tan(fov / 2) * innerWidth / innerHeight, d = Math.max(half / hf, (run.fire.top + 26) / Math.tan(fov / 2) / 1.15), low = run.fire.top * 0.5 - d * Math.tan(fov / 2) * (state === 'result' ? 0.45 : tall ? 0.08 : 0);
      return { eye: [w.x + w.ox * d, w.y + w.oy * d, 25], at: [w.x, w.y, low], fov, k: 3.6 };
    }
    const st = city.station; if (!run || run.phase === 'count' && !run.back) { const s = run ? 0 : Math.sin(world.time * 0.13) * 46; return { eye: [st.x + s, st.y + (tall ? 205 : 178), run ? 74 : 92], at: [st.x + s * 0.2, st.y, run ? 18 : tall ? -22 : 8], fov, k: 3 }; }
    cam.lat += ((p.mode === 'street' ? p.lat : p.path && p.path.lat || 0) - cam.lat) * (1 - Math.exp(-7 * cam.dt)); const v = Math.min(1, p.v / TRUCK.top), q = world.way && world.live ? world.future(26 + 46 * v) : null, look = q ? q[2] : ta; cam.yaw += wrap(look - cam.yaw) * (1 - Math.exp(-(3.1 + 1.6 * v) * cam.dt));
    const c = Math.cos(cam.yaw), s = Math.sin(cam.yaw), O = cam.lat * 0.5; tx += s * O; ty -= c * O; const D = (tall ? 106 : 104) + 30 * v, H = (tall ? 104 : 74) + 10 * v, A = tall ? 120 + 30 * v : 104 + 30 * v; return { eye: [tx - c * D, ty - s * D, H], at: [tx + c * A, ty + s * A, 0], fov: fov + 0.07 * v, k: 11 };
  }
  function moveCamera(dt, tx, ty, ta) {
    cam.dt = dt; if (!cam.set) cam.yaw = -Math.PI / 2; const g = goal(tx, ty, ta), q = cam.set ? 1 - Math.exp(-Math.min(g.k, run && run.phase === 'drive' ? 2.2 + world.t * 3 : 99) * dt) : 1; cam.set = true;
    for (let i = 0; i < 3; i++) { cam.eye[i] += (g.eye[i] - cam.eye[i]) * q; cam.at[i] += (g.at[i] - cam.at[i]) * q; } cam.fov += (g.fov - cam.fov) * q;
  }

  function draw(dt, k) {
    const t = world.truck; let tx = prev.x + (t.x - prev.x) * k, ty = prev.y + (t.y - prev.y) * k; const ta = prev.a + wrap(t.a - prev.a) * k, f = city.fire, far = Math.hypot(f.x - tx, f.y - ty);
    if (run && run.fire) { const u = run.phase === 'swing' ? clampN(run.scene / 1.2, 0, 1) : 1, m = (run.fire.halfW + 46) * u * u * (3 - 2 * u); tx += Math.cos(ta) * m; ty += Math.sin(ta) * m; }      // pull past, and leave the front of the building clear
    moveCamera(dt, tx, ty, ta);
    const driving = state === 'drive' && run && run.phase === 'drive', rolling = driving && !(run.wait > 0 || Paper.up), grown = clampN(0.4 + 0.6 * clock() / (par * 2), 0.4, 1), fire = run && run.fire;
    // The strip down the engine's lane, and blue arrows where the satnav wants a turn
    let path = null, tip = null, lane = null; const w = world.way;
    if (w && rolling) {
      const turning = w.e !== w.d, b = world.block, cv = b && b.c && !b.c.free && !b.c.path ? (Math.cos(b.c.a) * Math.cos(t.a) + Math.sin(b.c.a) * Math.sin(t.a)) * b.c.v : 0, hit = !!(b && b.c && b.gap < Math.max(90, (t.v - cv) * 1.5) && t.v - cv > 25); path = [];
      for (let q = 0; q < 14; q++) { const [x, y, a] = world.future(34 + q * 17), bend = turning && 34 + q * 17 > w.dist - 74; path.push([x, y, a, Math.round((bend ? 215 : hit ? 190 : 88) * (1 - q / 17)), bend ? 'turn' : hit ? 'hit' : '']); }
      if (t.horn) { lane = []; for (let q = 0; q < 20; q++) lane.push(world.future(30 + q * 16)); }
      const need = turnFor(w); if (need && w.tip !== w.e && w.dist < 420) { const [dx, dy] = DIRS[w.tip], pulse = Math.floor(performance.now() / 200) % 4; tip = []; for (let i = 0; i < 4; i++) tip.push([w.node.x + dx * (2 + i * 20), w.node.y + dy * (2 + i * 20), w.tip * Math.PI / 2, i === pulse ? 255 : 150]); }
    }
    Render.frame(world, { dt, cam, tx, ty, ta, running: driving, siren: !!run && !(run.phase === 'count' && !run.back) && !fire, flame: fire && run.phase === 'out' ? 0 : grown, hose: fire || null, out: fire && fire.done ? 1 : 0, path, tip, lane, dim: state === 'start' ? 0.2 : 0 });
    if (state === 'drive') hud(); document.body.classList.toggle('desk', Paper.up);
    let bell = 0, near = null;
    if (city.rail && run) { for (const g of world.gates) if (g.down > 0) { const s = g.seg, gx = s.axis === 1 ? s.lo + s.railAt : s.road.c, gy = s.axis === 1 ? s.road.c : s.lo + s.railAt; bell = Math.max(bell, 1 - Math.hypot(gx - tx, gy - ty) / 460); } for (const tr of world.trains) { const u = city.rail.axis === 0 ? ty : tx, o = city.rail.axis === 0 ? tx : ty; if (Math.abs(o - city.rail.c) < 420 && u > tr.lo - 380 && u < tr.hi + 380) near = tr; } }
    if (run) Sound.update({ siren: driving, yelp: t.horn, speed: Math.min(1, t.v / TRUCK.top), gas: rolling && !t.braking && t.v > 5, slip: t.slip + (t.braking && t.v > 110 ? 30 : 0), horn: t.horn && driving, rain: city.cond.sky === 'rain', fire: fire ? clampN(0.25 + fire.burning / fire.cells.length, 0, 1) * (fire.done ? 0 : 1) : clampN(1 - far / 420, 0, 0.8), water: run.phase === 'hose' ? 1 : 0, hiss: fire ? fire.hiss : 0, bell, train: near });
  }

  // ── HUD ────────────────────────────────────────────────────────
  // The satnav's next move: where the next turn is, counting crossings. It knows what's closed, not what's jammed.
  const ARROW = { 0: '↑', 1: '↱', 2: '⤵', 3: '↰' };
  function guide() {
    const w = world.way; if (!w) return null; const goal = city.fire.front.seg; let { node, d, dist } = w; if (w.seg === goal) return { fire: true, dist: Math.max(0, dist - 40) };
    for (let i = 0; i < 30; i++) { const e = world.nav.best(node, d); if (e < 0) return null; const s = node.segs[e], rel = (e - d + 4) % 4; if (rel) return { rel, name: s.road.name, dist, blocks: i }; if (s === goal) return { fire: true, dist: dist + 150 }; dist += s.len + 74; d = e; node = city.nodes[city.nodes[s.a] === node ? s.b : s.a]; }
    return null;
  }
  // The turn buttons: grey when there's no street that way, pulsing blue when the satnav wants it, solid blue once it's asked for
  function turnButtons(on) {
    const p = world.truck, w = world.way, out = leaving(), need = out ? 0 : on && w && w.dist < 420 ? turnFor(w) : 0; $('turns').hidden = !!run.fire;
    for (const [id, d] of [['t-left', -1], ['t-right', 1]]) { const c = $(id).classList, set = out ? p.out === d : p.turn === d; c.toggle('set', set); c.toggle('tip', !set && (out ? run.best === d : need === d)); c.toggle('off', !out && !!w && !w.ways[d < 0 ? 'l' : 'r']); const t = set && !out ? 'Turning' : out ? d < 0 ? 'Go left' : 'Go right' : d < 0 ? 'Turn left' : 'Turn right', l = $(id).lastElementChild; if (l.textContent !== t) l.textContent = t; }
  }
  let signKey = '';
  function hud(reset) {
    const c = clock(); $('clock').textContent = mmss(c - (c % 0.1)); $('clock').classList.toggle('run', run.phase === 'drive' || run.phase === 'hose');
    hb.style.setProperty('--air', Math.round(world.air * 100) + '%'); hb.classList.toggle('dry', world.dry); hb.hidden = !!run.fire; $('mini').hidden = !!run.fire; $('btn-pause').hidden = run.phase === 'swing' || run.phase === 'out';
    const p = world.truck, b = world.block, on = run.phase === 'drive' && !Paper.up; hb.classList.toggle('want', on && !p.horn && world.air > 0.15 && !!(b && b.c && !b.c.work && !b.c.free && b.gap < 260));
    turnButtons(on);
    $('forms').hidden = !world.crashes; $('forms').lastElementChild.textContent = world.crashes;
    if (!run.fire) drawMini();
    let key, html; const f = run.fire;
    if (f) { const n = f.burning; key = 'f' + n; html = `<i>🔥</i><span><b>${n ? plural(n, 'window') : 'Out'}</b><small>${n ? 'burning' : 'Nice work'}</small></span>`; }
    else {
      const g = guide(), w = world.way, q = p.turn && w && w.e !== w.d ? p.turn : 0, ft = (x, n) => x > 900 ? n > 1 ? `in ${n + 1} blocks` : 'straight on' : `${Math.max(50, Math.round(x * 0.82 / 50) * 50)} ft`;
      if (q) { key = 't' + q + w.node.id; html = `<i>${q > 0 ? '↱' : '↰'}</i><span><b>Turning ${q > 0 ? 'right' : 'left'}</b><small>${esc(w.node.segs[w.e].road.name)}</small></span>`; }
      else if (!g) { key = '-'; html = '<i>↑</i><span><b>Go</b><small></small></span>'; }
      else if (g.fire) { key = 'g' + ft(g.dist); html = `<i>↑</i><span><b>Fire ahead</b><small>${ft(g.dist)}</small></span>`; }
      else { key = g.rel + g.name + ft(g.dist, g.blocks); html = `<i>${ARROW[g.rel]}</i><span><b>${esc(g.name)}</b><small>${ft(g.dist, g.blocks)}</small></span>`; }
      $('sign').classList.toggle('now', !!q || !!(g && g.rel && g.dist < 330));
    }
    if (key !== signKey || reset) { signKey = key; $('sign').innerHTML = html; }
  }

  // ── Maps ───────────────────────────────────────────────────────
  // The part of town that matters: station and fire, with room round them, in the canvas's shape.
  function crop(aspect, pad = 420) {
    const s = city.station, f = city.fire, B = city.bounds, m = 60; let x0 = Math.min(s.x, f.x) - pad, x1 = Math.max(s.x, f.x) + pad, y0 = Math.min(s.y, f.y) - pad, y1 = Math.max(s.y, f.y) + pad;
    const fit = (a, b, lo, hi) => { const w = b - a; if (w >= hi - lo) return [(lo + hi - w) / 2, (lo + hi + w) / 2]; if (a < lo) return [lo, lo + w]; if (b > hi) return [hi - w, hi]; return [a, b]; };
    const w = x1 - x0, h = y1 - y0; if (w / h < aspect) { const c = (x0 + x1) / 2; x0 = c - h * aspect / 2; x1 = c + h * aspect / 2; } else { const c = (y0 + y1) / 2; y0 = c - w / aspect / 2; y1 = c + w / aspect / 2; }
    [x0, x1] = fit(x0, x1, B.x0 - m, B.x1 + m); [y0, y1] = fit(y0, y1, B.y0 - m, B.y1 + m); return { x0, y0, x1, y1 };
  }
  const LIGHT = { land: '#d7dcb8', block: '#e8decb', down: '#d8ccb6', park: '#bfd29c', road: '#fffef8', edge: '#b9ad93', water: '#9ec8d6', rail: '#4a4237', jam: '#df5a22', ink: '#1e1a15', halo: '#fffef8' };
  const DARK = { land: '#1d2a20', block: '#2a2d34', down: '#343842', park: '#2c4a33', road: '#7b8390', edge: null, water: '#21506f', rail: '#c9b48f', jam: '#ff6a2a', ink: '#fff', halo: '#15171c' };
  function drawMap(cv, w, h, o) {
    const dpr = Math.min(3, window.devicePixelRatio || 1), g = cv.getContext('2d'), T = o.dark ? DARK : LIGHT; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); if (o.size !== false) cv.style.height = h + 'px';
    const c = crop(w / h, o.pad), k = w / (c.x1 - c.x0), X = x => (x - c.x0) * k, Y = y => (y - c.y0) * k; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const R = (x0, y0, x1, y1, col) => { g.fillStyle = col; g.fillRect(X(x0), Y(y0), (x1 - x0) * k, (y1 - y0) * k); }, B = city.bounds;
    g.fillStyle = T.land; g.fillRect(0, 0, w, h);
    if (city.sea >= 0) { const s = city.sea, F = 2000; R(...[[B.x1, B.y0 - F, B.x1 + F, B.y1 + F], [B.x0 - F, B.y1, B.x1 + F, B.y1 + F], [B.x0 - F, B.y0 - F, B.x0, B.y1 + F], [B.x0 - F, B.y0 - F, B.x1 + F, B.y0]][s], T.water); }
    R(B.x0, B.y0, B.x1, B.y1, T.block);
    for (const b of city.blocks) if (b.soft && b.kind !== 'resi' && b.kind !== 'river') R(b.cx0, b.cy0, b.cx1, b.cy1, T.park); else if (b.zone === 'down' && b.kind !== 'river') R(b.cx0, b.cy0, b.cx1, b.cy1, T.down);
    if (city.water) { const q = city.water; q.axis === 0 ? R(q.v0, B.y0 - 2000, q.v1, B.y1 + 2000, T.water) : R(B.x0 - 2000, q.v0, B.x1 + 2000, q.v1, T.water); }
    const min = o.dark ? 1.6 : 3.2, line = (s, wd, col, ext) => { const hw = Math.max(min, s.half * 2 * k * wd) / 2, e = ext ? hw : 0; g.fillStyle = col; const a = s.lo - (ext ? s.road.half : 0), b = s.hi + (ext ? s.road.half : 0); s.axis === 1 ? g.fillRect(X(a) - e, Y(s.road.c) - hw, (b - a) * k + e * 2, hw * 2) : g.fillRect(X(s.road.c) - hw, Y(a) - e, hw * 2, (b - a) * k + e * 2); };
    if (T.edge) for (const s of city.segs) if (s.on) line(s, 1.32, T.edge, true);
    for (const s of city.segs) if (s.on) line(s, 0.95, T.road, true);
    if (city.rail) { const r = city.rail, u0 = r.axis === 0 ? B.y0 : B.x0, u1 = r.axis === 0 ? B.y1 : B.x1; g.strokeStyle = T.rail; const L = (wd, dash) => { g.lineWidth = wd; g.setLineDash(dash); g.beginPath(); r.axis === 0 ? (g.moveTo(X(r.c), Y(u0)), g.lineTo(X(r.c), Y(u1))) : (g.moveTo(X(u0), Y(r.c)), g.lineTo(X(u1), Y(r.c))); g.stroke(); }; L(1, []); L(o.dark ? 3 : 5, [1, 3]); g.setLineDash([]); }
    for (const s of city.segs) if (s.jam) line(s, 0.62, T.jam);
    const mark = (t, x, y, sz) => { g.font = `${sz}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, X(x), Y(y) + sz * 0.06); };
    for (const s of city.segs) if (s.closed) { const m = (s.lo + s.hi) / 2, [x, y] = s.axis === 1 ? [m, s.road.c] : [s.road.c, m]; if (o.dark) { g.strokeStyle = '#ff5a48'; g.lineWidth = 1.8; const q = 2.6; g.beginPath(); g.moveTo(X(x) - q, Y(y) - q); g.lineTo(X(x) + q, Y(y) + q); g.moveTo(X(x) + q, Y(y) - q); g.lineTo(X(x) - q, Y(y) + q); g.stroke(); } else { line(s, 0.8, '#8d8371'); g.fillStyle = '#000'; mark('🚧', x, y, 13); } }
    if (o.names) {
      g.font = '700 9.5px ui-monospace, Menlo, monospace'; g.textBaseline = 'middle'; g.lineJoin = 'round'; const f = city.fire.front.seg, ends = f.axis === 1 ? [city.V[f.m], city.V[f.m + 1]] : [city.H[f.m], city.H[f.m + 1]];
      const used = [], pins = [city.station, city.fire].map(q => [X(q.x) - 14, Y(q.y) - 14, X(q.x) + 14, Y(q.y) + 14]), hits = r => [...used, ...pins].some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]);
      for (const r of [...city.H, ...city.V]) {
        const v = r.axis === 0, at = v ? X(r.c) : Y(r.c), wd = g.measureText(r.name).width; if ((r.type !== 'A' && r !== f.road && !ends.includes(r)) || at < 7 || at > (v ? w : h) - 7) continue;
        let u = 4, box; do { box = v ? [at - 6, u, at + 6, u + wd] : [u, at - 6, u + wd, at + 6]; u += 8; } while (hits(box) && u < 170); used.push(box); u -= 8;
        g.save(); v ? g.translate(at, u) : g.translate(u, at); if (v) g.rotate(Math.PI / 2); g.textAlign = 'left'; g.strokeStyle = T.halo; g.lineWidth = 3.4; g.strokeText(r.name, 0, 0); g.fillStyle = T.ink; g.fillText(r.name, 0, 0); g.restore();
      }
    }
    const trace = (pts, col, wd, dash = []) => { g.strokeStyle = col; g.lineWidth = wd; g.lineJoin = 'round'; g.lineCap = 'round'; g.setLineDash(dash); g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))); g.stroke(); g.setLineDash([]); };
    if (o.best) trace(o.best, '#2b2a28', 2, [5, 5]); if (o.path) { trace(o.path, '#fff', 5.5); trace(o.path, '#c4261d', 3); }
    for (const p of o.crashAt || []) mark('💥', p[0], p[1], 16);
    if (!o.dark) { const pin = (x, y, e) => { g.beginPath(); g.arc(X(x), Y(y), 13, 0, 7); g.fillStyle = '#fffef8'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#1e1a15'; g.stroke(); g.fillStyle = '#000'; mark(e, x, y, 15); }; pin(city.station.x, city.station.y, '🚒'); pin(city.fire.x, city.fire.y, '🔥'); }
    return { X, Y, k };
  }
  // The little map turns with the engine, so up is always ahead
  let mini = null; const mc = $('mini');
  function drawMini() {
    const w = mc.clientWidth || 104, dpr = Math.min(3, window.devicePixelRatio || 1);
    if (!mini) { const c = crop(1, 520), z = Math.min(900, (c.x1 - c.x0) * 0.105), base = document.createElement('canvas'); mini = { z, base, ...drawMap(base, z, z, { dark: true, pad: 520, size: false }) }; }
    if (mc.width !== Math.round(w * dpr) || mc.height !== mc.width) mc.width = mc.height = Math.round(w * dpr);
    const g = mc.getContext('2d'), t = world.truck, f = city.fire, p = 0.5 + 0.5 * Math.sin(performance.now() / 180), yaw = run.phase === 'count' && !run.back ? t.a : cam.yaw, cx = w / 2, cy = w * 0.66, r = -yaw - Math.PI / 2, X = mini.X(t.x), Y = mini.Y(t.y);
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#1d2a20'; g.fillRect(0, 0, w, w); g.save(); g.translate(cx, cy); g.rotate(r); g.translate(-X, -Y); g.drawImage(mini.base, 0, 0, mini.z, mini.z);
    if (city.rail) for (const tr of world.trains) { g.fillStyle = '#ffe27a'; const v = city.rail.axis === 0, a = tr.lo, l = (tr.hi - tr.lo) * mini.k; v ? g.fillRect(mini.X(city.rail.c) - 1.5, mini.Y(a), 3, l) : g.fillRect(mini.X(a), mini.Y(city.rail.c) - 1.5, l, 3); }
    g.restore(); const dx = mini.X(f.x) - X, dy = mini.Y(f.y) - Y; let ex = dx * Math.cos(r) - dy * Math.sin(r), ey = dx * Math.sin(r) + dy * Math.cos(r); const m = 9, q = Math.min(1, ex > 0 ? (w - m - cx) / ex : ex < 0 ? (cx - m) / -ex : 1, ey > 0 ? (w - m - cy) / ey : ey < 0 ? (cy - m) / -ey : 1); ex = cx + ex * q; ey = cy + ey * q;
    g.fillStyle = 'rgba(255,140,30,0.4)'; g.beginPath(); g.arc(ex, ey, 6 + p * 4, 0, 7); g.fill(); g.fillStyle = '#ffc52e'; g.beginPath(); g.arc(ex, ey, 4.4, 0, 7); g.fill();
    g.translate(cx, cy); g.rotate(t.a - yaw); g.fillStyle = '#ff4a3a'; g.strokeStyle = '#fff'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(0, -8); g.lineTo(5, 6); g.lineTo(0, 3); g.lineTo(-5, 6); g.closePath(); g.fill(); g.stroke();
  }

  // ── Pages ──────────────────────────────────────────────────────
  const SKY = { clear: { day: 'Clear', dusk: 'Clear, sunset', night: 'Clear night', dawn: 'Clear, sunrise' }, rain: { day: 'Rain, slick roads', dusk: 'Rain, slick roads', night: 'Night rain, slick', dawn: 'Rain, slick roads' }, snow: { day: 'Snow, icy roads', dusk: 'Snow, icy roads', night: 'Night snow, icy', dawn: 'Snow, icy roads' }, fog: { day: 'Fog', dusk: 'Fog', night: 'Fog, night', dawn: 'Fog' } };
  const clockText = c => `${(c.clock[0] + 11) % 12 + 1}:${String(c.clock[1]).padStart(2, '0')} ${c.clock[0] < 12 ? 'AM' : 'PM'}`;
  const best = d => { const h = history().filter(e => e.dayIndex === d); return h.length ? Math.min(...h.map(e => e.total)) : null; };
  let shown = null;
  function showStart() {
    run = null; shown = null; Sound.stop(); Paper.close(); day = today(); loadTown(day); setState('start'); const i = city.incident, b = best(day);
    $('d-town').textContent = `${city.town}, ${clockText(city.cond)}`; $('d-wx').textContent = SKY[city.cond.sky][city.cond.time]; $('d-name').textContent = i.name; $('d-cause').textContent = i.cause; $('d-addr').textContent = i.address; $('d-cross').textContent = `between ${i.cross[0]} and ${i.cross[1]}`;
    $('rules').innerHTML = (TOUCH ? ['<i>👉</i><span><b>Swipe</b> to change lanes. That’s all a swipe does.</span>', '<i class="blue">↱</i><span><b>Tap Turn</b> before a corner. Blue shows the way.</span>', '<i>📣</i><span><b>Hold the horn</b> to clear the cars in your lane.</span>', '<i>🚧</i><span><b>Road works</b> won’t move, so change lanes.</span>', '<i>📋</i><span><b>Hit anything</b> and you fill in a form.</span>']
      : ['<i>⌨️</i><span><b>← →</b> change lanes. That’s all they do.</span>', '<i class="blue">↱</i><span><b>A</b> and <b>D</b> turn at the next corner. Blue shows the way.</span>', '<i>📣</i><span>Hold <b>Space</b>, the horn, to clear the cars in your lane.</span>', '<i>🚧</i><span><b>Road works</b> won’t move, so change lanes.</span>', '<i>📋</i><span><b>Hit anything</b> and you fill in a form.</span>']).map(x => `<li>${x}</li>`).join('');
    $('d-best').hidden = !b; if (b) $('d-best').textContent = `Your best here: ${mmss(b)}`; layoutMaps(); $('p-start').scrollTop = 0;
  }
  function layoutMaps() {
    if (state === 'start') { const w = $('map-start').clientWidth; if (w) drawMap($('map-start'), w, Math.round(Math.min(w * 0.94, Math.max(innerHeight < 600 ? 110 : 170, innerHeight - 506))), { names: true }); }
    if (state === 'result' && shown) { const w = $('map-result').clientWidth; if (w) drawMap($('map-result'), w, Math.round(w * 0.9), { names: true, best: city.route.pts, path: shown.path, crashAt: shown.crashAt }); }
  }
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { layoutMaps(); Paper.redraw(); }, 120); });

  function showResult(e) {
    shown = { path: run.path, crashAt: run.crashAt }; const train = run.kind === 'train', b = best(e.dayIndex), gap = e.total - e.par, first = !train && !TEST && history().filter(x => x.dayIndex === e.dayIndex).length === 1;
    $('r-label').textContent = train ? 'Another town' : 'Test version'; $('r-where').textContent = city.town; $('r-time').textContent = mmss(e.total);
    $('r-sum').textContent = `From the alarm to the fire being out at ${city.incident.address}.`;
    const part = [['drive', 'Driving', e.drive], ['paper', e.crashes ? `Paperwork, ${plural(e.crashes, 'form')}` : 'Paperwork', e.paper], ['hose', 'Hosing', e.hose]];
    $('r-bar').innerHTML = part.filter(p => p[2] > 0).map(p => `<i class="${p[0]}" style="flex:${p[2].toFixed(2)}"></i>`).join(''); $('r-parts').innerHTML = part.map(p => `<li><i class="${p[0]}"></i><span>${p[1]}</span><b>${p[2] ? p[2].toFixed(1) + ' s' : 'none'}</b></li>`).join('');
    const facts = [[`${gap <= 0 ? '−' : '+'}${Math.abs(gap).toFixed(1)} s`, `next to an expert’s ${mmss(e.par)}`], [`${e.lit} of ${e.cells}`, 'windows burning when you got there'], [`${e.saved}%`, 'of the building saved']];
    $('r-facts').innerHTML = facts.map(([v, l]) => `<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
    $('r-best').hidden = train || TEST || first || b === null; $('r-best').textContent = b !== null && e.total <= b ? 'Your best time here.' : `Your best here: ${mmss(b || 0)}`;
    $('r-crashkey').hidden = !shown.crashAt.length; $('btn-again').onclick = () => begin(run.kind, e.dayIndex); $('btn-back').hidden = !train;
    setState('result'); $('p-result').scrollTop = 0; layoutMaps();
  }
  function showSound() { $$('[data-sound]').forEach(b => { b.textContent = 'icon' in b.dataset ? (settings.sound ? '🔊' : '🔇') : settings.sound ? 'Sound on' : 'Sound off'; b.setAttribute('aria-label', settings.sound ? 'Sound on' : 'Sound off'); }); Sound.on = settings.sound; }

  $('btn-go').onclick = () => begin('day', day);
  $('btn-train').onclick = $('btn-other').onclick = () => begin('train', -2 - Math.floor(Math.random() * 100000));
  $('btn-back').onclick = showStart; $('btn-pause').onclick = pause; $('btn-resume').onclick = unpause;
  $$('[data-help]').forEach(b => b.onclick = () => $('m-help').classList.add('open')); $$(TOUCH ? '.keys-only' : '.touch-only').forEach(e => { e.hidden = true; });
  $$('[data-sound]').forEach(b => b.onclick = () => { settings.sound = !settings.sound; set(SETTINGS, settings); showSound(); if (settings.sound) { Sound.wake(); Sound.sfx.go(); } });
  $$('.overlay').forEach(o => o.addEventListener('click', e => { if (o.id !== 'm-pause' && (e.target === o || e.target.closest('[data-close]'))) o.classList.remove('open'); }));
  showSound(); Paper.init();

  try { if (!Render.init($('view'))) throw new Error('no WebGL 2'); Render.resize(); showStart(); requestAnimationFrame(tick); }
  catch (err) { console.error(err); $('fail').hidden = false; $$('.sheet').forEach(s => { s.style.display = 'none'; }); }
  if (TEST) window.FD = { get world() { return world; }, get city() { return city; }, get run() { return run; }, get par() { return [par, parHose]; }, begin, cam, aim, happen };
})();
