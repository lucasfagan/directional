// First Due, next version: the game around the simulation. Four parts, one clock: out of the firehouse (house.js), the drive
// (engine.js), paperwork for anything you hit (paper.js) and the fire (hose.js). This file is the thumb, the officer in the
// next seat, the camera, and the pages. A test page: it posts nothing and keeps its scores apart from the daily game's.

(() => {
  'use strict';
  const PARAMS = new URLSearchParams(location.search), TEST = PARAMS.has('test');      // ?test&day=N picks a town and saves nothing. &bot plays by itself.
  const TZ = 'America/New_York', STORE = 'firstdue_next_v2', SETTINGS = 'firstdue_next_settings';
  const TOUCH = matchMedia('(pointer: coarse)').matches;
  const { World, MPH, DT, TRUCK, ROOM, wrap } = Engine;

  const $ = id => document.getElementById(id), $$ = q => [...document.querySelectorAll(q)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const del = k => { try { localStorage.removeItem(k); } catch {} };
  const history = () => { const h = get(STORE, []); return Array.isArray(h) ? h : []; };
  const settings = Object.assign({ sound: true, learned: {} }, get(SETTINGS, {}));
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
  // run.phase: house, drive (which includes paperwork), count (back from a pause), swing (the camera turns to the fire), hose, out
  let day = today(), city = null, world = null, run = null, state = 'load', paused = false, par = 40, parHose = 9;
  const prev = { x: 0, y: 0, a: 0 }, setState = s => { state = s; document.body.dataset.state = s; lockZoom(s === 'drive'); }, part = p => { document.body.dataset.part = p; }, HOUSE_PAR = 4.5;

  // No zooming while playing: a thumb still on the road and a finger on the form look like a pinch. Setting the limit also
  // undoes any zoom there is. The other pages can still be zoomed.
  const vp = document.querySelector('meta[name=viewport]'), VP = vp.content; function lockZoom(on) { const c = VP + (on ? ', maximum-scale=1, user-scalable=no' : ''); if (vp.content !== c) vp.content = c; }
  for (const t of ['touchstart', 'touchmove', 'touchend']) document.addEventListener(t, e => { if (state === 'drive' && e.cancelable && !e.target.closest('.overlay, #btn-pause')) e.preventDefault(); }, { passive: false });
  for (const t of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(t, e => { if (state === 'drive') e.preventDefault(); }, { passive: false });

  function loadTown(d) {
    const same = city && city.day === d; if (same) for (const p of city.props) p.hit = false; else city = City.makeCity(d);
    world = new World(city); world.step({}, false); world.events.length = 0; same ? Render.reset(world) : Render.load(world);
    const t = world.truck; Object.assign(prev, { x: t.x, y: t.y, a: t.a }); cam.set = false;
    if (!same) { par = Engine.parFor(city); for (const p of city.props) p.hit = false; const f = new Hose.Fire(city, 1), b = Hose.bot(f, { off: 1.5, react: 0.15 }); while (!f.done && f.t < 60) f.step(DT, b(DT), true); parHose = f.t; }
  }

  function begin(kind, d) {
    Sound.wake(); Sound.on = settings.sound; $$('.overlay').forEach(o => o.classList.remove('open')); Paper.close(); House.close(); Sound.stop(); loadTown(d);
    run = { day: d, kind, phase: 'house', count: 0, countT: 0, path: [], crashAt: [], legs: world.legs.map(() => 0), paper: 0, forms: [], wait: 0, form: null, scene: 0, fire: null, bot: null, hosebot: null, lesson: null, tries: {}, pace: 1, house: null, honk: false, callT: 0, lastNear: -9 };
    if (TEST && PARAMS.has('bot')) run.bot = Engine.bot(world, { react: 0.3, miss: 0.08, shake: 3, speed: 150, horn: true, still: PARAMS.get('bot') === 'still' });
    lesson(null); hush(); $('shout').classList.remove('on'); keys.clear(); drop(); paused = false; aim.x = 0; aim.z = 12; aim.px = null; marks(); setState('drive'); part('house'); hud(true);
    const c = city.cond; House.open({ seed: city.seed, time: c.time, cover: c.cover, snow: c.sky === 'snow', act: c.time === 'night' || c.time === 'dawn' ? 'sleep' : ['eat', 'cards'][Math.abs(d) % 2], touch: TOUCH, done: roll });
  }
  // Doors open
  function roll(h) { run.house = h; run.phase = 'drive'; part('drive'); drop(); Sound.start(); cam.set = false; Sound.sfx.go(); }

  // ── Input ──────────────────────────────────────────────────────
  // One thumb. Dragging slides the engine across the road, as far as the thumb moves. A tap is the horn, wherever it lands.
  const keys = new Set(), drag = { id: null, x: 0, y: 0, x0: 0, want: 0, t: 0, far: 0, tap: true }, aim = { x: 0, z: 12, px: null, py: 0 }; let unit = 3.5;      // unit: screen pixels per step sideways
  const KEY = { ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd', ArrowLeft: 'l', ArrowRight: 'r', KeyA: 'l', KeyD: 'r', Space: 'horn' };
  const steerable = () => state === 'drive' && !paused && run && run.phase === 'drive' && !Paper.up && !(run.wait > 0);
  function honk() { if (!steerable()) return; if (world.air < 1) { Sound.sfx.dry(); return; } run.honk = true; }
  const stage = $('stage'), at = e => { const r = stage.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const onHorn = e => { const r = $('horn').getBoundingClientRect(); return r.width > 0 && e.clientX > r.left - 6 && e.clientX < r.right + 6 && e.clientY > r.top - 6; };
  stage.addEventListener('pointerdown', e => {
    if (state !== 'drive' || paused || e.button > 0) return; e.preventDefault(); Sound.wake(); try { stage.setPointerCapture(e.pointerId); } catch {}
    if (run.phase === 'house') { House.press(...at(e)); return; } if (hosing()) { drag.id = e.pointerId; point(e); return; }
    const horn = onHorn(e); if (horn || drag.id !== null) honk(); if (drag.id !== null) return;      // a second finger honks too
    Object.assign(drag, { id: e.pointerId, x0: e.clientX, y: e.clientY, x: e.clientX, want: world.truck.want, t: performance.now(), far: 0, tap: !horn });
  });
  stage.addEventListener('pointermove', e => {
    if (state !== 'drive' || !run) return; if (hosing()) { if (e.pointerId === drag.id || e.pointerType === 'mouse') point(e); return; }
    if (e.pointerId !== drag.id) return; drag.far = Math.max(drag.far, Math.abs(e.clientX - drag.x0), Math.abs(e.clientY - drag.y)); drag.x = e.clientX;
    const w = drag.want + (e.clientX - drag.x0) / unit * 1.12, q = clampN(w, -ROOM, ROOM); if (q !== w) { drag.want = q; drag.x0 = e.clientX; } drag.at = q;      // past the kerb, turning back answers at once
  });
  function drop(e) { if (e && e.pointerId !== drag.id) return; if (e && e.type === 'pointerup' && drag.tap && drag.far < 11 && performance.now() - drag.t < 260 && !hosing()) honk(); drag.id = null; drag.at = undefined; }
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(t, e => { if (run && run.phase === 'house') House.release(); drop(e); });
  for (const t of ['touchstart', 'touchmove']) stage.addEventListener(t, e => { if (state === 'drive') e.preventDefault(); }, { passive: false });
  stage.addEventListener('contextmenu', e => e.preventDefault());
  // At the fire: the water lands a little above a finger, so the finger doesn't hide it
  const hosing = () => run && (run.phase === 'hose' || run.phase === 'swing');
  function point(e) { const [x, y] = at(e), r = stage.getBoundingClientRect(); aim.px = x; aim.py = y - (e.pointerType === 'mouse' ? 0 : 64) / r.height; }
  function input() { const i = { push: (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0), want: drag.at, horn: run.honk, brake: keys.has('d') }; run.honk = false; return i; }

  addEventListener('keydown', e => {
    const open = document.querySelector('.overlay.open');
    if (open) { if (e.key === 'Escape') { open.id === 'm-pause' ? unpause() : open.classList.remove('open'); } return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (state === 'drive') {
      if (e.key === 'Escape') { pause(); return; }
      if (Paper.up) { if (Paper.key(e)) e.preventDefault(); return; }
      if (e.code === 'KeyP') { pause(); return; }
      if (run.phase === 'house') { const n = '123456'.indexOf(e.key); if (n >= 0) House.grab(n); else if (['Space', 'Enter', 'ArrowDown'].includes(e.code)) { e.preventDefault(); if (!e.repeat) House.press(null, null); } return; }
      const k = KEY[e.code]; if (!k) return; e.preventDefault(); if (e.repeat || keys.has(k)) return; keys.add(k); if (k === 'horn' && !hosing()) honk();
    } else if (state === 'start' && e.key === 'Enter' && !e.target.closest('button, a')) { e.preventDefault(); $('btn-go').click(); }
  });
  addEventListener('keyup', e => { const k = KEY[e.code]; if (k) keys.delete(k); if (run && run.phase === 'house') House.release(); });
  addEventListener('blur', () => { keys.clear(); House.release(); });

  function pause() { if (state !== 'drive' || paused || !run || run.phase === 'out' || run.phase === 'swing') return; paused = true; keys.clear(); drop(); House.release(); Sound.pause(); $('m-pause').classList.add('open'); }
  function unpause() { $('m-pause').classList.remove('open'); if (!paused) return; paused = false; Sound.wake(); if (run && run.phase === 'drive' && !Paper.up) { run.phase = 'count'; run.count = 3; run.countT = 0; shout('<b>3</b>', 700); Sound.sfx.tick(); } }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); Sound.pause(); } else if (!paused) Sound.resume(); });

  // ── The loop ───────────────────────────────────────────────────
  let last = 0, acc = 0, slow = 0, frames = 0;
  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;
    if (!world || paused || document.hidden) return;
    acc = Math.min(acc + dt * (run ? run.pace : 1), 0.12); if (run) teach(dt);
    while (acc >= DT) { acc -= DT; step(); }
    if (run && run.phase === 'house') { House.draw(); hud(); return; }
    draw(dt, acc / DT);
    // If the phone can't keep up, drop the supersampling
    frames++; slow = slow * 0.97 + dt * 0.03; if (frames > 90 && slow > 0.0225 && Render.quality === 2) { Render.setQuality(1); frames = -300; slow = 0.016; }
  }

  const clock = () => !run ? 0 : run.phase === 'house' ? House.clock : run.house.secs + world.t + (run.fire ? run.fire.t : 0);
  function step() {
    const t = world.truck; prev.x = t.x; prev.y = t.y; prev.a = t.a;
    if (!run) { world.step({}, false); world.events.length = 0; return; }
    if (run.phase === 'house') { if (run.bot || PARAMS.has('autohouse') && TEST) House.auto({ wrong: +PARAMS.get('wrong') || 0 }); House.step(DT); return; }
    if (run.phase === 'count') { run.countT += DT; if (run.countT >= 0.6) { run.countT = 0; run.count--; if (run.count > 0) { shout(`<b>${run.count}</b>`, 600); Sound.sfx.tick(); } else { run.phase = 'drive'; shout('<b>Go</b>', 500); Sound.sfx.go(); } } return; }
    if (run.phase === 'drive') {
      const busy = run.wait > 0 || Paper.up; if (!busy && world.t >= run.path.length * 0.2) run.path.push([Math.round(t.x), Math.round(t.y)]);
      if (busy) { t.cool = 1.6; run.paper += DT; if (run.wait > 0 && (run.wait -= DT) <= 0) Paper.open({ ...run.form, seed: city.seed, n: world.crashes }, filed); if (run.bot && Paper.up) Paper.auto(); Paper.step(DT); }
      world.step(busy ? { stop: true } : run.bot ? run.bot() : input(), true); if (!run) return; if (run.callT > 0 && (run.callT -= DT) <= 0) hush();
      for (const e of world.events) happen(e); world.events.length = 0; return;
    }
    world.step({}, false); world.events.length = 0;
    run.scene += DT; const f = run.fire;
    if (run.phase === 'swing') { if (run.scene > 1.25) { run.phase = 'hose'; shout(TOUCH ? '<b>Water on</b>Drag to aim at the bottom of the flames' : '<b>Water on</b>Aim at the bottom of the flames', 2200); } return; }
    if (run.phase === 'hose') {
      if (run.hosebot) { const a = run.hosebot(DT); aim.x = a.x; aim.z = a.z; }
      else { if (aim.px !== null) { const q = Render.pick(aim.px, aim.py, f.wall); if (q) { aim.x = q.x; aim.z = q.z; } } const kx = (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0), kz = (keys.has('u') ? 1 : 0) - (keys.has('d') ? 1 : 0); if (kx || kz) { aim.px = null; aim.x += kx * DT * f.wall.wide * 0.6; aim.z += kz * DT * 30; } }
      aim.x = clampN(aim.x, -f.wall.wide / 2 - 10, f.wall.wide / 2 + 10); aim.z = clampN(aim.z, 1, f.top + 16);
      const n = f.burning; f.step(DT, aim, true); if (f.burning < n) Sound.sfx.douse();
      if (!run.missed && f.t > 5 && f.burning >= f.start && !f.hiss) { run.missed = true; shout('Lower. Hit where the flames start', 1800); }
      if (f.done) finish(); return;
    }
    f.step(DT, null, false); f.t = run.hose; if (!run.shown && run.scene > 2.7) { run.shown = true; showResult(run.entry); }
  }

  function happen(e) {
    Render.event(e); const S = Sound.sfx, w = e.what;
    if (e.type === 'crash') {
      w === 'glass' ? S.glass() : w === 'ducks' ? S.quack() : w === 'cart' || w === 'crates' ? (S.splat(), S.prop('bin')) : S.crash(); drop(); lesson(null); hush(); const t = world.truck, g = world.legs.findLast(q => t.s >= q.s0 - 64);
      run.crashAt.push([Math.round(t.x), Math.round(t.y)]); if (g) run.legs[g.i]++; run.form = e; run.wait = 0.75; shout(w === 'ducks' ? '<b>Quack</b>' : w === 'glass' ? '<b>Smash</b>' : w === 'cart' || w === 'crates' ? '<b>Splat</b>' : '<b>Crash</b>', 750, true);
    }
    else if (e.type === 'scrape') { S.scrape(); if (world.t - run.lastNear > 5) { run.lastNear = world.t; quip(SCRAPE); } } else if (e.type === 'near') { S.near(); if (world.t - run.lastNear > 7) { run.lastNear = world.t; quip(NEAR); } }
    else if (e.type === 'fly') S.quack(); else if (e.type === 'call') call(e.call);
    else if (e.type === 'prop') { S.prop(e.prop.kind); if (e.by && e.prop.kind === 'hydrant' && run.wait > 0) run.form = { ...run.form, what: 'hydrant' }; }      // the water department wants its own form
    else if (e.type === 'arrive') { drop(); lesson(null); hush(); const t = world.truck; run.path.push([Math.round(t.x), Math.round(t.y)]); run.phase = 'swing'; part('fire'); run.scene = 0; run.fire = new Hose.Fire(city, world.t / par); if (run.bot) run.hosebot = Hose.bot(run.fire, { off: 3, react: 0.3 }); S.arrive(); shout('<b>On scene</b>', 1100); aim.x = 0; aim.z = 12; aim.px = null; }
  }
  function filed(secs) { run.forms.push({ what: run.form.what, secs }); run.form = null; world.truck.cool = 1.6; shout('<b>Filed</b>', 600); quip(AFTER, true); }

  // ── The officer ────────────────────────────────────────────────
  // Has the map, calls the turns, and has opinions.
  const TIP = { easy: ['Quiet so far.', 'Ease into it.'], queue: ['It’s backed up. Horn ready.', 'Solid traffic. Horn ready.'], traffic: ['Busy street.', 'Bit of traffic.'], works: ['They’re digging it up.', 'Road works. Weave.'], oncoming: ['Keep right, they come at you.', 'Two-way. Mind the left side.'], vans: ['Vans parked all over.', 'Delivery day. Weave.'], market: ['Market day. Mind the fruit.', 'Stalls in the road.'] };
  const ACT = { wall: ['Packed! Hit the horn!', ''], glass: ['Glass! Glass!', 'Go round behind them'], ducks: ['Ducks!', 'Go round behind them'], sofa: ['Is that a sofa?', 'Go round behind it'], back: ['Truck backing out', 'Keep left'], train: ['Train. Wait for it…', ''], last: ['There’s the smoke!', 'Nearly there'] };
  const NEAR = ['Close!', 'Too close!', 'I felt that one.', 'Breathe in.', 'That was paint.'], SCRAPE = ['That’ll buff out.', 'We needed that mirror.', 'Nobody saw that.'], AFTER = ['I’m not signing that.', 'They’ll frame that one.', 'Neat handwriting.', 'Right. Where were we?', 'Again? Really?'];
  // Priority: a turn or a warning is never talked over by a joke
  function speak(big, small, o = {}) { const el = $('call'); if (run.callP > (o.p || 0) && run.callT > 0) return; run.callP = o.p || 0; run.callT = o.secs || 2.4; $('c-big').textContent = big; $('c-small').textContent = small || ''; $('c-dir').textContent = o.turn ? o.turn < 0 ? '↰' : '↱' : ''; el.className = `${o.loud ? 'loud ' : ''}${o.turn ? 'turn ' : ''}`; void el.offsetWidth; el.classList.add('pop'); officer(o.loud ? 2 : o.p ? 1 : 0); }
  function hush() { $('call').className = 'off'; if (run) { run.callT = 0; run.callP = 0; } }
  const pickOf = a => a[Math.floor(Math.random() * a.length)]; function quip(a, soon) { speak(pickOf(a), '', { p: soon ? 1 : 0, secs: 1.7 }); }
  function call(c) {
    const side = c.turn < 0 ? 'Left' : 'Right', tip = c.theme && pickOf(TIP[c.theme]);
    if (c.kind === 'out') speak(`${side} out of the doors`, 'You steer. I’ve got the map.', { turn: c.turn, p: 2, secs: 3 }); else if (c.kind === 'turn') { speak(`${side} on ${c.road}`, tip, { turn: c.turn, p: 2, secs: 3.4 }); Sound.sfx.turn(); }
    else if (c.kind === 'street') { if (!c.last) speak(tip, '', { p: 1, secs: 2 }); } else speak(...ACT[c.kind], { p: 3, secs: c.kind === 'wall' ? 2.6 : 2.2, loud: c.kind !== 'last' });
  }
  // The officer's face: 0 easy, 1 pointing the way, 2 shouting
  function officer(m) {
    const g = $('cap').getContext('2d'), r = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); }; r(0, 0, 20, 20, m === 2 ? '#ff8a5a' : '#7fb0c9'); r(3, 17, 14, 3, '#1f2c44'); r(8, 15, 4, 3, '#b98962'); r(5, 6, 10, 10, '#d6a27c'); r(4, 9, 1, 3, '#d6a27c'); r(15, 9, 1, 3, '#d6a27c');
    r(4, 2, 12, 4, '#f4f2ec'); r(3, 5, 14, 2, '#1d1f24'); r(9, 3, 2, 2, '#e3b23c'); r(5, 7, 1, 4, '#8d8d90'); r(14, 7, 1, 4, '#8d8d90'); const y = m === 2 ? 8 : 9; r(7, y, 2, 2, '#fff'); r(11, y, 2, 2, '#fff'); r(8, y, 1, 2, '#1d1f24'); r(12, y, 1, 2, '#1d1f24'); if (m === 2) { r(6, 7, 3, 1, '#7d7d80'); r(11, 7, 3, 1, '#7d7d80'); }
    r(6, 12, 8, 2, '#8d8d90'); if (m === 2) r(7, 13, 6, 3, '#5a1f1b'); else if (m === 1) r(8, 14, 4, 1, '#5a1f1b'); else r(8, 14, 3, 1, '#8f5a44');
  }

  // ── First time ─────────────────────────────────────────────────
  // Each control is asked for once, when it's first needed: the town slows right down until you've done it.
  const LESSON = { drag: () => ['👆', TOUCH ? 'Drag to dodge' : '← → to dodge', TOUCH ? 'The engine follows your thumb' : 'Hold the arrow keys, or drag with the mouse', 'drag'], horn: () => ['👇', TOUCH ? 'Tap the horn!' : 'Press Space!', 'No way through', 'horn'] };
  function lesson(kind) {
    const el = $('lesson'); el.hidden = !kind; if (run) { run.lesson = kind ? { kind, t: 0, from: world.truck.want } : null; run.pace = 1; } if (!kind) { delete document.body.dataset.lesson; return; }
    const [i, big, small, cls] = LESSON[kind](); el.innerHTML = `<b>${big}</b><small>${small}</small><i class="${cls}">${i}</i>`; document.body.dataset.lesson = kind; run.tries[kind] = (run.tries[kind] || 0) + 1; run.pace = 0.16; $('shout').classList.remove('on');
  }
  function teach(dt) {
    if (run.bot || PARAMS.has('nolesson') && TEST || run.phase !== 'drive' || run.wait > 0 || Paper.up) return; const p = world.truck, L = run.lesson, K = settings.learned, can = k => !K[k] && (run.tries[k] || 0) < 2;
    if (L) { L.t += dt; const done = L.kind === 'drag' ? Math.abs(p.want - L.from) > 13 : world.honks > 0; if (done) { K[L.kind] = true; set(SETTINGS, settings); lesson(null); } else if (L.t > 9) lesson(null); return; }
    const D = world.danger(); if (can('drag') && D && !D.c.wall && D.gap < 245) return lesson('drag'); const w = world.walls.find(w => !w.honked && w.s - p.s < 300 && w.s > p.s); if (w && can('horn') && world.air >= 1) return lesson('horn');
  }

  function finish() {
    const f = run.fire; run.phase = 'out'; run.scene = 0; run.hose = f.t; const total = Math.round(clock() * 10) / 10, h = run.house;
    run.entry = { dayIndex: run.day, total, house: h.secs, react: h.react, early: h.early, ouch: h.ouch, junk: h.junk, drive: world.t - run.paper, paper: run.paper, hose: f.t, crashes: world.crashes, forms: run.forms.map(x => x.what), legs: run.legs, lit: f.start, cells: f.cells.length, saved: Math.round(f.saved * 100), top: Math.round(world.top * MPH), par: HOUSE_PAR + par + parHose, at: Date.now() };
    Sound.sfx.win(); shout(`<b>${mmss(total)}</b>Fire out`, 2600); if (!TEST && run.kind !== 'train') { const h = history(); h.unshift(run.entry); set(STORE, h.slice(0, 200)); }
  }

  let shoutT; function shout(html, ms, bad) { const s = $('shout'); s.innerHTML = html; s.classList.toggle('low', !!run && run.phase === 'hose'); s.classList.toggle('bad', !!bad); s.classList.add('on'); clearTimeout(shoutT); shoutT = setTimeout(() => s.classList.remove('on'), ms); }

  // ── The camera ─────────────────────────────────────────────────
  // Behind and above the engine, looking where the road goes. At the station it stands in the street; at the fire it stands with the hose.
  const cam = { eye: [0, 0, 100], at: [0, 0, 0], fov: 1, yaw: 0, set: false };
  function goal(tx, ty, ta) {
    const tall = innerHeight > innerWidth * 1.05, fov = tall ? 1.06 : 0.80, p = world.truck;
    if (run && run.fire) {
      const w = run.fire.wall, half = run.fire.halfW + 11, hf = Math.tan(fov / 2) * innerWidth / innerHeight, d = Math.max(half / hf, (run.fire.top + 26) / Math.tan(fov / 2) / 1.15), low = run.fire.top * 0.5 - d * Math.tan(fov / 2) * (state === 'result' ? 0.45 : tall ? 0.08 : 0);
      return { eye: [w.x + w.ox * d, w.y + w.oy * d, 25], at: [w.x, w.y, low], fov, k: 3.6 };
    }
    const st = city.station; if (!run || !cam.set) { const s = run ? 0 : Math.sin(world.time * 0.13) * 46; return { eye: [st.x + s, st.y + (tall ? 205 : 178), run ? 74 : 92], at: [st.x + s * 0.2, st.y, run ? 18 : tall ? -14 : 8], fov, k: 3 }; }
    const v = Math.min(1, p.v / TRUCK.top), look = world.route.at(Math.min(world.len, p.s + 24 + 46 * v))[2]; cam.yaw += wrap(look - cam.yaw) * (1 - Math.exp(-(3.3 + 1.9 * v) * cam.dt));
    // Mostly the road stays put and the engine moves across it
    const c = Math.cos(cam.yaw), s = Math.sin(cam.yaw), O = p.lat * 0.72; tx += s * O; ty -= c * O; const D = (tall ? 108 : 104) + 32 * v, H = (tall ? 104 : 74) + 12 * v, A = tall ? 122 + 34 * v : 104 + 30 * v; return { eye: [tx - c * D, ty - s * D, H], at: [tx + c * A, ty + s * A, 0], fov: fov + 0.09 * v, k: 11 };
  }
  function moveCamera(dt, tx, ty, ta) {
    cam.dt = dt; if (!cam.set) cam.yaw = -Math.PI / 2; const g = goal(tx, ty, ta), q = cam.set ? 1 - Math.exp(-Math.min(g.k, run && run.phase === 'drive' ? 2.4 + world.t * 3.4 : 99) * dt) : 1; cam.set = true;
    for (let i = 0; i < 3; i++) { cam.eye[i] += (g.eye[i] - cam.eye[i]) * q; cam.at[i] += (g.at[i] - cam.at[i]) * q; } cam.fov += (g.fov - cam.fov) * q;
  }

  function draw(dt, k) {
    const t = world.truck; let tx = prev.x + (t.x - prev.x) * k, ty = prev.y + (t.y - prev.y) * k; const ta = prev.a + wrap(t.a - prev.a) * k, f = city.fire, far = Math.hypot(f.x - tx, f.y - ty);
    if (run && run.fire) { const u = run.phase === 'swing' ? clampN(run.scene / 1.2, 0, 1) : 1, m = (run.fire.halfW + 46) * u * u * (3 - 2 * u); tx += Math.cos(ta) * m; ty += Math.sin(ta) * m; }      // pull past, and leave the front of the building clear
    moveCamera(dt, tx, ty, ta);
    const driving = state === 'drive' && run && run.phase === 'drive', rolling = driving && !(run.wait > 0 || Paper.up), grown = clampN(0.4 + 0.6 * clock() / (par * 2), 0.4, 1), fire = run && run.fire;
    let path = null, tip = null, lane = null;
    if (rolling && t.v > 5) {
      const D = world.danger(), at = world.route.at; path = []; for (let q = 0; q < 13; q++) { const u = t.s + 34 + q * 17; if (u < world.len) { const [x, y, a] = at(u, t.lat); path.push([x, y, a, Math.round((D ? 185 : 62) * (1 - q / 15)), !!D]); } }
      if (t.horn) { lane = []; for (let q = 0; q < 21; q++) lane.push(at(Math.min(world.len, t.s + 30 + q * 17), 0)); }
      const b = world.route.bends.find(b => b.s + b.len > t.s), beat = Math.floor(performance.now() / 110) % 7; if (b && b.s - t.s < 470) { tip = []; for (let i = 0; i < 7; i++) { const u = b.s - 58 + i * 28; if (u > t.s + 26) { const [x, y, a] = at(u, 0); tip.push([x, y, a, i === beat ? 255 : 165]); } } }
    }
    Render.frame(world, { dt, cam, tx, ty, ta, running: driving, siren: !!run && !fire, flame: fire && run.phase === 'out' ? 0 : grown, hose: fire || null, out: fire && fire.done ? 1 : 0, path, tip, lane, roof: run && run.house ? run.house.junk : null, dim: state === 'start' ? 0.12 : 0 });
    if (driving) { const [ax, ay] = world.route.at(t.s, t.lat), [bx, by] = world.route.at(t.s, t.lat + 10), a = Render.project(ax, ay, 0), b = Render.project(bx, by, 0), q = Math.abs(b[0] - a[0]) / 20 * stage.clientWidth; if (q > 1.6 && q < 14) unit += (q - unit) * 0.12; }
    if (state === 'drive') hud(); document.body.classList.toggle('desk', Paper.up);
    let bell = 0, near = null;
    if (city.rail && run) { for (const g of world.gates) if (g.down > 0) { const s = g.seg, gx = s.axis === 1 ? s.lo + s.railAt : s.road.c, gy = s.axis === 1 ? s.road.c : s.lo + s.railAt; bell = Math.max(bell, 1 - Math.hypot(gx - tx, gy - ty) / 460); } for (const tr of world.trains) { const u = city.rail.axis === 0 ? ty : tx, o = city.rail.axis === 0 ? tx : ty; if (Math.abs(o - city.rail.c) < 420 && u > tr.lo - 380 && u < tr.hi + 380) near = tr; } }
    if (run) Sound.update({ siren: driving, yelp: t.horn, speed: Math.min(1, t.v / TRUCK.top), gas: rolling && !t.braking && t.v > 5, slip: t.slip + (t.braking && t.v > 130 ? 30 : 0), horn: t.horn && driving, rain: city.cond.sky === 'rain', fire: fire ? clampN(0.25 + fire.burning / fire.cells.length, 0, 1) * (fire.done ? 0 : 1) : clampN(1 - far / 420, 0, 0.8), water: run.phase === 'hose' ? 1 : 0, hiss: fire ? fire.hiss : 0, bell, train: near });
  }

  // ── HUD ────────────────────────────────────────────────────────
  function marks() { const t = $('track'); t.querySelectorAll('u').forEach(u => u.remove()); for (const b of world.route.bends.slice(1)) { const u = document.createElement('u'); u.style.left = b.s / world.len * 100 + '%'; t.append(u); } }
  function hud(reset) {
    if (!run) return; const c = clock(), b = $('horn'), p = world.truck; $('clock').textContent = mmss(c - (c % 0.1)); const f = clampN(p.s / world.len, 0, 1) * 100; $('track').querySelector('.done').style.width = f + '%'; $('track').querySelector('.me').style.left = f + '%';
    $('btn-pause').hidden = run.phase === 'swing' || run.phase === 'out'; $('forms').hidden = !world.crashes; $('forms').lastElementChild.textContent = world.crashes;
    b.style.setProperty('--air', Math.round((p.horn ? 1 : world.air) * 100) + '%'); b.classList.toggle('full', world.air >= 1); b.classList.toggle('on', p.horn); b.classList.toggle('want', steerable() && world.air >= 1 && world.walls.some(w => !w.honked && !w.broken && w.s - p.s < 480 && w.s > p.s));
  }

  // ── Maps ───────────────────────────────────────────────────────
  // The part of town that matters: station and fire, with room round them, in the canvas's shape.
  function crop(aspect, pad = 260) {
    const s = city.station, f = city.fire, B = city.bounds, m = 60; const P = [[s.x, s.y], [f.x, f.y], ...world.plan.pts], X = P.map(p => p[0]), Y = P.map(p => p[1]); let x0 = Math.min(...X) - pad, x1 = Math.max(...X) + pad, y0 = Math.min(...Y) - pad, y1 = Math.max(...Y) + pad;
    const fit = (a, b, lo, hi) => { const w = b - a; if (w >= hi - lo) return [(lo + hi - w) / 2, (lo + hi + w) / 2]; if (a < lo) return [lo, lo + w]; if (b > hi) return [hi - w, hi]; return [a, b]; };
    const w = x1 - x0, h = y1 - y0; if (w / h < aspect) { const c = (x0 + x1) / 2; x0 = c - h * aspect / 2; x1 = c + h * aspect / 2; } else { const c = (y0 + y1) / 2; y0 = c - w / aspect / 2; y1 = c + w / aspect / 2; }
    [x0, x1] = fit(x0, x1, B.x0 - m, B.x1 + m); [y0, y1] = fit(y0, y1, B.y0 - m, B.y1 + m); return { x0, y0, x1, y1 };
  }
  const T = { land: '#d7dcb8', block: '#e8decb', down: '#d8ccb6', park: '#bfd29c', road: '#fffef8', edge: '#b9ad93', water: '#9ec8d6', rail: '#4a4237', ink: '#1e1a15', halo: '#fffef8' };
  function drawMap(cv, w, h, o) {
    const dpr = Math.min(3, window.devicePixelRatio || 1), g = cv.getContext('2d'); cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.height = h + 'px';
    const c = crop(w / h, o.pad), k = w / (c.x1 - c.x0), X = x => (x - c.x0) * k, Y = y => (y - c.y0) * k; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const R = (x0, y0, x1, y1, col) => { g.fillStyle = col; g.fillRect(X(x0), Y(y0), (x1 - x0) * k, (y1 - y0) * k); }, B = city.bounds;
    g.fillStyle = T.land; g.fillRect(0, 0, w, h);
    if (city.sea >= 0) { const s = city.sea, F = 2000; R(...[[B.x1, B.y0 - F, B.x1 + F, B.y1 + F], [B.x0 - F, B.y1, B.x1 + F, B.y1 + F], [B.x0 - F, B.y0 - F, B.x0, B.y1 + F], [B.x0 - F, B.y0 - F, B.x1 + F, B.y0]][s], T.water); }
    R(B.x0, B.y0, B.x1, B.y1, T.block);
    for (const b of city.blocks) if (b.soft && b.kind !== 'resi' && b.kind !== 'river') R(b.cx0, b.cy0, b.cx1, b.cy1, T.park); else if (b.zone === 'down' && b.kind !== 'river') R(b.cx0, b.cy0, b.cx1, b.cy1, T.down);
    if (city.water) { const q = city.water; q.axis === 0 ? R(q.v0, B.y0 - 2000, q.v1, B.y1 + 2000, T.water) : R(B.x0 - 2000, q.v0, B.x1 + 2000, q.v1, T.water); }
    const min = 3.2, line = (s, wd, col, ext) => { const hw = Math.max(min, s.half * 2 * k * wd) / 2, e = ext ? hw : 0; g.fillStyle = col; const a = s.lo - (ext ? s.road.half : 0), b = s.hi + (ext ? s.road.half : 0); s.axis === 1 ? g.fillRect(X(a) - e, Y(s.road.c) - hw, (b - a) * k + e * 2, hw * 2) : g.fillRect(X(s.road.c) - hw, Y(a) - e, hw * 2, (b - a) * k + e * 2); };
    if (T.edge) for (const s of city.segs) if (s.on) line(s, 1.32, T.edge, true);
    for (const s of city.segs) if (s.on) line(s, 0.95, T.road, true);
    if (city.rail) { const r = city.rail, u0 = r.axis === 0 ? B.y0 : B.x0, u1 = r.axis === 0 ? B.y1 : B.x1; g.strokeStyle = T.rail; const L = (wd, dash) => { g.lineWidth = wd; g.setLineDash(dash); g.beginPath(); r.axis === 0 ? (g.moveTo(X(r.c), Y(u0)), g.lineTo(X(r.c), Y(u1))) : (g.moveTo(X(u0), Y(r.c)), g.lineTo(X(u1), Y(r.c))); g.stroke(); }; L(1, []); L(5, [1, 3]); g.setLineDash([]); }
    const mark = (t, x, y, sz) => { g.font = `${sz}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, X(x), Y(y) + sz * 0.06); };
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
    if (o.path) { trace(o.path, '#fff', 5.5); trace(o.path, '#c4261d', 3); }
    for (const p of o.crashAt || []) mark('💥', p[0], p[1], 16);
    { const pin = (x, y, e) => { g.beginPath(); g.arc(X(x), Y(y), 13, 0, 7); g.fillStyle = '#fffef8'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#1e1a15'; g.stroke(); g.fillStyle = '#000'; mark(e, x, y, 15); }; pin(city.station.x, city.station.y, '🚒'); pin(city.fire.x, city.fire.y, '🔥'); }
    return { X, Y, k };
  }

  // ── Pages ──────────────────────────────────────────────────────
  const SKY = { clear: { day: 'Clear', dusk: 'Clear, sunset', night: 'Clear night', dawn: 'Clear, sunrise' }, rain: { day: 'Rain, slick roads', dusk: 'Rain, slick roads', night: 'Night rain, slick', dawn: 'Rain, slick roads' }, snow: { day: 'Snow, icy roads', dusk: 'Snow, icy roads', night: 'Night snow, icy', dawn: 'Snow, icy roads' }, fog: { day: 'Fog', dusk: 'Fog', night: 'Fog, night', dawn: 'Fog' } };
  const clockText = c => `${(c.clock[0] + 11) % 12 + 1}:${String(c.clock[1]).padStart(2, '0')} ${c.clock[0] < 12 ? 'AM' : 'PM'}`;
  const best = d => { const h = history().filter(e => e.dayIndex === d); return h.length ? Math.min(...h.map(e => e.total)) : null; };
  let shown = null;
  function showStart() {
    run = null; shown = null; Sound.stop(); Paper.close(); House.close(); day = today(); loadTown(day); setState('start'); part(''); const b = best(day);
    $('d-town').textContent = `${city.town}, ${clockText(city.cond)}`; $('d-wx').textContent = SKY[city.cond.sky][city.cond.time]; $('d-best').hidden = !b; if (b) $('d-best').textContent = `Your best today: ${mmss(b)}`; $('p-start').scrollTop = 0;
  }
  function layoutMaps() { if (state === 'result' && shown) { const w = $('map-result').clientWidth; if (w) drawMap($('map-result'), w, Math.round(w * 0.9), { names: true, path: shown.path, crashAt: shown.crashAt }); } }
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { layoutMaps(); Paper.redraw(); }, 120); });

  function showResult(e) {
    shown = { path: run.path, crashAt: run.crashAt }; const train = run.kind === 'train', b = best(e.dayIndex), gap = e.total - e.par, first = !train && !TEST && history().filter(x => x.dayIndex === e.dayIndex).length === 1, i = city.incident;
    $('r-label').textContent = train ? 'Another town' : 'Test version'; $('r-where').textContent = city.town; $('r-time').textContent = mmss(e.total); $('r-strip').textContent = '🔔' + e.legs.map(n => n ? '📋'.repeat(Math.min(n, 3)) : '🚒').join('') + '🔥';
    const junk = e.junk.map(k => House.JUNK[k]), brought = junk.length ? ` You brought ${junk.length > 1 ? junk.slice(0, -1).join(', ') + ' and ' : ''}${junk[junk.length - 1]}.` : ''; $('r-sum').textContent = `${i.name}, ${i.address}. ${i.cause}. It’s out.${brought}`;
    const part = [['house', 'Out of the door', e.house], ['drive', 'Driving', e.drive], ['paper', e.crashes ? `Paperwork, ${plural(e.crashes, 'form')}` : 'Paperwork', e.paper], ['hose', 'Hosing', e.hose]];
    $('r-bar').innerHTML = part.filter(p => p[2] > 0).map(p => `<i class="${p[0]}" style="flex:${p[2].toFixed(2)}"></i>`).join(''); $('r-parts').innerHTML = part.map(p => `<li><i class="${p[0]}"></i><span>${p[1]}</span><b>${p[2] ? p[2].toFixed(1) + ' s' : 'none'}</b></li>`).join('');
    const facts = [[`${e.react.toFixed(2)} s`, e.early ? `to hear the bell, after ${plural(e.early, 'false start')}` : 'to hear the bell'], [`${gap <= 0 ? '−' : '+'}${Math.abs(gap).toFixed(1)} s`, `next to an expert’s ${mmss(e.par)}`], [`${e.saved}%`, 'of the building saved']];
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
  showSound(); Paper.init(); House.init(); officer(0);

  try { if (!Render.init($('view'))) throw new Error('no WebGL 2'); Render.resize(); showStart(); requestAnimationFrame(tick); }
  catch (err) { console.error(err); $('fail').hidden = false; $$('.sheet').forEach(s => { s.style.display = 'none'; }); }
  if (TEST) window.FD = { get world() { return world; }, get city() { return city; }, get run() { return run; }, get par() { return [par, parHose]; }, get unit() { return unit; }, begin, cam, aim, happen };
})();
