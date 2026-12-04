// TAC's business details printed on receipts (name, address, phone, email, GSTIN),
// editable by owners in the admin panel (Settings → Business details). Public: they appear on
// every receipt. Stored in the settings table as JSON.
const { str, check } = require('./app');
const { isEmail, isPhone } = require('./catalog');

const DEFAULTS = { name: 'TAC Logistics', address: '', phone: '', email: '', gstin: '' };
const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** { name, address, phone, email, gstin } */
async function getBusiness(db) {
  const [row] = await db("SELECT value FROM settings WHERE key = 'business'");
  let saved = {};
  try { saved = row ? JSON.parse(row.value) : {}; } catch { saved = {}; }
  const out = {};
  for (const k of Object.keys(DEFAULTS)) out[k] = typeof saved[k] === 'string' && saved[k] ? saved[k] : DEFAULTS[k];
  return out;
}

/** Checks and saves { name, address, phone, email, gstin }; 422 with field messages. */
async function saveBusiness(db, body) {
  const v = {
    name: str(body, 'name', 80),
    address: str(body, 'address', 300).replace(/\s*\n\s*/g, '\n'),
    phone: str(body, 'phone', 30),
    email: str(body, 'email', 120).toLowerCase(),
    gstin: str(body, 'gstin', 20).toUpperCase().replace(/\s+/g, ''),
  };
  check({
    name: v.name ? '' : 'Enter the business name',
    phone: !v.phone || isPhone(v.phone) ? '' : 'Enter a valid phone number',
    email: !v.email || isEmail(v.email) ? '' : 'Enter a valid email address',
    gstin: !v.gstin || GSTIN.test(v.gstin) ? '' : 'A GSTIN has 15 characters, like 24ABCDE1234F1Z5',
  });
  await db('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    ['business', JSON.stringify(v)]);
  return getBusiness(db);
}

module.exports = { getBusiness, saveBusiness };
