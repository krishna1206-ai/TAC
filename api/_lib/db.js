// Database access for the Vercel functions. No npm packages needed:
//
//  * On Vercel: Neon Postgres over HTTPS (the same protocol as Neon's own
//    serverless driver). Set DATABASE_URL (Vercel adds it when you create a
//    Neon database under Storage and connect it to the project).
//  * Locally (no DATABASE_URL): Node's built-in SQLite, in .data/tac.db, or in
//    memory when TAC_DB=memory (tests).
//
// Write SQL once, Postgres-style with $1, $2 … placeholders, using only what
// both databases support: TEXT, INTEGER, BIGINT, ON CONFLICT, RETURNING.
// Booleans are stored as INTEGER 0/1 and lists as JSON in TEXT columns.

const fs = require('fs');
const path = require('path');

const dbUrl = (env = process.env) => (env.DATABASE_URL || env.POSTGRES_URL || '').trim();

/** Why the database can't be used, by name only (never values). */
function dbProblems(env = process.env) {
  const url = dbUrl(env);
  if (!url) return env.VERCEL ? ['DATABASE_URL is missing (create a Neon database in Vercel → Storage and connect it)'] : [];
  if (!/^postgres(ql)?:\/\//.test(url)) return ['DATABASE_URL is not a postgres:// connection string'];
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

/* ---------------- local SQLite ---------------- */

function sqlite(file) {
  // getBuiltinModule avoids bundlers/Jest trying to resolve "node:sqlite".
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  return async function query(sql, params = []) {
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

async function migrate(query) {
  for (const sql of SCHEMA) await query(sql);
  const [{ n }] = await query('SELECT COUNT(*) AS n FROM drivers');
  if (Number(n) === 0) {
    const now = Date.now();
    for (const [id, name, phone, vehicle, plate, trips] of STARTER_DRIVERS) {
      await query(
        'INSERT INTO drivers (id, name, phone, vehicle, plate, trips, removed, created_at) VALUES ($1, $2, $3, $4, $5, $6, 0, $7) ON CONFLICT (id) DO NOTHING',
        [id, name, phone, vehicle, plate, trips, now],
      );
    }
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
      ? neon(url)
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

module.exports = { getDb, resetDb, dbProblems, newId, parseValue, STARTER_DRIVERS };
