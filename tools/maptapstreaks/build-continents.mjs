// Builds maptapstreaks/continents.json for Map Tap Streaks' hard mode:
//   regions:   { Africa: Polygon|MultiPolygon, … } — a partition of the whole globe,
//              land plus the ocean nearest to it, so hiding one doesn't trace its coastline
//   countries: { 'Display name': ['Continent', …] } — what to hide for each target
//
// How: label a 0.5° grid with each country's continent, spread the labels over
// the oceans by nearest distance (Dijkstra on the sphere), then contour each label.
//
//   npm i d3-geo d3-contour topojson-client world-atlas@2   (in a scratch dir; copy this script there)
//   node build-continents.mjs path/to/maptapstreaks/index.html path/to/maptapstreaks/continents.json
import fs from 'fs';
import * as d3 from 'd3-geo';
import { contours } from 'd3-contour';
import * as topojson from 'topojson-client';

const CONTINENTS = {
  'Africa': ['Algeria', 'Egypt', 'Libya', 'South Africa', 'Madagascar', 'Ethiopia', 'DR Congo', 'Sudan', 'Chad', 'Niger',
    'Mali', 'Angola', 'Nigeria', 'Mauritania', 'Namibia', 'Botswana', 'Zambia', 'Zimbabwe', 'Mozambique', 'Tanzania',
    'Kenya', 'Somalia', 'South Sudan', 'Central African Republic', 'Cameroon', 'Gabon', 'Republic of the Congo', 'Morocco',
    'Tunisia', 'Ghana', 'Ivory Coast', 'Senegal', 'Guinea', 'Burkina Faso', 'Uganda', 'Malawi', 'Eritrea', 'Gambia',
    'Guinea-Bissau', 'Sierra Leone', 'Liberia', 'Togo', 'Benin', 'Equatorial Guinea', 'São Tomé and Príncipe', 'Cape Verde',
    'Rwanda', 'Burundi', 'Djibouti', 'Eswatini', 'Lesotho', 'Comoros', 'Mauritius', 'Seychelles'],
  'Europe': ['United Kingdom', 'France', 'Spain', 'Italy', 'Germany', 'Ukraine', 'Sweden', 'Norway', 'Iceland', 'Finland',
    'Poland', 'Romania', 'Belarus', 'Greece', 'Portugal', 'Austria', 'Switzerland', 'Ireland', 'Netherlands', 'Belgium',
    'Czechia', 'Hungary', 'Bulgaria', 'Denmark', 'Estonia', 'Latvia', 'Lithuania', 'Serbia', 'Croatia', 'Andorra', 'Monaco',
    'Liechtenstein', 'San Marino', 'Vatican City', 'Malta', 'Luxembourg', 'Slovenia', 'Slovakia', 'Bosnia and Herzegovina',
    'Montenegro', 'Albania', 'North Macedonia', 'Kosovo', 'Moldova'],
  'Asia': ['China', 'India', 'Kazakhstan', 'Saudi Arabia', 'Indonesia', 'Iran', 'Mongolia', 'Japan', 'Turkey', 'Pakistan',
    'Sri Lanka', 'Thailand', 'Philippines', 'Afghanistan', 'Iraq', 'Myanmar', 'Vietnam', 'Laos', 'Cambodia', 'Malaysia',
    'Bangladesh', 'Nepal', 'North Korea', 'South Korea', 'Taiwan', 'Uzbekistan', 'Turkmenistan', 'Kyrgyzstan', 'Tajikistan',
    'Oman', 'Yemen', 'Syria', 'Jordan', 'United Arab Emirates', 'Israel', 'Azerbaijan', 'Georgia', 'Armenia', 'Cyprus',
    'Lebanon', 'Palestine', 'Kuwait', 'Qatar', 'Bahrain', 'Bhutan', 'Brunei', 'Singapore', 'Timor-Leste', 'Maldives'],
  'North America': ['United States', 'Canada', 'Mexico', 'Cuba', 'Panama', 'Nicaragua', 'Honduras', 'Guatemala',
    'Dominican Republic', 'Jamaica', 'Haiti', 'Belize', 'El Salvador', 'Costa Rica', 'Bahamas', 'Barbados',
    'Trinidad and Tobago', 'Grenada', 'Saint Lucia', 'Saint Vincent and the Grenadines', 'Antigua and Barbuda', 'Dominica',
    'Saint Kitts and Nevis'],
  'South America': ['Brazil', 'Argentina', 'Chile', 'Peru', 'Colombia', 'Venezuela', 'Bolivia', 'Paraguay', 'Uruguay',
    'Ecuador', 'Guyana', 'Suriname'],
  'Oceania': ['Australia', 'New Zealand', 'Papua New Guinea', 'Fiji', 'Solomon Islands', 'Vanuatu', 'Samoa', 'Tonga',
    'Kiribati', 'Nauru', 'Palau', 'Marshall Islands', 'Micronesia'],
};
const NAMES = Object.keys(CONTINENTS).concat('Antarctica');
// Russia straddles two: west of the Urals is Europe
const SPLIT = { 'Russia': (lon) => (lon >= 60 || lon < -100) ? 'Asia' : 'Europe' };
const TARGET_EXTRA = { 'Russia': ['Europe', 'Asia'] };
// Non-target land that should seed a continent (everything else is filled by distance)
const SEED_OTHER = { 'Greenland': 'North America', 'Antarctica': 'Antarctica', 'W. Sahara': 'Africa',
  'Puerto Rico': 'North America', 'Falkland Is.': 'South America', 'New Caledonia': 'Oceania' };
// Only these parts of a country seed its continent (overseas territories are filled by distance instead)
const KEEP_PART = {
  'France': ([x, y]) => x > -6 && x < 10 && y > 41 && y < 52,
  'Netherlands': ([, y]) => y > 50,
  'Spain': ([, y]) => y > 35,
  'Portugal': ([x]) => x > -10,
  'Norway': ([, y]) => y < 75,
};

const [htmlPath, outPath] = process.argv.slice(2);
const html = fs.readFileSync(htmlPath, 'utf8');
const list = html.match(/const COUNTRIES = \[([\s\S]*?)\]\.map/)[1];
const targets = [...list.matchAll(/\[(?:'([^']+)'|"([^"]+)"), '([EMH])'(?:, (?:'([^']+)'|"([^"]+)"))?\]/g)]
  .map(m => ({ name: m[1] || m[2], atlas: m[4] || m[5] || m[1] || m[2] }));

const contOf = {};
for (const [k, names] of Object.entries(CONTINENTS)) names.forEach(n => { if (contOf[n]) throw new Error('dup ' + n); contOf[n] = k; });
const missing = targets.filter(t => !contOf[t.name] && !SPLIT[t.name]).map(t => t.name);
if (missing.length) throw new Error('No continent for: ' + missing.join(', '));

const topo = JSON.parse(fs.readFileSync('node_modules/world-atlas/countries-50m.json'));
const byName = {};
topojson.feature(topo, topo.objects.countries).features.forEach(f => byName[f.properties.name] = f);

// ── grid ──
const RES = 0.5, W = 360 / RES, H = 180 / RES;
const label = new Int8Array(W * H).fill(-1);
const lonOf = i => -180 + (i + 0.5) * RES, latOf = j => 90 - (j + 0.5) * RES;
const cellOf = ([x, y]) => {
  const i = Math.min(W - 1, Math.max(0, Math.floor((x + 180) / RES)));
  const j = Math.min(H - 1, Math.max(0, Math.floor((90 - y) / RES)));
  return j * W + i;
};

function seed(feature, contFn, keep) {
  const g = feature.geometry;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  for (const p of polys) {
    const poly = { type: 'Polygon', coordinates: p };
    const c = d3.geoCentroid(poly);
    if (keep && !keep(c)) continue;
    const [[w, s], [e, n]] = d3.geoBounds(poly);
    const lons = w <= e ? [[w, e]] : [[w, 180], [-180, e]];
    let any = false;
    for (const [a, b] of lons) {
      for (let x = Math.floor((a + 180) / RES); x <= Math.min(W - 1, Math.floor((b + 180) / RES)); x++) {
        for (let y = Math.max(0, Math.floor((90 - n) / RES)); y <= Math.min(H - 1, Math.floor((90 - s) / RES)); y++) {
          const lon = lonOf(x), lat = latOf(y);
          if (d3.geoContains(poly, [lon, lat])) { label[y * W + x] = NAMES.indexOf(contFn(lon)); any = true; }
        }
      }
    }
    if (!any) label[cellOf(c)] = NAMES.indexOf(contFn(c[0])); // islands smaller than a cell
  }
}

for (const t of targets) {
  const f = byName[t.atlas];
  if (!f) { console.warn('no atlas shape', t.name); continue; }
  seed(f, SPLIT[t.name] || (() => contOf[t.name]), KEEP_PART[t.atlas]);
}
for (const [n, k] of Object.entries(SEED_OTHER)) if (byName[n]) seed(byName[n], () => k);

// ── spread labels over everything else by great-circle distance ──
const dist = new Float64Array(W * H).fill(Infinity);
const heap = []; // [d, idx]
const push = (d, i) => { heap.push([d, i]); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
for (let i = 0; i < W * H; i++) if (label[i] >= 0) { dist[i] = 0; push(0, i); }
while (heap.length) {
  const [d, idx] = pop();
  if (d > dist[idx]) continue;
  const x = idx % W, y = (idx / W) | 0, here = [lonOf(x), latOf(y)];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    const ny = y + dy; if (ny < 0 || ny >= H) continue;
    const nx = (x + dx + W) % W, n = ny * W + nx;
    const nd = d + d3.geoDistance(here, [lonOf(nx), latOf(ny)]);
    if (nd < dist[n]) { dist[n] = nd; label[n] = label[idx]; push(nd, n); }
  }
}

// ── contour each continent; pad columns with wrapped values so regions overlap at ±180 ──
const PAD = 4, PW = W + 2 * PAD;
const rd = v => Math.round(v * 100) / 100;
function simplify(ring, tol) { // Douglas–Peucker
  if (ring.length < 5) return ring;
  const keep = new Uint8Array(ring.length); keep[0] = keep[ring.length - 1] = 1;
  const stack = [[0, ring.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let best = -1, bi = -1;
    const [x1, y1] = ring[a], [x2, y2] = ring[b], L = Math.hypot(x2 - x1, y2 - y1) || 1e-9;
    for (let k = a + 1; k < b; k++) {
      const d = Math.abs((x2 - x1) * (y1 - ring[k][1]) - (x1 - ring[k][0]) * (y2 - y1)) / L;
      if (d > best) { best = d; bi = k; }
    }
    if (best > tol) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  return ring.filter((_, k) => keep[k]);
}
const regions = {};
NAMES.forEach((name, k) => {
  const vals = new Float64Array(PW * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < PW; x++) vals[y * PW + x] = label[y * W + ((x - PAD + W) % W)] === k ? 1 : 0;
  const [mp] = contours().size([PW, H]).thresholds([0.5])(vals);
  const polys = mp.coordinates.map(poly => poly.map(ring => {
    const pts = ring.map(([x, y]) => [-180 + (x - PAD) * RES, Math.max(-89.9, Math.min(89.9, 90 - y * RES))]);
    // closed ring: split at the point farthest from the start so neither half is degenerate
    let m = 0, far = -1;
    pts.forEach((q, k) => { const d = Math.hypot(q[0] - pts[0][0], q[1] - pts[0][1]); if (d > far) { far = d; m = k; } });
    const r = simplify(pts.slice(0, m + 1), 0.25).concat(simplify(pts.slice(m), 0.25).slice(1));
    return r.map(([x, y]) => [rd(x), rd(y)]);
  }).filter(r => r.length >= 4)).filter(p => p.length);
  // d3-contour rings are planar; MapLibre doesn't care about winding, so keep as-is
  regions[name] = { type: 'MultiPolygon', coordinates: polys };
  const n = polys.reduce((t, p) => t + p.reduce((u, r) => u + r.length, 0), 0);
  console.log(name.padEnd(14), 'polys', String(polys.length).padStart(3), 'vertices', n);
});

const countries = {};
for (const t of targets) countries[t.name] = TARGET_EXTRA[t.name] || [contOf[t.name]];
fs.writeFileSync(outPath, JSON.stringify({ regions, countries }));
console.log('wrote', outPath, fs.statSync(outPath).size, 'bytes');
