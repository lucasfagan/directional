// Shared map data: country shapes (world-atlas), state outlines (Map Tap Streaks' file) and Canadian provinces.
const EARTH_MI = 3958.8;
const Geo = (() => {
  const get = url => fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
  let all = null;
  function load() {
    if (all) return all;
    all = Promise.all([
      get('https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json'),
      get('../maptapstreaks/us-states.json').catch(() => null),
      get('https://cdn.jsdelivr.net/npm/datamaps@0.5.9/src/js/data/can.topo.json').catch(() => null),
    ]).then(([world, us, can]) => {
      const inner = (t, o) => t ? topojson.mesh(t, o, (a, b) => a !== b) : { type: 'MultiLineString', coordinates: [] };
      return {
        // the detailed state shapes stand in for the world atlas's rough US coastline
        land: { type: 'FeatureCollection', features: [
          ...topojson.feature(world, world.objects.countries).features.filter(f => !us || f.properties.name !== 'United States of America'),
          ...(us ? topojson.feature(us, us.objects.states).features : []),
        ] },
        countries: inner(world, world.objects.countries),
        states: inner(us, us && us.objects.states),
        provinces: inner(can, can && can.objects.can),
      };
    });
    all.catch(() => { all = null; }); // let the next call try again
    return all;
  }
  const miles = (a, b) => d3.geoDistance([a.lon, a.lat], [b.lon, b.lat]) * EARTH_MI;
  return { load, miles };
})();
