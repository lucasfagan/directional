// Outrank categories. ARRAY ORDER IS THE DAILY ROTATION: day d plays
// CATEGORIES[d]. Only ever append — reordering changes past puzzles.
//
// Fields:
//   id       stable unique slug (used in seeds + history)
//   theme    geo | science | history | culture | words | food | sports
//   emoji    shown in the share text
//   title    category name;  q: the on-screen question (wrap the key word in *stars*)
//   pick     which value the question asks for: 'less' → the smaller value, 'more' → the larger.
//            The ladder is built bottom to top: the card you tap fills the next rung up,
//            so the bottom rung is the `pick` end and the top rung is the other end.
//   lo / hi  labels for the bottom and top of the ladder (e.g. 'Fewest people' / 'Most people')
//   fmt      how values are shown (see FORMATS in index.html)
//   unit     suffix for generic formats
//   minGap   absolute minimum gap between neighbours (years, degrees…);
//            otherwise neighbours must differ by minRatio (default 3%)
//   source   citation shown on the results screen;  url: link to it
//   items    [name, value, note?]  — 15–20 per category, no ties
//
// Run `node tools/outrank/validate.mjs` after every edit.

const CATEGORIES = [

// ─── Day 1 ─────────────────────────────────────────────────────────
{ id:'country-pop', theme:'geo', emoji:'🌍', title:'Countries by population',
  q:'Which country has *fewer* people?', pick:'less', lo:'Fewest people', hi:'Most people', fmt:'people',
  source:'UN World Population Prospects 2024 (2023 estimates)', url:'https://population.un.org/wpp/',
  items:[['Iceland',388000],['Jamaica',2840000],['Ireland',5200000],['Switzerland',8850000],['Sweden',10550000],
    ['Netherlands',18090000],['Australia',26440000],['Canada',39300000],['Argentina',45540000],['South Korea',51710000],
    ['United Kingdom',68680000],['Germany',84480000],['Egypt',114540000],['Japan',124370000],['Russia',145440000],
    ['Brazil',211140000],['Nigeria',227880000],['Indonesia',281190000],['United States',343480000],['India',1438070000]] },

// ─── Day 2 ─────────────────────────────────────────────────────────
{ id:'calories', theme:'food', emoji:'🍽️', title:'Foods by calories',
  q:'Which has *fewer* calories per 100 g?', pick:'less', lo:'Fewest calories', hi:'Most calories', fmt:'num', unit:'kcal / 100 g', minRatio:0.09,
  source:'USDA FoodData Central (SR Legacy)', url:'https://fdc.nal.usda.gov/',
  items:[['Cucumber',15],['Watermelon',30],['Apple',52],['Grapes',69],['Banana',89],
    ['White rice (cooked)',130],['Chicken breast (roasted)',165],['Salmon (cooked)',206],['White bread',266],
    ['Honey',304],['Cheddar cheese',403],['Potato chips',536],['Peanut butter',588],['Butter',717],['Olive oil',884]] },

// ─── Day 3 ─────────────────────────────────────────────────────────
{ id:'animal-mass', theme:'science', emoji:'🐘', title:'Animals by weight',
  q:'Which animal is *lighter*? (typical adult)', pick:'less', lo:'Lightest', hi:'Heaviest', fmt:'kg', minRatio:0.4,
  source:'Typical adult weights, Encyclopaedia Britannica & Smithsonian', url:'https://www.britannica.com/animal',
  items:[['Ruby-throated hummingbird',0.003],['House mouse',0.02],['Brown rat',0.35],['Chicken',2.5],['House cat',4.5],
    ['Beaver',20],['Gray wolf',40],['Giant panda',100],['Lion',190],['Polar bear',450],
    ['Giraffe',1200],['White rhinoceros',2300],['African bush elephant',6000],['Whale shark',19000],
    ['Humpback whale',30000],['Blue whale',150000]] },

// ─── Day 4 ─────────────────────────────────────────────────────────
{ id:'us-states-pop', theme:'geo', emoji:'🇺🇸', title:'US states by population',
  q:'Which state has *fewer* people?', pick:'less', lo:'Fewest people', hi:'Most people', fmt:'people',
  source:'US Census Bureau, 2020 Census', url:'https://www.census.gov/data/tables/2020/dec/2020-apportionment-data.html',
  items:[['Wyoming',576851],['Alaska',733391],['Delaware',989948],['Hawaii',1455271],['Idaho',1839106],
    ['New Mexico',2117522],['Nevada',3104614],['Connecticut',3605944],['Oregon',4237256],['Alabama',5024279],
    ['Colorado',5773714],['Tennessee',6910840],['Washington',7705281],['Virginia',8631393],['Michigan',10077331],
    ['Ohio',11799448],['New York',20201249],['Florida',21538187],['Texas',29145505],['California',39538223]] },

// ─── Day 5 ─────────────────────────────────────────────────────────
{ id:'speed', theme:'science', emoji:'⚡', title:'Things by speed',
  q:'Which is *slower*? (top speed)', pick:'less', lo:'Slowest', hi:'Fastest', fmt:'kmh', minRatio:0.1,
  source:'Guinness World Records, NASA & Encyclopaedia Britannica', url:'https://www.guinnessworldrecords.com/',
  items:[['Garden snail',0.05],['Three-toed sloth',0.24],['Usain Bolt (top speed)',44.7],['Greyhound',72],
    ['Cheetah',110],['Peregrine falcon (diving)',389],['Bugatti Chiron Super Sport (record)',490],
    ['Speed of sound (sea level)',1235],['Concorde (cruising)',2180],['SR-71 Blackbird',3540],
    ['International Space Station',27600],['Voyager 1',61000],['Earth orbiting the Sun',107000],
    ['Parker Solar Probe (record)',692000],['Light',1079252849]] },

// ─── Day 6 ─────────────────────────────────────────────────────────
{ id:'words-animals', theme:'words', emoji:'🔤', title:'Animal words by frequency',
  q:'Which word is *less* common in English?', pick:'less', lo:'Rarest', hi:'Most common', fmt:'permil', minRatio:0.15,
  source:'wordfreq 3.x (English: books, news, web, subtitles, social media)', url:'https://github.com/rspeer/wordfreq',
  items:[['okapi',0.071],['narwhal',0.191],['aardvark',0.245],['wombat',0.38],['armadillo',0.501],
    ['llama',0.891],['koala',1.10],['hippo',1.35],['giraffe',2.09],['zebra',2.51],
    ['kangaroo',3.16],['dolphin',4.68],['penguin',6.03],['frog',7.76],['whale',9.55],
    ['elephant',12.0],['sheep',15.5],['wolf',22.4],['cat',60.3],['dog',126]] },

// ─── Day 7 ─────────────────────────────────────────────────────────
{ id:'capitals-north', theme:'geo', emoji:'🧭', title:'World capitals by latitude',
  q:'Which capital is farther *south*?', pick:'less', lo:'Farthest south', hi:'Farthest north', fmt:'lat', minGap:0.75,
  source:'City coordinates (city centre)', url:'https://www.latlong.net/',
  items:[['Reykjavík',64.15],['Helsinki',60.17],['Moscow',55.76],['Dublin',53.35],['London',51.51],
    ['Paris',48.86],['Ottawa',45.42],['Rome',41.90],['Beijing',39.90],['Washington, D.C.',38.91],
    ['Seoul',37.57],['Tokyo',35.68],['Cairo',30.04],['New Delhi',28.61],['Mexico City',19.43],
    ['Bangkok',13.75],['Nairobi',-1.29],['Lima',-12.05],['Canberra',-35.28],['Wellington',-41.29]] },

// ─── Day 8 ─────────────────────────────────────────────────────────
{ id:'inventions', theme:'history', emoji:'💡', title:'Inventions',
  q:'Which was invented *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:2,
  source:'Encyclopaedia Britannica (dates of first working version)', url:'https://www.britannica.com/technology',
  items:[['Paper',105,'Cai Lun, China (c. AD 105)'],['Printing press',1440,'Gutenberg (c. 1440)'],['Telescope',1608],
    ['Steam engine',1712,'Newcomen'],['Hot-air balloon',1783,'Montgolfier brothers'],['Electric battery',1800,'Volta'],
    ['Photograph',1826,'Niépce'],['Electric telegraph',1837],['Telephone',1876,'Bell'],['Practical light bulb',1879,'Edison'],
    ['Gasoline automobile',1886,'Benz'],['Airplane',1903,'Wright brothers'],['Electronic television',1927,'Farnsworth'],
    ['Transistor',1947,'Bell Labs'],['Laser',1960,'Maiman'],['World Wide Web',1989,'Berners-Lee'],['iPhone',2007]] },

// ─── Day 9 ─────────────────────────────────────────────────────────
{ id:'novels', theme:'culture', emoji:'📚', title:'Novels',
  q:'Which was published *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:2,
  source:'Year of first publication', url:'https://www.britannica.com/art/novel',
  items:[['Don Quixote',1605],['Robinson Crusoe',1719],["Gulliver's Travels",1726],['Pride and Prejudice',1813],
    ['Frankenstein',1818],['Moby-Dick',1851],['A Tale of Two Cities',1859],['Crime and Punishment',1866],
    ['War and Peace',1869],['Adventures of Huckleberry Finn',1884],['Dracula',1897],['The Great Gatsby',1925],
    ['Brave New World',1932],['Nineteen Eighty-Four',1949],['The Catcher in the Rye',1951],
    ['To Kill a Mockingbird',1960],['One Hundred Years of Solitude',1967],['Beloved',1987],
    ["Harry Potter and the Philosopher's Stone",1997],['The Da Vinci Code',2003]] },

// ─── Day 10 ─────────────────────────────────────────────────────────
{ id:'mountains', theme:'geo', emoji:'🏔️', title:'Mountains by height',
  q:'Which peak is *lower*?', pick:'less', lo:'Lowest', hi:'Highest', fmt:'m', minRatio:0.025,
  source:'Elevation above sea level (national surveys; Everest per 2020 China–Nepal survey)', url:'https://www.peakbagger.com/',
  items:[['Table Mountain',1085,'South Africa'],['Ben Nevis',1345,'Scotland'],['Mount Washington',1917,'New Hampshire'],
    ['Mount Kosciuszko',2228,'Australia'],['Mount Olympus',2918,'Greece'],['Mount Fuji',3776,'Japan'],
    ['Mount Kinabalu',4095,'Malaysia'],['Pikes Peak',4302,'Colorado'],['Matterhorn',4478,'Switzerland/Italy'],
    ['Mont Blanc',4806,'France/Italy'],['Mount Kenya',5199,'Kenya'],['Mount Elbrus',5642,'Russia'],
    ['Kilimanjaro',5895,'Tanzania'],['Denali',6190,'Alaska'],['Aconcagua',6961,'Argentina'],
    ['Annapurna I',8091,'Nepal'],['K2',8611,'Pakistan/China'],['Mount Everest',8849,'Nepal/China']] },

// ─── Day 11 ─────────────────────────────────────────────────────────
{ id:'presidents', theme:'history', emoji:'🏛️', title:'US presidents',
  q:'Who was inaugurated *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:1,
  source:'Year of first inauguration — White House / National Archives', url:'https://www.whitehouse.gov/about-the-white-house/presidents/',
  items:[['George Washington',1789],['Thomas Jefferson',1801],['Andrew Jackson',1829],['James K. Polk',1845],
    ['Abraham Lincoln',1861],['Ulysses S. Grant',1869],['William McKinley',1897],['Theodore Roosevelt',1901],
    ['Woodrow Wilson',1913],['Franklin D. Roosevelt',1933],['Harry S. Truman',1945],['Dwight D. Eisenhower',1953],
    ['John F. Kennedy',1961],['Richard Nixon',1969],['Jimmy Carter',1977],['Ronald Reagan',1981],
    ['Bill Clinton',1993],['George W. Bush',2001],['Barack Obama',2009],['Joe Biden',2021]] },

// ─── Day 12 ─────────────────────────────────────────────────────────
{ id:'bodies-diameter', theme:'science', emoji:'🪐', title:'Solar System bodies by size',
  q:'Which is *smaller* across?', pick:'less', lo:'Smallest', hi:'Biggest', fmt:'km', minRatio:0.025,
  source:'NASA Planetary Fact Sheets (mean diameter)', url:'https://nssdc.gsfc.nasa.gov/planetary/factsheet/',
  items:[['Phobos',22.5,"Mars's larger moon"],['Enceladus',504,'moon of Saturn'],['Ceres',939,'dwarf planet'],
    ['Charon',1212,"Pluto's moon"],['Pluto',2377],['Triton',2707,'moon of Neptune'],['Europa',3122,'moon of Jupiter'],
    ['The Moon',3474],['Mercury',4879],['Titan',5150,'moon of Saturn'],['Mars',6779],['Venus',12104],
    ['Earth',12742],['Neptune',49244],['Uranus',50724],['Saturn',116460],['Jupiter',139820],['The Sun',1392700]] },

// ─── Day 13 ─────────────────────────────────────────────────────────
{ id:'country-area', theme:'geo', emoji:'🗺️', title:'Countries by area',
  q:'Which country is *smaller*?', pick:'less', lo:'Smallest', hi:'Biggest', fmt:'km2',
  source:'CIA World Factbook (total area)', url:'https://www.cia.gov/the-world-factbook/field/area/country-comparison/',
  items:[['Vatican City',0.44],['Monaco',2.02],['Liechtenstein',160],['Malta',316],['Luxembourg',2586],
    ['Jamaica',10991],['Belgium',30528],['Ireland',70273],['Greece',131957],['United Kingdom',243610],
    ['Japan',377915],['Spain',505370],['Turkey',783562],['Egypt',1001450],['Mongolia',1564116],
    ['Argentina',2780400],['Australia',7741220],['Brazil',8515770],['Canada',9984670],['Russia',17098242]] },

// ─── Day 14 ─────────────────────────────────────────────────────────
{ id:'consoles', theme:'culture', emoji:'🎮', title:'Game consoles',
  q:'Which came out *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:1,
  source:'First release anywhere (Japan or North America)', url:'https://en.wikipedia.org/wiki/List_of_home_video_game_consoles',
  items:[['Magnavox Odyssey',1972],['Atari 2600',1977],['Intellivision',1979],['NES (Famicom)',1983,'Japan; 1985 in North America'],
    ['Sega Genesis (Mega Drive)',1988,'Japan; 1989 in North America'],['Game Boy',1989],['Super Nintendo',1990,'Japan; 1991 in North America'],
    ['PlayStation',1994,'Japan; 1995 in North America'],['Nintendo 64',1996],['Sega Dreamcast',1998,'Japan; 1999 in North America'],
    ['PlayStation 2',2000],['Xbox',2001],['Nintendo DS',2004],['Xbox 360',2005],['Wii',2006],
    ['Nintendo 3DS',2011],['PlayStation 4',2013],['Nintendo Switch',2017],['PlayStation 5',2020],['Nintendo Switch 2',2025]] },

// ─── Day 15 ─────────────────────────────────────────────────────────
{ id:'landmarks', theme:'history', emoji:'🏰', title:'Landmarks',
  q:'Which was completed *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:2,
  source:'Completion dates, UNESCO & Encyclopaedia Britannica', url:'https://whc.unesco.org/en/list/',
  items:[['Great Pyramid of Giza',-2560,'approximate'],['Parthenon',-432],['Colosseum',80],['Hagia Sophia',537],
    ['Angkor Wat',1150,'approximate'],['Forbidden City',1420],['Machu Picchu',1450,'approximate'],
    ["St. Peter's Basilica",1626],['Taj Mahal',1653],['Big Ben (Elizabeth Tower)',1859],['Statue of Liberty',1886],
    ['Eiffel Tower',1889],['Empire State Building',1931],['Golden Gate Bridge',1937],['Sydney Opera House',1973],
    ['Burj Khalifa',2010]] },

// ─── Day 16 ─────────────────────────────────────────────────────────
{ id:'us-cities-west', theme:'geo', emoji:'🧭', title:'US cities by longitude',
  q:'Which city is farther *west*?', pick:'less', lo:'Farthest west', hi:'Farthest east', fmt:'lon', minGap:1,
  source:'City coordinates (city centre)', url:'https://www.latlong.net/',
  items:[['Honolulu',-157.86],['Anchorage',-149.90],['San Francisco',-122.42],['Reno',-119.81],['Los Angeles',-118.24],
    ['Boise',-116.20],['Las Vegas',-115.14],['Phoenix',-112.07],['Albuquerque',-106.65],['Denver',-104.99],
    ['Dallas',-96.80],['Houston',-95.37],['Minneapolis',-93.27],['New Orleans',-90.07],['Chicago',-87.63],
    ['Atlanta',-84.39],['Detroit',-83.05],['Miami',-80.19],['New York',-74.01],['Boston',-71.06]] },

// ─── Day 17 ─────────────────────────────────────────────────────────
{ id:'melting', theme:'science', emoji:'🔥', title:'Elements by melting point',
  q:'Which melts at a *lower* temperature?', pick:'less', lo:'Lowest melting point', hi:'Highest melting point', fmt:'degc', minGap:15,
  source:'CRC Handbook of Chemistry and Physics', url:'https://pubchem.ncbi.nlm.nih.gov/periodic-table/',
  items:[['Hydrogen',-259.16],['Nitrogen',-210.0],['Chlorine',-101.5],['Mercury',-38.83],['Bromine',-7.2],
    ['Gallium',29.76],['Sodium',97.79],['Tin',231.93],['Lead',327.46],['Zinc',419.53],
    ['Aluminum',660.32],['Silver',961.78],['Gold',1064.18],['Iron',1538],['Titanium',1668],
    ['Platinum',1768],['Chromium',1907],['Tungsten',3422]] },

// ─── Day 18 ─────────────────────────────────────────────────────────
{ id:'pixar', theme:'culture', emoji:'🎬', title:'Pixar films',
  q:'Which came out *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:1,
  source:'US theatrical release year', url:'https://www.pixar.com/feature-films-launch',
  items:[['Toy Story',1995],["A Bug's Life",1998],['Toy Story 2',1999],['Monsters, Inc.',2001],['Finding Nemo',2003],
    ['The Incredibles',2004],['Cars',2006],['Ratatouille',2007],['WALL-E',2008],['Up',2009],
    ['Toy Story 3',2010],['Brave',2012],['Inside Out',2015],['Coco',2017],['Toy Story 4',2019],
    ['Soul',2020],['Turning Red',2022],['Elemental',2023],['Inside Out 2',2024],['Elio',2025]] },

// ─── Day 19 ─────────────────────────────────────────────────────────
{ id:'islands', theme:'geo', emoji:'🏝️', title:'Islands by area',
  q:'Which island is *smaller*?', pick:'less', lo:'Smallest', hi:'Biggest', fmt:'km2', minRatio:0.05,
  source:'Island areas, UNEP Island Directory & national statistics', url:'https://islands.unep.ch/',
  items:[['Manhattan',59],['Malta',246],['Isle of Man',572],['Oʻahu',1545],['Long Island',3629],
    ['Bali',5780],['Crete',8450],['Jamaica',10991],['Sicily',25711],['Sri Lanka',65610],
    ['Ireland',84421],['Java',128297],['Great Britain',209331],['Honshu',227960],['Sumatra',443066],
    ['Madagascar',587041],['Borneo',748168],['New Guinea',785753],['Greenland',2130800]] },

// ─── Day 20 ─────────────────────────────────────────────────────────
{ id:'words-colors', theme:'words', emoji:'🎨', title:'Color words by frequency',
  q:'Which word is *less* common in English?', pick:'less', lo:'Rarest', hi:'Most common', fmt:'permil', minRatio:0.15,
  source:'wordfreq 3.x (English: books, news, web, subtitles, social media)', url:'https://github.com/rspeer/wordfreq',
  items:[['periwinkle',0.245],['taupe',0.347],['cyan',0.513],['magenta',1.05],['teal',1.78],
    ['maroon',2.24],['burgundy',2.88],['scarlet',4.37],['violet',6.92],['purple',20.9],
    ['pink',33.1],['orange',41.7],['yellow',49.0],['silver',64.6],['brown',102],
    ['blue',135],['red',209],['white',324]] },

// ─── Day 21 ─────────────────────────────────────────────────────────
{ id:'famous-born', theme:'history', emoji:'👤', title:'Famous people',
  q:'Who was born *first*?', pick:'less', lo:'Born earliest', hi:'Born latest', fmt:'year', minGap:1,
  source:'Birth years, Encyclopaedia Britannica', url:'https://www.britannica.com/',
  items:[['Confucius',-551],['Alexander the Great',-356],['Julius Caesar',-100],['Charlemagne',747,'approximate'],
    ['Genghis Khan',1162,'approximate'],['Marco Polo',1254],['Joan of Arc',1412],['William Shakespeare',1564],
    ['Wolfgang Amadeus Mozart',1756],['Napoleon Bonaparte',1769],['Abraham Lincoln',1809],['Queen Victoria',1819],
    ['Mahatma Gandhi',1869],['Winston Churchill',1874],['Martin Luther King Jr.',1929],['Elvis Presley',1935],
    ['Michael Jordan',1963],['Taylor Swift',1989]] },

// ─── Day 22 ─────────────────────────────────────────────────────────
{ id:'euro-capitals-east', theme:'geo', emoji:'🧭', title:'European capitals by longitude',
  q:'Which capital is farther *west*?', pick:'less', lo:'Farthest west', hi:'Farthest east', fmt:'lon', minGap:1,
  source:'City coordinates (city centre)', url:'https://www.latlong.net/',
  items:[['Reykjavík',-21.94],['Lisbon',-9.14],['Dublin',-6.26],['Madrid',-3.70],['London',-0.13],
    ['Paris',2.35],['Amsterdam',4.90],['Oslo',10.75],['Copenhagen',12.57],['Prague',14.42],
    ['Vienna',16.37],['Stockholm',18.07],['Belgrade',20.46],['Athens',23.73],['Helsinki',24.94],
    ['Bucharest',26.10],['Minsk',27.56],['Kyiv',30.52],['Moscow',37.62]] },

// ─── Day 23 ─────────────────────────────────────────────────────────
{ id:'tv-shows', theme:'culture', emoji:'📺', title:'TV shows',
  q:'Which premiered *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:1,
  source:'Original premiere year', url:'https://www.imdb.com/',
  items:[['I Love Lucy',1951],['The Twilight Zone',1959],['Star Trek',1966],['Sesame Street',1969],['M*A*S*H',1972],
    ['Saturday Night Live',1975],['Cheers',1982],['The Simpsons',1989],['Friends',1994],['The Sopranos',1999],
    ['The Wire',2002],['Lost',2004],['The Office (US)',2005],['Mad Men',2007],['Breaking Bad',2008],
    ['Game of Thrones',2011],['Stranger Things',2016],['Squid Game',2021],['The Last of Us',2023]] },

// ─── Day 24 ─────────────────────────────────────────────────────────
{ id:'sports-events', theme:'sports', emoji:'🏆', title:'Sporting events',
  q:'Which was first held *earlier*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:1,
  source:'Year first held, official event histories', url:'https://www.britannica.com/sports',
  items:[["America's Cup",1851],['FA Cup',1871],['Kentucky Derby',1875],['Wimbledon',1877],['Stanley Cup',1893],
    ['Modern Olympic Games',1896],['Boston Marathon',1897],['Tour de France',1903],['Indianapolis 500',1911],
    ['Ryder Cup',1927],['FIFA World Cup',1930],['The Masters',1934],['NCAA March Madness',1939],
    ['Super Bowl',1967],['Cricket World Cup',1975],['Rugby World Cup',1987],['Premier League',1992]] },

// ─── Day 25 ─────────────────────────────────────────────────────────
{ id:'capitals-elevation', theme:'geo', emoji:'🏔️', title:'Capitals by elevation',
  q:'Which capital sits *lower*?', pick:'less', lo:'Lowest', hi:'Highest', fmt:'m', minGap:20,
  source:'City elevations from national surveys (city centre, rounded)', url:'https://en.wikipedia.org/wiki/List_of_capital_cities_by_elevation',
  items:[['Baku',-28,'below sea level'],['London',11],['Paris',35],['Ottawa',70],['Moscow',156],['Canberra',578],['Madrid',667],
    ['Ankara',938],['Tehran',1190],['Kathmandu',1400],['Nairobi',1795],['Mexico City',2240],['Addis Ababa',2355],['Bogotá',2640],
    ['Quito',2850],['La Paz',3640,'seat of government']] },

// ─── Day 26 ─────────────────────────────────────────────────────────
{ id:'events', theme:'history', emoji:'📜', title:'Historical events',
  q:'Which happened *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:2,
  source:'Encyclopaedia Britannica', url:'https://www.britannica.com/',
  items:[['Fall of the Western Roman Empire',476],['Battle of Hastings',1066],['Magna Carta sealed',1215],
    ['Black Death reaches Europe',1347],['Fall of Constantinople',1453],['Columbus reaches the Americas',1492],
    ["Luther's 95 Theses",1517],['Spanish Armada',1588],['US Declaration of Independence',1776],
    ['Storming of the Bastille',1789],['Battle of Waterloo',1815],['US Civil War begins',1861],
    ['Titanic sinks',1912],['World War I begins',1914],['Russian Revolution',1917],['World War II ends',1945],
    ['Moon landing',1969],['Fall of the Berlin Wall',1989],['September 11 attacks',2001]] },

// ─── Day 27 ─────────────────────────────────────────────────────────
{ id:'us-cities-pop', theme:'geo', emoji:'🏙️', title:'US cities by population',
  q:'Which city has *fewer* people? (city limits)', pick:'less', lo:'Fewest people', hi:'Most people', fmt:'people', minRatio:0.04,
  source:'US Census Bureau, 2020 Census (city proper, not metro)', url:'https://www.census.gov/programs-surveys/decennial-census/decade/2020/2020-census-results.html',
  items:[['Montpelier, VT',8074],['Juneau, AK',32255],['Burlington, VT',44743],['Santa Fe, NM',87505],['Providence, RI',190934],
    ['Salt Lake City, UT',199723],['Anchorage, AK',291247],['Miami, FL',442241],['Atlanta, GA',498715],['Las Vegas, NV',641903],
    ['Washington, D.C.',689545],['Seattle, WA',737015],['San Francisco, CA',873965],['Jacksonville, FL',949611],['San Diego, CA',1386932],
    ['Phoenix, AZ',1608139],['Houston, TX',2304580],['Chicago, IL',2746388],['Los Angeles, CA',3898747],['New York, NY',8804190]] },

// ─── Day 28 ─────────────────────────────────────────────────────────
{ id:'words-foods', theme:'words', emoji:'🥨', title:'Food words by frequency',
  q:'Which word is *less* common in English?', pick:'less', lo:'Rarest', hi:'Most common', fmt:'permil', minRatio:0.15,
  source:'wordfreq 3.x (English: books, news, web, subtitles, social media)', url:'https://github.com/rspeer/wordfreq',
  items:[['kumquat',0.072],['pomegranate',0.851],['quinoa',1.02],['bagel',1.51],['waffle',2.00],
    ['kale',2.40],['broccoli',3.16],['sushi',4.79],['banana',10.0],['cookie',11.7],
    ['soup',14.1],['pizza',26.9],['bread',31.6],['cheese',37.2],['apple',57.5],['coffee',72.4]] },

// ─── Day 29 ─────────────────────────────────────────────────────────
{ id:'tech-launch', theme:'culture', emoji:'📱', title:'Websites & apps',
  q:'Which launched *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:1,
  source:'Public launch year', url:'https://www.britannica.com/technology',
  items:[['Amazon.com',1995],['Netflix',1997],['Google',1998],['Wikipedia',2001],['Facebook',2004],
    ['YouTube',2005],['Twitter',2006],['iPhone',2007],['Spotify',2008],['Bitcoin',2009],
    ['Instagram',2010],['Snapchat',2011],['Zoom',2013],['Fortnite',2017],['ChatGPT',2022],['Threads',2023]] },

// ─── Day 30 ─────────────────────────────────────────────────────────
{ id:'scientists', theme:'history', emoji:'🔬', title:'Scientists',
  q:'Who was born *first*?', pick:'less', lo:'Born earliest', hi:'Born latest', fmt:'year', minGap:2,
  source:'Birth years, Encyclopaedia Britannica', url:'https://www.britannica.com/',
  items:[['Archimedes',-287,'approximate'],['Nicolaus Copernicus',1473],['Galileo Galilei',1564],['Johannes Kepler',1571],
    ['Isaac Newton',1643],['Benjamin Franklin',1706],['Antoine Lavoisier',1743],['Michael Faraday',1791],
    ['Charles Darwin',1809],['Louis Pasteur',1822],['James Clerk Maxwell',1831],['Thomas Edison',1847],
    ['Nikola Tesla',1856],['Marie Curie',1867],['Albert Einstein',1879],['Niels Bohr',1885],
    ['Alan Turing',1912],['Richard Feynman',1918],['Stephen Hawking',1942]] },

// ─── Day 31 ─────────────────────────────────────────────────────────
{ id:'box-office', theme:'culture', emoji:'🎟️', title:'Films by box office',
  q:'Which film earned *less*? (worldwide)', pick:'less', lo:'Lowest gross', hi:'Highest gross', fmt:'usd', minRatio:0.08,
  source:'Box Office Mojo, lifetime worldwide gross incl. re-releases (not adjusted for inflation)', url:'https://www.boxofficemojo.com/chart/ww_top_lifetime_gross/',
  items:[['Pulp Fiction',213900000],['The Godfather',250300000],['Ghostbusters (1984)',296200000],['Gone with the Wind',402400000],
    ['Jaws',476500000],['Forrest Gump',678200000],['E.T. the Extra-Terrestrial',797100000],['The Dark Knight',1006000000],
    ['The Lord of the Rings: The Return of the King',1138000000],['Harry Potter and the Deathly Hallows – Part 2',1342000000],
    ['Top Gun: Maverick',1496000000],['Jurassic World',1671000000],['Star Wars: The Force Awakens',2071000000],['Titanic',2264000000],['Avatar',2923000000]] },

// ─── Day 32 ─────────────────────────────────────────────────────────
{ id:'sun-distance', theme:'science', emoji:'☀️', title:'Distance from the Sun',
  q:'Which orbits *closer* to the Sun? (average)', pick:'less', lo:'Closest in', hi:'Farthest out', fmt:'au', minRatio:0.05,
  source:'NASA JPL Small-Body Database & Planetary Fact Sheets (semi-major axis)', url:'https://ssd.jpl.nasa.gov/',
  items:[['Mercury',0.387],['Venus',0.723],['Earth',1.0],['Mars',1.524],['Vesta',2.36,'asteroid'],
    ['Ceres',2.77,'dwarf planet'],['Jupiter',5.20],['Saturn',9.58],["Halley's Comet",17.8,'average distance'],
    ['Uranus',19.19],['Neptune',30.07],['Pluto',39.48],['Haumea',43.1,'dwarf planet'],['Makemake',45.8,'dwarf planet'],
    ['Eris',67.9,'dwarf planet'],['Sedna',506,'average distance']] },

// ─── Day 33 ─────────────────────────────────────────────────────────
{ id:'airports', theme:'geo', emoji:'✈️', title:'Airports by passengers',
  q:'Which airport has *fewer* passengers?', pick:'less', lo:'Quietest', hi:'Busiest', fmt:'count', unit:'passengers a year', minRatio:0.1,
  source:'Airports Council International and airport reports, 2025 passengers', url:'https://en.wikipedia.org/wiki/List_of_busiest_airports_by_passenger_traffic',
  items:[['Anchorage',5368921],['Reykjavík Keflavík',8159461],['Edinburgh',16970685],['Budapest',19632894],['Honolulu',21985522],
    ['Nashville',25715851],['Zurich',32593966],['Dublin',36400000],['Sydney',42540000],['Toronto Pearson',47300000],
    ['Las Vegas',55030375],['Bangkok Suvarnabhumi',62902183],['Paris Charles de Gaulle',72029407],['London Heathrow',84482126],
    ['Dubai',95192160],['Atlanta',106302208]] },

// ─── Day 34 ─────────────────────────────────────────────────────────
{ id:'best-picture', theme:'culture', emoji:'🏆', title:'Best Picture winners',
  q:'Which won Best Picture *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:2,
  source:'Academy of Motion Picture Arts and Sciences (film year)', url:'https://www.oscars.org/oscars/ceremonies',
  items:[['Wings',1927],['Gone with the Wind',1939],['Casablanca',1943],['All About Eve',1950],['Ben-Hur',1959],
    ['West Side Story',1961],['The Sound of Music',1965],['The Godfather',1972],['Rocky',1976],['Gandhi',1982],
    ['Rain Man',1988],['The Silence of the Lambs',1991],['Forrest Gump',1994],['Titanic',1997],['Gladiator',2000],
    ['The Return of the King',2003],['The Departed',2006],['Slumdog Millionaire',2008],['Parasite',2019],['Oppenheimer',2023]] },

// ─── Day 35 ─────────────────────────────────────────────────────────
{ id:'lifespan', theme:'science', emoji:'🐢', title:'Animals by lifespan',
  q:'Which animal has the *shorter* lifespan? (typical)', pick:'less', lo:'Shortest-lived', hi:'Longest-lived', fmt:'life', minRatio:0.3,
  source:'AnAge database and zoo references (typical lifespans, rounded)', url:'https://genomics.senescence.info/species/',
  items:[['Mayfly (adult)',1/365],['House fly',28/365],['Worker honeybee',42/365],['Mouse',1.5],['Guinea pig',6],['Rabbit',10],
    ['Cat',15],['Bald eagle',20,'approximate'],['Horse',28],['Chimpanzee',40],['Asian elephant',65],['Blue whale',90,'approximate'],['Galápagos tortoise',120,'approximate'],
    ['Bowhead whale',200],['Greenland shark',400,'approximate']] },

// ─── Day 36 ─────────────────────────────────────────────────────────
{ id:'americas-east', theme:'geo', emoji:'🧭', title:'Cities of the Americas by longitude',
  q:'Which city is farther *west*?', pick:'less', lo:'Farthest west', hi:'Farthest east', fmt:'lon', minGap:1,
  source:'City coordinates (city centre)', url:'https://www.latlong.net/',
  items:[['Anchorage',-149.90],['Vancouver',-123.12],['Los Angeles',-118.24],['Mexico City',-99.13],['Guatemala City',-90.51],
    ['Chicago',-87.63],['Havana',-82.37],['Miami',-80.19],['Lima',-77.04],['New York',-74.01],
    ['Santiago',-70.67],['La Paz',-68.15],['Caracas',-66.90],['Halifax',-63.57],['Buenos Aires',-58.38],
    ['São Paulo',-46.63],['Rio de Janeiro',-43.17],['Recife',-34.88]] },

// ─── Day 37 ─────────────────────────────────────────────────────────
{ id:'letters', theme:'words', emoji:'🔠', title:'Letters by frequency',
  q:'Which letter is used *less* in English?', pick:'less', lo:'Least used', hi:'Most used', fmt:'pct', minRatio:0.07,
  source:'Letter frequency in English text (Lewand, Cryptological Mathematics)', url:'https://en.wikipedia.org/wiki/Letter_frequency',
  items:[['Z',0.074],['Q',0.095],['J',0.153],['K',0.772],['V',0.978],
    ['B',1.492],['Y',1.974],['F',2.228],['M',2.406],['C',2.782],
    ['D',4.253],['H',6.094],['N',6.749],['O',7.507],
    ['A',8.167],['T',9.056],['E',12.702]] },

// ─── Day 38 ─────────────────────────────────────────────────────────
{ id:'city-rainfall', theme:'geo', emoji:'☔', title:'Cities by rainfall',
  q:'Which city gets *less* rain in a year?', pick:'less', lo:'Driest', hi:'Wettest', fmt:'mm', minRatio:0.15,
  source:'NOAA and national weather services, long-term annual averages (rounded)', url:'https://en.wikipedia.org/wiki/List_of_cities_by_average_precipitation',
  items:[['Cairo',25,'approximate'],['Las Vegas',106],['Phoenix',204],['Alice Springs',283],['Los Angeles',366],['Honolulu',432],
    ['London',601],['Moscow',707],['Seattle',950],['New York',1270],['Tokyo',1598],['Hong Kong',2431],['Hilo, Hawaii',3200],
    ['Monrovia',4600,'approximate'],['Cherrapunji, India',11777]] },

// ─── Day 39 ─────────────────────────────────────────────────────────
{ id:'wars', theme:'history', emoji:'⚔️', title:'Wars',
  q:'Which war began *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:2,
  source:'Start years, Encyclopaedia Britannica', url:'https://www.britannica.com/',
  items:[['Peloponnesian War',-431],['First Punic War',-264],["Hundred Years' War",1337],['Wars of the Roses',1455],
    ["Thirty Years' War",1618],['English Civil War',1642],["Seven Years' War",1756],['American Revolutionary War',1775],
    ['Napoleonic Wars',1803],['War of 1812',1812],['Crimean War',1853],['American Civil War',1861],
    ['Franco-Prussian War',1870],['Second Boer War',1899],['World War I',1914],['World War II',1939],
    ['Korean War',1950],['Vietnam War',1955],['Gulf War',1990]] },

// ─── Day 40 ─────────────────────────────────────────────────────────
{ id:'us-states-highpoint', theme:'geo', emoji:'⛰️', title:'US states by highest point',
  q:"Which state's highest point is *lower*?", pick:'less', lo:'Lowest', hi:'Highest', fmt:'ft', minRatio:0.05,
  source:'USGS, highest point in each state', url:'https://www.usgs.gov/educational-resources/elevations-and-distances-united-states',
  items:[['Florida',345,'Britton Hill'],['Delaware',448,'Ebright Azimuth'],['Louisiana',535,'Driskill Mountain'],
    ['Rhode Island',812,'Jerimoth Hill'],['Illinois',1235,'Charles Mound'],['Ohio',1549,'Campbell Hill'],
    ['Missouri',1772,'Taum Sauk Mountain'],['Minnesota',2301,'Eagle Mountain'],['Arkansas',2753,'Mount Magazine'],
    ['Pennsylvania',3213,'Mount Davis'],['Vermont',4393,'Mount Mansfield'],['Maine',5269,'Mount Katahdin'],
    ['New Hampshire',6288,'Mount Washington'],['North Carolina',6684,'Mount Mitchell'],['South Dakota',7242,'Black Elk Peak'],
    ['Texas',8751,'Guadalupe Peak'],['Oregon',11249,'Mount Hood'],['Montana',12799,'Granite Peak'],
    ['Hawaii',13796,'Mauna Kea'],['Alaska',20310,'Denali']] },

// ─── Day 41 ─────────────────────────────────────────────────────────
{ id:'words-age', theme:'words', emoji:'📖', title:'Words by age',
  q:'Which word is *older*? (first recorded in English)', pick:'less', lo:'Oldest', hi:'Newest', fmt:'year', minGap:3,
  source:'Online Etymology Dictionary and OED (earliest recorded use)', url:'https://www.etymonline.com/',
  items:[['mother',900,'approximate'],['beef',1300,'approximate'],['coffee',1598],['tea',1655,'approximate'],['sandwich',1762],
    ['scientist',1834],['boycott',1880],['television',1907],['jazz',1912],['robot',1923],['astronaut',1929],['genocide',1944],
    ['nerd',1950],['laser',1960],['cyberspace',1982],['blog',1999],['selfie',2002]] },

// ─── Day 42 ─────────────────────────────────────────────────────────
{ id:'peppers', theme:'food', emoji:'🌶️', title:'Peppers by heat',
  q:'Which pepper is *milder*?', pick:'less', lo:'Mildest', hi:'Hottest', fmt:'shu', minGap:100,
  source:'Chile Pepper Institute and Guinness World Records (typical Scoville ratings)', url:'https://cpi.nmsu.edu/',
  items:[['Bell pepper',0],['Banana pepper',250],['Cubanelle',500,'approximate'],['Poblano',1250],['Jalapeño',5000],['Serrano',16000],
    ['Chile de árbol',25000],['Cayenne',40000],['Thai chili',75000],['Habanero',225000],['Red Savina habanero',577000],
    ['Ghost pepper',1000000],['Trinidad Scorpion',1200000],['Carolina Reaper',1640000],['Pepper X',2690000]] },

// ─── Day 43 ─────────────────────────────────────────────────────────
{ id:'rivers', theme:'geo', emoji:'🏞️', title:'Rivers by length',
  q:'Which river is *shorter*?', pick:'less', lo:'Shortest', hi:'Longest', fmt:'km', minRatio:0.05,
  source:'Encyclopaedia Britannica & national surveys', url:'https://www.britannica.com/science/river',
  items:[['Jordan',251],['Thames',346],['Hudson',507],['Seine',777],['Rhine',1233],
    ['Columbia',2000],['Ganges',2525],['Danube',2850],['Rio Grande',3051],['Volga',3531],
    ['Mississippi',3766],['Niger',4180],['Congo',4700],['Yellow River',5464],['Yangtze',6300],['Nile',6650]] },

// ─── Day 44 ─────────────────────────────────────────────────────────
{ id:'stars-distance', theme:'science', emoji:'✨', title:'Stars by distance',
  q:'Which star is *closer* to us?', pick:'less', lo:'Closest', hi:'Farthest', fmt:'ly', minRatio:0.08,
  source:'Hipparcos & Gaia parallax measurements', url:'https://www.cosmos.esa.int/web/gaia',
  items:[['Proxima Centauri',4.24],["Barnard's Star",5.96],['Sirius',8.6],['Procyon',11.46],['Altair',16.7],
    ['Vega',25.0],['Pollux',33.8],['Arcturus',36.7],['Aldebaran',65],['Regulus',79],
    ['Spica',250],['Canopus',310],['Polaris',433],['Betelgeuse',550,'estimates range 500–650'],['Rigel',860],
    ['Deneb',2600,'estimates vary widely']] },

// ─── Day 45 ─────────────────────────────────────────────────────────
{ id:'south-cities', theme:'geo', emoji:'🧭', title:'Southern cities by latitude',
  q:'Which city is farther *south*?', pick:'less', lo:'Farthest south', hi:'Farthest north', fmt:'lat', minGap:0.75,
  source:'City coordinates (city centre)', url:'https://www.latlong.net/',
  items:[['Quito',-0.18],['Nairobi',-1.29],['Jakarta',-6.21],['Lima',-12.05],['Lusaka',-15.39],
    ['Rio de Janeiro',-22.91],['Johannesburg',-26.20],['Brisbane',-27.47],['Perth',-31.95],['Santiago',-33.45],
    ['Buenos Aires',-34.60],['Auckland',-36.85],['Melbourne',-37.81],['Wellington',-41.29],['Christchurch',-43.53],
    ['Ushuaia',-54.80],['McMurdo Station',-77.85,'Antarctica']] },

// ─── Day 46 ─────────────────────────────────────────────────────────
{ id:'venues', theme:'sports', emoji:'🏟️', title:'Sports venues by capacity',
  q:'Which venue holds *fewer* people?', pick:'less', lo:'Smallest', hi:'Biggest', fmt:'int', unit:'seats', minRatio:0.05,
  source:'Official venue capacities', url:'https://en.wikipedia.org/wiki/List_of_stadiums_by_capacity',
  items:[['Crucible Theatre (snooker)',980],['Cameron Indoor Stadium',9314],['Wimbledon Centre Court',14979],['Madison Square Garden',19812],
    ["Lord's Cricket Ground",31100],['Fenway Park',37755],['Yankee Stadium',46537],['Dodger Stadium',56000],['SoFi Stadium',70240],
    ['Maracanã',78838],['Wembley Stadium',90000],['Melbourne Cricket Ground',100024],['Michigan Stadium',107601],
    ['Narendra Modi Stadium',132000],['Indianapolis Motor Speedway',257325,'permanent seating']] },

// ─── Day 47 ─────────────────────────────────────────────────────────
{ id:'time-zones', theme:'geo', emoji:'🕰️', title:'Cities by time zone',
  q:'Whose clock is *behind*? (standard time)', pick:'less', lo:'Furthest behind', hi:'Furthest ahead', fmt:'utc', minGap:0.25,
  source:'IANA Time Zone Database (standard time, ignoring daylight saving)', url:'https://www.iana.org/time-zones',
  items:[['Honolulu',-10],['Anchorage',-9],['Los Angeles',-8],['New York',-5],["St. John's, Newfoundland",-3.5],
    ['São Paulo',-3],['London',0],['Paris',1],['Moscow',3],['Tehran',3.5],
    ['Dubai',4],['Kabul',4.5],['New Delhi',5.5],['Kathmandu',5.75],['Bangkok',7],
    ['Beijing',8],['Tokyo',9],['Sydney',10],['Auckland',12]] },

// ─── Day 48 ─────────────────────────────────────────────────────────
{ id:'buildings', theme:'culture', emoji:'🏗️', title:'Famous structures by height',
  q:'Which is *shorter*?', pick:'less', lo:'Shortest', hi:'Tallest', fmt:'m', minRatio:0.05,
  source:'Council on Tall Buildings and Urban Habitat (architectural height) & official sites', url:'https://www.skyscrapercenter.com/',
  items:[['Leaning Tower of Pisa',56],['Sydney Opera House',65],['Taj Mahal',73],['Big Ben (Elizabeth Tower)',96],
    ['Great Pyramid of Giza',139,'today; originally ~147 m'],['Cologne Cathedral',157],['Washington Monument',169],
    ['The Gherkin',180,'London'],['Transamerica Pyramid',260,'San Francisco'],['Chrysler Building',319],
    ['Willis Tower',442,'Chicago'],['Taipei 101',508],['One World Trade Center',541],['Shanghai Tower',632],
    ['Merdeka 118',679,'Kuala Lumpur'],['Burj Khalifa',828,'Dubai']] },

// ─── Day 49 ─────────────────────────────────────────────────────────
{ id:'lakes', theme:'geo', emoji:'🌊', title:'Lakes by area',
  q:'Which lake is *smaller*?', pick:'less', lo:'Smallest', hi:'Biggest', fmt:'km2', minRatio:0.05,
  source:'Surface area — USGS, Environment Canada & ILEC World Lake Database', url:'https://www.usgs.gov/',
  items:[['Loch Ness',56,'Scotland'],['Lake Garda',370,'Italy'],['Lake Tahoe',490,'California/Nevada'],['Lake Geneva',580,'Switzerland/France'],
    ['Lake Champlain',1269,'USA/Canada'],['Lake Peipus',3555,'Estonia/Russia'],['Lake Vänern',5650,'Sweden'],
    ['Lake Titicaca',8372,'Peru/Bolivia'],['Lake Ladoga',17700,'Russia'],['Lake Ontario',18960],['Lake Erie',25700],
    ['Lake Malawi',29600,'Africa'],['Lake Baikal',31500,'Russia'],['Lake Huron',59600],['Lake Victoria',68870,'Africa'],
    ['Lake Superior',82100],['Caspian Sea',371000,"the world's largest lake"]] },

// ─── Day 50 ─────────────────────────────────────────────────────────
{ id:'fruit-sugar', theme:'food', emoji:'🍎', title:'Fruit by sugar',
  q:'Which has *less* sugar per 100 g?', pick:'less', lo:'Least sugar', hi:'Most sugar', fmt:'num', unit:'g sugar per 100 g', minRatio:0.1,
  source:'USDA FoodData Central (raw unless dried)', url:'https://fdc.nal.usda.gov/',
  items:[['Avocado',0.66],['Lime',1.69],['Lemon',2.5],['Cranberries',4.04],['Strawberries',4.89],['Watermelon',6.2],['Orange',9.35],
    ['Apple',10.4],['Banana',12.2],['Mango',13.7],['Grapes',15.5],['Prunes',38.1],['Dried figs',47.9],['Raisins',59.2],['Medjool dates',66.5]] },

// ─── Day 51 ─────────────────────────────────────────────────────────
{ id:'country-highpoint', theme:'geo', emoji:'⛰️', title:'Countries by highest point',
  q:'Whose highest point is *lower*?', pick:'less', lo:'Lowest', hi:'Highest', fmt:'m', minRatio:0.025,
  source:'CIA World Factbook (highest point)', url:'https://www.cia.gov/the-world-factbook/field/elevation/',
  items:[['Maldives',5,'unnamed point on Vilingili'],['Qatar',103,'Tuwayyir al Hamir'],['Belgium',694,'Signal de Botrange'],
    ['Ireland',1039,'Carrauntoohil'],['United Kingdom',1345,'Ben Nevis'],['Sweden',2097,'Kebnekaise'],
    ['Norway',2469,'Galdhøpiggen'],['Germany',2962,'Zugspitze'],['Japan',3776,'Mount Fuji'],
    ['Switzerland',4634,'Dufourspitze'],['Kenya',5199,'Mount Kenya'],['Russia',5642,'Mount Elbrus'],
    ['Tanzania',5895,'Kilimanjaro'],['United States',6190,'Denali'],['Argentina',6961,'Aconcagua'],
    ['Pakistan',8611,'K2'],['Nepal',8849,'Mount Everest']] },

// ─── Day 52 ─────────────────────────────────────────────────────────
{ id:'space-missions', theme:'science', emoji:'🚀', title:'Space missions',
  q:'Which launched *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:1,
  source:'NASA Space Science Data Coordinated Archive (launch dates)', url:'https://nssdc.gsfc.nasa.gov/',
  items:[['Sputnik 1',1957],['Vostok 1 (first human in space)',1961],['Luna 9 (first Moon landing)',1966],['Apollo 11',1969],
    ['Pioneer 10',1972],['Viking 1',1975],['Voyager 1',1977],['First Space Shuttle flight',1981],['Mir space station',1986],
    ['Hubble Space Telescope',1990],['Mars Pathfinder',1996],['International Space Station',1998],['Spirit rover',2003],
    ['New Horizons',2006],['Curiosity rover',2011],['First crewed SpaceX Dragon',2020],['James Webb Space Telescope',2021]] },

// ─── Day 53 ─────────────────────────────────────────────────────────
{ id:'us-cities-north', theme:'geo', emoji:'🧭', title:'US cities by latitude',
  q:'Which city is farther *south*?', pick:'less', lo:'Farthest south', hi:'Farthest north', fmt:'lat', minGap:0.75,
  source:'City coordinates (city centre)', url:'https://www.latlong.net/',
  items:[['Anchorage',61.22],['Juneau',58.30],['Seattle',47.61],['Duluth',46.79],['Minneapolis',44.98],
    ['Boston',42.36],['New York',40.71],['Denver',39.74],['San Francisco',37.77],['Nashville',36.16],
    ['Los Angeles',34.05],['Dallas',32.78],['El Paso',31.76],['Houston',29.76],['Tampa',27.95],
    ['Miami',25.76],['Honolulu',21.31]] },

// ─── Day 54 ─────────────────────────────────────────────────────────
{ id:'deep-time', theme:'science', emoji:'🦕', title:'Deep time',
  q:'Which happened *first*?', pick:'more', lo:'Earliest', hi:'Most recent', fmt:'ago', minRatio:0.2,
  source:'Approximate dates — International Commission on Stratigraphy, NASA & Smithsonian', url:'https://stratigraphy.org/chart',
  items:[['The Big Bang',13.8e9],['The Sun forms',4.6e9],['Earliest known life',3.7e9],['Oxygen floods the atmosphere',2.4e9],
    ['Cambrian explosion',538e6],['First dinosaurs',233e6],['First flowering plants',130e6],['Dinosaurs wiped out',66e6],
    ['First human ancestors split from chimps',7e6],['Genus Homo appears',2.8e6],['Homo sapiens appears',300e3],
    ['Neanderthals die out',40e3],['Peak of the last Ice Age',20e3],['Farming begins',12e3],
    ['Great Pyramid built',4.5e3],['Rome founded',2.78e3]] },

// ─── Day 55 ─────────────────────────────────────────────────────────
{ id:'city-coldest-month', theme:'geo', emoji:'🥶', title:'Cities by coldest month',
  q:'Whose coldest month is *colder*?', pick:'less', lo:'Coldest winter', hi:'Mildest winter', fmt:'degc', minGap:2,
  source:'1991–2020 climate normals: mean temperature of the coldest month', url:'https://en.wikipedia.org/wiki/List_of_cities_by_average_temperature',
  items:[['Yakutsk',-38.6],['Yellowknife',-25.6],['Ulaanbaatar',-21.6],['Winnipeg',-16.4],['Montreal',-9.7],['Moscow',-6.2],
    ['Chicago',-3.2],['New York',0.9],['London',5.2],['Rome',7.5],['Lisbon',11.5],['Los Angeles',14.2],['Miami',20.1],
    ['Honolulu',23.1],['Singapore',26.5]] },

// ─── Day 56 ─────────────────────────────────────────────────────────
{ id:'songs', theme:'culture', emoji:'🎵', title:'Hit songs',
  q:'Which song came out *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:1,
  source:'Original single release year', url:'https://www.billboard.com/',
  items:[['Rock Around the Clock',1954],['Johnny B. Goode',1958],['I Want to Hold Your Hand',1963],['Like a Rolling Stone',1965],
    ['Respect (Aretha Franklin)',1967],['Hey Jude',1968],['Bohemian Rhapsody',1975],["Stayin' Alive",1977],
    ['Billie Jean',1983],['Like a Prayer',1989],['Smells Like Teen Spirit',1991],['Wonderwall',1995],
    ['...Baby One More Time',1998],['Crazy in Love',2003],['Umbrella',2007],['Rolling in the Deep',2010],
    ['Uptown Funk',2014],['Shape of You',2017],['Blinding Lights',2019]] },

// ─── Day 57 ─────────────────────────────────────────────────────────
{ id:'us-parks', theme:'geo', emoji:'🌲', title:'US national parks by area',
  q:'Which national park is *smaller*?', pick:'less', lo:'Smallest', hi:'Biggest', fmt:'acres', minRatio:0.1,
  source:'National Park Service, Land Resource Division acreage reports', url:'https://irma.nps.gov/Stats/',
  items:[['Gateway Arch',91,'Missouri'],['Hot Springs',5550,'Arkansas'],['Bryce Canyon',35835,'Utah'],['Acadia',49071,'Maine'],
    ['Arches',76679,'Utah'],['Zion',147242,'Utah'],['Shenandoah',200192,'Virginia'],['Rocky Mountain',265807,'Colorado'],
    ['Grand Teton',310044,'Wyoming'],['Great Smoky Mountains',522427,'Tennessee/North Carolina'],['Yosemite',761748,'California'],
    ['Glacier',1013126,'Montana'],['Grand Canyon',1201647,'Arizona'],['Everglades',1508976,'Florida'],
    ['Yellowstone',2219791,'Wyoming/Montana/Idaho'],['Death Valley',3408407,'California/Nevada'],['Denali',4740911,'Alaska'],
    ['Wrangell–St. Elias',8323146,'Alaska']] },

// ─── Day 58 ─────────────────────────────────────────────────────────
{ id:'languages', theme:'words', emoji:'🗣️', title:'Languages by native speakers',
  q:'Which language has *fewer* native speakers?', pick:'less', lo:'Fewest speakers', hi:'Most speakers', fmt:'count', unit:'native speakers', minRatio:0.15,
  source:'Ethnologue (2026; earlier editions for languages under 50 million)', url:'https://en.wikipedia.org/wiki/List_of_languages_by_number_of_native_speakers',
  items:[['Icelandic',330000,'approximate'],['Maltese',520000,'approximate'],['Finnish',5000000,'approximate'],['Swedish',10000000,'approximate'],
    ['Greek',13000000,'approximate'],['Dutch',25000000,'approximate'],['Polish',39000000,'approximate'],['Italian',60000000],['Korean',82000000],
    ['Japanese',124000000],['Russian',145000000],['Portuguese',252000000],['English',372000000],['Spanish',487000000],['Mandarin Chinese',988000000]] },

// ─── Day 59 ─────────────────────────────────────────────────────────
{ id:'africa-area', theme:'geo', emoji:'🌍', title:'African countries by area',
  q:'Which country is *smaller*?', pick:'less', lo:'Smallest', hi:'Biggest', fmt:'km2',
  source:'CIA World Factbook (total area)', url:'https://www.cia.gov/the-world-factbook/field/area/country-comparison/',
  items:[['Seychelles',455],['São Tomé and Príncipe',964],['Cape Verde',4033],['Gambia',11300],['Rwanda',26338],
    ['Sierra Leone',71740],['Malawi',118484],['Ghana',238533],['Zimbabwe',390757],['Kenya',580367],
    ['Nigeria',923768],['Ethiopia',1104300],['South Africa',1219090],['Libya',1759540],['Sudan',1861484],
    ['Algeria',2381740]] },

// ─── Day 60 ─────────────────────────────────────────────────────────
{ id:'companies', theme:'history', emoji:'🏢', title:'Companies',
  q:'Which was founded *first*?', pick:'less', lo:'Oldest', hi:'Newest', fmt:'year', minGap:1,
  source:'Founding years, company histories', url:'https://www.britannica.com/money',
  items:[['Beretta',1526],["Hudson's Bay Company",1670],['Guinness',1759],['Colgate',1806],['Procter & Gamble',1837],
    ['Levi Strauss & Co.',1853],['Nintendo',1889],['Ford Motor Company',1903],['Disney',1923],['Toyota',1937],
    ['Sony',1946],['Intel',1968],['Microsoft',1975],['Apple',1976],['Amazon',1994],
    ['Google',1998],['Tesla',2003],['Facebook',2004]] },

// ─── Day 61 ─────────────────────────────────────────────────────────
{ id:'park-visitors', theme:'geo', emoji:'🏞️', title:'US national parks by visitors',
  q:'Which national park gets *fewer* visitors?', pick:'less', lo:'Fewest visitors', hi:'Most visitors', fmt:'count', unit:'visitors in 2025', minRatio:0.065,
  source:'National Park Service visitor use statistics, 2025 recreation visits', url:'https://irma.nps.gov/Stats/',
  items:[['Gates of the Arctic',14923],['Isle Royale',29091],['Dry Tortugas',89355],['Great Basin',161210],['Congaree',287833],
    ['Big Bend',568104],['Everglades',778198],['Death Valley',1320134],['Arches',1511740],['Bryce Canyon',1967367],
    ['Joshua Tree',2932644],['Glacier',3136557],['Grand Teton',3800648],['Grand Canyon',4430653],['Great Smoky Mountains',11527939]] },

// ─── Day 62 ─────────────────────────────────────────────────────────
{ id:'us-states-admission', theme:'history', emoji:'⭐', title:'US states by statehood',
  q:'Which state joined the Union *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:1,
  source:'National Archives — dates of statehood', url:'https://www.archives.gov/',
  items:[['Delaware',1787],['Rhode Island',1790],['Kentucky',1792],['Tennessee',1796],['Ohio',1803],
    ['Louisiana',1812],['Illinois',1818],['Missouri',1821],['Michigan',1837],['Texas',1845],
    ['California',1850],['Oregon',1859],['West Virginia',1863],['Nebraska',1867],['Colorado',1876],
    ['Washington',1889],['Utah',1896],['Oklahoma',1907],['Arizona',1912],['Hawaii',1959]] },

// ─── Day 63 ─────────────────────────────────────────────────────────
{ id:'europe-north', theme:'geo', emoji:'🧭', title:'European cities by latitude',
  q:'Which city is farther *south*?', pick:'less', lo:'Farthest south', hi:'Farthest north', fmt:'lat', minGap:0.75,
  source:'City coordinates (city centre)', url:'https://www.latlong.net/',
  items:[['Tromsø',69.65],['Reykjavík',64.15],['St. Petersburg',59.94],['Edinburgh',55.95],['Hamburg',53.55],
    ['Amsterdam',52.37],['Brussels',50.85],['Paris',48.86],['Zurich',47.38],['Milan',45.46],
    ['Marseille',43.30],['Barcelona',41.39],['Lisbon',38.72],['Seville',37.39],['Valletta',35.90]] },

// ─── Day 64 ─────────────────────────────────────────────────────────
{ id:'olympic-medals', theme:'sports', emoji:'🥇', title:'Countries by Olympic medals',
  q:'Which country has won *fewer* Summer Olympic medals?', pick:'less', lo:'Fewest medals', hi:'Most medals', fmt:'int', unit:'medals', minRatio:0.08,
  source:'All-time Summer Olympics medal table, through Paris 2024', url:'https://en.wikipedia.org/wiki/All-time_Olympic_Games_medal_table',
  items:[['Iceland',4],['Mongolia',31],['Ireland',42],['Ethiopia',62],['Mexico',77],['Jamaica',94],['Kenya',124],['Brazil',170],
    ['Cuba',244],['South Korea',320],['Netherlands',357],['Japan',542],['Australia',594],['Italy',658],['China',727],['France',824],
    ['Great Britain',986],['United States',2774]] },

// ─── Day 65 ─────────────────────────────────────────────────────────
{ id:'caffeine', theme:'food', emoji:'☕', title:'Drinks by caffeine',
  q:'Which has *less* caffeine? (per serving)', pick:'less', lo:'Least caffeine', hi:'Most caffeine', fmt:'mg', minRatio:0.1,
  source:'Mayo Clinic caffeine chart and manufacturers (typical serving)', url:'https://www.mayoclinic.org/healthy-lifestyle/nutrition-and-healthy-eating/in-depth/caffeine/art-20049372',
  items:[['Decaf coffee',2,'8 oz cup'],['Hot chocolate',5,'8 oz cup'],['Kombucha',15,'8 oz, approximate'],['Green tea',28,'8 oz cup'],
    ['Coca-Cola',34,'12 oz can'],['Diet Coke',46,'12 oz can'],['Mountain Dew',54,'12 oz can'],['Espresso',63,'1 shot'],
    ['Red Bull',80,'8.4 oz can'],['Brewed coffee',95,'8 oz cup'],['Monster Energy',160,'16 oz can'],['5-hour Energy',200,'2 oz shot'],
    ['Starbucks Pike Place, grande',310,'16 oz'],['Starbucks Pike Place, venti',410,'20 oz'],['Death Wish Coffee',472,'12 oz cup']] },

// ─── Day 66 ─────────────────────────────────────────────────────────
{ id:'us-states-area', theme:'geo', emoji:'🇺🇸', title:'US states by area',
  q:'Which state is *smaller*?', pick:'less', lo:'Smallest', hi:'Biggest', fmt:'mi2', minRatio:0.05,
  source:'US Census Bureau (total area incl. water)', url:'https://www.census.gov/geographies/reference-files/2010/geo/state-area.html',
  items:[['Rhode Island',1545],['Delaware',2489],['Connecticut',5543],['New Jersey',8723],['Hawaii',10932],
    ['Maryland',12406],['West Virginia',24230],['Maine',35380],['Kentucky',40408],['Pennsylvania',46054],
    ['New York',54555],['Georgia',59425],['Florida',65758],['Kansas',82278],['Colorado',104094],
    ['Arizona',113990],['Montana',147040],['California',163695],['Texas',268596],['Alaska',665384]] },

// ─── Day 67 ─────────────────────────────────────────────────────────
{ id:'density', theme:'science', emoji:'⚖️', title:'Elements by density',
  q:'Which element is *less dense*?', pick:'less', lo:'Least dense', hi:'Densest', fmt:'num', unit:'g/cm³', minRatio:0.05,
  source:'CRC Handbook of Chemistry and Physics (at room temperature)', url:'https://pubchem.ncbi.nlm.nih.gov/periodic-table/',
  items:[['Lithium',0.534],['Potassium',0.862],['Sodium',0.968],['Calcium',1.55],['Magnesium',1.738],
    ['Silicon',2.329],['Aluminum',2.70],['Titanium',4.506],['Zinc',7.14],['Iron',7.874],
    ['Copper',8.96],['Silver',10.49],['Lead',11.34],['Mercury',13.53],['Gold',19.30],
    ['Platinum',21.45],['Osmium',22.59]] },

// ─── Day 68 ─────────────────────────────────────────────────────────
{ id:'asia-east', theme:'geo', emoji:'🧭', title:'Asian cities by longitude',
  q:'Which city is farther *west*?', pick:'less', lo:'Farthest west', hi:'Farthest east', fmt:'lon', minGap:1.5,
  source:'City coordinates (city centre)', url:'https://www.latlong.net/',
  items:[['Istanbul',28.98],['Jerusalem',35.22],['Baghdad',44.36],['Riyadh',46.72],['Tehran',51.39],
    ['Dubai',55.27],['Karachi',67.01],['Kabul',69.21],['Mumbai',72.88],['New Delhi',77.21],
    ['Kathmandu',85.32],['Dhaka',90.41],['Yangon',96.20],['Bangkok',100.50],['Singapore',103.82],
    ['Jakarta',106.85],['Beijing',116.41],['Manila',120.98],['Seoul',126.98],['Tokyo',139.69]] },

// ─── Day 69 ─────────────────────────────────────────────────────────
{ id:'gestation', theme:'science', emoji:'🍼', title:'Animals by pregnancy length',
  q:'Whose pregnancy is *shorter*?', pick:'less', lo:'Shortest', hi:'Longest', fmt:'days', minRatio:0.12,
  source:'Typical gestation, AnAge database & Encyclopaedia Britannica', url:'https://genomics.senescence.info/species/',
  items:[['Virginia opossum',13],['Golden hamster',16],['House mouse',20],['Rabbit',31],['House cat',65],
    ['Lion',110],['Sheep',147],['White-tailed deer',200],['Chimpanzee',230],['Human',280],
    ['Horse',340],['Dromedary camel',390],['Giraffe',450],['Orca',510],['African elephant',645]] },

// ─── Day 70 ─────────────────────────────────────────────────────────
{ id:'monarchs', theme:'history', emoji:'👑', title:'English & British monarchs',
  q:'Whose reign began *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:2,
  source:'The Royal Family — Kings and Queens of England and the UK', url:'https://www.royal.uk/kings-and-queens-1066',
  items:[['William the Conqueror',1066],['Richard the Lionheart',1189],['Henry V',1413],['Richard III',1483],
    ['Henry VIII',1509],['Elizabeth I',1558],['James I',1603],['Charles I',1625],['Charles II',1660],
    ['William III',1689],['Anne',1702],['George I',1714],['George III',1760],['Victoria',1837],
    ['Edward VII',1901],['George V',1910],['George VI',1936],['Elizabeth II',1952],['Charles III',2022]] },

// ─── Day 71 ─────────────────────────────────────────────────────────
{ id:'atomic-number', theme:'science', emoji:'⚛️', title:'Elements by atomic number',
  q:'Which has the *lower* atomic number?', pick:'less', lo:'Lowest', hi:'Highest', fmt:'atomic', minGap:1,
  source:'IUPAC Periodic Table of the Elements', url:'https://iupac.org/what-we-do/periodic-table-of-elements/',
  items:[['Hydrogen',1],['Helium',2],['Carbon',6],['Oxygen',8],['Sodium',11],
    ['Silicon',14],['Chlorine',17],['Potassium',19],['Iron',26],['Copper',29],
    ['Silver',47],['Tin',50],['Iodine',53],['Tungsten',74],['Platinum',78],
    ['Gold',79],['Mercury',80],['Lead',82],['Uranium',92],['Plutonium',94]] },

// ─── Day 72 ─────────────────────────────────────────────────────────
{ id:'disney', theme:'culture', emoji:'🏰', title:'Disney animated films',
  q:'Which came out *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:1,
  source:'US theatrical release year', url:'https://www.disneyanimation.com/films/',
  items:[['Snow White and the Seven Dwarfs',1937],['Pinocchio',1940],['Dumbo',1941],['Bambi',1942],['Cinderella',1950],
    ['Peter Pan',1953],['Lady and the Tramp',1955],['Sleeping Beauty',1959],['One Hundred and One Dalmatians',1961],
    ['The Jungle Book',1967],['The Little Mermaid',1989],['Beauty and the Beast',1991],['Aladdin',1992],
    ['The Lion King',1994],['Mulan',1998],['Tangled',2010],['Frozen',2013],['Moana',2016],['Encanto',2021]] },

// ─── Day 73 ─────────────────────────────────────────────────────────
{ id:'discovery', theme:'science', emoji:'🧪', title:'Elements by discovery',
  q:'Which element was discovered *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:1,
  source:'Royal Society of Chemistry periodic table (year of discovery)', url:'https://www.rsc.org/periodic-table',
  items:[['Phosphorus',1669],['Cobalt',1735],['Nickel',1751],['Hydrogen',1766],['Nitrogen',1772],
    ['Uranium',1789],['Sodium',1807],['Iodine',1811],['Bromine',1826],['Rubidium',1861],
    ['Gallium',1875],['Fluorine',1886],['Argon',1894],['Neon',1898],['Francium',1939],
    ['Plutonium',1940],['Einsteinium',1952],['Tennessine',2010]] },

// ─── Day 74 ─────────────────────────────────────────────────────────
{ id:'painters', theme:'history', emoji:'🖼️', title:'Painters',
  q:'Who was born *first*?', pick:'less', lo:'Born earliest', hi:'Born latest', fmt:'year', minGap:3,
  source:'Birth years, Encyclopaedia Britannica', url:'https://www.britannica.com/art/painting',
  items:[['Giotto',1267,'approximate'],['Jan van Eyck',1390,'approximate'],['Sandro Botticelli',1445,'approximate'],
    ['Leonardo da Vinci',1452],['Michelangelo',1475],['Raphael',1483],['Caravaggio',1571],['Rembrandt',1606],
    ['Johannes Vermeer',1632],['Francisco Goya',1746],['J. M. W. Turner',1775],['Claude Monet',1840],
    ['Vincent van Gogh',1853],['Gustav Klimt',1862],['Henri Matisse',1869],['Pablo Picasso',1881],
    ["Georgia O'Keeffe",1887],['Salvador Dalí',1904],['Andy Warhol',1928]] },

// ─── Day 75 ─────────────────────────────────────────────────────────
{ id:'olympics', theme:'sports', emoji:'🏅', title:'Summer Olympic hosts',
  q:'Which city hosted *first*?', pick:'less', lo:'Earliest', hi:'Latest', fmt:'year', minGap:4,
  source:'International Olympic Committee (first time each city hosted)', url:'https://olympics.com/en/olympic-games',
  items:[['Athens',1896],['Paris',1900],['London',1908],['Stockholm',1912],['Amsterdam',1928],
    ['Los Angeles',1932],['Berlin',1936],['Helsinki',1952],['Rome',1960],['Tokyo',1964],
    ['Mexico City',1968],['Munich',1972],['Montreal',1976],['Moscow',1980],['Seoul',1988],
    ['Barcelona',1992],['Atlanta',1996],['Sydney',2000],['Beijing',2008],['Rio de Janeiro',2016]] },

];

if (typeof module !== 'undefined') module.exports = CATEGORIES;
