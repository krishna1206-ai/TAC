/**
 * Admin login backend (api/admin/*).
 *
 * @jest-environment node
 */

const { Readable } = require('stream');
const auth = require('../api/_lib/auth');
const login = require('../api/admin/login');
const me = require('../api/admin/me');
const logout = require('../api/admin/logout');

const PASSWORD = 'correct horse battery staple';
const ENV = {
  ADMIN_EMAIL: 'Admin@TAC.in',
  ADMIN_PASSWORD_HASH: auth.hashPassword(PASSWORD),
  SESSION_SECRET: 'x'.repeat(40),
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

beforeEach(() => Object.assign(process.env, ENV));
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

  test('logout clears the cookie', async () => {
    const r = await call(logout, { method: 'POST' });
    expect(r.status).toBe(200);
    expect(r.headers['set-cookie']).toMatch(/Max-Age=0/);
  });
});
