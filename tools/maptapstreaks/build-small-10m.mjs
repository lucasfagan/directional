// Builds maptapstreaks/small-10m.json: 1:10m outlines for microstates and island
// nations, whose 1:50m shapes drop islands (Maldives, Seychelles, Kiribati, …).
// Map Tap Streaks uses these for hit-testing instead of the 1:50m shapes.
//
//   npm i d3-geo topojson-client world-atlas@2   (in a scratch dir; copy this script there and run it)
//   node build-small-10m.mjs path/to/maptapstreaks/index.html path/to/maptapstreaks/small-10m.json
import fs from 'fs'; import * as d3 from 'd3-geo'; import * as topojson from 'topojson-client';
const html = fs.readFileSync(process.argv[2], 'utf8');
const list = html.match(/const COUNTRIES = \[([\s\S]*?)\]\.map/)[1];
const atlasNames = [...list.matchAll(/\['([^']+|[^"]+)', '([EMH])'(?:, (?:'([^']+)'|"([^"]+)"))?\]/g)].map(m => m[3] || m[4] || m[1]);
const aliases = ['Somaliland','N. Cyprus','Åland','Hong Kong','Macao','Isle of Man','Jersey','Guernsey'];
const load = r => { const t = JSON.parse(fs.readFileSync(`node_modules/world-atlas/countries-${r}.json`)); const by = {}; t.objects.countries.geometries.forEach(g => by[g.properties.name] = topojson.feature(t, g)); return by; };
const m50 = load('50m'), m10 = load('10m');
const R2 = 6371 * 6371, area = g => d3.geoArea(g) * R2;
const r4 = ([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4];
// d3 wants clockwise exterior rings; flip any polygon that came out covering the rest of the globe
const fixPoly = p => { const g = { type: 'Polygon', coordinates: p }; return d3.geoArea(g) > 2 * Math.PI ? p.map(r => r.slice().reverse()) : p; };
const out = {};
for (const n of atlasNames) {
  // Vatican's 1:10m shape is degenerate; Cyprus merges with N. Cyprus, so it stays on 1:50m
  if (!m50[n] || area(m50[n]) >= 30000 || n === 'Vatican' || n === 'Cyprus') continue;
  const n50 = m50[n].geometry.type === 'Polygon' ? 1 : m50[n].geometry.coordinates.length;
  const f = m10[n]; if (!f) { console.warn('no 10m', n); continue; }
  const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).map(fixPoly)
    .map(p => p.map(r => r.map(r4)));
  const g = polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
  const a10 = area(g), a50 = area(m50[n]);
  if (a50 >= 3000 && polys.length <= n50 + 1) continue; // 1:50m is fine for mid-size mainland countries
  if (!(a10 > 0.5 && a10 < 3 * a50 + 500)) { console.warn('skip', n, a10, a50); continue; }
  out[n] = g;
  console.log(n.padEnd(24), a50.toFixed(0).padStart(6), '→', a10.toFixed(0).padStart(6), 'polys', polys.length);
}
fs.writeFileSync(process.argv[3], JSON.stringify(out));
console.log(Object.keys(out).length, 'countries', fs.statSync(process.argv[3]).size, 'bytes');
