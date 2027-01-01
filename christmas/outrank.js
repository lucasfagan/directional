// Round 1 · Outrank: trim the tree from youngest (bottom) to oldest (top).
// Same engine as /outrank (../outrank/ladder.js): two cards, one belongs on the next branch, the other stays.
PLAY.outrank = (() => {
  const CAT = { items: COUSINS.map((n, i) => [n, i]), pick: 'less' };
  const REAL = { names: COUSINS, seq: buildLadder(CAT, 20261225) }; // same card order for everyone
  const COACH = [
    '<b>Tap whoever is younger.</b> They go on the tree, starting at the bottom.',
    'The baby is on the tree. The teenager stays, and someone new steps in. <b>Who’s younger now?</b>',
    'See the tree filling up? Youngest at the bottom, oldest at the top. <b>Keep going.</b>',
    'Last pick! Whoever is left goes on top, by the star.',
  ];
  let g = null;

  const target = () => g.slots[0] < g.slots[1] ? 0 : 1; // slots hold ranks: 0 = youngest
  const right = log => log.filter(Boolean).length;

  function advance(ok) { const t = target(); g.placed.push({ c: g.slots[t], ok }); return t; }
  function refill(t) {
    if (g.pos < g.set.seq.length) { g.slots[t] = g.set.seq[g.pos++]; return true; }
    g.placed.push({ c: g.slots[1 - t], ok: null }); // the last cousin takes the top by default
    return false;
  }

  const deal = set => ({ set, slots: [set.seq[0], set.seq[1]], pos: 2, placed: [], busy: false });
  function start(run) {
    g = { run, ...deal(run.demo ? DEMO.outrank : REAL) };
    let more = true;
    for (const m of run.log) more = refill(advance(!!m));
    draw();
    if (!more) end();
  }
  function stop() { g = null; }

  function draw(fresh) {
    const n = g.placed.length, names = g.set.names, N = names.length;
    coach('or-coach', g.run.demo ? COACH[n] : '');
    $('or-step').textContent = n >= N ? 'The tree is trimmed!' : `Branch ${n + 1} of ${N}`;
    $('or-pts').textContent = `${right(g.run.log) * PTS_OUTRANK} pts`;
    [0, 1].forEach(s => card(s, ''));
    $('or-duel').hidden = n >= N; $('or-q').hidden = n >= N;
    const rows = [];
    for (let k = N - 1; k >= 0; k--) {
      const tier = k % 6, w = N > 9 ? 96 - k * 2.5 - tier * 3.2 : 82 - k * 9; // four boughs that taper toward the star (one in practice)
      const p = g.placed[k];
      rows.push(`<div class="bough ${p ? 'full' : ''} ${p && p.ok === false ? 'coal' : ''} ${k === n ? 'next' : ''} ${fresh && k === n - 1 ? 'fresh' : ''}" style="--w:${w}%;--c:var(--ball${k % 4})">
        ${p ? `<i></i><span>${esc(names[p.c])}</span><i></i>` : ''}</div>`);
    }
    $('or-tree').innerHTML = `<div class="star ${n >= N ? 'lit' : ''}">★</div><div class="end-lbl">Oldest</div>${rows.join('')}<div class="trunk"></div><div class="end-lbl">Youngest</div>`;
  }
  function card(s, mark) {
    const b = $('or-' + s);
    b.className = 'pick ' + mark;
    b.disabled = !!mark || g.busy;
    b.querySelector('b').textContent = g.set.names[g.slots[s]];
    b.querySelector('small').textContent = { yes: 'Yes!', no: 'Nope, older', was: 'Younger' }[mark] || '';
  }

  async function tap(s) {
    if (!g || g.busy || g.placed.length >= g.set.names.length) return;
    const mine = g;
    g.busy = true;
    const t = target(), ok = s === t;
    logAnswer(ok ? 1 : 0);
    advance(ok);
    $('or-pts').textContent = `${right(g.run.log) * PTS_OUTRANK} pts`;
    if (ok) { card(t, 'yes'); card(1 - t, ''); sfx.good(); }
    else { card(s, 'no'); card(t, 'was'); sfx.bad(); if (navigator.vibrate) navigator.vibrate(60); }
    $('or-0').disabled = $('or-1').disabled = true;
    if (g.run.demo) coach('or-coach', ok ? `Right! That’s ${PTS_OUTRANK} points.` : 'Not that one, and that’s fine. The younger one goes up anyway. You just miss the points.');
    await sleep(g.run.demo ? (ok ? 1100 : 5000) : ok ? 650 : 1500);
    if (g !== mine) return; // left the game mid-animation
    $('or-' + t).classList.add('away');
    await sleep(200);
    if (g !== mine) return;
    const more = refill(t);
    g.busy = false;
    draw(true);
    if (more) $('or-' + t).classList.add('in'); else end();
  }
  async function end() {
    const mine = g;
    g.busy = true;
    sfx.good();
    await sleep(1800);
    if (g === mine) finishGame(right(g.run.log) * PTS_OUTRANK);
  }

  function rows(log) {
    // Replay to find which cousins were missed
    const keep = g, N = COUSINS.length; g = deal(REAL);
    for (const m of log) refill(advance(!!m));
    const placed = g.placed; g = keep;
    const miss = placed.filter(p => p.ok === false).map(p => COUSINS[p.c]);
    return `<div class="squares">${log.map(m => m ? '🟩' : '🟥').join('')}</div>
      <p class="quiet">${right(log)} of ${N - 1} right, ${PTS_OUTRANK} points each.${miss.length ? ` Missed: ${miss.map(esc).join(', ')}.` : ' A perfect tree!'}</p>
      <details><summary>Everyone, youngest to oldest</summary><ol>${COUSINS.map(c => `<li>${esc(c)}</li>`).join('')}</ol></details>`;
  }

  addEventListener('DOMContentLoaded', () => {
    $('or-0').onclick = () => tap(0); $('or-1').onclick = () => tap(1);
    addEventListener('keydown', e => {
      if (document.body.dataset.view !== 'outrank') return;
      if (e.key === 'ArrowLeft') tap(0); else if (e.key === 'ArrowRight') tap(1);
    });
  });
  return { start, stop, rows };
})();
