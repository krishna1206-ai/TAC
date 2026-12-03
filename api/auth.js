// Client (receiver) accounts.
//   POST /api/auth  { action: 'signup', name, kind, company, contact, password }
//   POST /api/auth  { action: 'login', contact, password }
//   POST /api/auth  { action: 'logout' }
// Success sets the tac_session cookie and returns the client's details.
const { route, fail, str } = require('./_lib/app');
const auth = require('./_lib/auth');
const { loadMe, createUser, passwordOf } = require('./_lib/users');
const { normLogin } = require('./_lib/catalog');

const sleep = ms => new Promise(r => setTimeout(r, ms));
// Checked when the account doesn't exist, so a wrong contact takes as long as a wrong password.
const DUMMY_HASH = auth.hashPassword('not-a-real-password');

function signedIn(req, userId, me, status = 200) {
  const token = auth.createClientSession(userId, process.env.SESSION_SECRET);
  return [status, me, { 'Set-Cookie': auth.clientCookie(req, token) }];
}

async function signup({ req, db, body }) {
  const id = await createUser(db, body);
  return signedIn(req, id, await loadMe(db, id), 201);
}

async function login({ req, db, body }) {
  const contact = str(body, 'contact', 120);
  const pw = passwordOf(body);
  if (!contact || !pw) fail(400, 'bad_request');
  const [u] = await db('SELECT id, password_hash FROM users WHERE login = $1', [normLogin(contact)]);
  const ok = auth.verifyPassword(pw, u ? u.password_hash : DUMMY_HASH);
  if (!u || !ok) {
    await sleep(600); // slow down password guessing
    fail(401, 'invalid_credentials');
  }
  return signedIn(req, u.id, await loadMe(db, u.id));
}

module.exports = route({
  POST: {
    auth: 'none',
    run: ctx => {
      const action = ctx.body.action;
      if (action === 'signup') return signup(ctx);
      if (action === 'login') return login(ctx);
      if (action === 'logout') return [200, { ok: true }, { 'Set-Cookie': auth.clearClientCookie(ctx.req) }];
      return fail(400, 'bad_request');
    },
  },
});
