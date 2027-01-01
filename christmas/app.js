// Cousin Christmas Quiz — shell: players, saving, leaderboard, sound, snow.
// Each game (outrank.js, map.js, dir.js) registers itself in PLAY[id] = { start(run), stop() }.

const SUPABASE_URL = 'https://qnlzjddurxpfszhitreb.supabase.co';
const SUPABASE_KEY = 'sb_publishable_s0MLm4hC1PUsCwAK4HszUg_lLCQWmau';
const TEST = new URLSearchParams(location.search).has('test'); // own storage and own scratch leaderboard
const BOARD = TEST ? 1390000 : 1300000;  // `scores` rows: day_index = BOARD + the game's row number, grade = "Name|points"
const STORE = TEST ? 'cousinxmas26_test' : 'cousinxmas26';
const SHARE_URL = 'https://directional.global/christmas/';
const PLAY = {};

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pickOne = a => a[Math.floor(Math.random() * a.length)];

// ── Saving ───────────────────────────────────────────────────────
let S = { player: null, muted: false, players: {} };
try { S = Object.assign(S, JSON.parse(localStorage.getItem(STORE)) || {}); } catch {}
function save() { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch {} }
function me() {
  if (!S.players[S.player]) S.players[S.player] = { scores: {}, progress: {} };
  return S.players[S.player];
}
if ((S.tripsV || 1) < TRIPS_V) { // Directional got new trips: old answers don't fit them, so everyone gets a fresh try
  for (const p of Object.values(S.players)) { if (p.scores.dir) p.redo = true; delete p.scores.dir; delete p.progress.dir; }
  S.tripsV = TRIPS_V; save();
}
const myTotal = () => GAMES.reduce((t, g) => t + (me().scores[g.id] ? me().scores[g.id].score : 0), 0);
const myDone = () => GAMES.filter(g => me().scores[g.id]).length;

// ── Views ────────────────────────────────────────────────────────
let run = null; // { id, practice, demo, log: [] } — log is one entry per answer, enough to rebuild the game. demo = the coached practice round
function show(view) {
  document.body.dataset.view = view;
  $('btn-back').hidden = view === 'who' || view === 'home';
  const demo = !!(run && run.demo);
  document.body.classList.toggle('demo', demo);
  $('mode').hidden = $('btn-skip').hidden = !demo;
  $('chip').hidden = view === 'who' || !S.player || demo;
  $('chip').textContent = S.player || '';
  scrollTo(0, 0);
}
function coach(id, html) { $(id).innerHTML = html || ''; $(id).hidden = !html; }
let toastT;
function toast(msg, ms = 2400) {
  $('toast').textContent = msg; $('toast').classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), ms);
}

function showWho() {
  stopGame();
  $('names').innerHTML = [...COUSINS].sort().map(n => `<button class="name" data-n="${esc(n)}">${esc(n)}</button>`).join('');
  $('other-name').value = '';
  show('who');
}
function setPlayer(raw) {
  const n = String(raw).replace(/[|<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
  if (!n) return;
  const known = [...COUSINS, ...Object.keys(S.players)].find(x => x.toLowerCase() === n.toLowerCase());
  S.player = known || n; me(); save();
  sfx.jingle();
  showHome();
}

function showHome() {
  stopGame();
  if (!S.player) { showWho(); return; }
  const done = myDone();
  $('hello').textContent = `Merry Christmas, ${S.player}!`;
  $('hello-sub').textContent = done === 0 ? 'Three games. One shot at each. Bragging rights until next Christmas.'
    : done < GAMES.length ? `${GAMES.length - done} to go. You have ${myTotal()} points so far.`
    : `All done: ${myTotal()} out of ${TOTAL_MAX}. ${titleFor(myTotal())}`;
  const next = GAMES.find(g => !me().scores[g.id]);
  $('games').innerHTML = GAMES.map(g => {
    const s = me().scores[g.id], p = me().progress[g.id];
    const label = s ? 'See results' : p && p.length ? 'Keep going' : 'Play';
    return `<article class="tag ${s ? 'done' : ''}">
      <div class="tag-em" aria-hidden="true">${g.em}</div>
      <div class="tag-body"><h2>${g.name}</h2><p>${g.id === 'dir' && me().redo ? 'New, longer trips since you last played. Go again!' : g.tag}</p><p class="how">${g.how}</p></div>
      <div class="tag-side">${s ? `<div class="tag-score"><b>${s.score}</b>/${g.max}</div>` : ''}
        <button class="btn ${s ? 'ghost' : g === next ? 'red' : 'green'}" data-game="${g.id}">${label}</button></div>
      ${s ? '' : `<button class="tag-try" data-demo="${g.id}">👋 New to this? <b>Try a practice round</b></button>`}
    </article>`;
  }).join('');
  $('share-all').hidden = done === 0;
  show('home');
  flushScores();
  loadBoard();
}

function openGame(id, practice = false) {
  sfx.wake();
  if (!practice && me().scores[id]) { showResult(id, me().scores[id], false); return; }
  if (!practice && !(me().progress[id] || []).length && !(me().seen || {})[id] && !(id === 'dir' && me().redo)) { showReady(id, 'ask'); return; }
  run = { id, practice, log: practice ? [] : (me().progress[id] || []).slice() };
  show(id);
  PLAY[id].start(run);
}
// Practice round: same screens and controls, easy made-up content, a coach, nothing saved.
function openDemo(id) {
  sfx.wake(); stopGame(); sawDemo(id);
  run = { id, practice: true, demo: true, log: [] };
  show(id);
  PLAY[id].start(run);
}
function sawDemo(id) { (me().seen = me().seen || {})[id] = 1; save(); }
// The one screen between practice and the real game. why: 'ask' (first time here), 'done' (finished practice) or 'skip'.
function showReady(id, why) {
  stopGame();
  const g = GAMES.find(x => x.id === id), h = HOWTO[id], ask = why === 'ask';
  const begun = (me().progress[id] || []).length, played = me().scores[id];
  $('rd-em').textContent = g.em;
  $('rd-title').textContent = ask ? `First time playing ${g.name}?` : why === 'done' ? "You've got it!" : 'Ready for the real game?';
  $('rd-sub').textContent = ask ? `Warm up with ${h.size}. Practice doesn't count.` : `${why === 'done' ? 'That was practice, so it didn’t count. ' : ''}${h.real}`;
  $('rd-steps').hidden = ask;
  $('rd-steps').innerHTML = h.steps.map(s => `<li>${s}</li>`).join('');
  const real = () => { sawDemo(id); openGame(id); }, [a, b] = [$('rd-main'), $('rd-other')];
  a.textContent = ask ? 'Yes, show me how' : played ? 'See my results' : begun ? 'Go back to the real game' : 'Start the real game';
  a.onclick = ask ? () => openDemo(id) : real;
  b.textContent = ask ? 'No, start the real game' : 'Practice again';
  b.onclick = ask ? real : () => openDemo(id);
  $('rd-note').hidden = ask || !!played;
  show('ready');
  if (why === 'done') { sfx.jingleBells(); confetti(1500); }
}
function stopGame() { if (run) { PLAY[run.id].stop(); run = null; } }
function logAnswer(entry) {
  run.log.push(entry);
  if (!run.practice) { me().progress[run.id] = run.log.slice(); save(); }
}
function finishGame(score) {
  const { id, practice, demo, log } = run;
  if (demo) { showReady(id, 'done'); return; }
  const res = { score, log: log.slice() };
  if (!practice) {
    me().scores[id] = res; delete me().progress[id]; if (id === 'dir') delete me().redo; save();
    flushScores();
  }
  stopGame();
  showResult(id, res, practice, true);
}

// ── Results ──────────────────────────────────────────────────────
function titleFor(total) {
  const p = total / TOTAL_MAX;
  return p >= 0.9 ? 'You are officially Santa.' : p >= 0.8 ? 'Head elf material.' : p >= 0.65 ? 'Rudolph would let you steer.'
    : p >= 0.5 ? 'Solidly on the Nice List.' : p >= 0.35 ? 'Nice List, pending review.' : 'Enjoy your coal. It was made with love.';
}
function resultLine(id, frac) {
  const L = {
    outrank: ['Did you meet these people today?', 'The tree is up. It leans a little.', 'A very respectable tree.', 'You are the keeper of the family tree.'],
    map:     ['Several presents are in the ocean.', 'Most presents landed in the right time zone.', 'The elves are impressed.', 'Right down the chimney.'],
    dir:     ['Rudolph is asking for the map back.', 'You got there. Eventually.', 'Smooth sleigh driving.', 'Santa is offering you the reins.'],
  }[id];
  return L[frac >= 0.88 ? 3 : frac >= 0.68 ? 2 : frac >= 0.45 ? 1 : 0];
}
function showResult(id, res, practice, fresh) {
  const g = GAMES.find(x => x.id === id);
  $('res-name').textContent = `${g.em} ${g.name}${practice ? ' (just for fun)' : ''}`;
  $('res-score').textContent = res.score;
  $('res-max').textContent = `out of ${g.max}`;
  $('res-line').textContent = resultLine(id, res.score / g.max);
  $('res-rows').innerHTML = PLAY[id].rows(res.log);
  const next = GAMES.find(x => !me().scores[x.id]);
  const nb = $('res-next');
  nb.textContent = next ? `Next: ${next.name} ${next.em}` : 'See the leaderboard 🏆';
  nb.onclick = () => next ? openGame(next.id) : showHome();
  $('res-share').onclick = () => share(shareText());
  $('res-share').hidden = practice;
  $('res-again').onclick = () => openGame(id, true);
  show('result');
  if (fresh) {
    if (!practice && !next) { sfx.wishYou(); confetti(6000); $('res-line').textContent += ` That's all three: ${myTotal()} out of ${TOTAL_MAX}!`; }
    else { sfx.jingleBells(); confetti(res.score / g.max >= 0.68 ? 3500 : 1500); }
  }
}
function shareText() {
  const rows = GAMES.filter(g => me().scores[g.id]).map(g => `${g.em} ${g.name}: ${me().scores[g.id].score}/${g.max}`);
  return `🎅 Cousin Christmas Quiz\n${S.player}: ${myTotal()} points\n${rows.join('\n')}\n${SHARE_URL}`;
}
function share(text) {
  const copy = () => navigator.clipboard ? navigator.clipboard.writeText(text).then(() => toast('Copied. Paste it in the group chat!'), () => toast('Could not copy')) : toast('Could not copy');
  if (navigator.share) navigator.share({ text }).catch(e => { if (e && e.name !== 'AbortError') copy(); });
  else copy();
}

// ── Leaderboard ──────────────────────────────────────────────────
const HEAD = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` };
let flushing = false;
async function flushScores() { // posts anything not posted yet, so a bad connection just retries later
  if (flushing) return;
  flushing = true;
  try {
    for (const [name, p] of Object.entries(S.players)) for (const g of GAMES) {
      const s = p.scores[g.id];
      if (!s || s.posted) continue;
      const r = await fetch(`${SUPABASE_URL}/rest/v1/scores`, {
        method: 'POST', headers: { ...HEAD, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ day_index: BOARD + g.rows[0], grade: `${name}|${s.score}` }),
      });
      if (r.ok) { s.posted = true; save(); }
    }
  } catch {} finally { flushing = false; }
  if (document.body.dataset.view === 'home') loadBoard();
}
async function loadBoard() {
  let rows = null;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/scores?day_index=in.(${GAMES.flatMap(g => g.rows).map(r => BOARD + r)})&select=day_index,grade&order=id.asc&limit=1000`, { headers: HEAD });
    if (r.ok) rows = await r.json();
  } catch {}
  if (!rows) { $('board').innerHTML = '<p class="quiet">Leaderboard is offline. Your scores are saved on this device.</p>'; return; }
  const by = new Map();
  for (const { day_index, grade } of rows) {
    const cut = String(grade).lastIndexOf('|');
    const row = day_index - BOARD, g = GAMES.find(x => x.rows.includes(row)), pts = parseInt(String(grade).slice(cut + 1), 10);
    if (cut < 1 || !g || !(pts >= 0 && pts <= g.max)) continue;
    const name = grade.slice(0, Math.min(cut, 20));
    if (!by.has(name)) by.set(name, { name, s: {}, from: {} });
    const e = by.get(name);
    const age = g.rows.indexOf(row); // 0 = current version
    if (!(g.id in e.s) || age < e.from[g.id]) { e.s[g.id] = pts; e.from[g.id] = age; } // the first try is the one that counts
  }
  const list = [...by.values()].map(e => ({ ...e, total: Object.values(e.s).reduce((a, b) => a + b, 0) }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  if (!list.length) { $('board').innerHTML = '<p class="quiet">Nobody has finished a game yet. Go first.</p>'; return; }
  let rank = 0, prev = null;
  $('board').innerHTML = `<table><thead><tr><th></th><th>Cousin</th>${GAMES.map(g => `<th title="${g.name}">${g.em}</th>`).join('')}<th>Total</th></tr></thead><tbody>` +
    list.map((e, i) => {
      if (e.total !== prev) { rank = i + 1; prev = e.total; }
      return `<tr class="${e.name === S.player ? 'you' : ''}"><td>${['🥇', '🥈', '🥉'][rank - 1] || rank}</td><td>${esc(e.name)}</td>` +
        GAMES.map(g => `<td>${g.id in e.s ? e.s[g.id] : '·'}</td>`).join('') + `<td><b>${e.total}</b></td></tr>`;
    }).join('') + '</tbody></table>';
}
setInterval(() => { if (document.body.dataset.view === 'home' && !document.hidden) loadBoard(); }, 20000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && document.body.dataset.view === 'home') flushScores(); });

// ── Sound: little bells, all synthesized. The carols are 19th-century or older. ──
const sfx = (() => {
  let ac = null, out = null;
  const wake = () => {
    if (S.muted) return null;
    try {
      if (!ac) { ac = new (window.AudioContext || window.webkitAudioContext)(); out = ac.createGain(); out.gain.value = 0.22; out.connect(ac.destination); }
      if (ac.state === 'suspended') ac.resume();
    } catch { return null; }
    return ac;
  };
  const bell = (midi, at = 0, len = 1.1, vol = 1) => {
    if (!wake()) return;
    const f = 440 * 2 ** ((midi - 69) / 12), t = ac.currentTime + 0.02 + at;
    [[1, 1, len], [2.76, 0.35, len * 0.5], [5.4, 0.15, len * 0.25]].forEach(([m, a, d]) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = f * m;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a * vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0008, t + d);
      o.connect(g).connect(out); o.start(t); o.stop(t + d + 0.05);
    });
  };
  const shake = (at = 0, vol = 0.5) => { // sleigh bells
    if (!wake()) return;
    const t = ac.currentTime + 0.02 + at, n = Math.floor(ac.sampleRate * 0.12), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
    const s = ac.createBufferSource(), h = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = b; h.type = 'bandpass'; h.frequency.value = 7600; h.Q.value = 2.5; g.gain.value = vol;
    s.connect(h).connect(g).connect(out); s.start(t);
  };
  const tune = (notes, beat, jingles = true) => {
    let t = 0;
    notes.forEach(([m, b]) => { if (m) bell(m, t, Math.max(0.6, b * beat * 1.8), 0.8); t += b * beat; });
    if (jingles) for (let k = 0; k < t; k += beat) shake(k, 0.35);
  };
  return {
    wake,
    good: () => { bell(79); bell(84, 0.09); },
    ok: () => bell(76),
    bad: () => { bell(55, 0, 0.5, 0.9); bell(54, 0.14, 0.7, 0.9); },
    jingle: () => [0, 0.13, 0.26, 0.39].forEach(t => shake(t, 0.6)),
    fly: ms => { for (let t = 0; t < ms / 1000; t += 0.14) shake(t, 0.45); },
    jingleBells: () => tune([[76, 1], [76, 1], [76, 2], [76, 1], [76, 1], [76, 2], [76, 1], [79, 1], [72, 1.5], [74, 0.5], [76, 4]], 0.21),
    wishYou: () => tune([[67, 1], [72, 1], [72, 0.5], [74, 0.5], [72, 0.5], [71, 0.5], [69, 1], [69, 1], [69, 1], [74, 1], [74, 0.5], [76, 0.5], [74, 0.5], [72, 0.5], [71, 1], [67, 1], [67, 1],
      [76, 1], [76, 0.5], [77, 0.5], [76, 0.5], [74, 0.5], [72, 1], [69, 1], [67, 0.5], [67, 0.5], [69, 1], [74, 1], [71, 1], [72, 2]], 0.3),
  };
})();
function drawMute() { $('btn-mute').textContent = S.muted ? '🔕' : '🔔'; $('btn-mute').setAttribute('aria-label', S.muted ? 'Turn sound on' : 'Turn sound off'); }

// ── Snow and confetti ────────────────────────────────────────────
const sky = (() => {
  const cv = $('snow'), cx = cv.getContext('2d');
  let W, H, flakes = [], bits = [], until = 0, last = 0, owed = 0;
  const size = () => {
    const d = Math.min(2, devicePixelRatio || 1);
    W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; cx.setTransform(d, 0, 0, d, 0, 0);
    flakes = Array.from({ length: Math.min(110, Math.round(W * H / 9000)) }, () => ({ x: Math.random() * W, y: Math.random() * H, r: 0.8 + Math.random() * 2.4, v: 16 + Math.random() * 34, p: Math.random() * 6.3 }));
  };
  const COL = ['#d6283b', '#f3b93f', '#2f9e5b', '#ffffff', '#8fd3ff'];
  const frame = now => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    cx.clearRect(0, 0, W, H);
    if (document.body.dataset.view !== 'map') {
      cx.fillStyle = '#fff';
      for (const f of flakes) {
        f.y += f.v * dt; f.p += dt; f.x += Math.sin(f.p) * 10 * dt;
        if (f.y > H + 4) { f.y = -4; f.x = Math.random() * W; }
        cx.globalAlpha = 0.25 + f.r * 0.18; cx.beginPath(); cx.arc(f.x, f.y, f.r, 0, 6.3); cx.fill();
      }
    }
    if (now < until) for (owed += dt * Math.min(W, 1400) * 0.14; owed >= 1; owed--) bits.push({ x: Math.random() * W, y: -10, vx: (Math.random() - 0.5) * 60, vy: 120 + Math.random() * 160, a: Math.random() * 6, w: 5 + Math.random() * 6, c: pickOne(COL) });
    cx.globalAlpha = 1;
    bits = bits.filter(b => b.y < H + 20);
    for (const b of bits) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.a += dt * 5;
      cx.save(); cx.translate(b.x, b.y); cx.rotate(b.a); cx.fillStyle = b.c; cx.fillRect(-b.w / 2, -b.w / 4, b.w, b.w / 2 * Math.abs(Math.cos(b.a)) + 1); cx.restore();
    }
    requestAnimationFrame(frame);
  };
  if (!CALM) { size(); addEventListener('resize', size); requestAnimationFrame(frame); }
  return { confetti: ms => { if (!CALM) until = performance.now() + ms; } };
})();
const confetti = ms => sky.confetti(ms);

// ── Boot ─────────────────────────────────────────────────────────
function boot() {
  $('bulbs').innerHTML = Array.from({ length: 24 }, (_, i) => `<i style="--i:${i}"></i>`).join('');
  drawMute();
  $('btn-mute').onclick = () => { S.muted = !S.muted; save(); drawMute(); if (!S.muted) sfx.jingle(); };
  $('btn-back').onclick = showHome;
  $('chip').onclick = showWho;
  $('names').onclick = e => { const b = e.target.closest('[data-n]'); if (b) setPlayer(b.dataset.n); };
  $('other-form').onsubmit = e => { e.preventDefault(); setPlayer($('other-name').value); };
  $('games').onclick = e => { const b = e.target.closest('[data-game]'); if (b) openGame(b.dataset.game); const d = e.target.closest('[data-demo]'); if (d) openDemo(d.dataset.demo); };
  $('btn-skip').onclick = () => { if (run) showReady(run.id, 'skip'); };
  $('share-all').onclick = () => share(shareText());
  $('santa').onclick = () => { sfx.jingle(); toast(pickOne(['Ho ho ho!', 'Santa saw that.', 'He knows who peeked at the answers.', 'You caught Santa!', 'Eyes on the quiz, please. Ho ho ho!'])); };
  if (S.player) showHome(); else showWho();
}
addEventListener('DOMContentLoaded', boot);
