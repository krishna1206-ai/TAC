// Database access for the Vercel functions.
//
//  * On Vercel: Postgres. The connection string comes from DATABASE_URL or
//    POSTGRES_URL (Supabase's Vercel integration adds POSTGRES_URL).
//      - Supabase or any Postgres: the standard "pg" driver (api/package.json).
//      - Neon (*.neon.tech): Neon's SQL-over-HTTPS endpoint, no driver needed.
//  * Locally (no connection string): Node's built-in SQLite, in .data/tac.db,
//    or in memory when TAC_DB=memory (tests).
//
// Write SQL once, Postgres-style with $1, $2 … placeholders, using only what
// both databases support: TEXT, INTEGER, BIGINT, ON CONFLICT, RETURNING.
// Booleans are stored as INTEGER 0/1 and lists as JSON in TEXT columns.

const fs = require('fs');
const path = require('path');

/** Name of the setting holding the connection string (also accepts a custom prefix, e.g. TAC_POSTGRES_URL). */
function dbVar(env = process.env) {
  if ((env.DATABASE_URL || '').trim()) return 'DATABASE_URL';
  if ((env.POSTGRES_URL || '').trim()) return 'POSTGRES_URL';
  return Object.keys(env).sort().find(k => /_(DATABASE_URL|POSTGRES_URL)$/.test(k) && (env[k] || '').trim()) || null;
}
const dbUrl = (env = process.env) => (dbVar(env) ? env[dbVar(env)].trim() : '');

/** Why the database can't be used, by name only (never values). */
function dbProblems(env = process.env) {
  const name = dbVar(env);
  if (!name) {
    return env.VERCEL
      ? ['No database connected: POSTGRES_URL is missing (connect Supabase in Vercel → Storage, or add the Supabase connection string as POSTGRES_URL), then redeploy']
      : [];
  }
  if (!/^postgres(ql)?:\/\//.test(env[name].trim())) return [`${name} is not a postgres:// connection string`];
  if (/\[YOUR-PASSWORD\]/i.test(env[name])) return [`${name} still contains [YOUR-PASSWORD]; put the database password in its place`];
  return [];
}

/* ---------------- Neon over HTTPS ---------------- */

// Postgres type ids whose text form we turn back into JS values.
const NUMBER_TYPES = new Set([20, 21, 23, 26, 700, 701, 1700]);
const JSON_TYPES = new Set([114, 3802]);
function parseValue(v, typeId) {
  if (v === null) return null;
  if (NUMBER_TYPES.has(typeId)) return Number(v);
  if (typeId === 16) return v === 't' || v === true;
  if (JSON_TYPES.has(typeId)) return typeof v === 'string' ? JSON.parse(v) : v;
  return v;
}

function neon(url) {
  const host = new URL(url).hostname;
  // Same endpoint as @neondatabase/serverless: first host label -> "api.".
  const endpoint = 'https://' + host.replace(/^[^.]+\./, 'api.') + '/sql';
  return async function query(sql, params = []) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Neon-Connection-String': url,
        'Neon-Raw-Text-Output': 'true',
        'Neon-Array-Mode': 'true',
      },
      body: JSON.stringify({ query: sql, params: params.map(p => (p === null || p === undefined ? null : String(p))) }),
    });
    if (!res.ok) {
      let msg = `Database error (HTTP ${res.status})`;
      let code;
      try {
        const body = await res.json();
        if (body.message) msg = body.message;
        code = body.code;
      } catch {}
      const err = new Error(msg);
      err.code = code;
      throw err;
    }
    const out = await res.json();
    const fields = out.fields || [];
    return (out.rows || []).map(row => Object.fromEntries(fields.map((f, i) => [f.name, parseValue(row[i], f.dataTypeID)])));
  };
}

/* ---------------- Supabase / any Postgres (pg driver) ---------------- */

/** Connection settings for pg: SSL on (except localhost), and sslmode left out of the URL. */
function pgConfig(url) {
  const u = new URL(url);
  const local = ['localhost', '127.0.0.1', '::1'].includes(u.hostname);
  // pg treats sslmode=require as "verify against the system CAs", which Supabase's
  // own certificate authority fails. Connect with TLS and skip that CA check instead.
  for (const p of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'supa', 'pgbouncer']) u.searchParams.delete(p);
  return {
    connectionString: u.toString(),
    ssl: local ? false : { rejectUnauthorized: false },
    max: 3, // a few connections per warm function instance
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000,
  };
}

function postgres(url) {
  // Loaded only when used, so local development and tests don't need it.
  const { Pool } = require('pg');
  const pool = new Pool(pgConfig(url));
  pool.on('error', e => console.error('Postgres pool error:', e.message)); // a dropped idle connection
  const query = async (sql, params = []) => (await pool.query(sql, params.map(p => (p === undefined ? null : p)))).rows;
  query.kind = 'pg';
  return query;
}

/* ---------------- local SQLite ---------------- */

function sqlite(file) {
  // getBuiltinModule avoids bundlers/Jest trying to resolve "node:sqlite".
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  const query = async function (sql, params = []) {
    // $1 -> ?1 (SQLite's numbered parameters); booleans -> 0/1.
    const stmt = db.prepare(sql.replace(/\$(\d+)/g, '?$1'));
    const args = params.map(p => (p === undefined ? null : typeof p === 'boolean' ? Number(p) : p));
    try {
      return /^\s*(select|with)\b|\breturning\b/i.test(sql) ? stmt.all(...args).map(r => ({ ...r })) : (stmt.run(...args), []);
    } catch (e) {
      // Report unique violations like Postgres does.
      if (/UNIQUE constraint failed/.test(e.message)) e.code = '23505';
      throw e;
    }
  };
  query.kind = 'sqlite';
  return query;
}

/* ---------------- schema ---------------- */

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    login TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    company TEXT,
    phone TEXT,
    email TEXT,
    instructions TEXT,
    notif_read_at BIGINT,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS addresses (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    label TEXT NOT NULL,
    line TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS addresses_user ON addresses (user_id)`,
  `CREATE TABLE IF NOT EXISTS drivers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    vehicle TEXT NOT NULL,
    plate TEXT NOT NULL,
    trips INTEGER NOT NULL DEFAULT 0,
    removed INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    removed_at BIGINT
  )`,
  `CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    client TEXT NOT NULL,
    from_addr TEXT NOT NULL,
    to_addr TEXT NOT NULL,
    vehicle_id TEXT NOT NULL,
    goods TEXT NOT NULL,
    weight_kg INTEGER NOT NULL,
    helper INTEGER NOT NULL DEFAULT 0,
    payment TEXT NOT NULL,
    eta TEXT NOT NULL,
    instructions TEXT,
    status TEXT NOT NULL,
    step INTEGER NOT NULL,
    driver_id TEXT,
    rating_stars INTEGER,
    rating_comment TEXT,
    history TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS bookings_user ON bookings (user_id)`,
  `CREATE TABLE IF NOT EXISTS tickets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    topic TEXT NOT NULL,
    shipment_id TEXT,
    message TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS tickets_user ON tickets (user_id)`,
  // Staff who can sign in to the admin panel (the owner is ADMIN_EMAIL, not listed here).
  `CREATE TABLE IF NOT EXISTS staff (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    pw_changed_at BIGINT,
    created_at BIGINT NOT NULL
  )`,
  // Small site settings, e.g. the admin password set from the panel.
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
];

// Fictional starter drivers, added once when the drivers table is empty.
const STARTER_DRIVERS = [
  ['d1', 'Ramesh Patel', '+91 90000 00001', 'mini', 'GJ 05 AB 1234', 412],
  ['d2', 'Vijay Rathod', '+91 90000 00002', 'mini', 'GJ 05 LM 4321', 268],
  ['d3', 'Suresh Yadav', '+91 90000 00003', 'pickup', 'GJ 05 CD 5678', 331],
  ['d4', 'Imran Shaikh', '+91 90000 00004', 'truck14', 'GJ 05 EF 2468', 190],
  ['d5', 'Harpreet Singh', '+91 90000 00005', 'truck19', 'GJ 16 GH 1357', 145],
  ['d6', 'Manoj Kumar', '+91 90000 00006', 'container32', 'GJ 06 JK 9090', 98],
];

const TABLES = ['users', 'addresses', 'drivers', 'bookings', 'tickets', 'settings', 'staff'];

// Columns added after the first release. Added to existing databases on start-up.
const ADDED_COLUMNS = [
  ['users', 'pw_changed_at', 'BIGINT'], // sessions issued before this are signed out
  ['users', 'reset_code_hash', 'TEXT'], // forgot password: HMAC of the SMS code
  ['users', 'reset_expires_at', 'BIGINT'],
  ['users', 'reset_attempts', 'INTEGER'],
  ['users', 'reset_sent_at', 'BIGINT'],
  ['bookings', 'pickup_date', 'TEXT'], // YYYY-MM-DD (India time)
  ['bookings', 'slot', 'TEXT'],
  ['bookings', 'accepted_at', 'BIGINT'], // set when TAC accepts the booking
  ['bookings', 'distance_km', 'INTEGER'], // actual trip distance, entered by TAC
  ['bookings', 'fare', 'INTEGER'], // final fare in rupees
  ['bookings', 'paid_at', 'BIGINT'], // when TAC received the payment
  ['bookings', 'cancel_reason', 'TEXT'], // why it was cancelled (cleared if accepted again)
  ['bookings', 'rate_base', 'INTEGER'], // prices when booked (see api/_lib/rates.js)
  ['bookings', 'rate_per_km', 'INTEGER'],
  ['bookings', 'rate_help', 'INTEGER'],
  ['tickets', 'reply', 'TEXT'],
  ['drivers', 'password_hash', 'TEXT'], // driver app (driver.html); none = no app access
  ['drivers', 'pw_changed_at', 'BIGINT'], // driver sessions from before this are signed out
  ['tickets', 'replied_at', 'BIGINT'],
];

async function addColumn(query, table, column, type) {
  if (query.kind === 'sqlite') {
    const cols = await query(`SELECT name FROM pragma_table_info('${table}')`);
    if (!cols.some(c => c.name === column)) await query(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  } else {
    await query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} ${type}`);
  }
}

async function migrate(query) {
  for (const sql of SCHEMA) await query(sql);
  for (const [t, c, type] of ADDED_COLUMNS) await addColumn(query, t, c, type);
  // Dec 2026: "Reached center" became step 2, so out for delivery moved to 3 and delivered to 4.
  // Matching on status keeps this safe to run on every start.
  await query("UPDATE bookings SET step = 4 WHERE status = 'delivered' AND step = 3");
  await query("UPDATE bookings SET step = 3 WHERE status = 'out' AND step = 2");
  if (query.kind !== 'sqlite') {
    // Supabase serves tables in "public" through its REST API using the public
    // anon key. Row Level Security with no policies blocks all of that; this
    // server connects as the table owner, which RLS doesn't apply to.
    for (const t of TABLES) await query(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
  }
  // The 6 sample drivers, added once per database (again after the owner asked for them back
  // on 3 Dec 2026). Once added, deleting them (Delete test data) keeps them gone.
  const [added] = await query("SELECT key FROM settings WHERE key = 'sample_drivers_added_2'");
  if (!added) {
    const now = Date.now();
    for (const [id, name, phone, vehicle, plate, trips] of STARTER_DRIVERS) {
      await query(
        `INSERT INTO drivers (id, name, phone, vehicle, plate, trips, removed, created_at) VALUES ($1, $2, $3, $4, $5, $6, 0, $7)
         ON CONFLICT (id) DO UPDATE SET removed = 0`,
        [id, name, phone, vehicle, plate, trips, now],
      );
    }
    await query("INSERT INTO settings (key, value) VALUES ('sample_drivers_added_2', $1) ON CONFLICT (key) DO NOTHING", [String(now)]);
  }
}

/* ---------------- entry point ---------------- */

let ready = null;
let current = null;

/** Returns query(sql, params) -> rows, with the schema in place. Throws if not configured. */
async function getDb() {
  if (!ready) {
    if (dbProblems().length) {
      const err = new Error('Database not configured');
      err.notConfigured = true;
      throw err;
    }
    const url = dbUrl();
    current = url
      ? /\.neon\.tech$/i.test(new URL(url).hostname) ? neon(url) : postgres(url)
      : sqlite(process.env.TAC_DB === 'memory' ? ':memory:' : process.env.TAC_DB || path.join(__dirname, '..', '..', '.data', 'tac.db'));
    ready = migrate(current).catch(e => {
      ready = null; // try again on the next request
      throw e;
    });
  }
  await ready;
  return current;
}

/** Tests: start over with a fresh database. */
function resetDb() {
  ready = null;
  current = null;
}

/** "a1b2c3…": random id with a prefix. */
const newId = prefix => prefix + require('crypto').randomBytes(9).toString('base64url');

module.exports = { getDb, resetDb, dbProblems, dbVar, pgConfig, newId, parseValue, STARTER_DRIVERS };
