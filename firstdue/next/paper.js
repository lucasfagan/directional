// First Due, next version: the paperwork. Crash and a form lands on the screen: tick what you hit, answer the second question
// (circle the damage, whose fault, initials: it changes with every form), and sign it. The clock keeps running. Paper.open(crash, done) shows one; done(seconds) is called when it's filed.

const Paper = (() => {
  'use strict';
  const $ = id => document.getElementById(id);
  // Which office wants to hear about it
  const OFFICE = {
    taxi: ['Taxi Commission', 'Form T-4', 'Damage to a licensed cab'], van: ['Parcel Claims Office', 'Form P-9', 'Late, crushed or missing deliveries'], truck: ['Parcel Claims Office', 'Form P-12', 'Very crushed deliveries'],
    bus: ['Transit Authority', 'Form 88', 'Making a bus late'], garbage: ['Department of Sanitation', 'Form G-2', 'Unplanned rubbish collection'], police: ['Police Department', 'Form 10-50', 'Please explain yourself'],
    train: ['The Railway', 'Form RR-1', 'Engine struck by an engine'], hydrant: ['Water Department', 'Form H2-O', 'Loss of one hydrant'],
    dig: ['Public Works', 'Form W-3', 'Driving through a hole in progress'],
    glass: ['Guild of Glaziers', 'Form G-1', 'One window, formerly in one piece'], ducks: ['Parks and Wildlife', 'Form D-6', 'Alarming of ducks'], sofa: ['Movers and Haulers', 'Form S-2', 'Sofa delivered to the wrong address'],
    cart: ['Market Board', 'Form F-5', 'Bruising of fruit'], crates: ['Market Board', 'Form F-7', 'Fruit, now juice'],
    car: ['Motor Pool', 'Form 27-B', 'Contact with a private car'],
  };
  const KIND = { sedan: 'car', hatch: 'hatchback', suv: 'SUV', pickup: 'pickup', van: 'van', truck: 'box truck', taxi: 'taxi', bus: 'bus', garbage: 'garbage truck', police: 'police car', hydrant: 'hydrant', dig: 'road works', glass: 'pane of glass', ducks: 'family of ducks', sofa: 'sofa', cart: 'fruit cart', crates: 'stack of fruit', train: 'train', tree: 'tree', lamp: 'lamp post' };
  const COLS = { '#e9e7e1': 'White', '#c9ccd0': 'Silver', '#3a3f47': 'Grey', '#2f5d9e': 'Blue', '#a8332c': 'Red', '#7a8a94': 'Grey', '#d8d2c0': 'Cream', '#20242b': 'Black', '#4b7a63': 'Green', '#b9803a': 'Bronze', '#6d5c8a': 'Purple', '#8fb3c9': 'Pale blue', '#f4f2ec': 'White', '#d8a13a': 'Yellow', '#4c7fb0': 'Blue', '#b0483c': 'Red', '#6b8f5e': 'Green', '#c4a02f': 'Yellow', '#3f7fae': 'Blue', '#c04a3f': 'Red' };
  const PLAIN = ['sedan', 'hatch', 'suv', 'pickup', 'van', 'truck'], ODD = ['taxi', 'bus', 'garbage', 'police', 'hydrant', 'dig', 'tree', 'lamp', 'glass', 'ducks', 'sofa', 'cart'];
  const FIXED = { taxi: '#efb82e', garbage: '#5d8a55', police: '#eef0f2', hydrant: '#d8443c', dig: '#ff6a1f', glass: '#aee4fa', ducks: '#ffd83a', sofa: '#d9546a', cart: '#a06a3a', crates: '#b98146', train: '#3f6f9a', tree: '#4b7a4b', lamp: '#4a5057' };
  const hasCol = k => !FIXED[k], name = (k, c) => hasCol(k) ? `${COLS[c] || 'Grey'} ${KIND[k]}` : KIND[k][0].toUpperCase() + KIND[k].slice(1);

  // Side view of a thing, in fat pixels, 32 x 16
  function icon(cv, k, col) {
    cv.width = 32; cv.height = 16; const g = cv.getContext('2d'), r = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); }, GL = '#bfe0ec', D = '#22262c', wheel = x => { r(x, 12, 4, 4, D); r(x + 1, 13, 2, 2, '#9aa0a8'); };
    const car = (top, x0, x1) => { r(5, 8, 22, 5, col); r(x0, top, x1 - x0, 9 - top, col); r(x0 + 1, top + 1, x1 - x0 - 2, 3, GL); r((x0 + x1) >> 1, top + 1, 1, 3, col); wheel(8); wheel(20); r(26, 9, 1, 2, '#ffe9a0'); r(5, 9, 1, 2, '#d8443c'); };
    if (k === 'sedan') car(4, 10, 21); else if (k === 'hatch') car(4, 6, 19); else if (k === 'suv') { car(3, 6, 22); r(6, 2, 14, 1, D); }
    else if (k === 'taxi') { car(4, 10, 21); r(13, 2, 5, 2, '#fff6cf'); for (let i = 0; i < 9; i++) r(6 + i * 2 + i % 2 * 0, 10, 1, 1, D); }
    else if (k === 'police') { car(4, 10, 21); r(12, 9, 8, 3, '#2b3f66'); r(13, 2, 2, 2, '#e2413a'); r(16, 2, 2, 2, '#3a6ee2'); }
    else if (k === 'pickup') { r(5, 8, 22, 5, col); r(16, 4, 7, 5, col); r(17, 5, 5, 3, GL); r(6, 8, 9, 1, D); wheel(8); wheel(20); }
    else if (k === 'van') { r(4, 3, 20, 10, col); r(24, 7, 4, 6, col); r(22, 4, 4, 4, GL); r(7, 6, 10, 3, 'rgba(0,0,0,0.18)'); wheel(7); wheel(21); }
    else if (k === 'truck') { r(2, 1, 19, 11, col); r(22, 5, 7, 8, '#d9dcdf'); r(25, 6, 4, 3, GL); r(2, 12, 26, 1, D); wheel(5); wheel(22); }
    else if (k === 'garbage') { r(2, 2, 19, 10, col); r(2, 6, 3, 6, D); r(22, 4, 7, 9, col); r(25, 5, 4, 3, GL); wheel(5); wheel(13); wheel(22); }
    else if (k === 'bus') { r(1, 2, 30, 11, col); for (let i = 0; i < 6; i++) r(3 + i * 4, 4, 3, 4, GL); r(27, 4, 3, 8, GL); r(1, 10, 30, 1, 'rgba(0,0,0,0.25)'); wheel(5); wheel(22); }
    else if (k === 'train') { r(0, 3, 32, 10, col); for (let i = 0; i < 5; i++) r(2 + i * 6, 5, 4, 3, GL); r(0, 10, 32, 1, '#e8c02c'); for (let i = 0; i < 5; i++) r(2 + i * 6, 13, 3, 2, D); r(0, 15, 32, 1, '#8c9299'); }
    else if (k === 'hydrant') { r(13, 4, 6, 10, col); r(12, 3, 8, 2, col); r(14, 1, 4, 2, '#e8b52c'); r(10, 7, 12, 3, '#e8b52c'); r(11, 14, 10, 2, col); }
    else if (k === 'dig') { for (const y of [3, 8]) for (let i = 0; i < 7; i++) r(2 + i * 4, y, 4, 4, (i + (y > 5 ? 1 : 0)) % 2 ? '#fff' : col); r(5, 12, 2, 4, D); r(25, 12, 2, 4, D); r(4, 1, 3, 2, '#ffb52a'); r(25, 1, 3, 2, '#ffb52a'); }
    else if (k === 'glass') { r(9, 1, 14, 13, '#7fa8ba'); r(10, 2, 12, 11, col); for (let i = 0; i < 6; i++) r(12 + i, 9 - i, 2, 1, '#fff'); r(4, 3, 4, 3, '#e3ae88'); r(4, 6, 4, 6, '#2f64a8'); r(4, 12, 4, 3, D); r(24, 3, 4, 3, '#e3ae88'); r(24, 6, 4, 6, '#2f64a8'); r(24, 12, 4, 3, D); }
    else if (k === 'ducks') { r(4, 7, 9, 6, '#fff'); r(10, 3, 5, 5, '#fff'); r(15, 5, 2, 1, '#f08a1c'); r(13, 4, 1, 1, D); for (const x of [18, 25]) { r(x, 10, 4, 3, col); r(x + 2, 7, 3, 3, col); r(x + 5, 8, 1, 1, '#f08a1c'); } }
    else if (k === 'sofa') { r(4, 3, 24, 7, col); r(3, 6, 4, 7, col); r(25, 6, 4, 7, col); r(7, 8, 18, 4, '#f3ead6'); r(15, 8, 1, 4, col); r(5, 13, 2, 2, D); r(25, 13, 2, 2, D); }
    else if (k === 'cart' || k === 'crates') { if (k === 'cart') { for (let i = 0; i < 6; i++) r(5 + i * 4, 1, 4, 3, i % 2 ? '#fff' : '#d8443c'); r(6, 4, 1, 5, D); r(27, 4, 1, 5, D); r(8, 13, 3, 3, D); r(21, 13, 3, 3, D); } r(5, 9, 23, 4, col); for (let i = 0; i < 5; i++) r(7 + i * 4, 6, 3, 3, ['#e8472c', '#f5a31c', '#7fb53c'][i % 3]); if (k === 'crates') r(5, 13, 23, 3, '#a8723c'); }
    else if (k === 'tree') { r(15, 10, 3, 6, '#6b4a30'); r(9, 3, 15, 7, col); r(12, 1, 9, 3, col); r(12, 4, 4, 2, '#6ea06a'); }
    else if (k === 'lamp') { r(12, 2, 2, 14, col); r(12, 1, 9, 2, col); r(18, 3, 4, 2, '#ffe9a0'); r(10, 15, 6, 1, col); }
  }

  let S = null;                                  // the form on the desk
  // The engine from above, nose to the right, with the dent in it
  const EW = 150, EH = 62;
  function drawEngine() {
    const cv = $('f-engine'), w = cv.clientWidth || 300, h = cv.clientHeight || 100, d = Math.min(3, devicePixelRatio || 1); if (cv.width !== Math.round(w * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    const g = cv.getContext('2d'), k = Math.min(w / (EW + 26), h / (EH + 14)), r = (x, y, a, b, c) => { g.fillStyle = c; g.fillRect(x, y, a, b); }; S.k = k; S.ox = w / 2; S.oy = h / 2;
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); g.save(); g.translate(w / 2, h / 2); g.scale(k, k);
    r(-75, -26, 150, 52, '#c4261d'); r(-75, -26, 150, 4, '#9c1a13'); r(-75, 22, 150, 4, '#9c1a13'); r(-72, -14, 84, 28, '#8f979f'); for (let i = 0; i < 9; i++) r(-68 + i * 9, -11, 3, 22, '#5f666e'); r(-72, -2, 84, 4, '#c9ccd0');
    r(18, -22, 40, 44, '#d8382e'); r(56, -21, 8, 42, '#bfe0ec'); r(44, -24, 7, 48, '#2a2c30'); r(45, -21, 5, 12, '#ff5a48'); r(45, 9, 5, 12, '#ff5a48'); r(66, -24, 9, 48, '#e9e7e1'); r(71, -21, 4, 8, '#fff6cf'); r(71, 13, 4, 8, '#fff6cf');
    // The dent: crumpled metal
    const [x, y] = S.dent, R = S.rnd; g.save(); g.translate(x, y); g.fillStyle = '#33211d'; g.beginPath(); for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283, q = (i % 2 ? 6 : 12.5) * (0.8 + R[i] * 0.45); g.lineTo(Math.cos(a) * q, Math.sin(a) * q); } g.closePath(); g.fill(); g.strokeStyle = '#f3e7d2'; g.lineWidth = 1.1; g.beginPath(); for (let i = 0; i < 5; i++) { const a = i * 1.26 + R[i], q = 5 + R[i + 5] * 5; g.moveTo(0, 0); g.lineTo(Math.cos(a) * q, Math.sin(a) * q); } g.stroke(); g.restore(); g.restore();
    for (const s of S.rings) stroke(g, s, 3.2);
  }
  function drawSign() {
    const cv = $('f-pen'), w = cv.clientWidth || 300, h = cv.clientHeight || 70, d = Math.min(3, devicePixelRatio || 1); if (cv.width !== Math.round(w * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); g.fillStyle = '#5f5646'; g.fillRect(30, h - 16, w - 44, 1.5); g.font = '700 20px ui-monospace, Menlo, monospace'; g.fillText('×', 12, h - 13);
    for (const s of S.pen) stroke(g, s, 2.8); if (S.typed) { g.fillStyle = '#1d3f9e'; g.font = `italic 34px 'Snell Roundhand', 'Segoe Script', cursive`; g.fillText(S.typed, 40, h - 20); }
  }
  function stroke(g, s, wd) { g.strokeStyle = '#1d3f9e'; g.lineWidth = wd; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); s.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); if (s.length === 1) g.lineTo(s[0][0] + 0.1, s[0][1]); g.stroke(); }

  function mark(k) { if (S.ok[k]) return; S.ok[k] = true; $('f-' + k).classList.add('done'); Sound.sfx.pen(); if (S.ok.tick && S.ok[S.mid] && S.ok.sign) file(); }
  // Whose fault was it? There's only one right answer.
  const EXCUSE = ['Theirs', 'Really?', 'Nice try'];
  function blame(mine) { if (!S || S.ok.fault) return; const b = $('f-theirs'); if (mine) { $('f-mine').classList.add('on'); return mark('fault'); } S.excuse = Math.min(2, S.excuse + 1); b.lastElementChild.textContent = EXCUSE[S.excuse]; b.classList.remove('no'); void b.offsetWidth; b.classList.add('no'); if (S.excuse === 2) b.disabled = true; $('f-hint').textContent = 'There’s a dashcam'; Sound.sfx.nope(); }
  function initial(b) { if (!S || S.ok.init || b.classList.contains('on')) return; b.classList.add('on'); Sound.sfx.pen(); if (![...$('f-boxes').children].some(x => !x.classList.contains('on'))) mark('init'); }
  function tick(i) {
    if (!S || S.ok.tick) return; const b = $('f-what').children[i]; if (!b) return;
    if (S.opts[i].right) { b.classList.add('on'); mark('tick'); } else { b.classList.remove('no'); void b.offsetWidth; b.classList.add('no'); Sound.sfx.nope(); $('f-hint').textContent = 'Not that one'; }
  }
  // Does what's been drawn go round the dent, or land on it?
  function ringed(s) {
    const x = S.ox + S.dent[0] * S.k, y = S.oy + S.dent[1] * S.k; let cx = 0, cy = 0, len = 0, near = 1e9, sweep = 0, was = null;
    s.forEach((p, i) => { cx += p[0]; cy += p[1]; if (i) len += Math.hypot(p[0] - s[i - 1][0], p[1] - s[i - 1][1]); near = Math.min(near, Math.hypot(p[0] - x, p[1] - y)); const a = Math.atan2(p[1] - y, p[0] - x); if (was !== null) { let q = a - was; if (q > Math.PI) q -= 6.283; if (q < -Math.PI) q += 6.283; sweep += q; } was = a; });
    const d = Math.hypot(cx / s.length - x, cy / s.length - y); return Math.abs(sweep) > 3.6 && d < 60 || len < 14 && near < 26 || d < 26 && near < 34;
  }
  function pad(id, start, move, end) {
    const cv = $(id); let on = null; const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener('pointerdown', e => { if (!S || S.filed) return; e.preventDefault(); on = e.pointerId; try { cv.setPointerCapture(on); } catch {} start(at(e)); });
    cv.addEventListener('pointermove', e => { if (S && e.pointerId === on) for (const q of e.getCoalescedEvents && e.getCoalescedEvents().length ? e.getCoalescedEvents() : [e]) move(at(q)); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) cv.addEventListener(t, e => { if (e.pointerId === on) { on = null; if (S && !S.filed) end(); } });
    for (const t of ['touchstart', 'touchmove']) cv.addEventListener(t, e => e.preventDefault(), { passive: false });
  }
  const penLen = () => S.pen.reduce((n, s) => n + s.reduce((m, p, i) => m + (i ? Math.hypot(p[0] - s[i - 1][0], p[1] - s[i - 1][1]) : 0), 0), 0);
  function init() {
    pad('f-engine', p => { if (!S.ok.ring) { S.rings = [[p]]; drawEngine(); } }, p => { if (!S.ok.ring) { S.rings[0].push(p); drawEngine(); } }, () => { if (S.ok.ring || !S.rings[0]) return; if (ringed(S.rings[0])) mark('ring'); else { S.rings = []; drawEngine(); $('f-hint').textContent = 'Circle the dent itself'; Sound.sfx.nope(); } });
    pad('f-pen', p => { S.pen.push([p]); drawSign(); }, p => { S.pen[S.pen.length - 1].push(p); drawSign(); }, () => { if (penLen() > 90) mark('sign'); });
    const tap = (el, f) => { el.addEventListener('pointerdown', e => { e.preventDefault(); f(); }); el.addEventListener('click', e => { if (!e.pointerType && !e.detail) f(); }); };
    tap($('f-theirs'), () => blame(false)); tap($('f-mine'), () => blame(true)); for (const b of $('f-boxes').children) tap(b, () => initial(b));
    $('f-what').addEventListener('pointerdown', e => { const b = e.target.closest('button'); if (b) { e.preventDefault(); tick([...b.parentNode.children].indexOf(b)); } });
    $('f-what').addEventListener('click', e => { const b = e.target.closest('button'); if (b && !e.pointerType && !e.detail) tick([...b.parentNode.children].indexOf(b)); });     // from the keyboard or a screen reader
  }
  // Keys, for laptops: 1-4 ticks a box, letters sign
  function key(e) {
    if (!S || S.filed) return false; const n = '1234'.indexOf(e.key); if (n >= 0) { tick(n); return true; }
    if (/^[a-z]$/i.test(e.key) && !S.ok.sign) { S.typed = (S.typed || '') + (S.typed ? e.key : e.key.toUpperCase()); drawSign(); if (S.typed.length >= 4) mark('sign'); return true; } return false;
  }

  function open(crash, done) {
    const R = City.rngOf((crash.seed || 1) ^ Math.imul(crash.n + 1, 0x9E3779B1)), k = KIND[crash.what] ? crash.what : 'sedan', col = FIXED[k] || crash.col || '#7a8a94', off = OFFICE[k] || OFFICE.car, L = 25, Wd = 8.5;
    // Three wrong answers that don't look or read like the right one
    const opts = [{ k, col, right: true }], colours = ['#e9e7e1', '#2f5d9e', '#a8332c', '#20242b', '#4b7a63', '#d8a13a', '#6d5c8a'];
    while (opts.length < 4) { const q = R.yes(0.5) ? R.pick(PLAIN) : R.pick(ODD), c = FIXED[q] || R.pick(colours); if (opts.some(o => o.k === q || name(o.k, o.col) === name(q, c))) continue; opts.push({ k: q, col: c }); }
    for (let i = 3; i > 0; i--) { const j = R.i(0, i); [opts[i], opts[j]] = [opts[j], opts[i]]; }
    const mid = ['ring', 'fault', 'init'][(crash.n - 1) % 3]; S = { crash, done, opts, mid, excuse: 0, t: 0, ok: {}, rings: [], pen: [], filed: 0, typed: '', rnd: Array.from({ length: 20 }, () => R.f()), dent: [City.clamp(crash.at[0] / L, -1, 1) * 66, City.clamp(crash.at[1] / Wd, -1, 1) * 21] };
    $('f-dept').textContent = off[0]; $('f-no').textContent = off[1]; $('f-title').textContent = off[2]; $('f-hint').textContent = crash.n > 1 ? `Your ${['', '', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'][crash.n] || 'latest'} today` : 'All three, then you can go'; for (const q of ['tick', 'ring', 'fault', 'init', 'sign']) $('f-' + q).classList.remove('done'); for (const q of ['ring', 'fault', 'init']) $('f-' + q).hidden = q !== mid;
    $('f-theirs').disabled = false; $('f-theirs').lastElementChild.textContent = EXCUSE[0]; $('f-mine').classList.remove('on'); for (const b of $('f-boxes').children) b.classList.remove('on');
    $('f-what').innerHTML = opts.map((o, i) => `<button type="button"><i></i><canvas></canvas><span>${name(o.k, o.col)}</span></button>`).join(''); [...$('f-what').querySelectorAll('canvas')].forEach((c, i) => icon(c, opts[i].k, opts[i].col));
    const f = $('form'); f.className = 'open'; f.hidden = false; f.scrollTop = 0; if (mid === 'ring') drawEngine(); drawSign(); Sound.sfx.paper();
  }
  function file() { S.filed = 0.0001; $('form').classList.add('filed'); Sound.sfx.stamp(); }
  // Called every tick of the game clock while a form is up
  function step(dt) { if (!S) return; S.t += dt; if (S.filed) { S.filed += dt; if (S.filed > 0.42) { const s = S; S = null; $('form').className = 'gone'; s.done(s.t); } } }
  function close() { S = null; const f = $('form'); f.className = ''; f.hidden = true; }
  // For testing: fills it in at an ordinary pace
  function auto() { if (!S || S.filed) return; if (S.t > 1.3 && !S.ok.tick) tick(S.opts.findIndex(o => o.right)); if (S.t > 2.8 && S.mid === 'fault') blame(true); if (S.t > 2.8 && S.mid === 'init') [...$('f-boxes').children].forEach(initial); if (S.t > 2.8 && S.mid === 'ring' && !S.ok.ring) { const x = S.ox + S.dent[0] * S.k, y = S.oy + S.dent[1] * S.k; S.rings = [Array.from({ length: 24 }, (_, i) => [x + Math.cos(i / 3.6) * 22, y + Math.sin(i / 3.6) * 20])]; drawEngine(); mark('ring'); } if (S.t > 4.3 && !S.ok.sign) { S.typed = 'Engine 7'; drawSign(); mark('sign'); } }

  return { init, open, step, key, close, auto, redraw() { if (S) { if (S.mid === 'ring') drawEngine(); drawSign(); } }, get up() { return !!S; }, get state() { return S; }, name, OFFICE };
})();
