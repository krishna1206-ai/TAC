// The signed-in admin (the owner or a staff member).
//   GET   /api/admin/me  ->  200 { email, name, role, main } when signed in, 401 otherwise
//         (main: the owner set up on Vercel, who manages staff)
//   PATCH /api/admin/me  { currentPassword, newPassword }  change your own password.
//         Your other sessions are signed out; this browser gets a fresh session.
const auth = require('../_lib/auth');
const { route, fail, check } = require('../_lib/app');
const adminPassword = require('../_lib/adminPassword');

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function changePassword({ db, req, body, config, admin, adminPassword: owner }) {
  const cur = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const next = typeof body.newPassword === 'string' ? body.newPassword : '';
  if (cur.length > 200 || next.length > 200) fail(400, 'too_long');
  let hash = owner && owner.hash;
  if (!admin.main) [{ password_hash: hash }] = await db('SELECT password_hash FROM staff WHERE id = $1', [admin.id]);
  if (!cur || !auth.verifyPassword(cur, hash)) {
    await sleep(600); // slow down guessing
    fail(422, 'invalid', { fields: { currentPassword: cur ? 'That is not the current password' : 'Enter your current password' } });
  }
  check({
    newPassword: next.length < 12 ? 'Use at least 12 characters'
      : next === cur ? 'Choose a password different from the current one'
      : next.trim().toLowerCase() === admin.email ? "Don't use your email as the password" : '',
  });
  const now = Date.now();
  if (admin.main) {
    await adminPassword.save(db, config, auth.hashPassword(next), now);
  } else {
    await db('UPDATE staff SET password_hash = $1, pw_changed_at = $2 WHERE id = $3', [auth.hashPassword(next), now, admin.id]);
  }
  // A new session for this browser (made after the change, so it stays valid).
  const token = auth.createSession(admin.email, config.secret, now, admin.main ? {} : { sid: admin.id });
  return [200, { email: admin.email, changed: true }, { 'Set-Cookie': auth.sessionCookie(req, token) }];
}

module.exports = route({
  GET: {
    auth: 'admin',
    run: async ({ admin }) => ({ email: admin.email, name: admin.name, role: admin.role, main: Boolean(admin.main) }),
  },
  PATCH: { auth: 'admin', run: changePassword },
});
