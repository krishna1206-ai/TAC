/**
 * Admin login backend (api/admin/*).
 *
 * @jest-environment node
 */

// Some tests hash passwords and wait for whole-second session times.
jest.setTimeout(20000);

const { Readable } = require('stream');
const auth = require('../api/_lib/auth');
const login = require('../api/admin/login');
const me = require('../api/admin/me');
const logout = require('../api/admin/logout');
const db = require('../api/_lib/db');

const PASSWORD = 'correct horse battery staple';
const ENV = {
  ADMIN_EMAIL: 'Admin@TAC.in',
  ADMIN_PASSWORD_HASH: auth.hashPassword(PASSWORD),
  SESSION_SECRET: 'x'.repeat(40),
  TAC_DB: 'memory', // the admin password can be changed from the panel (kept in the database)
};

/** Minimal Node-style request/response pair for calling a handler. */
function call(handler, { method = 'GET', body, headers = {} } = {}) {
  const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
  req.method = method;
  req.headers = { host: 'tac.example', ...headers };
  req.socket = {};
  return new Promise(resolve => {
    const res = {
      statusCode: 200,
      headers: {},
      headersSent: false,
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      end(data) { resolve({ status: this.statusCode, headers: this.headers, body: data ? JSON.parse(data) : null }); },
    };
    Promise.resolve(handler(req, res));
  });
}

const cookieFrom = r => r.headers['set-cookie'].split(';')[0]; // "tac_admin_session=..."

beforeEach(() => {
  Object.assign(process.env, ENV);
  db.resetDb();
});
afterEach(() => { for (const k of Object.keys(ENV)) delete process.env[k]; });

describe('passwords and tokens', () => {
  test('hash verifies only the right password', () => {
    const h = auth.hashPassword('s3cret-password');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(auth.verifyPassword('s3cret-password', h)).toBe(true);
    expect(auth.verifyPassword('wrong', h)).toBe(false);
    expect(auth.verifyPassword('s3cret-password', 'garbage')).toBe(false);
  });

  test('tokens reject tampering, wrong secret and expiry', () => {
    const t = auth.createSession('a@b.in', 'k'.repeat(40), Date.now());
    expect(auth.verifyToken(t, 'k'.repeat(40)).sub).toBe('a@b.in');
    expect(auth.verifyToken(t, 'z'.repeat(40))).toBeNull();
    const [body, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ sub: 'evil@x.in', exp: 9e9 })).toString('base64url');
    expect(auth.verifyToken(`${forged}.${sig}`, 'k'.repeat(40))).toBeNull();
    expect(auth.verifyToken(`${body}.${sig}`, 'k'.repeat(40), Date.now() + 9 * 3600e3)).toBeNull(); // after 8 h
  });

  test('config requires all settings and a long secret', () => {
    expect(auth.getConfig(ENV)).toEqual({ email: 'admin@tac.in', hash: ENV.ADMIN_PASSWORD_HASH, secret: ENV.SESSION_SECRET });
    expect(auth.getConfig({ ...ENV, SESSION_SECRET: 'short' })).toBeNull();
    expect(auth.getConfig({ ...ENV, ADMIN_EMAIL: '' })).toBeNull();
  });
});

describe('endpoints', () => {
  test('not configured -> 503 listing the problems by name, never values', async () => {
    delete process.env.SESSION_SECRET;
    const r = await call(me);
    expect(r.status).toBe(503);
    expect(r.body).toEqual({ error: 'not_configured', problems: ['SESSION_SECRET is missing'] });
    expect((await call(login, { method: 'POST', body: { email: 'a@b.in', password: 'x' } })).status).toBe(503);
  });

  test('config problems explain common mistakes', () => {
    expect(auth.configProblems({})).toEqual([
      'ADMIN_EMAIL is missing',
      'ADMIN_PASSWORD_HASH is missing',
      'SESSION_SECRET is missing',
    ]);
    const p = auth.configProblems({
      ADMIN_EMAIL: 'not-an-email',
      ADMIN_PASSWORD_HASH: `"${ENV.ADMIN_PASSWORD_HASH}"`,
      SESSION_SECRET: 'short',
    });
    expect(p).toEqual([
      'ADMIN_EMAIL is not a valid email address',
      'ADMIN_PASSWORD_HASH has quote marks around it; remove them',
      'SESSION_SECRET is too short (needs at least 32 characters)',
    ]);
    expect(auth.configProblems({ ...ENV, ADMIN_PASSWORD_HASH: 'scrypt$broken' })[0]).toMatch(/not a valid hash/);
    expect(auth.configProblems(ENV)).toEqual([]);
    // Values never appear in the messages.
    expect(JSON.stringify(auth.configProblems({ ...ENV, SESSION_SECRET: 'abc' }))).not.toContain('abc');
  });

  test('wrong email or password -> 401, no cookie', async () => {
    const a = await call(login, { method: 'POST', body: { email: 'admin@tac.in', password: 'nope' } });
    const b = await call(login, { method: 'POST', body: { email: 'other@tac.in', password: PASSWORD } });
    expect([a.status, b.status]).toEqual([401, 401]);
    expect(a.headers['set-cookie']).toBeUndefined();
  });

  test('right credentials -> HttpOnly SameSite cookie that /me accepts', async () => {
    const r = await call(login, { method: 'POST', body: { email: ' ADMIN@tac.in ', password: PASSWORD } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ email: 'admin@tac.in' });
    const cookie = r.headers['set-cookie'];
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Max-Age=28800/);

    const ok = await call(me, { headers: { cookie: cookieFrom(r) } });
    expect(ok).toMatchObject({ status: 200, body: { email: 'admin@tac.in' } });
  });

  test('Secure flag over HTTPS', async () => {
    const r = await call(login, {
      method: 'POST',
      body: { email: 'admin@tac.in', password: PASSWORD },
      headers: { 'x-forwarded-proto': 'https' },
    });
    expect(r.headers['set-cookie']).toMatch(/; Secure/);
  });

  test('/me without or with a bad cookie -> 401', async () => {
    expect((await call(me)).status).toBe(401);
    expect((await call(me, { headers: { cookie: 'tac_admin_session=abc.def' } })).status).toBe(401);
  });

  test('changing the admin email or secret ends old sessions', async () => {
    const r = await call(login, { method: 'POST', body: { email: 'admin@tac.in', password: PASSWORD } });
    process.env.ADMIN_EMAIL = 'new@tac.in';
    expect((await call(me, { headers: { cookie: cookieFrom(r) } })).status).toBe(401);
    process.env.ADMIN_EMAIL = ENV.ADMIN_EMAIL;
    process.env.SESSION_SECRET = 'y'.repeat(40);
    expect((await call(me, { headers: { cookie: cookieFrom(r) } })).status).toBe(401);
  });

  test('cross-site POST -> 403; wrong method -> 405', async () => {
    const r = await call(login, {
      method: 'POST',
      body: { email: 'admin@tac.in', password: PASSWORD },
      headers: { origin: 'https://evil.example' },
    });
    expect(r.status).toBe(403);
    expect((await call(login, { method: 'GET' })).status).toBe(405);
    expect((await call(logout, { method: 'GET' })).status).toBe(405);
  });

  test('change the password from the panel: other sessions end; old password stops; setup script still recovers', async () => {
    const signIn = password => call(login, { method: 'POST', body: { email: 'admin@tac.in', password } });
    const here = cookieFrom(await signIn(PASSWORD));
    const other = cookieFrom(await signIn(PASSWORD));
    const change = (cookie, body) => call(me, { method: 'PATCH', headers: { cookie }, body });
    expect((await call(me, { method: 'PATCH', body: {} })).status).toBe(401); // signed in only

    let r = await change(here, { currentPassword: 'wrong-password', newPassword: 'a brand new password' });
    expect(r.status).toBe(422);
    expect(r.body.fields.currentPassword).toBeTruthy();
    r = await change(here, { currentPassword: PASSWORD, newPassword: 'short' });
    expect(r.body.fields.newPassword).toMatch(/12 characters/);
    r = await change(here, { currentPassword: PASSWORD, newPassword: PASSWORD });
    expect(r.body.fields.newPassword).toMatch(/different/);

    await new Promise(res => setTimeout(res, 1100)); // sessions are timed in whole seconds
    r = await change(here, { currentPassword: PASSWORD, newPassword: 'a brand new password' });
    expect(r.status).toBe(200);
    const fresh = cookieFrom(r);
    expect((await call(me, { headers: { cookie: fresh } })).body).toMatchObject({ email: 'admin@tac.in', name: 'Owner', role: 'owner', main: true });
    expect((await call(me, { headers: { cookie: other } })).status).toBe(401); // signed out
    expect((await call(me, { headers: { cookie: here } })).status).toBe(401); // the old cookie too

    expect((await signIn(PASSWORD)).status).toBe(401);
    expect((await signIn('a brand new password')).status).toBe(200);

    // Forgot it: the setup script sets a new ADMIN_PASSWORD_HASH, which wins again.
    process.env.ADMIN_PASSWORD_HASH = auth.hashPassword('reset by the script 1');
    expect((await signIn('a brand new password')).status).toBe(401);
    const back = await signIn('reset by the script 1');
    expect(back.status).toBe(200);
    expect((await call(me, { headers: { cookie: cookieFrom(back) } })).status).toBe(200);
  });

  test('logout clears the cookie', async () => {
    const r = await call(logout, { method: 'POST' });
    expect(r.status).toBe(200);
    expect(r.headers['set-cookie']).toMatch(/Max-Age=0/);
  });
});
