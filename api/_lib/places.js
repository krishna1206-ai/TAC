// The cities TAC serves and their areas, in road order, editable by owners in the admin panel
// (Settings → Cities). Clients pick pickup and drop from these lists (or type another place).
// Cities marked onRoute are on the main road: stops between pickup and drop are the onRoute
// cities between them, in this order. Stored in the settings table as JSON (key 'places').
const { check } = require('./app');

const DEFAULT_CITIES = [
  ['Silvassa', ['Dadra', 'Khadoli', 'Masat', 'Naroli', 'Silvassa Town']],
  ['Vapi', ['Balitha', 'Chala', 'Chanod', 'Daman Road', 'Koparli Road', 'Vapi GIDC', 'Vapi Town']],
  ['Valsad', ['Abrama', 'Dharampur Road', 'Halar', 'Pardi', 'Tithal Road', 'Valsad GIDC']],
  ['Navsari', ['Eru', 'Jalalpore', 'Kabilpore', 'Lunsikui', 'Navsari GIDC', 'Station Road', 'Vijalpore']],
  ['Surat', ['Adajan', 'Althan', 'Athwa', 'Bhatar', 'Citylight', 'Hazira', 'Kamrej', 'Katargam', 'Kosad', 'Limbayat', 'Magdalla',
    'Pal', 'Pandesara GIDC', 'Piplod', 'Ring Road', 'Sachin GIDC', 'Sarthana', 'Udhna', 'Varachha', 'Vesu']],
  ['Ankleshwar', ['Ankleshwar GIDC', 'Ankleshwar Town', 'Jhagadia GIDC', 'Old NH 8', 'Panoli GIDC']],
  ['Bharuch', ['Bharuch GIDC', 'Dahej SEZ', 'Link Road', 'Shaktinagar', 'Station Road', 'Zadeshwar']],
  ['Vadodara', ['Alkapuri', 'Gotri', 'Makarpura GIDC', 'Manjalpur', 'Nandesari GIDC', 'Por GIDC', 'Sama', 'Waghodia Road']],
  ['Ahmedabad', ['Aslali', 'Changodar', 'Maninagar', 'Naroda GIDC', 'Narol', 'Navrangpura', 'Odhav', 'Sanand GIDC', 'SG Highway', 'Vatva GIDC']],
].map(([name, areas]) => ({ name, areas, onRoute: true }));

const MAX_CITIES = 40, MAX_AREAS = 80;
// Letters (any language), digits, spaces and . - ( ) & /. No commas: addresses are "building, area, city".
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} .\-()&/]*$/u;
const tidy = v => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/** { cities: [{ name, areas: [...], onRoute }], updatedAt? } */
async function getPlaces(db) {
  const [row] = await db("SELECT value FROM settings WHERE key = 'places'");
  try {
    const saved = row ? JSON.parse(row.value) : null;
    if (saved && Array.isArray(saved.cities) && saved.cities.length) return saved;
  } catch { /* fall back to the defaults */ }
  return { cities: DEFAULT_CITIES };
}

/** Main-road city names in road order. */
const routeOf = places => places.cities.filter(c => c.onRoute).map(c => c.name);

/** Checks and saves { cities: [{ name, areas, onRoute }] }; 422 with a message per problem. */
async function savePlaces(db, body, now = Date.now()) {
  const list = Array.isArray(body.cities) ? body.cities : [];
  const errors = {};
  if (!list.length) errors.cities = 'Add at least one city';
  if (list.length > MAX_CITIES) errors.cities = `Up to ${MAX_CITIES} cities`;
  const seen = new Set();
  const cities = list.slice(0, MAX_CITIES).map((c, i) => {
    const name = tidy(c && c.name);
    const key = name.toLowerCase();
    errors[`${i}.name`] = !name ? 'Enter the city name'
      : name.length > 40 ? 'Use up to 40 characters'
      : !NAME.test(name) ? 'Use letters and numbers only (no commas)'
      : seen.has(key) ? `${name} is in the list twice` : '';
    seen.add(key);
    const raw = Array.isArray(c && c.areas) ? c.areas : [];
    const areas = [], areaSeen = new Set();
    let bad = '';
    for (const a of raw.map(tidy).filter(Boolean)) {
      if (areaSeen.has(a.toLowerCase())) continue; // drop repeats quietly
      if (a.length > 50) bad = `"${a.slice(0, 20)}…" is too long (up to 50 characters)`;
      else if (!NAME.test(a)) bad = `"${a}": use letters and numbers only (no commas)`;
      areaSeen.add(a.toLowerCase());
      areas.push(a);
    }
    errors[`${i}.areas`] = bad || (!areas.length ? 'Add at least one area'
      : areas.length > MAX_AREAS ? `Up to ${MAX_AREAS} areas` : '');
    return { name, areas, onRoute: !(c && c.onRoute === false) };
  });
  check(errors);
  const value = { cities, updatedAt: now };
  await db('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    ['places', JSON.stringify(value)]);
  return value;
}

module.exports = { getPlaces, savePlaces, routeOf, DEFAULT_CITIES };
