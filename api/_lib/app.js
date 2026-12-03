// Small wrapper for the API routes: method dispatch, same-origin check for
// writes, sign-in checks, JSON body, database access and error handling.
//
//   module.exports = route({
//     GET: { auth: 'client', run: async ({ db, userId }) => ({ ... }) },
//     POST: { auth: 'admin', run: async ({ db, body }) => [201, { ... }] },
//   });
//
// run() returns the JSON body (status 200) or [status, body, headers].
// Throw fail(status, error, extra) to stop with an error response.
const auth = require('./auth');
const { getDb, dbProblems } = require('./db');
const adminPassword = require('./adminPassword');

class HttpError extends Error {
  constructor(status, body) {
    super(body.error);
    this.status = status;
    this.body = body;
  }
}
const fail = (status, error, extra = {}) => {
  throw new HttpError(status, { error, ...extra });
};

/** Problems that stop a route from working, by setting name only. */
function problemsFor(kind) {
  const p = [...dbProblems()];
  if (kind === 'admin') p.unshift(...auth.configProblems());
  else p.unshift(...auth.secretProblems());
  return p;
}

function query(req) {
  if (req.query && typeof req.query === 'object') return req.query;
  return Object.fromEntries(new URL(req.url || '/', 'http://x').searchParams);
}

function route(handlers) {
  const allow = Object.keys(handlers).join(', ');
  return async function handler(req, res) {
    const h = handlers[req.method];
    if (!h) return auth.send(res, 405, { error: 'method_not_allowed' }, { Allow: allow });
    if (req.method !== 'GET' && !auth.sameOrigin(req)) return auth.send(res, 403, { error: 'forbidden' });
    try {
      const kind = h.auth || 'client';
      const problems = problemsFor(kind);
      if (problems.length) fail(503, 'not_configured', { problems });

      const ctx = { req, res, query: query(req), body: {} };
      if (kind === 'admin') {
        ctx.config = auth.getConfig();
        ctx.adminSession = auth.adminSession(req, ctx.config);
        if (!ctx.adminSession) fail(401, 'not_signed_in');
        ctx.adminEmail = ctx.adminSession.sub;
      } else if (kind === 'client') {
        ctx.session = auth.clientSession(req, process.env.SESSION_SECRET);
        if (!ctx.session) fail(401, 'not_signed_in');
        ctx.userId = ctx.session.sub;
      }
      if (req.method !== 'GET') {
        try {
          ctx.body = (await auth.readJson(req)) || {};
        } catch {
          fail(400, 'bad_request');
        }
        if (typeof ctx.body !== 'object' || Array.isArray(ctx.body)) fail(400, 'bad_request');
      }
      ctx.db = await getDb();
      if (ctx.adminSession) {
        // Sessions made before the admin password was last changed are signed out.
        ctx.adminPassword = await adminPassword.effective(ctx.db, ctx.config);
        if (ctx.adminSession.iat < Math.floor(ctx.adminPassword.changedAt / 1000)) {
          return auth.send(res, 401, { error: 'not_signed_in' }, { 'Set-Cookie': auth.clearCookie(req) });
        }
      }
      if (ctx.session) {
        // The account must still exist, and the session must be newer than the
        // last password change (an admin reset signs the client out everywhere).
        const [u] = await ctx.db('SELECT pw_changed_at FROM users WHERE id = $1', [ctx.userId]);
        // Compared in whole seconds, like the token's iat, so a log-in right after a reset stays valid.
        if (!u || (u.pw_changed_at && Math.floor(Number(u.pw_changed_at) / 1000) > ctx.session.iat)) {
          return auth.send(res, 401, { error: 'not_signed_in' }, { 'Set-Cookie': auth.clearClientCookie(req) });
        }
      }
      const out = await h.run(ctx);
      const [status, body, headers] = Array.isArray(out) ? out : [200, out];
      return auth.send(res, status, body, headers);
    } catch (e) {
      if (e instanceof HttpError) return auth.send(res, e.status, e.body);
      if (e && e.notConfigured) return auth.send(res, 503, { error: 'not_configured', problems: dbProblems() });
      console.error(e);
      return auth.send(res, 500, { error: 'server_error' });
    }
  };
}

/* ---------------- input helpers ---------------- */

/** Trimmed string, or '' when missing; fails when too long. */
function str(body, key, max = 200) {
  const v = body[key];
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') fail(400, 'bad_request', { field: key });
  const t = v.trim();
  if (t.length > max) fail(400, 'too_long', { field: key });
  return t;
}

/** Field errors -> 422 with { fields: { name: message } } so forms can show them. */
function check(errors) {
  const fields = Object.fromEntries(Object.entries(errors).filter(([, v]) => v));
  if (Object.keys(fields).length) fail(422, 'invalid', { fields });
}

module.exports = { route, fail, str, check, HttpError };
