// POST /api/admin/login  { email, password }  ->  200 { email } + session cookie
// For the owner (ADMIN_EMAIL) and for staff added on the panel (staff table).
const {
  getConfig,
  notConfigured,
  readJson,
  safeEqual,
  verifyPassword,
  createSession,
  sessionCookie,
  sameOrigin,
  send,
} = require('../_lib/auth');
const { getDb, dbProblems } = require('../_lib/db');
const adminPassword = require('../_lib/adminPassword');

const sleep = ms => new Promise(r => setTimeout(r, ms));

module.exports = async function login(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'method_not_allowed' }, { Allow: 'POST' });
  if (!sameOrigin(req)) return send(res, 403, { error: 'forbidden' });

  const config = getConfig();
  if (!config) return send(res, 503, notConfigured());

  let body;
  try {
    body = await readJson(req);
  } catch {
    return send(res, 400, { error: 'bad_request' });
  }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password || email.length > 200 || password.length > 200) {
    return send(res, 400, { error: 'bad_request' });
  }

  // The owner (ADMIN_EMAIL; password may have been changed from the panel) or a staff member.
  const isOwner = safeEqual(email, config.email);
  let hash = config.hash;
  let member = null;
  if (!dbProblems().length) {
    try {
      const db = await getDb();
      if (isOwner) hash = (await adminPassword.effective(db, config)).hash;
      else [member] = await db('SELECT id, email, password_hash FROM staff WHERE email = $1', [email]);
    } catch (e) {
      console.error(e);
      return send(res, 500, { error: 'server_error' });
    }
  }

  // Always check a password, so an unknown email takes as long as a wrong password.
  const passwordOk = verifyPassword(password, member ? member.password_hash : hash);
  if (!(isOwner || member) || !passwordOk) {
    await sleep(600); // slow down password guessing
    return send(res, 401, { error: 'invalid_credentials' });
  }

  const token = member
    ? createSession(member.email, config.secret, Date.now(), { sid: member.id })
    : createSession(config.email, config.secret);
  return send(res, 200, { email }, { 'Set-Cookie': sessionCookie(req, token) });
};
