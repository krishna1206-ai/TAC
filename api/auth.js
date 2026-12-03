// Client (receiver) accounts.
//   POST /api/auth  { action: 'signup', name, kind, company, contact, password }
//   POST /api/auth  { action: 'login', contact, password }
//   POST /api/auth  { action: 'logout' }
// Success sets the tac_session cookie and returns the client's details.
const { route, fail, str, check } = require('./_lib/app');
const auth = require('./_lib/auth');
const { newId } = require('./_lib/db');
const { loadMe } = require('./_lib/users');
const { isEmail, isPhone, normLogin } = require('./_lib/catalog');

const sleep = ms => new Promise(r => setTimeout(r, ms));
// Checked when the account doesn't exist, so a wrong contact takes as long as a wrong password.
const DUMMY_HASH = auth.hashPassword('not-a-real-password');

function password(body) {
  const p = body.password;
  if (typeof p !== 'string' || p.length > 200) fail(400, 'bad_request', { field: 'password' });
  return p;
}

function signedIn(req, userId, me, status = 200) {
  const token = auth.createClientSession(userId, process.env.SESSION_SECRET);
  return [status, me, { 'Set-Cookie': auth.clientCookie(req, token) }];
}

async function signup({ req, db, body }) {
  const name = str(body, 'name', 80).replace(/\s+/g, ' ');
  const kind = body.kind === 'business' ? 'business' : 'individual';
  const company = kind === 'business' ? str(body, 'company', 80) : '';
  const contact = str(body, 'contact', 120);
  const pw = password(body);
  check({
    name: name.length < 2 ? 'Enter your full name' : '',
    company: kind === 'business' && company.length < 2 ? 'Enter your company name' : '',
    contact: !isEmail(contact) && !isPhone(contact) ? 'Enter a valid email or phone number' : '',
    password: pw.length < 8 ? 'Use at least 8 characters' : '',
  });

  const id = newId('u_');
  const loginKey = normLogin(contact);
  try {
    await db(
      `INSERT INTO users (id, login, password_hash, kind, name, company, phone, email, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, loginKey, auth.hashPassword(pw), kind, name, company || null,
        isEmail(contact) ? null : contact, isEmail(contact) ? loginKey : null, Date.now()],
    );
  } catch (e) {
    if (e.code === '23505') fail(409, 'account_exists', { fields: { contact: 'An account with this email or phone already exists. Log in instead.' } });
    throw e;
  }
  return signedIn(req, id, await loadMe(db, id), 201);
}

async function login({ req, db, body }) {
  const contact = str(body, 'contact', 120);
  const pw = password(body);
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
