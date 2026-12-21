// Builds maptapstreaks/us-states.json: the lower 48 states + DC as TopoJSON (lon/lat),
// for the US states mode. Alaska and Hawaii aren't targets and the map is locked to the
// lower 48, so they're left out (Alaska alone would triple the file). Source: Census Bureau cartographic boundary file, 1:500k
// (state outlines clipped to the shoreline, so the Great Lakes and bays are water).
//
//   curl -LO https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_us_state_500k.zip && unzip it
//   npm i shapefile topojson-server topojson-simplify topojson-client d3-geo   (in a scratch dir; copy this script there)
//   node build-us-states.mjs path/to/cb_2023_us_state_500k.shp path/to/maptapstreaks/us-states.json [minWeight=1e-8] [minIslandKm2=2]
import fs from 'fs';
import * as shapefile from 'shapefile';
import { topology } from 'topojson-server';
import { presimplify, simplify, sphericalTriangleArea, filter, filterWeight, sphericalRingArea } from 'topojson-simplify';
import * as topojson from 'topojson-client';
import * as d3 from 'd3-geo';

const [shp, outPath, w = '1e-8', minIslandKm2 = '2'] = process.argv.slice(2);
const KEEP = new Set(['01','04','05','06','08','09','10','11','12','13','16','17','18','19','20','21','22','23','24','25','26','27','28','29','30','31','32','33','34','35','36','37','38','39','40','41','42','44','45','46','47','48','49','50','51','53','54','55','56']);

const src = await shapefile.read(shp, shp.replace(/\.shp$/, '.dbf'));
const features = src.features.filter(f => KEEP.has(f.properties.STATEFP))
  .map(f => ({ type: 'Feature', properties: { name: f.properties.NAME }, geometry: f.geometry }));
console.log(features.length, 'features');

let topo = topology({ states: { type: 'FeatureCollection', features } }, 3e5); // ~20 m grid over the lower 48
topo = presimplify(topo, sphericalTriangleArea);
topo = simplify(topo, +w);
// drop islands under minIslandKm2 (taps there count as water, which has its own slack)
topo = filter(topo, filterWeight(topo, +minIslandKm2 / 6371 / 6371, sphericalRingArea));
fs.writeFileSync(outPath, JSON.stringify(topo));

const R2 = 6371 * 6371;
let pts = 0;
topojson.feature(topo, topo.objects.states).features.forEach(f => {
  const a = d3.geoArea(f.geometry) * R2;
  const g = f.geometry; const rings = g.type === 'Polygon' ? g.coordinates : g.coordinates.flat();
  pts += rings.reduce((t, r) => t + r.length, 0);
  if (a > 3e6 || a < 100) console.warn('suspicious area', f.properties.name, a);
});
console.log('points', pts, 'bytes', fs.statSync(outPath).size);
