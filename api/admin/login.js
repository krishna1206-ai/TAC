// POST /api/admin/login  { email, password }  ->  200 { email } + session cookie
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

  // Always check both, so a wrong email takes as long as a wrong password.
  const emailOk = safeEqual(email, config.email);
  const passwordOk = verifyPassword(password, config.hash);
  if (!emailOk || !passwordOk) {
    await sleep(600); // slow down password guessing
    return send(res, 401, { error: 'invalid_credentials' });
  }

  const token = createSession(config.email, config.secret);
  return send(res, 200, { email: config.email }, { 'Set-Cookie': sessionCookie(req, token) });
};
