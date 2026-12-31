// Runs the boards. The host types what a player said; exact matches are settled here and
// everything else goes to the judge (supabase/functions/feud). Teams and scores are kept by hand.
const JUDGE = 'https://qnlzjddurxpfszhitreb.supabase.co/functions/v1/feud';
const KEY = 'feud_v2';
const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const X = '<svg viewBox="0 0 100 100"><path d="M16 16 84 84M84 16 16 84"/></svg>';

// ---------- Saved state: S.i is the current board, S.b[i] what has happened on it ----------
let S = { i: 0, b: {}, last: null, mute: false };
try { S = { ...S, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* start fresh */ }
if (!BOARDS[S.i]) S.i = 0;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* private mode */ } };
// up: answers guessed (they count), late: answers shown at the end (they don't)
const st = () => (S.b[S.i] ??= { open: false, up: [], late: [], strikes: 0 });
const answers = () => BOARDS[S.i].a;
const pot = () => st().up.reduce((sum, k) => sum + answers()[k][1], 0);
const isUp = (k) => st().up.includes(k) || st().late.includes(k);
const left = () => answers().map((_, k) => k).filter((k) => !isUp(k));
let busy = false, undo = [];
const remember = () => { undo.push(JSON.stringify(st())); };

// ---------- Drawing ----------
function fit(el, max, min, oneLine) { // largest size (in --u) that fits
  let size = max;
  const set = () => { el.style.fontSize = `calc(var(--u) * ${size})`; };
  for (set(); size > min && (el.scrollWidth > el.clientWidth + 1 || (!oneLine && el.scrollHeight > el.clientHeight + 1)); set()) size -= 0.2;
}
function bulbs() {
  document.querySelectorAll('.frame').forEach((f) => {
    f.querySelectorAll('.bulb').forEach((b) => b.remove());
    const w = f.offsetWidth, h = f.offsetHeight;
    if (!w) return;
    const u = parseFloat(getComputedStyle(f).paddingLeft) / 2.6, inset = u * 1.3, r = u * 1.9;
    const a = w - 2 * inset, b = h - 2 * inset, arc = Math.PI * r / 2;
    const sides = [[a - 2 * r], [arc], [b - 2 * r], [arc], [a - 2 * r], [arc], [b - 2 * r], [arc]].flat();
    const total = sides.reduce((x, y) => x + y), n = 2 * Math.round(total / (u * 2.6) / 2);
    for (let i = 0; i < n; i++) {
      let d = i * total / n, s = 0;
      while (d > sides[s]) d -= sides[s++];
      const turn = Math.floor(s / 2), ang = d / r, wide = turn % 2 ? b : a, tall = turn % 2 ? a : b;
      // position along the top edge and its right-hand corner, then rotated a quarter turn per side
      let x = s % 2 ? wide / 2 - r + r * Math.sin(ang) : -wide / 2 + r + d;
      let y = s % 2 ? -tall / 2 + r - r * Math.cos(ang) : -tall / 2;
      for (let k = 0; k < turn; k++) [x, y] = [-y, x];
      const el = document.createElement('span');
      el.className = 'bulb';
      el.style.left = `${w / 2 + x}px`; el.style.top = `${h / 2 + y}px`;
      f.prepend(el);
    }
  });
}
function drawTiles() {
  const n = answers().length, rows = Math.ceil(n / 2);
  $('tiles').style.gridTemplateRows = `repeat(${rows}, 1fr)`;
  $('tiles').innerHTML = Array.from({ length: rows * 2 }, (_, k) => (k < n
    ? `<div class="tile" data-k="${k}"><div class="flip"><div class="face front"><i>${k + 1}</i></div><div class="face back"><span></span><b></b></div></div></div>`
    : '<div class="blank"></div>')).join('');
}
function draw() {
  const s = st(), done = !left().length;
  document.body.classList.toggle('closed', !s.open);
  $('num').textContent = `Board ${S.i + 1} of ${BOARDS.length}`;
  $('q').textContent = s.open ? BOARDS[S.i].q : 'Next two players, come on up!';
  fit($('q'), 4.6, 2.4);
  document.querySelectorAll('.tile').forEach((t) => {
    const k = +t.dataset.k, up = isUp(k), text = t.querySelector('span');
    // The answer isn't in the page until it's up.
    if (up && !text.textContent) { text.textContent = answers()[k][0]; t.querySelector('b').textContent = answers()[k][1]; fit(text, 3.5, 1.6, true); }
    if (!up) { text.textContent = ''; t.querySelector('b').textContent = ''; }
    t.classList.toggle('up', up);
    t.classList.toggle('late', s.late.includes(k));
    t.title = up || !s.open ? '' : 'Double-click to show this answer';
  });
  $('pot').firstChild.textContent = pot();
  [...$('strikes').children].forEach((b, k) => {
    b.classList.toggle('on', k < s.strikes);
    b.disabled = busy || !s.open;
    b.setAttribute('aria-label', k < s.strikes ? `Take off strike ${k + 1}` : `Add strike ${k + 1}`);
  });
  $('b-buzz').hidden = !s.open || s.up.length > 0 || done;
  $('b-undo').disabled = busy || !undo.length;
  $('b-rest').hidden = !s.open || done;
  $('b-rest').disabled = $('b-next').disabled = $('b-pick').disabled = busy;
  $('b-mute').textContent = S.mute ? 'Sound off' : 'Sound on';
  document.body.classList.toggle('judging', busy === 'judge');
  $('guess').readOnly = !!busy;
}
const say = (t) => { $('say').textContent = t; };
const focus = () => { if (!$('pick').open) (st().open ? $('guess') : $('b-open')).focus({ preventScroll: true }); };

// ---------- Matching ----------
const SKIP = new Set('a an the my your his her their our some to of um uh'.split(' '));
const words = (s) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ');
function norm(s) {
  const all = words(s), kept = all.filter((w) => !SKIP.has(w));
  return (kept.length ? kept : all).map((w) => (w.length > 3 ? w.replace(/(ing|ed|es|s|e)$/, '').replace(/(.)\1$/, '$1') : w)).join(' ');
}
const ways = (k) => [answers()[k][0], ...answers()[k][2].split('|')].map(norm);
function near(a, b) { // one typo apart
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, off = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++off > 1) return false;
    if (a.length >= b.length) i++;
    if (b.length >= a.length) j++;
  }
  return off + (a.length - i) + (b.length - j) <= 1;
}
async function decide(guess) {
  const g = norm(guess), all = answers().map((_, k) => k);
  const exact = all.find((k) => ways(k).includes(g));
  if (exact != null) return { k: exact };
  const body = JSON.stringify({
    question: BOARDS[S.i].q, guess,
    answers: answers().map(([text, , also], k) => ({ text, also: also.replaceAll('|', ', '), up: isUp(k) })),
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(JUDGE, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(6000) });
      if (r.ok) { const { match } = await r.json(); return { k: match ? match - 1 : -1 }; }
    } catch { /* try once more, then go by the words */ }
  }
  const close = all.find((k) => ways(k).some((w) => (w.length > 4 && near(w, g)) || (w.length > 2 && ` ${g} `.includes(` ${w} `))));
  return { k: close ?? -1, offline: true };
}

// ---------- Play ----------
let xTimer;
function flashX(n) {
  $('xs').innerHTML = X.repeat(n);
  $('xs').classList.add('on');
  clearTimeout(xTimer);
  xTimer = setTimeout(() => $('xs').classList.remove('on'), 1500);
  sfx.buzz();
}
function reveal(k) {
  const s = st();
  s.up.push(k);
  const steal = s.strikes >= 3, clear = !left().length;
  sfx.ding();
  if (clear || steal) setTimeout(sfx.win, 450);
  else if (k === 0) setTimeout(() => sfx.applause(2200), 250);
  say(steal ? `Stolen! The pot is ${pot()}.`
    : clear ? `They cleared the board! The pot is ${pot()}.`
    : k === 0 ? 'Number one answer!' : `Number ${k + 1}!`);
}
async function guess(text) {
  if (busy || !text || !st().open) return;
  if (!left().length) return say('Everything is already up. On to the next board.');
  busy = 'judge';
  say('Survey says…');
  draw();
  const stop = sfx.roll();
  const [{ k, offline }] = await Promise.all([decide(text), wait(1000)]);
  stop?.();
  busy = false;
  const s = st();
  if (k >= 0 && isUp(k)) {
    sfx.again();
    const t = document.querySelector(`.tile[data-k="${k}"]`);
    t.classList.remove('again'); void t.offsetWidth; t.classList.add('again');
    say(`“${text}” is already up there. Try another.`);
  } else {
    remember();
    if (k >= 0) reveal(k);
    else if (!s.up.length) { flashX(1); say(`“${text}” isn’t up there. No strikes during the face-off.`); }
    else if (s.strikes >= 3) { flashX(1); say(`No steal. The pot stays put at ${pot()}.`); }
    else strike(text);
  }
  if (offline) say($('say').textContent + ' (Judge offline: went by the words.)');
  $('guess').value = '';
  save(); draw(); focus();
}
function strike(text) {
  const s = st();
  s.strikes++;
  flashX(s.strikes);
  say(s.strikes === 3 ? 'Three strikes! The other team gets one guess to steal.' : `${text ? `“${text}” isn’t up there. ` : ''}Strike ${s.strikes === 1 ? 'one' : 'two'}.`);
}
async function showRest() {
  if (busy) return;
  remember();
  const total = pot(), board = S.i;
  busy = 'show';
  for (const k of left().reverse()) {
    st().late.push(k);
    sfx.ding(); draw();
    await wait(1100);
  }
  busy = false;
  say(`${total} points for the winners of board ${board + 1}.`);
  save(); draw(); focus();
}
function open() {
  if (st().open) return;
  st().open = true;
  sfx.sting();
  say('Buzz in!');
  save(); draw(); focus();
}
function load(i) {
  if (st().up.length && i !== S.i) S.last = { n: S.i + 1, pot: pot() };
  S.i = i; undo = [];
  drawTiles();
  say(!st().open && S.last ? `Board ${S.last.n} was worth ${S.last.pot}.` : '');
  save(); draw(); focus();
}
function next() {
  const n = BOARDS.length;
  for (let d = 1; d < n; d++) if (!S.b[(S.i + d) % n]?.open) return load((S.i + d) % n);
  load((S.i + 1) % n);
}

// ---------- Controls ----------
$('bar').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('guess').value.trim();
  if (text) guess(text);
  else if (!busy && !$('b-buzz').hidden) sfx.buzzIn(); // Enter on an empty box: somebody buzzed
});
$('b-open').onclick = open;
$('b-buzz').onclick = () => { sfx.buzzIn(); focus(); };
$('b-rest').onclick = showRest;
$('b-next').onclick = next;
$('b-undo').onclick = () => {
  if (busy || !undo.length) return;
  S.b[S.i] = JSON.parse(undo.pop());
  say('Took that back.');
  save(); draw(); focus();
};
$('b-mute').onclick = () => { S.mute = !S.mute; sfx.mute(S.mute); save(); draw(); focus(); };
$('b-full').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.();
  focus();
};
document.addEventListener('fullscreenchange', () => { $('b-full').textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen'; });
$('strikes').innerHTML = `<button type="button">${X}</button>`.repeat(3);
[...$('strikes').children].forEach((b, k) => {
  b.onclick = () => {
    const s = st();
    if (busy) return;
    remember();
    if (k < s.strikes) { s.strikes = k; say('Strike removed.'); } else strike();
    save(); draw(); focus();
  };
});
$('tiles').addEventListener('dblclick', (e) => {
  const t = e.target.closest('.tile');
  if (!t || busy || !st().open || isUp(+t.dataset.k)) return;
  remember(); reveal(+t.dataset.k);
  save(); draw(); focus();
});
let sure;
$('b-pick').onclick = () => {
  $('nums').innerHTML = BOARDS.map((_, i) => `<button data-i="${i}" class="${i === S.i ? 'now' : S.b[i]?.open ? 'played' : ''}">${i + 1}</button>`).join('');
  sure = false; $('b-wipe').textContent = 'Start over';
  $('pick').showModal();
};
$('nums').onclick = (e) => { if (e.target.dataset.i) { $('pick').close(); load(+e.target.dataset.i); } };
$('b-close').onclick = () => $('pick').close();
$('pick').addEventListener('close', focus);
$('b-wipe').onclick = () => {
  if (!sure) { sure = true; $('b-wipe').textContent = 'Clear every board? Click again'; return; }
  S.b = {}; S.last = null; S.i = 0;
  $('pick').close(); load(0);
};
// Clicking anywhere else, or typing with nothing selected, goes back to the answer box.
document.addEventListener('click', (e) => { if (document.body.dataset.view === 'game' && !e.target.closest('button, dialog')) focus(); });
document.addEventListener('keydown', (e) => {
  if (document.body.dataset.view === 'game' && document.activeElement === document.body && !e.metaKey && !e.ctrlKey) focus();
});

const layout = () => {
  bulbs();
  if (document.body.dataset.view !== 'game') return;
  fit($('q'), 4.6, 2.4);
  document.querySelectorAll('.up .back span').forEach((t) => fit(t, 3.5, 1.6, true));
};
addEventListener('resize', layout);
document.fonts?.ready.then(layout);

const awake = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').catch(() => {}); };
$('go').onclick = () => {
  sfx.unlock(); sfx.mute(S.mute); sfx.theme();
  awake(); document.addEventListener('visibilitychange', awake);
  document.body.dataset.view = 'game';
  load(S.i); bulbs();
};
if (Object.values(S.b).some((b) => b.open)) $('go').textContent = `Keep going (board ${S.i + 1})`;
$('go').focus();
