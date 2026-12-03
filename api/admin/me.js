// The signed-in admin.
//   GET   /api/admin/me  ->  200 { email, passwordFromPanel } when signed in, 401 otherwise
//   PATCH /api/admin/me  { currentPassword, newPassword }  change the admin password.
//         Other admin sessions are signed out; this browser gets a fresh session.
const auth = require('../_lib/auth');
const { route, fail, check } = require('../_lib/app');
const adminPassword = require('../_lib/adminPassword');

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function changePassword({ db, req, body, config, adminPassword: current }) {
  const cur = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const next = typeof body.newPassword === 'string' ? body.newPassword : '';
  if (cur.length > 200 || next.length > 200) fail(400, 'too_long');
  if (!cur || !auth.verifyPassword(cur, current.hash)) {
    await sleep(600); // slow down guessing
    fail(422, 'invalid', { fields: { currentPassword: cur ? 'That is not the current password' : 'Enter your current password' } });
  }
  check({
    newPassword: next.length < 12 ? 'Use at least 12 characters'
      : next === cur ? 'Choose a password different from the current one'
      : next.trim().toLowerCase() === config.email ? "Don't use your email as the password" : '',
  });
  const now = Date.now();
  await adminPassword.save(db, config, auth.hashPassword(next), now);
  // A new session for this browser (made after the change, so it stays valid).
  const token = auth.createSession(config.email, config.secret, now);
  return [200, { email: config.email, changed: true }, { 'Set-Cookie': auth.sessionCookie(req, token) }];
}

module.exports = route({
  GET: {
    auth: 'admin',
    run: async ({ adminEmail, adminPassword: p }) => ({ email: adminEmail, passwordFromPanel: p.fromPanel }),
  },
  PATCH: { auth: 'admin', run: changePassword },
});
