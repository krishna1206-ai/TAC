// Admin authentication helpers for the Vercel functions in /api/admin.
// Files under /api starting with "_" are not exposed as routes.
//
// Configuration (Vercel → Project → Settings → Environment Variables):
//   ADMIN_EMAIL          the admin's email address
//   ADMIN_PASSWORD_HASH  output of `node scripts/hash-admin-password.js`
//   SESSION_SECRET       a long random string (at least 32 characters)

const crypto = require('crypto');

const COOKIE = 'tac_admin_session';
const SESSION_SECONDS = 8 * 60 * 60; // 8 hours
const SCRYPT = { N: 16384, r: 8, p: 1 };

/* ---------------- passwords ---------------- */

/** Returns "scrypt$N$r$p$salt$hash" for storing in ADMIN_PASSWORD_HASH. */
function hashPassword(password, salt = crypto.randomBytes(16)) {
  const key = crypto.scryptSync(password, salt, 32, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

/** Constant-time check of a password against a stored scrypt hash. */
function verifyPassword(password, stored) {
  try {
    const [alg, N, r, p, salt, hash] = String(stored).split('$');
    if (alg !== 'scrypt' || !salt || !hash) return false;
    const expected = Buffer.from(hash, 'base64url');
    const key = crypto.scryptSync(String(password), Buffer.from(salt, 'base64url'), expected.length, {
      N: Number(N),
      r: Number(r),
      p: Number(p),
    });
    return key.length === expected.length && crypto.timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}

/** Constant-time string comparison (hashes first so lengths always match). */
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/* ---------------- signed session tokens ---------------- */

function sign(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

/** Returns the payload if the token is genuine and not expired, else null. */
function verifyToken(token, secret, now = Date.now()) {
  if (!token || !secret) return null;
  const [body, sig] = String(token).split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof payload.exp !== 'number' || payload.exp * 1000 <= now) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Admin session. Staff sessions also carry `sid` (their staff id). */
function createSession(email, secret, now = Date.now(), extra = {}) {
  const iat = Math.floor(now / 1000);
  return sign({ sub: email, iat, exp: iat + SESSION_SECONDS, ...extra }, secret);
}

/* ---------------- config ---------------- */

/**
 * What is wrong with the admin settings, by name only (never the values),
 * so the site owner can fix the Vercel environment variables.
 */
function configProblems(env = process.env) {
  const problems = [];
  const email = (env.ADMIN_EMAIL || '').trim();
  const hash = (env.ADMIN_PASSWORD_HASH || '').trim();
  const secret = env.SESSION_SECRET || '';
  if (!email) problems.push('ADMIN_EMAIL is missing');
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push('ADMIN_EMAIL is not a valid email address');
  if (!hash) problems.push('ADMIN_PASSWORD_HASH is missing');
  else if (/^["']/.test(hash)) problems.push('ADMIN_PASSWORD_HASH has quote marks around it; remove them');
  else if (!hash.startsWith('scrypt$') || hash.split('$').length !== 6) {
    problems.push('ADMIN_PASSWORD_HASH is not a valid hash; paste the full line printed by scripts/hash-admin-password.js');
  }
  if (!secret) problems.push('SESSION_SECRET is missing');
  else if (secret.length < 32) problems.push('SESSION_SECRET is too short (needs at least 32 characters)');
  return problems;
}

/** Reads the admin settings; null when any of them is missing or invalid. */
function getConfig(env = process.env) {
  if (configProblems(env).length) return null;
  return {
    email: env.ADMIN_EMAIL.trim().toLowerCase(),
    hash: env.ADMIN_PASSWORD_HASH.trim(),
    secret: env.SESSION_SECRET,
  };
}

/** The 503 body when sign-in is not set up. */
const notConfigured = () => ({ error: 'not_configured', problems: configProblems() });

/* ---------------- HTTP helpers ---------------- */

function getCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > -1 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

const isHttps = req => req.headers['x-forwarded-proto'] === 'https' || Boolean(req.socket && req.socket.encrypted);

function sessionCookie(req, token) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_SECONDS}${isHttps(req) ? '; Secure' : ''}`;
}

function clearCookie(req) {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${isHttps(req) ? '; Secure' : ''}`;
}

/** Blocks cross-site form posts: if the browser sends an Origin, it must be this site. */
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function send(res, status, data, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(data));
}

/** JSON body from Vercel's parsed req.body, or by reading the stream (max 10 KB). */
async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 10240) throw new Error('Body too large');
  }
  return raw ? JSON.parse(raw) : {};
}

/**
 * The signed-in admin's session ({ sub: email, iat, exp, sid? }), or null.
 * The owner's has no sid; a staff member's has their staff id (checked against
 * the database by the route).
 */
function adminSession(req, config) {
  const payload = verifyToken(getCookie(req, COOKIE), config.secret);
  if (!payload || payload.role === 'client') return null;
  if (typeof payload.sid === 'string' && payload.sid) return payload;
  return payload.sid === undefined && safeEqual(payload.sub, config.email) ? payload : null;
}
/** The signed-in owner's email, or null (staff sessions need the database; see app.js). */
function currentAdmin(req, config) {
  const s = adminSession(req, config);
  return s && !s.sid ? s.sub : null;
}

/* ---------------- client (receiver) sessions ---------------- */
// Clients sign in with their own accounts (users table). Their session is a
// separate cookie, signed with the same SESSION_SECRET and marked role "client",
// so it can never pass as an admin session.

const CLIENT_COOKIE = 'tac_session';
const CLIENT_SECONDS = 30 * 24 * 60 * 60; // 30 days

const secretProblems = (env = process.env) =>
  configProblems(env).filter(p => p.startsWith('SESSION_SECRET'));

function createClientSession(userId, secret, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  return sign({ sub: userId, role: 'client', iat, exp: iat + CLIENT_SECONDS }, secret);
}

function clientCookie(req, token) {
  return `${CLIENT_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${CLIENT_SECONDS}${isHttps(req) ? '; Secure' : ''}`;
}

function clearClientCookie(req) {
  return `${CLIENT_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps(req) ? '; Secure' : ''}`;
}

/** The signed-in client's session { sub: userId, iat, exp }, or null. */
function clientSession(req, secret) {
  const payload = verifyToken(getCookie(req, CLIENT_COOKIE), secret);
  return payload && payload.role === 'client' && typeof payload.sub === 'string' ? payload : null;
}

/* ---------------- driver sessions ---------------- */
// Drivers sign in on /driver.html with their phone number and a password TAC sets for them
// (Drivers page). Their own cookie, marked role "driver"; it never passes as a client or admin.
const DRIVER_COOKIE = 'tac_driver';
const DRIVER_SECONDS = 30 * 24 * 60 * 60; // 30 days

function createDriverSession(driverId, secret, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  return sign({ sub: driverId, role: 'driver', iat, exp: iat + DRIVER_SECONDS }, secret);
}
function driverCookie(req, token) {
  return `${DRIVER_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${DRIVER_SECONDS}${isHttps(req) ? '; Secure' : ''}`;
}
function clearDriverCookie(req) {
  return `${DRIVER_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${isHttps(req) ? '; Secure' : ''}`;
}
/** The signed-in driver's session { sub: driverId, iat, exp }, or null. */
function driverSession(req, secret) {
  const payload = verifyToken(getCookie(req, DRIVER_COOKIE), secret);
  return payload && payload.role === 'driver' && typeof payload.sub === 'string' ? payload : null;
}

/** The signed-in client's user id, or null. */
function currentUserId(req, secret) {
  const s = clientSession(req, secret);
  return s ? s.sub : null;
}

module.exports = {
  COOKIE,
  SESSION_SECONDS,
  hashPassword,
  verifyPassword,
  safeEqual,
  sign,
  verifyToken,
  createSession,
  configProblems,
  getConfig,
  notConfigured,
  getCookie,
  sessionCookie,
  clearCookie,
  sameOrigin,
  send,
  readJson,
  adminSession,
  currentAdmin,
  CLIENT_COOKIE,
  CLIENT_SECONDS,
  secretProblems,
  createClientSession,
  clientCookie,
  clearClientCookie,
  DRIVER_COOKIE,
  createDriverSession,
  driverCookie,
  clearDriverCookie,
  driverSession,
  clientSession,
  currentUserId,
};
