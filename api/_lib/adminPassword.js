// The admin password can be changed from the panel. The new hash is kept in the
// database (settings table); the Vercel settings ADMIN_EMAIL / ADMIN_PASSWORD_HASH
// stay the starting point and the way back in:
//
// - A panel password applies only while ADMIN_PASSWORD_HASH is still the one it
//   replaced ("base"). Running scripts/setup-admin-on-vercel.js again sets a new
//   ADMIN_PASSWORD_HASH, so that password works again (for a forgotten password).
// - changedAt signs out admin sessions made before the change.
const KEY = 'admin_password';

async function readRow(db) {
  const [row] = await db('SELECT value FROM settings WHERE key = $1', [KEY]);
  if (!row) return null;
  try {
    return JSON.parse(row.value);
  } catch {
    return null;
  }
}

/** { hash, changedAt } in use for this admin: the panel password, or the Vercel one. */
async function effective(db, config) {
  const v = await readRow(db);
  if (!v || v.email !== config.email) return { hash: config.hash, changedAt: 0, fromPanel: false };
  const fromPanel = v.base === config.hash && typeof v.hash === 'string';
  return { hash: fromPanel ? v.hash : config.hash, changedAt: Number(v.changedAt) || 0, fromPanel };
}

/** Saves a new admin password hash; sessions made before `now` stop working. */
async function save(db, config, hash, now = Date.now()) {
  const value = JSON.stringify({ email: config.email, hash, base: config.hash, changedAt: now });
  await db(
    'INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    [KEY, value],
  );
}

module.exports = { effective, save };
