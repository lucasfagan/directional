// Round 3 · Directional: point the needle from one cousin place to another. Same rhumb-line bearing as the main game.
PLAY.dir = (() => {
  const GRADES = [ // by points
    { name: 'The Grinch', em: '💚', msgs: ['That heading stole Christmas.', 'Your heart is in the right place. The sleigh is not.', 'Wrong way! Mind the chimney.'] },
    { name: 'Kevin McCallister', em: '😱', msgs: ['Lost, but having a great time.', 'The family left without you.', 'Aaaaaah! Wrong airport.'] },
    { name: 'Frosty', em: '⛄', msgs: ['Thumpety thump thump, over there-ish.', 'Drifting a little.', 'You melted slightly off course.'] },
    { name: 'Buddy the Elf', em: '🧝', msgs: ['Through the seven levels of the candy cane forest, then left.', 'Great enthusiasm. Good direction.', 'Smiling is your favorite, and so is this heading.'] },
    { name: 'Rudolph', em: '🦌', msgs: ['Nose so bright, heading almost right.', 'You will go down in history.', 'Leading the sleigh tonight.'] },
    { name: 'Santa', em: '🎅', msgs: ['You do this for a living.', 'Straight down the chimney.', 'Ho ho hold that heading.'] },
  ];
  let g = null, deg = 180, dragging = false;

  function bearing(a, b) {
    const R = Math.PI / 180, m = lat => Math.log(Math.tan(Math.PI / 4 + lat * R / 2));
    return (Math.atan2((b.lon - a.lon) * R, m(b.lat) - m(a.lat)) / R + 360) % 360;
  }
  const demo = () => !!(g && g.run.demo);
  const count = () => demo() ? DEMO.dir.length : TRIPS.length;
  const trip = i => demo() ? DEMO.dir[i] : TRIPS[i].map(id => PLACES[id]);
  const offBy = (log, i) => { const d = Math.abs(log[i] - bearing(...trip(i))); return Math.round(Math.min(d, 360 - d)); };
  const pts = d => tierPts(DIR_TIERS, d);
  const total = log => log.reduce((t, _, i) => t + pts(offBy(log, i)), 0);
  const card = d => ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round(d / 22.5) % 16];

  function start(run) {
    g = { run, open: false };
    Geo.load().catch(() => {}); // warm the map while they aim
    if (run.log.length >= count()) { finishGame(total(run.log)); return; }
    round();
  }
  function stop() { g = null; dragging = false; }

  function round() {
    const i = g.run.log.length, [a, b] = trip(i);
    $('dr-step').textContent = `Trip ${i + 1} of ${count()}`;
    $('dr-pts').textContent = `${total(g.run.log)} pts`;
    const place = (el, p, k) => { $(el).innerHTML = `<span class="em">${p.em}</span><span><b><i>${k}</i> ${esc(p.label)}</b><small>${esc(p.at)}${p.note ? ` (${esc(p.note)})` : ''}</small></span>`; };
    place('dr-from', a, 'From'); place('dr-to', b, 'To');
    $('dr-start').textContent = a.em; $('dr-goal').textContent = b.em;
    $('dr-aim').hidden = false; $('dr-reveal').hidden = true;
    g.open = true;
    needle(180);
    advise();
    scrollTo(0, 0);
  }
  function needle(d) {
    deg = (d + 360) % 360;
    $('dr-needle').setAttribute('transform', `rotate(${deg})`);
    $('dr-goal').style.setProperty('--a', deg + 'deg');
    $('dr-deg').textContent = `${Math.round(deg) % 360}° ${card(deg)}`;
    if (demo()) advise();
  }
  function advise() { // practice only: says what to do next, and notices when they've done it
    if (!g || !g.open) return;
    const i = g.run.log.length, d = demo() && i === 0 ? Math.abs(deg - bearing(...trip(0))) : 999, there = d <= 8;
    $('dr-lock').classList.toggle('glow', there);
    const say = !demo() ? '' : i ? 'Now one on your own. Picture a map of the U.S. <b>Which way is Seattle from Atlanta?</b>'
      : there ? 'That’s it, pointing east. <b>Now tap “Lock it in.”</b>'
      : 'Atlanta is clear across the country, to the east. <b>Drag the red nose around to the E.</b>';
    if (say !== g.said) coach('dr-coach', g.said = say);
  }
  function lock() {
    if (!g || !g.open) return;
    g.open = false;
    logAnswer(Math.round(deg) % 360);
    const mine = g, i = g.run.log.length - 1, [a, b] = trip(i), off = offBy(g.run.log, i), p = pts(off), gr = GRADES[p], truth = bearing(a, b);
    $('dr-pts').textContent = `${total(g.run.log)} pts`;
    $('dr-gem').textContent = off === 0 ? '⭐' : gr.em;
    $('dr-gname').textContent = off === 0 ? 'The North Star' : gr.name;
    $('dr-gmsg').textContent = off === 0 ? 'Dead on. Wise men would follow you.' : pickOne(gr.msgs);
    $('dr-got').textContent = `+${p}`; $('dr-got').className = 'got p' + p;
    $('dr-facts').innerHTML = `You pointed <b class="you">${g.run.log[i]}° ${card(g.run.log[i])}</b>. It was <b class="true">${Math.round(truth) % 360}° ${card(truth)}</b>. Off by <b>${off}°</b>.`;
    $('dr-aim').hidden = true; $('dr-reveal').hidden = false;
    if (p >= 4) sfx.good(); else if (p >= 2) sfx.ok(); else sfx.bad();
    if (p === 5) confetti(700);
    const last = g.run.log.length >= count();
    coach('dr-coach2', !demo() ? '' : i ? `The real game works just like this, with ${TRIPS.length} trips.`
      : `The <b class="true">green line</b> is the right way. The <b class="you">red dots</b> show where you pointed. The closer they are, the more points, up to ${DIR_TIERS[0][1]} a trip.`);
    $('dr-next').textContent = demo() ? (last ? 'Finish practice' : 'Try one on your own') : last ? 'See results' : 'Next trip';
    $('dr-next').onclick = () => { if (g !== mine) return; if (last) finishGame(total(g.run.log)); else round(); };
    scrollTo(0, 0);
    drawMap(a, b, g.run.log[i], mine);
  }

  async function drawMap(a, b, guess, mine) {
    const box = $('dr-map');
    box.innerHTML = '<p class="quiet">Unfolding the map…</p>';
    let geo;
    try { geo = await Geo.load(); } catch { box.innerHTML = '<p class="quiet">The map could not load, but your points count.</p>'; return; }
    if (g !== mine || g.open) return;
    const W = Math.max(300, box.clientWidth), H = Math.round(Math.min(W * 0.78, 400));
    const proj = d3.geoMercator().fitExtent([[W * 0.2, 64], [W * 0.8, H - 52]], { type: 'MultiPoint', coordinates: [[a.lon, a.lat], [b.lon, b.lat]] });
    const path = d3.geoPath(proj.clipExtent([[-40, -40], [W + 40, H + 40]]));
    const A = proj([a.lon, a.lat]), B = proj([b.lon, b.lat]);
    const len = W + H, r = guess * Math.PI / 180;
    const svg = d3.create('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', `Map from ${a.label} to ${b.label}`);
    svg.append('rect').attr('width', W).attr('height', H).attr('fill', '#174a63');
    svg.append('path').datum(geo.land).attr('d', path).attr('fill', '#f4f8fb');
    [['states', '#a9bccb', 1], ['provinces', '#a9bccb', 1], ['countries', '#7f97a8', 1.4]].forEach(([k, c, w]) =>
      svg.append('path').datum(geo[k]).attr('d', path).attr('fill', 'none').attr('stroke', c).attr('stroke-width', w));
    const ln = (x, y, c, w, dash) => svg.append('line').attr('x1', A[0]).attr('y1', A[1]).attr('x2', x).attr('y2', y).attr('stroke', c).attr('stroke-width', w).attr('stroke-dasharray', dash || null).attr('stroke-linecap', 'round');
    ln(A[0] + Math.sin(r) * len, A[1] - Math.cos(r) * len, '#d6283b', 3, '2 8');
    ln(B[0], B[1], '#1f7a46', 4.5);
    [[A, a, B], [B, b, A]].forEach(([P, p, O]) => {
      const up = P[1] < O[1] || (P[1] === O[1] && P === B);
      svg.append('circle').attr('cx', P[0]).attr('cy', P[1]).attr('r', 6).attr('fill', '#f3b93f').attr('stroke', '#3a2412').attr('stroke-width', 2);
      const half = Math.min(W / 2, p.label.length * 3.9 + 14);
      svg.append('text').attr('x', Math.max(half, Math.min(W - half, P[0]))).attr('y', P[1] + (up ? -15 : 25)).attr('text-anchor', 'middle').attr('class', 'lbl').text(`${p.em} ${p.label}`);
    });
    box.replaceChildren(svg.node());
  }

  function rows(log) {
    return `<ul class="rows">${TRIPS.map((_, i) => {
      const [a, b] = trip(i), d = offBy(log, i), p = pts(d);
      return `<li><span class="dot p${p}">${p}</span><span class="t">${esc(a.label)} → ${esc(b.label)}<small>${GRADES[p].em} ${GRADES[p].name}</small></span><span class="v">${d}° off</span></li>`;
    }).join('')}</ul><p class="quiet">${DIR_TIERS.map(([m, p]) => `${p} pt${p > 1 ? 's' : ''} within ${m}°`).join(' · ')}</p>`;
  }

  addEventListener('DOMContentLoaded', () => {
    const NS = 'http://www.w3.org/2000/svg', svg = $('dr-compass');
    const add = (tag, at, to) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); $(to).appendChild(e); };
    for (let k = 0; k < 120; k++) { // the wreath
      const a = k * 3 * Math.PI / 180, r = 104 + (k * 7 % 5 - 2) * 2.2, x = Math.sin(a) * r, y = -Math.cos(a) * r;
      add('ellipse', { cx: x, cy: y, rx: 11, ry: 3.6, fill: ['#1d6b3e', '#2a8a50', '#15512f'][k % 3], transform: `rotate(${k * 3 + (k % 2 ? 38 : -38)} ${x} ${y})` }, 'dr-wreath');
    }
    for (let k = 0; k < 16; k++) if (k % 4) { const a = k * 22.5 * Math.PI / 180; add('circle', { cx: Math.sin(a) * 104, cy: -Math.cos(a) * 104, r: k % 2 ? 3 : 4.4, fill: k % 2 ? '#d6283b' : '#f3b93f' }, 'dr-wreath'); }
    const aim = e => { const r = svg.getBoundingClientRect(); needle(Math.atan2(e.clientX - r.left - r.width / 2, -(e.clientY - r.top - r.height / 2)) * 180 / Math.PI); };
    const wrap = $('dr-wrap');
    wrap.addEventListener('pointerdown', e => { if (!g || !g.open) return; dragging = true; try { wrap.setPointerCapture(e.pointerId); } catch {} aim(e); e.preventDefault(); });
    wrap.addEventListener('pointermove', e => { if (dragging) aim(e); });
    ['pointerup', 'pointercancel'].forEach(t => wrap.addEventListener(t, () => { dragging = false; }));
    wrap.addEventListener('keydown', e => { const s = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: -10, ArrowUp: 10 }[e.key]; if (s && g && g.open) { needle(Math.round(deg) + s); e.preventDefault(); } });
    $('dr-lock').onclick = lock;
  });
  return { start, stop, rows };
})();
