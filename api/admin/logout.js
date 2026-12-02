// POST /api/admin/logout  ->  clears the session cookie
const { clearCookie, sameOrigin, send } = require('../_lib/auth');

module.exports = function logout(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'method_not_allowed' }, { Allow: 'POST' });
  if (!sameOrigin(req)) return send(res, 403, { error: 'forbidden' });
  return send(res, 200, { ok: true }, { 'Set-Cookie': clearCookie(req) });
};
