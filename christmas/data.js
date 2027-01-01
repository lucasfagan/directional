// Cousin Christmas Quiz — the data for all three games.
// First names only: never add birthdates, surnames or addresses here (this repo and page are public).

// Youngest → oldest. The order is the answer key for Outrank.
const COUSINS = [
  'Ava', 'Colin', 'Marisa', 'Sabrina', 'Margot', 'Drew', 'Hunter', 'Jade', 'Taylor', 'Curtis', 'Jack', 'Austin',
  'Emma', 'Addy', 'Lucas', 'Varun', 'Isabelle', 'Olivia', 'Joe', 'Eleanor', 'Nick', 'Bea', 'John',
];

// Map Tap: in playing order. [name, town (shown after the guess), lat, lon, note?]
const COLLEGES = [
  { name: 'Duke University',                  town: 'Durham, NC',            lat: 36.0014, lon: -78.9382 },
  { name: 'Southern Methodist University',    town: 'Dallas, TX',            lat: 32.8412, lon: -96.7845 },
  { name: 'George Washington University',     town: 'Washington, DC',        lat: 38.8997, lon: -77.0486 },
  { name: 'Middlebury College',               town: 'Middlebury, VT',        lat: 44.0085, lon: -73.1773 },
  { name: 'Rutgers–New Brunswick',            town: 'New Brunswick, NJ',     lat: 40.5008, lon: -74.4474 },
  { name: 'Rochester Institute of Technology', town: 'Rochester, NY',        lat: 43.0845, lon: -77.6749 },
  { name: 'Collège LaSalle',                  town: 'Montréal, Québec',      lat: 45.4917, lon: -73.5815 },
  { name: 'University of Delaware',           town: 'Newark, DE',            lat: 39.6780, lon: -75.7506 },
  { name: 'Wake Forest University',           town: 'Winston-Salem, NC',     lat: 36.1335, lon: -80.2773 },
  { name: 'Endicott College',                 town: 'Beverly, MA',           lat: 42.5519, lon: -70.8420 },
  { name: 'University of Maryland',           town: 'College Park, MD',      lat: 38.9869, lon: -76.9426 },
  { name: 'Hamilton College',                 town: 'Clinton, NY',           lat: 43.0528, lon: -75.4060 },
  { name: 'Providence College',               town: 'Providence, RI',        lat: 41.8443, lon: -71.4349 },
  { name: 'Dickinson College',                town: 'Carlisle, PA',          lat: 40.2028, lon: -77.1969 },
  { name: 'FDU Madison',                      town: 'Madison, NJ',           lat: 40.7760, lon: -74.4310, long: 'Fairleigh Dickinson University' },
];

// Directional: the 20 cousin places, each used once.
const PLACES = {
  disney:     { label: 'Disney World',               at: 'Orlando, FL',            em: '🏰', lat: 28.3852, lon: -81.5639 },
  papanene:   { label: "Papa and Nene's",            at: 'Ft. Lauderdale, FL',     em: '🌴', lat: 26.1224, lon: -80.1373 },
  stmartin:   { label: 'St. Martin villa',           at: 'St. Martin',             em: '🏖️', lat: 18.0708, lon: -63.0501 },
  obx:        { label: 'Outer Banks',                at: 'Duck, NC',               em: '🦆', lat: 36.1696, lon: -75.7552 },
  vermont:    { label: 'Vermont house',              at: 'Manchester, VT',         em: '🏡', lat: 43.1637, lon: -73.0723 },
  oakknoll:   { label: 'Oak Knoll School',           at: 'Summit, NJ',             em: '🏫', lat: 40.7157, lon: -74.3647 },
  mbs:        { label: 'Morristown Beard School',    at: 'Morristown, NJ',         em: '📚', lat: 40.8060, lon: -74.4555 },
  wburg:      { label: 'Colonial Williamsburg',      at: 'Williamsburg, VA',       em: '🎩', lat: 37.2707, lon: -76.7075 },
  mattdeb:    { label: "Matt and Deb's",             at: 'Rochester, NY',          em: '🏠', lat: 43.1566, lon: -77.6088 },
  nyc:        { label: 'NYC',                        at: 'New York City, NY',      em: '🗽', lat: 40.7128, lon: -74.0060 },
  spy:        { label: 'Spy Museum',                 at: 'Washington, DC',         em: '🕵️', lat: 38.8840, lon: -77.0257 },
  castaway:   { label: "Disney's Castaway Cay",      at: 'Castaway Cay, Bahamas',  em: '🚢', lat: 26.0833, lon: -77.5333 },
  woodshole:  { label: 'Woods Hole',                 at: 'Woods Hole, MA',         em: '🐳', lat: 41.5265, lon: -70.6731 },
  lauries:    { label: "Laurie's in Long Island",    at: 'Northport, NY',          em: '⛵', lat: 40.9009, lon: -73.3432 },
  weehawken:  { label: 'Birthday Hudson River cruise', at: 'Weehawken, NJ',        em: '🎂', lat: 40.7695, lon: -74.0204 },
  bromley:    { label: 'Bromley',                    at: 'Peru, VT',               em: '⛷️', lat: 43.2278, lon: -72.9385 },
  sixflags:   { label: 'Great Adventure',            at: 'Jackson, NJ',            em: '🎢', lat: 40.1373, lon: -74.4405 },
  sandyhook:  { label: 'Sandy Hook photo shoot',     at: 'Sandy Hook, NJ',         em: '📸', lat: 40.4600, lon: -74.0000 },
  norfolk:    { label: 'Norfolk',                    at: 'Norfolk, VA',            em: '⚓', lat: 36.8508, lon: -76.2859, note: 'overnight stay on the way to Outer Banks' },
  troy:       { label: "Troy, home of Ted's Fish Fry", at: 'Troy, NY',             em: '🐟', lat: 42.7284, lon: -73.6918 },
};
// Ten trips, all 200 miles or more, with the directions spread around the compass.
// Changing these after people have played means a new leaderboard row (GAMES.rows) and TRIPS_V.
const TRIPS_V = 2;
const TRIPS = [
  ['vermont', 'papanene'],
  ['mattdeb', 'troy'],
  ['sixflags', 'bromley'],
  ['castaway', 'disney'],
  ['woodshole', 'oakknoll'],
  ['obx', 'mbs'],
  ['weehawken', 'stmartin'],
  ['spy', 'nyc'],
  ['sandyhook', 'wburg'],
  ['norfolk', 'lauries'],
];

// Practice rounds for first-timers. Nothing here may come from the real games: no cousins, no cousin colleges, none of PLACES.
const DEMO = {
  outrank: { names: ['👶 Baby', '🎒 First grader', '🎧 Teenager', '👵 Grandma', '🎅 Santa'], seq: [0, 2, 1, 4, 3] }, // seq: the next youngest must always be one of the two cards
  map: [
    { name: 'Golden Gate Bridge', town: 'San Francisco, CA', lat: 37.8199, lon: -122.4783 },
    { name: 'Las Vegas',          town: 'Nevada',            lat: 36.1147, lon: -115.1728 },
  ],
  dir: [
    [{ label: 'Los Angeles', at: 'California', em: '🎬', lat: 34.0522, lon: -118.2437 }, { label: 'Atlanta', at: 'Georgia', em: '🍑', lat: 33.7490, lon: -84.3880 }],
    [{ label: 'Atlanta', at: 'Georgia', em: '🍑', lat: 33.7490, lon: -84.3880 }, { label: 'Seattle', at: 'Washington State', em: '☕', lat: 47.6062, lon: -122.3321 }],
  ],
};

// Scoring
const PTS_OUTRANK = 3;                                   // per right pick
const MAP_TIERS = [[30, 4], [75, 3], [150, 2], [300, 1]]; // within this many miles → points
const DIR_TIERS = [[5, 5], [14, 4], [24, 3], [34, 2], [44, 1]]; // within this many degrees → points
const tierPts = (tiers, v) => (tiers.find(([max]) => v <= max) || [0, 0])[1];

// rows: leaderboard row numbers, current one first. Older ones only count until that person plays the new version.
const GAMES = [
  { id: 'outrank', n: 1, rows: [1], name: 'Outrank',     em: '🎄', tag: 'Trim the tree from the youngest cousin to the oldest.',   how: `${COUSINS.length - 1} picks, 3 points each`,        max: (COUSINS.length - 1) * PTS_OUTRANK },
  { id: 'map',     n: 2, rows: [2], name: 'Map Tap',     em: '🎁', tag: 'Drop a present on every cousin college.',                 how: `${COLLEGES.length} colleges, up to 4 points each`, max: COLLEGES.length * 4 },
  { id: 'dir',     n: 3, rows: [4, 3], name: 'Directional', em: '🧭', tag: 'Point the sleigh from one cousin place to another.',      how: `${TRIPS.length} trips, up to 5 points each`,       max: TRIPS.length * 5 },
];
// What the screens around a practice round say: its size, the recap, and what the real game is.
const HOWTO = {
  outrank: { size: `${DEMO.outrank.names.length - 1} easy picks`, real: `Now do it with all ${COUSINS.length} cousins.`,
    steps: ['Two names come up. Tap the <b>younger</b> one.', 'They go on the tree. Youngest at the bottom, oldest at the top.', 'The other name stays, and someone new steps in.'] },
  map: { size: `${DEMO.map.length} easy places`, real: `Now find the ${COLLEGES.length} colleges the cousins picked.`,
    steps: ['Read the name at the top.', 'Zoom in with two fingers or the <b>+</b> button. Drag the map to move around.', 'Tap once where you think it is. Closer means more points.'] },
  dir: { size: `${DEMO.dir.length} easy trips`, real: `Now try ${TRIPS.length} trips between places the cousins know.`,
    steps: ['See where the trip starts and where it ends.', 'Drag the red nose to point that way. Up is north, right is east.', 'Tap <b>Lock it in</b>. Closer means more points.'] },
};
const TOTAL_MAX = GAMES.reduce((t, g) => t + g.max, 0);

if (typeof module !== 'undefined') module.exports = { COUSINS, COLLEGES, PLACES, TRIPS, GAMES, DEMO, HOWTO, TOTAL_MAX, MAP_TIERS, DIR_TIERS, tierPts };
