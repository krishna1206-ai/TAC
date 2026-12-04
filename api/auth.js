// Client (receiver) accounts.
//   POST /api/auth  { action: 'signup', name, kind, company, contact, password }
//   POST /api/auth  { action: 'login', contact, password }
//   POST /api/auth  { action: 'logout' }
//   POST /api/auth  { action: 'forgot', contact }  sends a 6-digit code to the account's email (Resend)
//         and/or mobile (MSG91 template MSG91_TEMPLATE_RESET), whichever is set up and on the account.
//         Same answer whether or not the account exists.
//   POST /api/auth  { action: 'reset', contact, code, password }  sets a new password with the
//         code, signs out the client's other sessions and signs this browser in.
//   POST /api/auth  { action: 'otp', contact }  sends a 6-digit log-in code the same way (SMS template
//         MSG91_TEMPLATE_LOGIN). POST { action: 'otpLogin', contact, code } logs in with it.
//   POST /api/auth  { action: 'driverLogin', phone, password }  driver app (web/driver.html): the password
//         TAC set on the Drivers page. POST { action: 'driverLogout' } signs the driver out.
//   GET  /api/auth  ->  { rates, business, places }  TAC's current prices, business details and served
//        cities with their areas (public: booking form, Terms page, receipts, admin panel).
// Success sets the tac_session cookie and returns the client's details.
const crypto = require('crypto');
const { getRates } = require('./_lib/rates');
const { getBusiness } = require('./_lib/business');
const { getPlaces } = require('./_lib/places');
const { route, fail, str, check } = require('./_lib/app');
const auth = require('./_lib/auth');
const { loadMe, createUser, passwordOf } = require('./_lib/users');
const { normLogin } = require('./_lib/catalog');
const { sendSms, smsStatus, smsNumber } = require('./_lib/sms');
const { sendEmail, emailStatus, resetEmail, loginEmail, isAddress } = require('./_lib/email');

const sleep = ms => new Promise(r => setTimeout(r, ms));
// Checked when the account doesn't exist, so a wrong contact takes as long as a wrong password.
const DUMMY_HASH = auth.hashPassword('not-a-real-password');

const CODE_MINUTES = 10;
const CODE_TRIES = 5;
const RESEND_SECONDS = 60;
const BAD_CODE = 'That code is wrong or has expired. Ask for a new one.';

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

// The account for a contact. A mobile number matches however it was typed at sign-up
// (98250 12345, +91 98250 12345, 09825012345 ...).
async function findUser(db, contact, cols) {
  const forms = [normLogin(contact)];
  const ten = smsNumber(contact).slice(2);
  if (ten) forms.push(ten, '91' + ten, '+91' + ten, '0' + ten);
  const marks = forms.map((_, i) => `$${i + 1}`).join(', ');
  const [u] = await db(`SELECT ${cols} FROM users WHERE login IN (${marks}) ORDER BY created_at LIMIT 1`, forms);
  return u;
}

// One-time codes, for a password reset or a log-in without the password. The code is stored
// only as an HMAC tied to the account and its purpose, so a database leak doesn't reveal it
// and a log-in code can't reset the password (or the other way round).
const codeHash = (userId, code, purpose) =>
  crypto.createHmac('sha256', process.env.SESSION_SECRET).update(`${purpose}:${userId}:${code}`).digest('hex');

const PURPOSES = {
  reset: { sms: 'reset', email: resetEmail, off: 'reset_off' },
  login: { sms: 'login', email: loginEmail, off: 'otp_off' },
};

/** Sends a code to the account's mobile and/or email. Same answer whether or not the account exists. */
async function sendCode({ db, body }, purpose) {
  const p = PURPOSES[purpose];
  const contact = str(body, 'contact', 120);
  check({ contact: contact ? '' : 'Enter your email or phone' });
  const bySms = smsStatus().events.includes(p.sms);
  const byEmail = emailStatus().configured;
  if (!bySms && !byEmail) fail(503, p.off);
  const u = await findUser(db, contact, 'id, phone, email, reset_sent_at');
  const now = Date.now();
  const canSms = bySms && u && smsNumber(u.phone);
  const canEmail = byEmail && u && isAddress(u.email);
  // No account, nowhere to send, or a code sent in the last minute: nothing is sent, same answer.
  if ((canSms || canEmail) && !(Number(u.reset_sent_at) > now - RESEND_SECONDS * 1000)) {
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    await db(
      'UPDATE users SET reset_code_hash = $1, reset_expires_at = $2, reset_attempts = 0, reset_sent_at = $3 WHERE id = $4',
      [codeHash(u.id, code, purpose), now + CODE_MINUTES * 60000, now, u.id],
    );
    const mail = p.email(code, CODE_MINUTES);
    const sent = await Promise.all([
      canSms ? sendSms(p.sms, u.phone, { otp: code }) : '',
      canEmail ? sendEmail(u.email, mail.subject, mail.text) : '',
    ]);
    if (!sent.includes('sent')) await db('UPDATE users SET reset_sent_at = NULL WHERE id = $1', [u.id]); // allow a retry
  }
  return { ok: true, minutes: CODE_MINUTES };
}

/** Checks a code (counting the try); returns { id, hash } or answers 422. */
async function checkCode(db, contact, code, purpose) {
  if (!contact) fail(400, 'bad_request');
  const who = await findUser(db, contact, 'id');
  // Count the try before checking it, so parallel guesses can't get past the limit.
  const [u] = await db(
    `UPDATE users SET reset_attempts = COALESCE(reset_attempts, 0) + 1
     WHERE id = $1 AND reset_code_hash IS NOT NULL AND reset_expires_at > $2 AND COALESCE(reset_attempts, 0) < $3
     RETURNING id, reset_code_hash`,
    [who ? who.id : '', Date.now(), CODE_TRIES],
  );
  const expected = Buffer.from(u ? u.reset_code_hash : '0'.repeat(64), 'hex');
  const given = Buffer.from(codeHash(u ? u.id : '-', code, purpose), 'hex');
  if (!u || !crypto.timingSafeEqual(expected, given)) {
    await sleep(600); // slow down guessing
    fail(422, 'invalid', { fields: { code: BAD_CODE } });
  }
  return { id: u.id, hash: u.reset_code_hash };
}

const codeOf = body => String(body.code ?? '').replace(/\s/g, '').slice(0, 10);
const CLEAR_CODE = 'reset_code_hash = NULL, reset_expires_at = NULL, reset_attempts = NULL, reset_sent_at = NULL';

const forgot = ctx => sendCode(ctx, 'reset');
const otp = ctx => sendCode(ctx, 'login');

async function reset({ req, db, body }) {
  const code = codeOf(body);
  const pw = passwordOf(body);
  check({
    code: /^\d{6}$/.test(code) ? '' : 'Enter the 6-digit code',
    password: pw.length < 8 ? 'Use at least 8 characters' : '',
  });
  const u = await checkCode(db, str(body, 'contact', 120), code, 'reset');
  // Used once. Signs out every other session of this account.
  const [done] = await db(
    `UPDATE users SET password_hash = $1, pw_changed_at = $2, ${CLEAR_CODE} WHERE id = $3 AND reset_code_hash = $4 RETURNING id`,
    [auth.hashPassword(pw), Date.now(), u.id, u.hash],
  );
  if (!done) fail(422, 'invalid', { fields: { code: BAD_CODE } });
  return signedIn(req, u.id, await loadMe(db, u.id));
}

async function otpLogin({ req, db, body }) {
  const code = codeOf(body);
  check({ code: /^\d{6}$/.test(code) ? '' : 'Enter the 6-digit code' });
  const u = await checkCode(db, str(body, 'contact', 120), code, 'login');
  // Used once.
  const [done] = await db(`UPDATE users SET ${CLEAR_CODE} WHERE id = $1 AND reset_code_hash = $2 RETURNING id`, [u.id, u.hash]);
  if (!done) fail(422, 'invalid', { fields: { code: BAD_CODE } });
  return signedIn(req, u.id, await loadMe(db, u.id));
}

// Drivers: phone number (in any form) + the password TAC set for them.
async function driverLogin({ req, db, body }) {
  const ten = smsNumber(str(body, 'phone', 30)).slice(2);
  const pw = passwordOf(body);
  if (!ten || !pw) {
    await sleep(600);
    fail(401, 'invalid_credentials');
  }
  const list = await db('SELECT id, name, phone, password_hash FROM drivers WHERE removed = 0 AND password_hash IS NOT NULL');
  const d = list.find(x => smsNumber(x.phone).slice(2) === ten);
  const ok = auth.verifyPassword(pw, d ? d.password_hash : DUMMY_HASH);
  if (!d || !ok) {
    await sleep(600); // slow down password guessing
    fail(401, 'invalid_credentials');
  }
  const token = auth.createDriverSession(d.id, process.env.SESSION_SECRET);
  return [200, { driver: { name: d.name } }, { 'Set-Cookie': auth.driverCookie(req, token) }];
}

const ACTIONS = { signup, login, forgot, reset, otp, otpLogin, driverLogin };

module.exports = route({
  GET: { auth: 'none', run: async ({ db }) => ({ rates: await getRates(db), business: await getBusiness(db), places: await getPlaces(db) }) },
  POST: {
    auth: 'none',
    run: ctx => {
      const action = ctx.body.action;
      if (action === 'logout') return [200, { ok: true }, { 'Set-Cookie': auth.clearClientCookie(ctx.req) }];
      if (action === 'driverLogout') return [200, { ok: true }, { 'Set-Cookie': auth.clearDriverCookie(ctx.req) }];
      if (Object.hasOwn(ACTIONS, action)) return ACTIONS[action](ctx);
      return fail(400, 'bad_request');
    },
  },
});
