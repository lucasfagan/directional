// First Due: the game around the simulation. Daily puzzle, controls, camera, HUD, results, saving, community stats.

(() => {
  'use strict';
  const SUPABASE_URL = 'https://qnlzjddurxpfszhitreb.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_s0MLm4hC1PUsCwAK4HszUg_lLCQWmau';
  const STATS_DAY_OFFSET = 1400000;              // shared `scores` table; 1300000 is the Christmas quiz
  const PARAMS = new URLSearchParams(location.search);
  const TEST = PARAMS.has('test');               // ?test&day=N: nothing saved or posted. &bot drives itself.
  const TZ = 'America/New_York', SHARE_URL = 'https://directional.global/firstdue';
  const STORE = 'firstdue_v1', SETTINGS = 'firstdue_settings';
  const progressKey = d => `firstdue_progress_${d}`, postedKey = d => `firstdue_posted_${d}`, pathKey = d => `firstdue_path_${d}`;
  const TOUCH = matchMedia('(pointer: coarse)').matches;
  const { World, savedFor, finalTime, CRASH_S, MAX_CRASHES, MPH, SAVE_AT, DT } = Engine;
  const WARM = 8;                                // seconds the town runs before the engine leaves

  const $ = id => document.getElementById(id), $$ = q => [...document.querySelectorAll(q)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const del = k => { try { localStorage.removeItem(k); } catch {} };
  const history = () => { const h = get(STORE, []); return Array.isArray(h) ? h : []; };
  const settings = Object.assign({ sound: true, wheel: false }, get(SETTINGS, {}));
  const clampN = City.clamp;
  const mmss = s => { const t = Math.round(s * 10); return `${Math.floor(t / 600)}:${String(Math.floor(t / 10) % 60).padStart(2, '0')}.${t % 10}`; };
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  let toastT; const toast = t => { $('toast').textContent = t; $('toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), 2600); };

  function tzNow() {
    const o = {}; new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date()).forEach(p => { if (p.type !== 'literal') o[p.type] = +p.value; });
    return o;
  }
  function today() {
    if (TEST && PARAMS.has('day')) return Math.max(0, parseInt(PARAMS.get('day'), 10) - 1 || 0);
    const t = tzNow(); return Math.max(0, Math.floor((Date.UTC(t.year, t.month - 1, t.day) - City.LAUNCH_UTC) / 86400000));
  }

  // ── State ──────────────────────────────────────────────────────
  // run: { day, kind: 'day' | 'again' | 'train', phase: 'count' | 'drive' | 'scene' | 'over', path, crashAt }
  let day = today(), city = null, world = null, run = null, drive = null, state = 'load', paused = false;
  const cam = { x: 0, y: 0, z: 1 }, prev = { x: 0, y: 0, a: 0 };
  const setState = s => { state = s; document.body.dataset.state = s; };

  // Every run starts from a fresh world, so the traffic is the same for everyone however long they study the map.
  function loadTown(d) {
    const same = city && city.day === d; city = same ? freshen(city) : City.makeCity(d);
    world = new World(city); world.warm(WARM); same ? Render.reset(world) : Render.load(world);
    const t = world.truck; prev.x = t.x; prev.y = t.y; prev.a = t.a; cam.x = t.x; cam.y = t.y; cam.z = 1; if (!same) mini = null;
  }
  const freshen = c => { for (const p of c.props) p.hit = false; return c; };

  // ── Starting ───────────────────────────────────────────────────
  function begin(kind, d) {
    day = today();
    if (kind === 'day' && !TEST && history().some(e => e.dayIndex === d)) return boot();
    if (kind === 'day' && d !== day) return boot();        // the page sat open past midnight
    Sound.wake(); Sound.on = settings.sound; $$('.overlay').forEach(o => o.classList.remove('open'));
    loadTown(d);
    run = { day: d, kind, phase: 'count', path: [], crashAt: [], count: 3, countT: 0, scene: 0, out: 0, saveT: 0, burned: 0, ghost: kind === 'again' ? get(pathKey(d), null) : null };
    drive = PARAMS.has('bot') && TEST ? Engine.bot(world) : null;
    const p = kind === 'day' && !TEST && get(progressKey(d), null);
    if (p && p.t > 0) resumeFrom(p);
    keys.clear(); stick.id = null; horn = false; paused = false;
    $('lamps').querySelectorAll('i').forEach((e, i) => e.classList.toggle('on', i < world.crashes));
    setState('drive'); hud(true); Sound.start(); Sound.sfx.tones(); shout(`<b>${run.count}</b>${TOUCH ? 'Drag to steer' : 'Hold an arrow key'}`, 900);
  }
  // A reload mid-run picks up where it left off: the town is wound forward and the engine put back.
  function resumeFrom(p) {
    const n = Math.round(p.t / DT); for (let i = 0; i < n; i++) world.step({ ang: null }, false); world.events.length = 0;
    Object.assign(world.truck, { x: p.x, y: p.y, a: p.a, vx: 0, vy: 0, cool: 1.5 }); world.t = p.t; world.crashes = p.crashes; world.knocked = p.knocked; world.top = p.top;
    run.path = p.path || []; run.crashAt = p.crashAt || []; Object.assign(prev, world.truck); cam.x = p.x; cam.y = p.y;
  }
  function saveProgress() {
    if (!run || run.kind !== 'day' || TEST || run.phase !== 'drive' || !world.t) return;
    const t = world.truck; set(progressKey(run.day), { t: world.t, x: t.x, y: t.y, a: t.a, crashes: world.crashes, knocked: world.knocked, top: world.top, path: run.path, crashAt: run.crashAt });
  }

  // ── Input ──────────────────────────────────────────────────────
  // Point mode (touch, and keys by default): hold the way you want to go, let go to brake.
  const keys = new Set(), stick = { id: null, x: 0, y: 0, ang: null }; let horn = false;
  const DIR_KEYS = { ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r' };
  function input() {
    const h = horn || keys.has('horn');
    if (stick.id !== null) return { ang: stick.ang, horn: h };
    if (settings.wheel) return { wheel: true, gas: keys.has('u'), brake: keys.has('d'), steer: (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0), horn: h };
    const x = (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0), y = (keys.has('d') ? 1 : 0) - (keys.has('u') ? 1 : 0);
    return { ang: x || y ? Math.atan2(y, x) : null, horn: h };
  }
  // Streets run square to the screen, so a thumb that's nearly straight counts as straight.
  function snap(a) { const q = Math.round(a / (Math.PI / 2)) * Math.PI / 2, d = a - q, dead = 0.17, m = Math.PI / 4; return Math.abs(d) < dead ? q : q + Math.sign(d) * (Math.abs(d) - dead) / (m - dead) * m; }
  const stage = $('stage'), REACH = 50, DEAD = 9;
  function moveStick(e) {
    let dx = e.clientX - stick.x, dy = e.clientY - stick.y; const m = Math.hypot(dx, dy);
    if (m > REACH) { stick.x += dx * (1 - REACH / m); stick.y += dy * (1 - REACH / m); dx *= REACH / m; dy *= REACH / m; }     // the base follows the thumb, so reversing is quick
    stick.ang = m < DEAD ? (stick.ang === null ? null : stick.ang) : snap(Math.atan2(dy, dx));
    const s = $('stick'); s.style.transform = `translate(${stick.x}px, ${stick.y}px)`; s.firstElementChild.style.transform = `translate(${dx}px, ${dy}px)`;
  }
  stage.addEventListener('pointerdown', e => {
    if (state !== 'drive' || stick.id !== null || e.button > 0) return; e.preventDefault(); Sound.wake();
    stick.id = e.pointerId; stick.x = e.clientX; stick.y = e.clientY; stick.ang = null; try { stage.setPointerCapture(e.pointerId); } catch {} $('stick').classList.add('on'); moveStick(e);
  });
  stage.addEventListener('pointermove', e => { if (e.pointerId === stick.id) moveStick(e); });
  const dropStick = e => { if (e && e.pointerId !== stick.id) return; stick.id = null; stick.ang = null; $('stick').classList.remove('on'); };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(t, dropStick);
  for (const t of ['touchstart', 'touchmove']) stage.addEventListener(t, e => { if (state === 'drive') e.preventDefault(); }, { passive: false });
  stage.addEventListener('contextmenu', e => e.preventDefault());
  const hb = $('horn'), setHorn = v => { horn = v; hb.classList.toggle('on', v); };
  hb.addEventListener('pointerdown', e => { e.preventDefault(); setHorn(true); try { hb.setPointerCapture(e.pointerId); } catch {} });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) hb.addEventListener(t, () => setHorn(false));
  hb.addEventListener('touchstart', e => e.preventDefault(), { passive: false }); hb.addEventListener('contextmenu', e => e.preventDefault());

  addEventListener('keydown', e => {
    const open = document.querySelector('.overlay.open');
    if (open) { if (e.key === 'Escape') { open.id === 'm-pause' ? unpause() : open.classList.remove('open'); } return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (state === 'drive') {
      if (e.key === 'Escape' || e.code === 'KeyP') { pause(); return; }
      const k = DIR_KEYS[e.code] || (e.code === 'Space' ? 'horn' : null); if (k) { e.preventDefault(); keys.add(k); }
    } else if (state === 'start' && e.key === 'Enter' && !e.target.closest('button, a')) { e.preventDefault(); $('btn-go').click(); }
  });
  addEventListener('keyup', e => { const k = DIR_KEYS[e.code] || (e.code === 'Space' ? 'horn' : null); if (k) keys.delete(k); });
  addEventListener('blur', () => { keys.clear(); setHorn(false); });

  function pause() { if (state !== 'drive' || paused || !run || run.phase === 'scene') return; paused = true; saveProgress(); keys.clear(); setHorn(false); dropStick(); Sound.pause(); $('m-pause').classList.add('open'); }
  function unpause() { $('m-pause').classList.remove('open'); if (!paused) return; paused = false; Sound.wake(); if (run && run.phase === 'drive') { run.phase = 'count'; run.count = 3; run.countT = 0; run.back = true; shout('<b>3</b>', 700); Sound.sfx.tick(); } }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); Sound.pause(); } else if (!paused) Sound.resume(); });
  addEventListener('pagehide', saveProgress);

  // ── The loop ───────────────────────────────────────────────────
  let last = 0, acc = 0, slow = 0, frames = 0;
  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;
    if (!world || paused || document.hidden) return;
    acc = Math.min(acc + dt, 0.12);
    while (acc >= DT) { acc -= DT; step(); }
    draw(dt, acc / DT);
    // If the phone can't keep up, drop the supersampling
    frames++; slow = slow * 0.97 + dt * 0.03; if (frames > 90 && slow > 0.027 && Render.quality === 2) { Render.setQuality(1); frames = -300; slow = 0.016; }
  }

  function step() {
    const t = world.truck; prev.x = t.x; prev.y = t.y; prev.a = t.a;
    if (!run) { world.step({ ang: null }, false); world.events.length = 0; return; }
    if (run.phase === 'count') {
      run.countT += DT; const every = run.back ? 0.6 : 0.8;
      if (run.countT >= every) { run.countT = 0; run.count--; if (run.count > 0) { shout(`<b>${run.count}</b>${run.back ? '' : TOUCH ? 'Drag to steer' : 'Hold an arrow key'}`, 700); Sound.sfx.tick(); } else { run.phase = 'drive'; shout('<b>Go</b>', 600); Sound.sfx.go(); } }
      if (!run.back) world.step({ ang: null }, false);
      world.events.length = 0; return;
    }
    const live = run.phase === 'drive';
    if (live && world.t >= run.path.length * 0.2) run.path.push([Math.round(t.x), Math.round(t.y), Math.round(t.a * 100) / 100]);
    world.step(live ? (drive ? drive() : input()) : { ang: null }, live);
    for (const e of world.events) happen(e);
    world.events.length = 0;
    if (live) { run.saveT += DT; if (run.saveT > 1) { run.saveT = 0; saveProgress(); } const lost = 5 - savedFor(finalTime(world.t, world.crashes), city.par); if (lost > run.burned) { run.burned = lost; Sound.sfx.burn(); } }
    if (run.phase === 'scene') {
      run.scene += DT; if (world.done === 'arrived' && run.scene > 1.6) run.out = Math.min(1.3, run.out + DT * 0.3);
      if (!run.shown && run.scene > (world.done === 'arrived' ? 3.4 : 2.2)) { run.shown = true; showResult(run.entry, run); }
    }
  }

  function happen(e) {
    Render.event(e); const S = Sound.sfx;
    if (e.type === 'crash') {
      S.crash(); const t = world.truck; run.crashAt.push([Math.round(t.x), Math.round(t.y)]);
      $('lamps').querySelectorAll('i').forEach((l, i) => l.classList.toggle('on', i < world.crashes));
      if (world.crashes < MAX_CRASHES) shout(`<b>+${CRASH_S} s</b>${world.crashes === MAX_CRASHES - 1 ? 'One more ends the run' : 'Crash'}`, 1500, true); saveProgress();
    } else if (e.type === 'scrape') S.scrape(); else if (e.type === 'prop') S.prop(e.prop.kind); else if (e.type === 'gate') S.gate();
    else if (e.type === 'arrive' || e.type === 'wrecked') finish(e.type === 'arrive');
  }

  function finish(ok) {
    const t = world.truck; run.path.push([Math.round(t.x), Math.round(t.y), Math.round(t.a * 100) / 100]);
    run.phase = 'scene'; run.scene = 0; dropStick(); setHorn(false);
    const total = Math.round(finalTime(world.t, world.crashes) * 10) / 10, saved = ok ? savedFor(total, city.par) : 0;
    run.entry = { dayIndex: run.day, puzzleNum: run.day + 1, done: ok, total, drive: Math.round(world.t * 10) / 10, crashes: world.crashes, saved, par: city.par, top: Math.round(world.top * MPH), knocked: world.knocked,
      short: ok ? 0 : Math.max(1, Math.round((Math.abs(t.x - city.fire.x) + Math.abs(t.y - city.fire.y)) / 330)) };
    run.flameEnd = 1 - saved / 5.5;
    ok ? Sound.sfx.arrive() : Sound.sfx.out(); if (ok && !world.crashes) setTimeout(Sound.sfx.win, 900);
    shout(ok ? `<b>${mmss(total)}</b>${world.crashes ? 'On scene' : 'On scene, no crashes'}` : `<b>Out of service</b>`, 2600, !ok);
    if (run.kind === 'day' && !TEST) commit(run.entry);
  }

  let shoutT; function shout(html, ms, bad) { const s = $('shout'); s.innerHTML = html; s.classList.toggle('bad', !!bad); s.classList.add('on'); clearTimeout(shoutT); shoutT = setTimeout(() => s.classList.remove('on'), ms); }

  // ── Camera and drawing ─────────────────────────────────────────
  function draw(dt, k) {
    const t = world.truck, tx = prev.x + (t.x - prev.x) * k, ty = prev.y + (t.y - prev.y) * k, ta = prev.a + Engine.wrap(t.a - prev.a) * k, v = Render.view, speed = Math.hypot(t.vx, t.vy);
    let gx = tx, gy = ty, gz = 1, rate = 3.4;
    if (state === 'drive' && run.phase !== 'scene') { gx += clampN(t.vx * 0.5, -v.w * 0.25, v.w * 0.25); gy += clampN(t.vy * 0.62, -v.h * 0.23, v.h * 0.21); gz = 1 + 0.10 * Math.min(1, speed / 238); }
    else if (run && run.phase === 'scene') { const ok = world.done === 'arrived', f = city.fire; if (ok) { gx = (tx + f.x) / 2; gy = (ty + f.y) / 2; } if (state === 'result') gy += v.h * (v.h > v.w ? 0.31 : 0.26); rate = 2; }
    else { gx = tx + 60 * Math.sin(world.time * 0.11); gy = ty + v.h * 0.12 + 50 * Math.sin(world.time * 0.07); rate = 1; }
    const q = 1 - Math.exp(-rate * dt); cam.x += (gx - cam.x) * q; cam.y += (gy - cam.y) * q; cam.z += (gz - cam.z) * (1 - Math.exp(-2 * dt));
    const f = city.fire, driving = state === 'drive' && run.phase !== 'scene', far = Math.hypot(f.x - tx, f.y - ty);
    const par = city.par, clock = run ? finalTime(world.t, world.crashes) : 0, grown = clampN(0.35 + 0.65 * clock / (par * 2.2), 0.35, 1);
    let ghost = null; if (run && run.ghost && driving) { const u = world.t / 0.2, i = Math.floor(u), a = run.ghost[i], b = run.ghost[i + 1]; if (a && b) { const w = u - i; ghost = { x: a[0] + (b[0] - a[0]) * w, y: a[1] + (b[1] - a[1]) * w, a: a[2] + Engine.wrap(b[2] - a[2]) * w }; if (Math.hypot(ghost.x - tx, ghost.y - ty) < 14) ghost = null; } }
    Render.frame(world, { dt, cam, eye: { x: tx, y: ty }, tx, ty, ta, zoom: cam.z, running: !!run && run.phase !== 'count', siren: !!run && !(run.phase === 'count' && !run.back),
      arrow: driving && far > 190 ? Math.atan2(f.y - ty, f.x - tx) : null, ghost, flame: grown * Math.max(0, 1 - (run ? run.out : 0)), out: run ? run.out : 0, scene: run && run.phase === 'scene' ? Math.max(0.01, run.scene) : 0, dim: state === 'start' ? 0.25 : 0 });
    if (state === 'drive') hud();
    let bell = 0, near = null;
    if (city.rail && run) { for (const g of world.gates) if (g.down > 0) { const s = g.seg, gx = s.axis === 1 ? s.lo + s.railAt : s.road.c, gy = s.axis === 1 ? s.road.c : s.lo + s.railAt; bell = Math.max(bell, 1 - Math.hypot(gx - tx, gy - ty) / 460); } for (const tr of world.trains) { const u = city.rail.axis === 0 ? ty : tx, o = city.rail.axis === 0 ? tx : ty; if (Math.abs(o - city.rail.c) < 420 && u > tr.lo - 380 && u < tr.hi + 380) near = tr; } }
    if (run) Sound.update({ siren: driving && run.phase === 'drive', yelp: horn || keys.has('horn'), speed: Math.min(1, speed / 238), gas: !t.braking && speed > 5 && driving, slip: t.slip + (t.braking && speed > 100 ? 30 : 0), horn: t.horn && driving && run.phase === 'drive', rain: city.cond.sky === 'rain', fire: clampN(1 - far / 420, 0, 1) * Math.max(0, 1 - run.out), water: run.scene > 1.7 && run.out < 1.2 && world.done === 'arrived' ? 1 : 0, bell, train: near });
  }

  // ── HUD ────────────────────────────────────────────────────────
  let signText = '', signT = 0;
  const floorsHTML = (el, saved) => { el.innerHTML = Array.from({ length: 5 }, (_, i) => `<i class="${i < saved ? '' : 'burn'}"></i>`).join(''); };
  function hud(reset) {
    const total = finalTime(world.t, world.crashes); $('clock').textContent = mmss(total - (total % 0.1));
    const lost = 5 - savedFor(total, city.par), lo = lost ? SAVE_AT[lost - 1] : 0.6, hi = SAVE_AT[lost], u = lost < 5 ? clampN((total / city.par - lo) / (hi - lo), 0, 1) : 0;
    [...$('floors').children].forEach((e, i) => { const k = 4 - i; e.className = k < lost ? 'burn' : k === lost ? 'lit' : ''; if (k === lost) e.style.setProperty('--p', Math.round(u * 100) + '%'); });
    drawMini();
    if (reset) signT = 0; if (world.time - signT < 0.2 && !reset) return; signT = world.time;
    const h = world.here || City.placeAt(city, world.truck.x, world.truck.y); let a = signText.split('|')[0], b = '';
    const t = world.truck, d = Math.abs(t.vx) + Math.abs(t.vy) > 20 ? Math.atan2(t.vy, t.vx) : t.a, q = Math.round(d / (Math.PI / 2)) & 3;
    if (h.seg) { a = h.seg.road.name; if (q % 2 === (h.seg.axis === 0 ? 1 : 0)) { const n = city.nodes[q < 2 ? h.seg.b : h.seg.a], cross = (h.seg.axis === 0 ? city.H : city.V)[h.seg.axis === 0 ? n.j : n.i]; b = 'next: ' + cross.name; } }
    else if (h.node) { a = (q % 2 ? city.V[h.node.i] : city.H[h.node.j]).name; }
    else if (h.block) a = { park: 'Park', pocket: 'Park', parking: 'Car park', gas: 'Gas station', plaza: 'Plaza' }[h.block.kind] || (a || city.station.front.seg.road.name);
    const s = a + '|' + b; if (s !== signText) { signText = s; $('sign').firstElementChild.textContent = a; $('sign').lastElementChild.textContent = b || ' '; }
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
  let mini = null; const mc = $('mini');
  function drawMini() {
    const w = mc.clientWidth || 116, dpr = Math.min(3, window.devicePixelRatio || 1);
    if (!mini || mini.w !== w) { const base = document.createElement('canvas'); mini = { w, base, ...drawMap(base, w, w, { dark: true, pad: 260, size: false }) }; mc.width = base.width; mc.height = base.height; }
    const g = mc.getContext('2d'), t = world.truck, f = city.fire, p = 0.5 + 0.5 * Math.sin(performance.now() / 180); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(mini.base, 0, 0); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (city.rail) for (const tr of world.trains) { g.fillStyle = '#ffe27a'; const v = city.rail.axis === 0, a = tr.lo, l = (tr.hi - tr.lo) * mini.k; v ? g.fillRect(mini.X(city.rail.c) - 1.5, mini.Y(a), 3, l) : g.fillRect(mini.X(a), mini.Y(city.rail.c) - 1.5, l, 3); }
    g.fillStyle = 'rgba(255,140,30,0.35)'; g.beginPath(); g.arc(mini.X(f.x), mini.Y(f.y), 6 + p * 4, 0, 7); g.fill(); g.fillStyle = '#ffc52e'; g.beginPath(); g.arc(mini.X(f.x), mini.Y(f.y), 4, 0, 7); g.fill();
    g.save(); g.translate(clampN(mini.X(t.x), 5, w - 5), clampN(mini.Y(t.y), 5, w - 5)); g.rotate(t.a); g.fillStyle = '#ff4a3a'; g.strokeStyle = '#fff'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(7, 0); g.lineTo(-5, 4.6); g.lineTo(-3, 0); g.lineTo(-5, -4.6); g.closePath(); g.fill(); g.stroke(); g.restore();
  }

  // ── Start page ─────────────────────────────────────────────────
  const SKY = { clear: { day: 'Clear', dusk: 'Clear, sunset', night: 'Clear night', dawn: 'Clear, sunrise' }, rain: { day: 'Rain, slick roads', dusk: 'Rain, slick roads', night: 'Night rain, slick', dawn: 'Rain, slick roads' }, snow: { day: 'Snow, icy roads', dusk: 'Snow, icy roads', night: 'Night snow, icy', dawn: 'Snow, icy roads' }, fog: { day: 'Fog', dusk: 'Fog', night: 'Fog, night', dawn: 'Fog' } };
  const clockText = c => `${(c.clock[0] + 11) % 12 + 1}:${String(c.clock[1]).padStart(2, '0')} ${c.clock[0] < 12 ? 'AM' : 'PM'}`;
  const STEER = () => TOUCH ? '<b>Drag anywhere to steer.</b> Let go to brake.' : settings.wheel ? '<b>Up is gas, down is brake,</b> left and right steer. <b>Space</b> is the horn.' : '<b>Hold the arrow key for the way you want to go.</b> Let go to brake. <b>Space</b> is the horn.';
  function showStart() {
    run = null; Sound.stop(); loadTown(day); setState('start'); const i = city.incident, p = !TEST && get(progressKey(day), null);
    $('d-town').textContent = `${city.town}, ${clockText(city.cond)}`; $('d-wx').textContent = SKY[city.cond.sky][city.cond.time]; $('d-name').textContent = i.name; $('d-cause').textContent = i.cause; $('d-addr').textContent = i.address; $('d-cross').textContent = `between ${i.cross[0]} and ${i.cross[1]}`;
    $('rules').innerHTML = `<li>${STEER()}</li><li><b>A crash adds ${CRASH_S} seconds.</b> Three and you’re out.</li><li><b>Plan now.</b> The clock starts when you roll.</li>`;
    $('btn-go').textContent = p && p.t > 0 ? `Keep going from ${mmss(finalTime(p.t, p.crashes))}` : 'Roll out'; $('btn-train').hidden = !!(p && p.t > 0);
    layoutMaps(); $('p-start').scrollTop = 0;
  }
  function layoutMaps() {
    if (state === 'start') { const w = $('map-start').clientWidth; if (w) drawMap($('map-start'), w, Math.round(Math.min(w * 0.94, Math.max(190, innerHeight - (TOUCH ? 372 : 420)))), { names: true }); }
    if (state === 'result' && shown) { const w = $('map-result').clientWidth; if (w) drawMap($('map-result'), w, Math.round(w * 0.9), { names: true, best: city.route.pts, path: shown.path, crashAt: shown.crashAt }); }
  }
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(layoutMaps, 120); });

  // ── Results ────────────────────────────────────────────────────
  function commit(e) {
    const h = history().filter(x => x.dayIndex !== e.dayIndex); h.unshift(e); set(STORE, h.slice(0, 400)); del(progressKey(e.dayIndex));
    try { for (const k of Object.keys(localStorage)) if (/^firstdue_(path|progress)_/.test(k)) del(k); } catch {}
    set(pathKey(e.dayIndex), run.path); set(pathKey(e.dayIndex) + '_x', run.crashAt); post(e);
  }
  let shown = null;
  const savedLine = e => !e.done ? 'The building was lost' : e.saved === 5 ? 'All of it saved' : e.saved === 0 ? 'The building was lost' : `${e.saved} of 5 parts saved`;
  function showResult(e, r) {
    const kind = r ? r.kind : 'day', mine = kind === 'day'; shown = { path: r ? r.path : get(pathKey(e.dayIndex), null), crashAt: r ? r.crashAt : get(pathKey(e.dayIndex) + '_x', []) };
    $('r-label').textContent = kind === 'train' ? 'Practice' : `First Due #${e.puzzleNum}${kind === 'again' ? ', again for fun' : ''}`; $('r-where').textContent = city.town;
    $('r-time').textContent = e.done ? mmss(e.total) : 'Out of service'; $('r-time').classList.toggle('small', !e.done);
    $('r-sum').textContent = !e.done ? `Third crash, ${plural(e.short, 'block')} from ${city.incident.name}. Another engine took the call.` : e.crashes ? `${mmss(e.drive)} of driving, plus ${e.crashes * CRASH_S} seconds for ${e.crashes === 1 ? 'a crash' : `${e.crashes} crashes`}, to ${city.incident.address}.` : `To ${city.incident.address} without a crash.`;
    floorsHTML($('r-floors'), e.saved); $('r-saved').textContent = savedLine(e);
    const h = history(), done = h.filter(x => x.done), gap = e.total - e.par; let facts = [[`${e.top} mph`, 'top speed'], [e.knocked, 'signs, lamps and hydrants hit']];
    if (e.done) facts.unshift([`${gap <= 0 ? '−' : '+'}${Math.abs(gap).toFixed(1)} s`, `next to an expert’s ${mmss(e.par)}`]);
    if (mine && !TEST) facts.push([streak(h), 'day streak'], [`${done.filter(x => !x.crashes).length}`, 'days without a crash']);
    $('r-facts').innerHTML = facts.map(([v, l]) => `<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
    $('r-crashkey').hidden = !shown.crashAt.length;
    $('btn-share').hidden = kind === 'train'; $('btn-share').onclick = () => share(shareText(e, kind));
    $('btn-again').textContent = kind === 'train' ? 'Same town again' : TEST ? 'Drive it again' : 'Drive it again'; $('btn-again').onclick = () => begin(kind === 'train' ? 'train' : TEST ? 'day' : 'again', e.dayIndex);
    $('btn-back').hidden = mine; $('btn-back').textContent = !TEST && h.some(x => x.dayIndex === today()) ? "Back to today's result" : "Go to today's fire";
    $('next-in').hidden = !mine; $('community').hidden = true; setState('result'); $('p-result').scrollTop = 0; layoutMaps(); if (kind !== 'train') community(e);
  }
  function streak(h) { const s = new Set(h.map(e => e.dayIndex)); let d = today(), n = 0; if (!s.has(d)) d--; while (s.has(d)) { n++; d--; } return n; }
  const bar = e => '🏠'.repeat(e.saved) + '🔥'.repeat(5 - e.saved);
  const shareText = (e, kind) => `🚒 First Due #${e.puzzleNum}${kind === 'again' ? ' (for fun)' : ''}\n${e.done ? `${mmss(e.total)} · ${e.crashes ? '💥'.repeat(e.crashes) : 'no crashes'}` : `💥💥💥 Out of service, ${plural(e.short, 'block')} short`}\n${bar(e)}\n${SHARE_URL}`;
  function share(text) {
    if (navigator.share && TOUCH) navigator.share({ text }).catch(err => { if (err && err.name !== 'AbortError') copy(text); }); else copy(text);
  }
  function copy(text) {
    const old = () => { const ta = Object.assign(document.createElement('textarea'), { value: text }); ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('Copied to clipboard'); };
    navigator.clipboard ? navigator.clipboard.writeText(text).then(() => toast('Copied to clipboard'), old) : old();
  }

  // Community stats: grade is tenths of a second, or X for a run that ended in a third crash.
  const HEAD = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` };
  function post(e) {
    if (TEST || get(postedKey(e.dayIndex), false)) return;
    fetch(`${SUPABASE_URL}/rest/v1/scores`, { method: 'POST', headers: { ...HEAD, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify({ day_index: e.dayIndex + STATS_DAY_OFFSET, grade: e.done ? String(Math.round(e.total * 10)) : 'X' }) })
      .then(r => { if (r.ok) { set(postedKey(e.dayIndex), true); if (state === 'result' && shown) community(e); } }).catch(() => {});
  }
  async function community(e) {
    if (TEST) return;
    try {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/scores?day_index=eq.${e.dayIndex + STATS_DAY_OFFSET}&select=grade`, { headers: HEAD }); if (!r.ok) return;
      const all = (await r.json()).map(x => x.grade === 'X' ? Infinity : parseInt(x.grade, 10) / 10).filter(n => n > 0); if (!all.length || state !== 'result') return;
      const row = t => t === Infinity ? 6 : 5 - savedFor(t, e.par), mine = row(e.done ? e.total : Infinity), names = ['all saved', '4 of 5', '3 of 5', '2 of 5', '1 of 5', 'lost', 'wrecked'], count = names.map((_, i) => all.filter(t => row(t) === i).length);
      $('cm-chart').innerHTML = names.map((n, i) => `<div class="cm${i === mine ? ' you' : ''}"><span>${n}</span><u><i style="width:${count[i] ? Math.max(4, count[i] / all.length * 100) : 0}%"></i></u><span>${Math.round(count[i] / all.length * 100)}% (${count[i]})</span></div>`).join('');
      const best = Math.min(...all), slower = all.filter(t => t > (e.done ? e.total : Infinity)).length;
      $('cm-note').textContent = all.length > 1 ? `${all.length} drivers today. ${e.done ? `You beat ${Math.round(slower / (all.length - 1) * 100)}% of the others. ` : ''}${best < Infinity ? `Fastest: ${mmss(best)}.` : ''}` : 'You’re the first driver in today.';
      $('community').hidden = false;
    } catch {}
  }

  // ── Everything else ────────────────────────────────────────────
  function showHistory() {
    const h = history(), done = h.filter(e => e.done);
    $('hist-facts').innerHTML = [[h.length, 'runs'], [done.length ? mmss(Math.min(...done.map(e => e.total))) : '-', 'fastest'], [h.filter(e => e.done && !e.crashes).length, 'without a crash'], [streak(h), 'day streak']].map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('');
    $('hist').innerHTML = h.length ? h.slice(0, 120).map(e => `<div class="hi"><span>#${e.puzzleNum}</span><span>${bar(e)}</span><b>${e.done ? mmss(e.total) : 'Out'}</b></div>`).join('') : '<p>No runs yet.</p>'; $('m-history').classList.add('open');
  }
  function showSound() { $$('[data-sound]').forEach(b => { b.textContent = 'icon' in b.dataset ? (settings.sound ? '🔊' : '🔇') : settings.sound ? 'Sound on' : 'Sound off'; b.setAttribute('aria-label', settings.sound ? 'Sound on' : 'Sound off'); }); Sound.on = settings.sound; }
  function showSteer() { $('help-steer').innerHTML = TOUCH ? '<b>Drag anywhere to steer.</b> The engine heads the way your thumb points. Let go to brake. Slow down before corners.' : STEER() + ' Slow down before corners.'; $('opt-steer').hidden = TOUCH; $$('[data-wheel]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.wheel === '1') === settings.wheel))); }
  function countdown() { const t = tzNow(), s = 86400 - (t.hour * 3600 + t.minute * 60 + t.second), p = n => String(n).padStart(2, '0'); $('next-in').textContent = `Next fire in ${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`; }

  function boot() {
    day = today(); $$('[data-num]').forEach(e => { e.textContent = TEST ? `test ${day + 1}` : `#${day + 1}`; });
    const done = !TEST && history().find(e => e.dayIndex === day);
    if (done) { run = null; Sound.stop(); loadTown(day); // stand the engine at the fire it reached
      const f = city.fire, p = get(pathKey(day), null), end = p && p[p.length - 1]; if (end) { Object.assign(world.truck, { x: end[0], y: end[1], a: end[2], vx: 0, vy: 0 }); Object.assign(prev, world.truck); }
      world.done = done.done ? 'arrived' : 'wrecked'; world.crashes = done.crashes; world.t = done.drive;
      run = { day, kind: 'day', phase: 'scene', scene: 9, out: done.done ? 1.3 : 0, shown: true, path: p || [], crashAt: [], ghost: null }; cam.x = done.done ? f.x : world.truck.x; cam.y = (done.done ? f.y : world.truck.y) + Render.view.h * 0.31; showResult(done, null);
    } else showStart();
  }
  $('btn-go').onclick = () => begin('day', day);
  $('btn-train').onclick = $('btn-other').onclick = () => begin('train', -2 - Math.floor(Math.random() * 100000));
  $('btn-back').onclick = boot; $('btn-pause').onclick = pause; $('btn-resume').onclick = unpause;
  $$('[data-help]').forEach(b => b.onclick = () => { showSteer(); $('m-help').classList.add('open'); });
  $$('[data-history]').forEach(b => b.onclick = showHistory);
  $$('[data-sound]').forEach(b => b.onclick = () => { settings.sound = !settings.sound; set(SETTINGS, settings); showSound(); if (settings.sound) { Sound.wake(); Sound.sfx.go(); } });
  $$('[data-wheel]').forEach(b => b.onclick = () => { settings.wheel = b.dataset.wheel === '1'; set(SETTINGS, settings); showSteer(); if (state === 'start') showStart(); });
  $$('.overlay').forEach(o => o.addEventListener('click', e => { if (o.id !== 'm-pause' && (e.target === o || e.target.closest('[data-close]'))) o.classList.remove('open'); }));
  setInterval(() => { countdown(); if (!TEST && state === 'start' && today() !== day) boot(); }, 1000); countdown(); showSound();

  try { if (!Render.init($('view'))) throw new Error('no WebGL 2'); Render.resize(); boot(); requestAnimationFrame(tick); }
  catch (err) { console.error(err); $('fail').hidden = false; $$('.sheet').forEach(s => { s.style.display = 'none'; }); }
  if (TEST) window.FD = { get world() { return world; }, get city() { return city; }, get run() { return run; }, begin, cam };
})();
