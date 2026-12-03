/**
 * Supabase / Postgres connection setup (the pg driver is faked here).
 *
 * @jest-environment node
 */

const statements = [];
let poolConfig;
jest.mock(
  'pg',
  () => ({
    Pool: class {
      constructor(config) { poolConfig = config; }
      on() {}
      async query(sql, params) {
        statements.push({ sql, params });
        if (/COUNT\(\*\)/.test(sql)) return { rows: [{ n: '0' }] }; // pg returns bigint as text
        if (/SELECT id FROM drivers/.test(sql)) return { rows: [{ id: 'd1' }] };
        return { rows: [] };
      }
    },
  }),
  { virtual: true },
);

const db = require('../api/_lib/db');

const SUPABASE = 'postgres://postgres.abcd:secret@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require&supa=base-pooler.x';
let saved;
beforeEach(() => {
  saved = { ...process.env };
  for (const k of Object.keys(process.env)) if (/DATABASE_URL|POSTGRES_URL|^VERCEL$|^TAC_DB$/.test(k)) delete process.env[k];
  statements.length = 0;
  db.resetDb();
});
afterEach(() => { process.env = saved; });

test('Supabase POSTGRES_URL uses pg with TLS, creates tables and locks them from the public API', async () => {
  process.env.POSTGRES_URL = SUPABASE;
  const q = await db.getDb();
  expect(q.kind).toBe('pg');
  expect(poolConfig.ssl).toEqual({ rejectUnauthorized: false });
  expect(poolConfig.connectionString).not.toMatch(/sslmode|supa=/);
  expect(poolConfig.connectionString).toMatch(/pooler\.supabase\.com:6543\/postgres$/);

  const sql = statements.map(s => s.sql).join('\n');
  expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS users/);
  for (const t of ['users', 'addresses', 'drivers', 'bookings', 'tickets']) {
    expect(sql).toContain(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
  }
  // Empty drivers table ("0" as text) -> starter drivers added.
  expect(statements.filter(s => /INSERT INTO drivers/.test(s.sql))).toHaveLength(6);
});

test('settings: names the problem, never the value', () => {
  expect(db.dbProblems({ VERCEL: '1' })[0]).toMatch(/POSTGRES_URL is missing/);
  expect(db.dbProblems({ POSTGRES_URL: 'https://abcd.supabase.co' })[0]).toMatch(/not a postgres:\/\/ connection string/);
  expect(db.dbProblems({ POSTGRES_URL: 'postgresql://postgres:[YOUR-PASSWORD]@db.abcd.supabase.co:5432/postgres' })[0])
    .toMatch(/\[YOUR-PASSWORD\]/);
  expect(db.dbProblems({ POSTGRES_URL: SUPABASE })).toEqual([]);
  expect(JSON.stringify(db.dbProblems({ POSTGRES_URL: 'mysql://u:secret@h/x' }))).not.toContain('secret');
});

test('accepts DATABASE_URL, POSTGRES_URL or a prefixed name', () => {
  expect(db.dbVar({ DATABASE_URL: SUPABASE, POSTGRES_URL: SUPABASE })).toBe('DATABASE_URL');
  expect(db.dbVar({ POSTGRES_URL: SUPABASE })).toBe('POSTGRES_URL');
  expect(db.dbVar({ TAC_POSTGRES_URL: SUPABASE })).toBe('TAC_POSTGRES_URL');
  expect(db.dbVar({ POSTGRES_URL_NON_POOLING: SUPABASE })).toBeNull();
  expect(db.dbVar({})).toBeNull();
});

test('local Postgres connects without TLS', () => {
  expect(db.pgConfig('postgres://u:p@localhost:5432/tac').ssl).toBe(false);
});
