// Round 2 · Map Tap, maptap.gg style: one tap is your guess, the sleigh flies to the real spot, closer = more points.
// The globe is the Map Tap Streaks one (MapLibre + NASA Blue Marble + Sentinel-2), locked to the lower 48 + southern Canada.
PLAY.map = (() => {
  const SAT = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg';
  const HIRES = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg';
  const BOUNDS = [[-125, 24.3], [-66.9, 49.5]], MAX_BOUNDS = [[-150, 8], [-40, 64]];
  const LINES = {
    4: ['Right down the chimney!', 'Special delivery!', 'The elves are cheering.'],
    3: ['Landed on the roof next door.', 'So close you can smell the cookies.', 'Nice flying.'],
    2: ['Right region, wrong chimney.', 'The mail carrier can take it from here.', 'Not bad for flying at night.'],
    1: ['It will arrive by New Year’s.', 'Rudolph took a detour.', 'A for effort, one for points.'],
    0: ['Return to sender.', 'Somebody else is getting a very nice present.', 'The sleigh needs a new GPS.'],
  };
  let map = null, ready = null, g = null, markers = [], anim = 0;

  const fc = features => ({ type: 'FeatureCollection', features });
  const demo = () => !!(g && g.run.demo);
  const list = () => demo() ? DEMO.map : COLLEGES;
  const milesOff = (log, i) => Geo.miles({ lon: log[i][0], lat: log[i][1] }, list()[i]);
  const pts = mi => tierPts(MAP_TIERS, mi);
  const total = log => log.reduce((t, _, i) => t + pts(milesOff(log, i)), 0);
  const fmtMi = mi => mi < 1 ? 'less than a mile' : `${Math.round(mi).toLocaleString('en-US')} mile${Math.round(mi) === 1 ? '' : 's'}`;

  function init() {
    if (ready) return ready;
    ready = (async () => {
      const line = (id, source, paint, extra) => ({ id, type: 'line', source, layout: { 'line-join': 'round', 'line-cap': 'butt' }, paint, ...extra });
      const src = () => ({ type: 'geojson', data: fc([]) });
      map = new maplibregl.Map({
        container: 'map',
        style: {
          version: 8, projection: { type: 'globe' },
          sky: { 'atmosphere-blend': 0.8 },
          sources: {
            sat: { type: 'raster', tiles: [SAT], tileSize: 256, maxzoom: 8, attribution: 'Imagery © NASA Blue Marble via GIBS' },
            hires: { type: 'raster', tiles: [HIRES], tileSize: 256, minzoom: 6, maxzoom: 14, attribution: '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless</a> by EOX (Copernicus Sentinel data 2020)' },
            borders: src(), nations: src(), trail: src(),
          },
          layers: [
            { id: 'sat', type: 'raster', source: 'sat' },
            { id: 'hires', type: 'raster', source: 'hires', minzoom: 6, paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 6.5, 0, 8, 1] } },
            line('borders', 'borders', { 'line-color': '#fff', 'line-opacity': 0.75, 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.7, 6, 1.5, 9, 2.2] }),
            line('nations', 'nations', { 'line-color': '#ffd97a', 'line-opacity': 0.95, 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 1.2, 6, 2.4, 9, 3.2] }),
            line('trail-w', 'trail', { 'line-color': '#fff', 'line-width': 5 }),
            line('trail-r', 'trail', { 'line-color': '#d6283b', 'line-width': 5, 'line-dasharray': [1, 1] }), // candy cane
          ],
        },
        center: [-96, 37.6], zoom: 2.5, maxZoom: 10,
        dragRotate: false, pitchWithRotate: false, touchPitch: false, maxPitch: 0,
        doubleClickZoom: false, // a tap is a guess, so a double tap must not be a gesture
        attributionControl: false,
      });
      map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation();
      map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
      map.on('click', onTap);
      let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (g && g.open) home(0); }, 200); });
      await new Promise(res => map.once('load', res));
      const a = document.querySelector('.maplibregl-ctrl-attrib');
      if (a) { a.classList.remove('maplibregl-compact-show'); a.removeAttribute('open'); }
      const geo = await Geo.load();
      map.getSource('borders').setData(fc([geo.states, geo.provinces].map(geometry => ({ type: 'Feature', properties: {}, geometry }))));
      map.getSource('nations').setData({ type: 'Feature', properties: {}, geometry: geo.countries });
    })();
    ready.catch(() => { ready = null; if (map) { map.remove(); map = null; } });
    return ready;
  }

  const pad = () => ({ top: $('mp-top').offsetHeight + 24, bottom: 40, left: innerWidth > 700 ? 16 : 0, right: innerWidth > 700 ? 16 : 0 });
  function home(ms = 900) {
    map.setMaxBounds(null); map.setMinZoom(0);
    const cam = map.cameraForBounds(BOUNDS, { padding: pad() });
    const lock = () => { map.setMinZoom(Math.max(0, cam.zoom - 0.6)); map.setMaxBounds(MAX_BOUNDS); };
    if (!ms || CALM) { map.jumpTo(cam); lock(); }
    else { map.easeTo({ ...cam, duration: ms }); map.once('moveend', () => { if (g && g.open) lock(); }); }
  }
  function pin(html, cls, at) {
    const el = document.createElement('div');
    el.className = 'pin ' + cls; el.innerHTML = html;
    const m = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([at.lon, at.lat]).addTo(map);
    markers.push(m);
    return m;
  }
  function clear() {
    cancelAnimationFrame(anim);
    markers.forEach(m => m.remove()); markers = [];
    if (map && map.getSource('trail')) map.getSource('trail').setData(fc([]));
  }

  async function start(run) {
    const mine = g = { run, open: false };
    $('mp-card').hidden = true;
    $('mp-load').hidden = false;
    prompt();
    $('mp-load').innerHTML = '<p>Harnessing the reindeer…</p>';
    try { await init(); } catch {
      if (g === mine) { $('mp-load').innerHTML = '<p>The map could not load. Check your connection.</p><button class="btn red">Try again</button>'; $('mp-load').querySelector('button').onclick = () => start(run); }
      return;
    }
    if (g !== mine) return;
    $('mp-load').hidden = true;
    map.resize(); clear();
    if (run.log.length >= list().length) { finishGame(total(run.log)); return; }
    g.open = true;
    home(0);
    if (run.demo) ring();
  }
  function ring() { // practice: shows where to tap the first time
    const el = document.createElement('div');
    el.className = 'ring'; el.innerHTML = '<i></i>';
    markers.push(new maplibregl.Marker({ element: el }).setLngLat([DEMO.map[0].lon, DEMO.map[0].lat]).addTo(map));
  }
  function stop() { g = null; clear(); }

  function prompt() {
    const i = Math.min(g.run.log.length, list().length - 1), c = list()[i];
    $('mp-name').textContent = c.name;
    $('mp-long').textContent = c.long ? `(${c.long})` : '';
    $('mp-step').textContent = `Present ${i + 1} of ${list().length}`;
    $('mp-pts').textContent = `${total(g.run.log)} pts`;
    coach('mp-coach', !demo() ? '' : i ? 'Your turn, no circle. <b>Zoom in</b> with two fingers or the + button, and <b>drag the map</b> to move around. Then tap the spot. Your first tap is your answer.'
      : 'It’s in San Francisco, on the West Coast. <b>Tap inside the flashing circle</b> to drop a present there.');
    $('mp-tip').textContent = demo() ? '' : i === 0 ? 'Zoom in first if you like. One tap is your final answer.' : 'Tap where it is';
  }

  function onTap(e) {
    if (!g || !g.open) return;
    const back = map.project(e.lngLat); // a tap in outer space unprojects to the globe's edge
    if (Math.hypot(back.x - e.point.x, back.y - e.point.y) > 4) return;
    guess({ lon: e.lngLat.lng, lat: e.lngLat.lat });
  }

  async function guess(at) {
    const mine = g, i = g.run.log.length, c = list()[i];
    g.open = false;
    clear(); // the practice circle
    coach('mp-coach', '');
    logAnswer([+at.lon.toFixed(4), +at.lat.toFixed(4)]);
    const mi = milesOff(g.run.log, i), p = pts(mi);
    sfx.ok();
    pin('<span>🎁</span>', 'drop', at);
    $('mp-tip').textContent = '';
    map.setMaxBounds(null); map.setMinZoom(0);
    const b = new maplibregl.LngLatBounds([Math.min(at.lon, c.lon), Math.min(at.lat, c.lat)], [Math.max(at.lon, c.lon), Math.max(at.lat, c.lat)]);
    const bottom = (innerWidth > 700 ? 220 : 250) + (demo() ? 30 : 0); // clear of the score card
    const top = Math.min($('mp-top').getBoundingClientRect().bottom + 66, innerHeight - bottom - 90); // the tree and its label stay below the title box
    map.fitBounds(b, { padding: { top, bottom, left: 86, right: 86 }, maxZoom: Math.max(6.2, Math.min(8, map.getZoom())), duration: CALM ? 0 : 900 });
    await sleep(CALM ? 50 : 950);
    if (g !== mine) return;
    if (mi > 2 && !CALM) await fly(at, c, Math.min(1600, 700 + mi * 1.2));
    if (g !== mine) return;
    map.getSource('trail').setData(arc(at, c, 1));
    pin(`<em>${esc(c.name)}</em><span>🎄</span>`, 'tree', c);
    if (p >= 3) sfx.good(); else if (p) sfx.ok(); else sfx.bad();
    if (p === 4) confetti(700);
    $('mp-pts').textContent = `${total(g.run.log)} pts`;
    $('mp-got').textContent = `+${p}`;
    $('mp-got').className = 'got p' + p;
    $('mp-off').textContent = `${fmtMi(mi)} away`;
    $('mp-line').textContent = pickOne(LINES[p]);
    $('mp-at').textContent = c.town;
    const last = g.run.log.length >= list().length, [[near, most]] = MAP_TIERS;
    coach('mp-coach2', !demo() ? '' : i ? `The real game works just like this, with ${COLLEGES.length} colleges.`
      : `The 🎁 is your tap and the 🎄 is the real spot. Within ${near} miles gets all ${most} points.${p < most ? ' Zooming in first helps.' : ''}`);
    $('mp-next').textContent = demo() ? (last ? 'Finish practice' : 'Try one on your own') : last ? 'See results' : 'Next college';
    $('mp-next').onclick = () => {
      if (g !== mine) return;
      if (last) { finishGame(total(g.run.log)); return; }
      $('mp-card').hidden = true; clear(); prompt(); g.open = true; home();
    };
    $('mp-card').hidden = false;
  }

  function arc(a, b, k) {
    const f = d3.geoInterpolate([a.lon, a.lat], [b.lon, b.lat]);
    return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: d3.range(0, 41).map(j => f(j / 40 * k)) } };
  }
  function fly(a, b, ms) {
    sfx.fly(ms);
    const f = d3.geoInterpolate([a.lon, a.lat], [b.lon, b.lat]);
    const el = document.createElement('div');
    el.className = 'sleigh';
    el.innerHTML = `<div class="${b.lon > a.lon ? 'east' : ''}">🦌🦌🛷</div>`; // the emoji face left
    const m = new maplibregl.Marker({ element: el }).setLngLat([a.lon, a.lat]).addTo(map);
    markers.push(m);
    return new Promise(res => {
      const t0 = performance.now(), mine = g;
      const step = now => {
        if (g !== mine) return res();
        const t = Math.min(1, Math.max(0, now - t0) / ms), k = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
        m.setLngLat(f(k));
        map.getSource('trail').setData(arc(a, b, Math.max(0.001, k)));
        if (t < 1) anim = requestAnimationFrame(step); else { m.remove(); res(); }
      };
      anim = requestAnimationFrame(step);
      setTimeout(res, ms + 1500); // a background tab gets no frames
    });
  }

  function rows(log) {
    return `<ul class="rows">${COLLEGES.map((c, i) => {
      const mi = milesOff(log, i), p = pts(mi);
      return `<li><span class="dot p${p}">${p}</span><span class="t">${esc(c.name)}<small>${esc(c.town)}</small></span><span class="v">${Math.round(mi).toLocaleString('en-US')} mi</span></li>`;
    }).join('')}</ul><p class="quiet">${MAP_TIERS.map(([m, p]) => `${p} pt${p > 1 ? 's' : ''} within ${m} mi`).join(' · ')}</p>`;
  }
  return { start, stop, rows };
})();
