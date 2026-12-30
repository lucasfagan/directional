// First Due, next version: getting out of the firehouse. Wait for the bell, hold to slide down the pole, let go before the
// floor, then grab boots, coat and helmet from among things that aren't. The clock starts at the bell. Get up too
// early and there's no penalty, only the walk back to your seat: the bell doesn't wait, and may catch you halfway.
// Drawn as pixel art on its own canvas, about 180 pixels across on a phone. House.open(opts) starts it; step() runs it at 60 a second.

const House = (() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const FLOOR = 236, POLE = -64, PULL = 620, FAST = 330, CRAWL = 62, SAFE = 215, ZONE = [136, 214];      // feet go from 0, upstairs, to FLOOR
  const NEED = ['boots', 'coat', 'helmet'], JUNK = { duck: 'a rubber duck', bear: 'a teddy bear', cake: 'a birthday cake', cactus: 'a cactus', guitar: 'a guitar', toaster: 'a toaster' };
  const CELLS = [[-22, 62], [21, 62], [64, 62], [-22, 112], [21, 112], [64, 112]], CW = 41, CH = 47;
  let S = null, cv, g, vw = 180, vh = 306, k = 2, cx = 90;

  // ── Drawing ────────────────────────────────────────────────────
  const r = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(cx + x), Math.round(y - S.cam + vh / 2), Math.round(w), Math.round(h)); };
  // Things on the pegs, on a 16 x 16 grid
  const ART = {
    boots: [[2, 1, 4, 10, '#26282e'], [9, 1, 4, 10, '#26282e'], [2, 2, 4, 2, '#e9f24a'], [9, 2, 4, 2, '#e9f24a'], [2, 10, 6, 3, '#26282e'], [9, 10, 6, 3, '#26282e'], [2, 13, 6, 1, '#e3b23c'], [9, 13, 6, 1, '#e3b23c']],
    coat: [[4, 1, 8, 13, '#c9a24a'], [1, 2, 3, 9, '#b8923c'], [12, 2, 3, 9, '#b8923c'], [6, 0, 4, 2, '#7a5f28'], [4, 9, 8, 2, '#e9f24a'], [1, 8, 3, 2, '#e9f24a'], [12, 8, 3, 2, '#e9f24a'], [8, 2, 1, 12, '#7a5f28'], [5, 5, 2, 1, '#7a5f28']],
    helmet: [[3, 4, 10, 6, '#d8382e'], [5, 2, 6, 2, '#d8382e'], [1, 10, 14, 2, '#a82820'], [6, 1, 4, 9, '#f0c23c'], [7, 5, 2, 3, '#a82820'], [4, 5, 1, 4, '#f27a70']],
    duck: [[3, 8, 10, 6, '#ffd83a'], [8, 2, 6, 6, '#ffd83a'], [13, 4, 3, 2, '#f08a1c'], [11, 4, 1, 2, '#1d1f24'], [2, 7, 2, 3, '#ffd83a'], [5, 9, 5, 3, '#eebd1e']],
    bear: [[3, 1, 3, 3, '#8a5530'], [10, 1, 3, 3, '#8a5530'], [4, 2, 8, 6, '#a0683a'], [4, 8, 8, 6, '#a0683a'], [2, 9, 2, 4, '#8a5530'], [12, 9, 2, 4, '#8a5530'], [6, 5, 4, 2, '#e0b98a'], [5, 4, 1, 1, '#1d1f24'], [10, 4, 1, 1, '#1d1f24'], [7, 5, 2, 1, '#1d1f24'], [6, 10, 4, 3, '#e0b98a']],
    cake: [[1, 9, 14, 5, '#f3b7c6'], [1, 9, 14, 2, '#ffffff'], [3, 5, 10, 4, '#fff1d8'], [3, 5, 10, 1, '#f3b7c6'], [7, 1, 2, 4, '#4c9fd8'], [7, 0, 2, 1, '#ffb52a'], [4, 11, 1, 1, '#d8443c'], [8, 12, 1, 1, '#d8443c'], [12, 11, 1, 1, '#d8443c']],
    cactus: [[6, 1, 4, 10, '#3f8f4a'], [2, 4, 2, 4, '#3f8f4a'], [2, 7, 5, 2, '#3f8f4a'], [12, 2, 2, 5, '#3f8f4a'], [9, 6, 5, 2, '#3f8f4a'], [7, 2, 1, 8, '#6cc074'], [7, 0, 2, 1, '#ef6fa0'], [4, 11, 8, 3, '#b0582f'], [3, 11, 10, 1, '#c96a3a']],
    guitar: [[2, 8, 7, 6, '#c9772c'], [6, 6, 5, 5, '#c9772c'], [4, 10, 3, 2, '#2c2320'], [9, 4, 2, 3, '#5b3a26'], [11, 2, 2, 3, '#5b3a26'], [12, 0, 4, 3, '#2c2320'], [3, 13, 4, 1, '#8f5220']],
    toaster: [[2, 5, 12, 9, '#c9ced4'], [2, 5, 12, 2, '#eef1f4'], [4, 1, 3, 4, '#c98a4a'], [9, 1, 3, 4, '#c98a4a'], [13, 8, 2, 2, '#26282e'], [3, 14, 2, 1, '#26282e'], [11, 14, 2, 1, '#26282e'], [4, 9, 6, 1, '#9aa1a9']],
  };
  const art = (id, x, y, z = 2) => { for (const [a, b, w, h, c] of ART[id]) r(x + (a - 8) * z, y + (b - 8) * z, w * z, h * z, c); };

  // Our firefighter. (x, y) is between the feet. o: pose, face (1 right), wear, t
  function man(x, y, o) {
    const f = o.face || 1, b = (a, c, w, h, col) => r(x + (f > 0 ? a : -a - w), y + c, w, h, col), W = o.wear || [], coat = W.includes('coat'), boots = W.includes('boots'), hat = W.includes('helmet'), SK = '#e3ae88', SH = coat ? '#c9a24a' : '#3d6fb5', LG = '#2b3350', st = o.pose === 'run' ? Math.sin(o.t * 22) * 4 : 0;
    if (o.pose === 'sit') { b(-4, -11, 14, 5, LG); b(7, -11, 4, 11, LG); b(7, -3, 6, 3, '#f0ece0'); }
    else if (o.pose === 'ouch') { b(-3, -6, 15, 5, LG); b(11, -7, 4, 6, boots ? '#26282e' : '#f0ece0'); y += 9; }
    else if (o.pose === 'pole') { b(-1, -13, 5, 8, LG); b(1, -7, 6, 4, LG); b(4, -5, 6, 4, boots ? '#26282e' : '#f0ece0'); }
    else { b(-5 - st, -12, 4, 11, LG); b(1 + st, -12, 4, 11, LG); const c = boots ? '#26282e' : '#f0ece0', h = boots ? 6 : 3; b(-6 - st, -h, 6, h, c); b(st, -h, 6, h, c); if (boots) { b(-6 - st, -h, 6, 1, '#e9f24a'); b(st, -h, 6, 1, '#e9f24a'); } }
    b(-6, -25, 11, 14, SH); if (coat) { b(-7, -25, 13, 16, SH); b(-7, -15, 13, 2, '#e9f24a'); b(0, -25, 1, 16, '#8a6d2c'); } else { b(-4, -25, 1, 13, '#c43b34'); b(2, -25, 1, 13, '#c43b34'); }
    if (o.pose === 'pole') { b(2, -33, 3, 11, SH); b(4, -36, 4, 4, SK); b(3, -24, 6, 3, SH); b(7, -25, 4, 4, SK); }
    else if (o.pose === 'sit') { const u = o.lift || 0; b(1, -22, 8, 3, SH); b(8, -22 - u, 4, 4, SK); }
    else if (o.pose === 'yay') { b(-9, -35, 3, 12, SH); b(6, -35, 3, 12, SH); b(-9, -38, 3, 4, SK); b(6, -38, 3, 4, SK); }
    else { b(-8, -24, 3, 10, SH); b(5, -24, 3, 10, SH); b(-8, -15, 3, 3, SK); b(5, -15, 3, 3, SK); }
    b(-5, -36, 10, 11, SK); b(-6, -38, 11, 4, '#4a3024'); b(-6, -36, 3, 6, '#4a3024'); if (!hat) { b(-3, -40, 2, 2, '#4a3024'); b(1, -39, 3, 1, '#4a3024'); }
    if (o.pose === 'ouch') { b(-1, -32, 3, 1, '#1d1f24'); b(3, -32, 2, 1, '#1d1f24'); b(1, -28, 3, 2, '#7a2f24'); for (let q = 0; q < 3; q++) { const a = o.t * 6 + q * 2.1; r(x + Math.cos(a) * 11, y - 42 + Math.sin(a) * 3, 2, 2, '#ffd83a'); } }
    else { b(1, -32, 1, 2, '#1d1f24'); b(4, -32, 1, 2, '#1d1f24'); if (o.pose === 'pole' || o.wow) b(2, -28, 2, 2, '#7a2f24'); else b(2, -28, 3, 1, '#a05a48'); }
    if (hat) { b(-6, -41, 11, 6, '#d8382e'); b(-9, -36, 17, 2, '#a82820'); b(1, -42, 3, 6, '#f0c23c'); }
  }
  function dog(x, y, t, face = 1) { const b = (a, c, w, h, col) => r(x + (face > 0 ? a : -a - w), y + c, w, h, col), w = Math.sin(t * 9) > 0 ? 1 : 0; b(-6, -12, 9, 12, '#f4f2ec'); b(-8, -4, 5, 4, '#f4f2ec'); b(2, -4, 3, 4, '#f4f2ec'); b(-1, -20, 9, 8, '#f4f2ec'); b(7, -16, 3, 3, '#f4f2ec'); b(9, -16, 1, 2, '#1d1f24'); b(-2, -20, 3, 6, '#26282e'); b(4, -17, 1, 1, '#1d1f24'); b(-4, -9, 2, 2, '#26282e'); b(0, -5, 2, 2, '#26282e'); b(-5, -3, 1, 1, '#26282e'); b(-10, -7 - w * 2, 3, 2, '#f4f2ec'); b(0, -12, 6, 2, '#d8443c'); }

  function room() {
    const L = -cx, W = vw + 1, night = S.night, sky = { day: '#8fc4e8', dusk: '#e58a5a', dawn: '#e8a9a0', night: '#141d38' }[S.time], ring = S.phase !== 'wait', flash = ring && S.beat % 0.5 < 0.25, wallU = night ? '#3f5a68' : '#5f8a94', top = -124;
    // Outside, above the roof
    r(L, -420, W, 420 + top - 8, sky); if (night) for (let q = 0; q < 26; q++) r(L + (q * 53 % vw), -320 + (q * 37 % 180), 1, 1, '#dfe6ff'); if (S.white) for (let q = 0; q < 40; q++) r(L + (q * 47 + S.age * (6 + q % 5)) % vw, -330 + (q * 61 + S.age * (22 + q % 7 * 3)) % 196, 1 + q % 2, 1 + q % 2, '#ffffff');
    r(L, top - 14, W, 6, S.cover ? '#eef4fa' : '#7a6a5c'); r(L, top - 8, W, 10, '#5b4a40');
    // Upstairs
    r(L, top + 2, W, -top - 2, wallU); for (let y = top + 10; y < -34; y += 16) r(L, y, W, 1, night ? '#38515e' : '#578089'); r(L, -34, W, 34, night ? '#4d3b30' : '#7a5c46'); r(L, -34, W, 2, '#a07c5c');
    const wx = 14, wy = -98; r(wx - 3, wy - 3, 44, 46, '#e9e0cc'); r(wx, wy, 38, 40, sky); if (night) { r(wx + 24, wy + 7, 8, 8, '#f4efd8'); for (let q = 0; q < 6; q++) r(wx + 3 + q * 13 % 34, wy + 5 + q * 11 % 26, 1, 1, '#fff'); } r(wx, wy + 30, 9, 10, '#4a5468'); r(wx + 9, wy + 24, 12, 16, '#5a6478'); r(wx + 25, wy + 28, 13, 12, '#454f63'); if (night) for (const [a, b] of [[12, 28], [16, 33], [28, 31], [3, 34]]) r(wx + a, wy + b, 2, 2, '#ffd98a'); r(wx + 18, wy, 2, 40, '#e9e0cc'); r(wx, wy + 19, 38, 2, '#e9e0cc'); if (S.white) for (let q = 0; q < 8; q++) r(wx + (q * 9 + S.age * 5) % 37, wy + (q * 13 + S.age * 17) % 39, 1, 1, '#fff');
    // The bell, and the phone that isn't the bell
    const sh = ring ? (S.beat * 40 | 0) % 2 * 2 - 1 : 0; r(-36, -106, 26, 26, '#7a5a3c'); r(-33 + sh, -103, 20, 20, ring ? '#ff4a3a' : '#c4322a'); r(-30 + sh, -100, 14, 14, ring ? '#ff8a70' : '#d8524a'); r(-25 + sh, -95, 4, 4, '#f4e3b0'); r(-24, -82, 2, 6, '#4a3626'); if (flash) for (const [a, b, w, h] of [[-46, -96, 6, 2], [-6, -96, 6, 2], [-24, -118, 2, 6], [-42, -112, 4, 4], [-8, -112, 4, 4]]) r(a, b, w, h, '#ffd83a');
    const ph = S.phone > 0; r(66, -84, 12, 18, '#ece6d6'); r(68, -81, 8, 6, '#b9b2a0'); r(ph && (S.age * 30 | 0) % 2 ? 63 : 64, -86, 4, 20, '#ece6d6'); if (ph) { r(48, -110, 34, 15, '#ffffff'); r(66, -95, 5, 4, '#ffffff'); text('RING', 51, -106, '#26282e'); }
    // The slab, the hole and the pole
    r(L, 0, W, 12, '#8d8378'); r(L, 0, W, 2, '#b5a999'); r(L, 10, W, 2, '#5f574e'); r(POLE - 13, 0, 26, 12, '#2a2320'); r(POLE - 15, -2, 3, 5, '#e3b23c'); r(POLE + 12, -2, 3, 5, '#e3b23c');
    // Downstairs: brick, the peg board, the floor
    r(L, 12, W, FLOOR - 12, '#8a4537'); for (let y = 16, q = 0; y < FLOOR; y += 8, q++) { r(L, y, W, 1, '#74382d'); for (let x = L + (q % 2 ? 0 : 8) - (cx % 16); x < L + W; x += 16) r(x, y, 1, 8, '#74382d'); } r(L, FLOOR, W, 260, '#6f7276'); r(L, FLOOR, W, 2, '#a3a7ab'); for (let q = -8; q < 9; q++) r(q * 26 + 6, FLOOR + 12, 13, 5, '#e3b23c');
    r(POLE - 1, top + 2, 4, FLOOR - top - 2, '#d9a92e'); r(POLE, top + 2, 1, FLOOR - top - 2, '#ffe08a'); const zone = S.phase === 'pole' && S.held && S.y > 60; r(POLE - 2, ZONE[0], 6, ZONE[1] - ZONE[0], zone && (S.beat * 12 | 0) % 2 ? '#a8ffb8' : '#3fbf5d'); r(POLE - 18, FLOOR - 5, 38, 5, '#3f8f5d'); r(POLE - 18, FLOOR - 5, 38, 1, '#5fbf80');
  }
  const FONT = { E: '111100110100111', N: '101111111111101', G: '011100101101011', I: '111010010010111', ' ': '000000000000000', 7: '111001010010010', R: '110101110101101' };
  function text(s, x, y, c) { [...s].forEach((ch, i) => [...(FONT[ch] || '')].forEach((b, q) => { if (b === '1') r(x + i * 8 + (q % 3) * 2, y + (q / 3 | 0) * 2, 2, 2, c); })); }

  function upstairs() {
    const t = S.age, up = S.phase !== 'wait' || S.away > 0, in_ = S.y > 0 || S.phase !== 'wait' && S.phase !== 'ring', act = S.act;
    if (act === 'sleep') { r(4, -10, 72, 5, '#5b3a26'); r(4, -22, 4, 22, '#5b3a26'); r(74, -26, 4, 26, '#5b3a26'); r(8, -18, 66, 9, '#f0ece0'); r(58, -23, 15, 7, '#ffffff'); const h = 12 + Math.sin(t * 2.2) * 1.2; if (!up) { r(50, -29, 11, 10, '#e3ae88'); r(58, -31, 5, 9, '#4a3024'); r(52, -25, 3, 1, '#1d1f24'); r(9, -17 - h + 6, 44, h + 3, '#c43b34'); r(44, -17 - h + 6, 9, h + 3, '#e9e0cc'); for (let q = 0; q < 3; q++) { const u = (t * 0.45 + q / 3) % 1, z = 3 + q * 2; const X = 44 - u * 14, Y = -36 - u * 26; r(X, Y, z, 1, '#fff'); r(X + z - 1 - 1, Y + 1, 1, 1, '#fff'); r(X + 1, Y + z - 2, 1, 1, '#fff'); r(X, Y + z - 1, z, 1, '#fff'); } } else { r(9, -20, 30, 11, '#c43b34'); r(6, -14, 18, 10, '#e9e0cc'); } dog(-16, 0, t); }
    else { r(26, -20, 36, 3, '#a8723c'); r(29, -17, 3, 17, '#7a5230'); r(56, -17, 3, 17, '#7a5230'); r(2, -13, 14, 3, '#5b3a26'); r(2, -30, 3, 30, '#5b3a26'); r(13, -10, 3, 10, '#5b3a26');
      if (act === 'eat') { r(33, -26, 12, 6, '#d8443c'); r(35, -28, 8, 2, '#8a3a20'); r(49, -25, 6, 5, '#e9e0cc'); for (let q = 0; q < 2; q++) r(36 + q * 4 + Math.sin(t * 3 + q) * 1.5, -36 - (t * 9 + q * 5) % 10, 1, 4, '#ffffff'); if (!up) { const u = Math.max(0, Math.sin(t * 2.4)) * 9; man(9, 0, { pose: 'sit', lift: u }); r(20, -25 - u, 6, 1, '#c9ced4'); } dog(74, 0, t, -1); }
      else { r(64, -14, 14, 3, '#5b3a26'); r(76, -30, 3, 30, '#5b3a26'); for (let q = 0; q < 4; q++) r(37 + q * 5, -21, 4, 1, q % 2 ? '#d8443c' : '#ffffff'); if (!up) { man(9, 0, { pose: 'sit', lift: 3 }); for (let q = 0; q < 3; q++) r(20 + q * 3, -33 + q, 4, 6, q % 2 ? '#ffffff' : '#f4d9d4'); } dog(70, -14, t, -1); for (let q = 0; q < 3; q++) r(54 + q * 3, -33 - q, 4, 6, '#3f6fb5'); } }
    if (!in_ && S.phase === 'ring') man(S.from, 0, { wow: 1, pose: S.beat < 0.12 ? 'yay' : 'stand', face: S.turn ? 1 : -1 }); else if (S.phase === 'wait' && S.away) { const u = S.away, still = u >= RUN && u < LOOK; man(spot(), 0, { pose: still ? 'stand' : 'run', t: S.age * (u < RUN ? 1 : 0.45), wow: still, face: u < LOOK ? -1 : 1 }); }
  }
  function pegs() {
    r(-46, 34, 134, 106, '#5b3a26'); r(-44, 36, 130, 102, '#a8784a'); for (let q = 0; q < 3; q++) r(-44, 60 + q * 26, 130, 1, '#8f6238');
    S.pegs.forEach((p, i) => { const [x, y] = CELLS[i], live = S.phase === 'gear' && !p.off; r(x - CW / 2, y - CH / 2 - 2, CW, CH, live ? '#d9b07c' : '#96683e'); r(x - CW / 2, y - CH / 2 + CH - 4, CW, 2, '#7a5230'); r(x - 2, y - 22, 4, 5, '#e9e0cc'); if (!p.off) art(p.id, x, y + Math.sin(S.age * 3 + i) * (live ? 1 : 0)); });
  }
  function rig(x, y, z, on) {                    // the engine, head on
    g.save(); g.translate(Math.round(cx + x), Math.round(y - S.cam + vh / 2)); g.scale(z, z); const b = (a, c, w, h, col) => { g.fillStyle = col; g.fillRect(a, c, w, h); }, f = on && (S.beat * 8 | 0) % 2;
    b(-36, -8, 12, 9, '#1d1f24'); b(24, -8, 12, 9, '#1d1f24'); b(-39, -66, 78, 60, '#c4261d'); b(-39, -66, 78, 3, '#f4efe2'); b(-34, -72, 68, 6, '#2a2c30'); b(-32, -75, 20, 5, f ? '#ff5a48' : '#8e2019'); b(12, -75, 20, 5, on && !f ? '#ff5a48' : '#8e2019'); b(-9, -75, 18, 4, on ? '#fff' : '#c9d3da');
    b(-34, -60, 68, 25, '#23313d'); b(-34, -60, 68, 5, '#3f5566'); b(-1, -60, 2, 25, '#8e1a13'); b(-39, -34, 78, 5, '#f4efe2'); b(-22, -27, 44, 16, '#d9dcdf'); for (let q = 0; q < 6; q++) b(-20 + q * 7, -25, 4, 12, '#6a7077'); b(-36, -27, 11, 9, on ? '#fff6cf' : '#d8d2b0'); b(25, -27, 11, 9, on ? '#fff6cf' : '#d8d2b0'); b(-41, -10, 82, 7, '#e9e7e1'); for (let q = 0; q < 6; q++) b(-41 + q * 14, -10, 7, 7, '#e3b23c'); b(-45, -56, 5, 14, '#2a2c30'); b(40, -56, 5, 14, '#2a2c30');
    b(8, -53, 12, 18, '#e8c79a'); b(6, -56, 16, 5, '#f4f2ec'); b(4, -52, 20, 2, '#d9d4c6'); b(10, -48, 2, 2, '#1d1f24'); b(16, -48, 2, 2, '#1d1f24'); b(10, -44, 8, 3, '#f4f2ec'); b(5, -40, 18, 5, '#1f2c44'); const w = Math.sin(S.beat * 14) > 0 ? 3 : 0; b(24, -52 - w, 4, 9, '#e8c79a'); if (S.phase === 'board' && S.sub > 0.3) { b(-20, -53, 11, 17, '#e3ae88'); b(-22, -57, 15, 6, '#d8382e'); b(-18, -48, 2, 2, '#1d1f24'); b(-12, -48, 2, 2, '#1d1f24'); b(-24, -40, 18, 5, '#c9a24a'); }
    g.restore();
  }

  function draw() {
    if (!S) return; const p = cv.parentElement, w = p.clientWidth, h = p.clientHeight, tall = h > w * 1.05; if (tall) { vw = 180; k = w / 180; vh = Math.ceil(h / k); } else { vh = 290; k = h / 290; vw = Math.ceil(w / k); } cx = Math.floor(vw / 2); if (cv.width !== vw || cv.height !== vh) { cv.width = vw; cv.height = vh; }
    const want = S.phase === 'wait' || S.phase === 'ring' ? -54 : Math.max(-54, Math.min(FLOOR - 104, S.y - 20)); S.cam = S.cam === null ? want : S.cam + (want - S.cam) * 0.3;
    g.imageSmoothingEnabled = false; room(); upstairs(); pegs(); const board = S.phase === 'board', u = board ? Math.max(0, S.sub - 0.45) / 0.4 : 0;
    const wear = S.got; if (S.phase === 'pole') man(POLE - 6 + S.hopX, S.y, { pose: S.hop > 0 ? 'yay' : 'pole', wear }); else if (S.phase === 'ouch') man(POLE + 2, FLOOR, { pose: 'ouch', t: S.beat, wear });
    rig(40 + 0 * u, FLOOR + u * 26, 1 + u * u * 2.6, S.phase !== 'wait');
    if (S.phase === 'gear') { man(POLE + 12, FLOOR, { pose: S.fumble > 0 ? 'stand' : 'yay', wear, wow: S.fumble > 0 }); S.junk.forEach((id, i) => art(id, POLE + 2 + i * 3, FLOOR - 52 - i * 20, 1)); } if (board && S.sub < 0.3) man(POLE + 12 + S.sub / 0.3 * 74, FLOOR, { pose: 'run', t: S.beat, wear });
    for (const q of S.fly) art(q.id, q.x + (POLE + 12 - q.x) * q.t, q.y + (FLOOR - 24 - q.y) * q.t - Math.sin(q.t * 3.14) * 14, 2 - q.t);
    if (S.phase !== 'wait') { g.fillStyle = `rgba(255,40,20,${S.beat % 0.5 < 0.25 ? 0.14 : 0})`; g.fillRect(0, 0, vw, vh); }
  }

  // ── Playing ────────────────────────────────────────────────────
  function say(big, small = '', cls = '') { const key = big + small + cls; if (S.said === key) return; S.said = key; const e = $('say'); e.className = cls; e.innerHTML = (small ? `<small>${small}</small>` : '') + (big ? `<b>${big}</b>` : ''); }
  // o: { seed, act, time, cover, snow, touch, seen, done(result) }
  function open(o) {
    const R = City.rngOf(o.seed ^ 0x4B06), junk = R.shuffle(Object.keys(JUNK)).slice(0, 3), pegs = R.shuffle([...NEED, ...junk]).map(id => ({ id, off: false }));
    S = { ...o, phase: 'wait', age: 0, beat: 0, t: 0, away: 0, from: 0, turn: 0, runT: 0.2, phoneAt: -9, wait: 1.8 + Math.random() * 6.2, phone: 0, trick: Math.random() < 0.4 ? 0.8 + Math.random() * 0.8 : 0, y: 0, v: 0, held: false, hop: 0, hopX: 0, early: 0, react: 0, sub: 0, got: [], junk: [], fumble: 0, fly: [], pegs, night: o.time === 'night', white: o.snow, cam: null, said: '', ouch: 0, taps: 0 };
    if (S.trick > S.wait - 1.6) S.trick = 0; cv.hidden = false; $('say').hidden = false; say('Wait for the bell', 'You’re on shift'); draw();
  }
  const where = () => S.touch ? 'Press and hold to slide down' : 'Hold Space or the mouse';
  function press(px, py) {                       // px, py: 0-1 across and down the screen, or null from a key
    if (!S || S.phase === 'board') return; const was = S.held; S.held = true;
    if (S.phase === 'wait') { if (S.away) return; S.early++; S.away = 0.001; Sound.sfx.nope(); say(S.age - S.phoneAt < 2 ? 'That’s the phone' : 'No bell yet', 'Back to your seat', 'bad'); return; }
    if (S.phase === 'ring') { S.react = S.t; S.phase = 'pole'; S.runT = 0.2 * (S.from - POLE + 6) / (seat() - POLE + 6); S.hop = S.runT + S.turn; Sound.sfx.slide(); return; }
    if (S.phase === 'pole' && !was) { Sound.sfx.slide(); return; }
    if (S.phase === 'gear' && px !== null) { const x = px * vw - cx, y = py * vh + S.cam - vh / 2; let b = -1, d = 40; CELLS.forEach(([a, c], i) => { if (S.pegs[i].off) return; const q = Math.max(Math.abs(x - a) - CW / 2, Math.abs(y - c) - CH / 2); if (q < 7 && q < d) { d = q; b = i; } }); if (b >= 0) grab(b); }
  }
  // Up too early: run to the pole, look around, walk back and sit down
  const RUN = 0.2, LOOK = 0.8, BACK = 2.4, seat = () => S.act === 'sleep' ? 40 : 14, spot = () => { const u = S.away, n = POLE + 15, s = seat(); return !u ? s : u < RUN ? s + (n - s) * u / RUN : u < LOOK ? n : n + (s - n) * (u - LOOK) / (BACK - LOOK); };
  function release() { if (S) S.held = false; }
  function grab(i) {
    if (!S || S.phase !== 'gear' || S.fumble > 0 || !S.pegs[i] || S.pegs[i].off) return; const p = S.pegs[i]; p.off = true; S.fly.push({ id: p.id, x: CELLS[i][0], y: CELLS[i][1], t: 0 }); S.taps++;
    if (NEED.includes(p.id)) { S.got.push(p.id); Sound.sfx.grab(S.got.length); list(); if (S.got.length === 3) { S.phase = 'board'; S.sub = 0; say('Go!', '', 'go'); Sound.sfx.tones(); } }
    else { S.junk.push(p.id); S.fumble = 0.55; Sound.sfx.squeak(); say(JUNK[p.id].replace(/^a/, 'A'), 'That’s not gear', 'bad'); }
  }
  const list = () => say(NEED.map(n => `<i class="${S.got.includes(n) ? 'ok' : ''}">${n}</i>`).join(' '), S.touch ? 'Tap your gear' : 'Click your gear, or press 1–6', 'gear');
  function step(dt) {
    if (!S) return; S.age += dt; for (const q of S.fly) q.t += dt / 0.2; S.fly = S.fly.filter(q => q.t < 1);
    if (S.phase === 'wait') {
      if (S.away && (S.away += dt) >= BACK) { S.away = 0; say('Wait for the bell', 'You’re on shift'); }
      S.phone = Math.max(0, S.phone - dt); if (!S.away && S.trick && (S.trick -= dt) <= 0) { S.trick = 0; S.phone = 1.3; S.phoneAt = S.age; Sound.sfx.phone(); S.wait = Math.max(S.wait, 2); }
      if ((S.wait -= dt) <= 0) { S.from = spot(); S.turn = S.away > LOOK ? 0.28 : 0; S.phase = 'ring'; S.beat = 0; S.phone = 0; S.held = false; say('Hold!', where(), 'go'); } return;
    }
    S.beat += dt; S.t += dt; if (S.phase !== 'board' && (S.ding = (S.ding || 0) - dt) <= 0) { S.ding = 0.13; Sound.sfx.ding(S.phase === 'ring' ? 1 : 0.35); }
    if (S.phase === 'pole') {
      if (S.hop > 0) { S.hop -= dt; S.hopX = (S.from - POLE + 6) * Math.max(0, Math.min(1, S.hop / S.runT)); return; } S.hopX = 0;
      S.v = S.held ? Math.min(FAST, S.v + PULL * dt) : CRAWL + (S.v - CRAWL) * Math.exp(-8 * dt); S.y += S.v * dt; if (S.held && S.y > ZONE[0] - 14) say('Let go!', '', 'go'); else if (!S.held && S.y < ZONE[0] - 14) say('Hold!', where(), 'go'); else say(S.held ? 'Hold…' : '', '', 'go');
      if (S.y >= FLOOR) { S.y = FLOOR; if (S.v > SAFE) { S.phase = 'ouch'; S.sub = 0.85; S.ouch = 1; Sound.sfx.ouch(); say('Ouch', 'Let go before the floor', 'bad'); } else { S.phase = 'gear'; Sound.sfx.land(); list(); } }
      return;
    }
    if (S.phase === 'ouch') { if ((S.sub -= dt) <= 0) { S.phase = 'gear'; list(); } return; }
    if (S.phase === 'gear') { if (S.fumble > 0 && (S.fumble -= dt) <= 0) list(); return; }
    if (S.phase === 'board') { S.sub += dt; if (S.sub > 0.85) { const s = S, q = { secs: s.t, react: s.react, early: s.early, ouch: s.ouch, junk: s.junk }; close(); s.done(q); } }
  }
  function close() { S = null; if (cv) cv.hidden = true; const e = $('say'); if (e) { e.hidden = true; e.className = ''; } }
  function init() { cv = $('house'); g = cv.getContext('2d'); }
  // For testing: an ordinary pair of hands
  function auto(o = {}) { if (!S) return; const q = { react: 0.3, wrong: 0, ...o }; if (S.phase === 'ring' && S.t > q.react) press(null, null); if (S.phase === 'pole' && S.held && S.y > 185) release(); if (S.phase === 'gear' && (S.botT = (S.botT || 0) + 1 / 60) > 0.42) { S.botT = 0; const i = S.pegs.findIndex(p => !p.off && (NEED.includes(p.id) || q.wrong > S.junk.length)); if (i >= 0) grab(i); } }
  return { init, open, step, draw, press, release, grab, close, auto, JUNK, NEED, get up() { return !!S; }, get state() { return S; }, get clock() { return S ? S.t : 0; }, cells: () => CELLS.map(([x, y]) => [(x + cx) / vw, (y - S.cam + vh / 2) / vh]) };
})();
