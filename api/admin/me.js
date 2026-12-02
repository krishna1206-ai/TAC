// GET /api/admin/me  ->  200 { email } when signed in, 401 otherwise
const { getConfig, notConfigured, currentAdmin, send } = require('../_lib/auth');

module.exports = function me(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET' });
  const config = getConfig();
  if (!config) return send(res, 503, notConfigured());
  const email = currentAdmin(req, config);
  return email ? send(res, 200, { email }) : send(res, 401, { error: 'not_signed_in' });
};
