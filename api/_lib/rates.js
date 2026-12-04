// TAC's prices (rate card), editable by owners in the admin panel (Settings → Prices).
// Stored in the settings table as JSON; vehicles not saved there use the defaults in catalog.js.
// Each booking keeps the prices from when it was made (bookings.rate_base, rate_per_km, rate_help),
// so changing prices never changes the fare of an existing booking.
const { VEHICLES, HELP_FEE } = require('./catalog');
const { check } = require('./app');

const LIMITS = { base: 100000, perKm: 2000, helpFee: 20000 };
const whole = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;

/** { vehicles: { mini: { base, perKm }, ... }, helpFee, updatedAt? } */
async function getRates(db) {
  const [row] = await db("SELECT value FROM settings WHERE key = 'rates'");
  let saved = {};
  try { saved = row ? JSON.parse(row.value) : {}; } catch { saved = {}; }
  const vehicles = {};
  for (const [id, v] of Object.entries(VEHICLES)) {
    const s = (saved.vehicles || {})[id] || {};
    vehicles[id] = {
      base: whole(s.base, LIMITS.base) ? s.base : v.base,
      perKm: whole(s.perKm, LIMITS.perKm) ? s.perKm : v.perKm,
    };
  }
  return {
    vehicles,
    helpFee: whole(saved.helpFee, LIMITS.helpFee) ? saved.helpFee : HELP_FEE,
    ...(saved.updatedAt ? { updatedAt: saved.updatedAt } : {}),
  };
}

/** Checks and saves new prices from { vehicles: { id: { base, perKm } }, helpFee }; 422 with field messages. */
async function saveRates(db, body, now = Date.now()) {
  const vehicles = {};
  const errors = {};
  const num = v => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
  for (const [id, v] of Object.entries(VEHICLES)) {
    const s = (body.vehicles && body.vehicles[id]) || {};
    const base = num(s.base), perKm = num(s.perKm);
    errors[`${id}.base`] = whole(base, LIMITS.base) ? '' : `${v.name}: enter a fixed charge from ₹0 to ₹${LIMITS.base.toLocaleString('en-IN')}`;
    errors[`${id}.perKm`] = whole(perKm, LIMITS.perKm) ? '' : `${v.name}: enter a per-km rate from ₹0 to ₹${LIMITS.perKm.toLocaleString('en-IN')}`;
    vehicles[id] = { base, perKm };
  }
  const helpFee = num(body.helpFee);
  errors.helpFee = whole(helpFee, LIMITS.helpFee) ? '' : `Enter a loading help fee from ₹0 to ₹${LIMITS.helpFee.toLocaleString('en-IN')}`;
  check(errors);
  const value = JSON.stringify({ vehicles, helpFee, updatedAt: now });
  await db('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value', ['rates', value]);
  return getRates(db);
}

/** The prices to store on a booking for this vehicle. */
const snapshot = (rates, vehicleId) => ({
  rate_base: rates.vehicles[vehicleId] ? rates.vehicles[vehicleId].base : null,
  rate_per_km: rates.vehicles[vehicleId] ? rates.vehicles[vehicleId].perKm : null,
  rate_help: rates.helpFee,
});

module.exports = { getRates, saveRates, snapshot, LIMITS };
