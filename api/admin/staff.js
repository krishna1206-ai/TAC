// Staff who can sign in to the admin panel. Owners only.
//   GET    /api/admin/staff  -> { staff: [...] }
//   POST   /api/admin/staff  { name, email, password, role: 'staff' | 'owner' }
//   PATCH  /api/admin/staff  { id, name?, email?, role?, newPassword? }   a new password or email signs them out
//   DELETE /api/admin/staff?id=...   removes them; they are signed out at once
// Staff can do the daily work; owners can also delete records, undo payments and manage staff.
const { route, fail, str, check } = require('../_lib/app');
const { newId } = require('../_lib/db');
const { hashPassword } = require('../_lib/auth');
const { isEmail } = require('../_lib/catalog');

const ROLES = ['staff', 'owner'];
const shape = r => ({
  id: r.id, email: r.email, name: r.name, role: r.role,
  createdAt: Number(r.created_at), pwChangedAt: Number(r.pw_changed_at) || undefined,
});

async function list({ db }) {
  return { staff: (await db('SELECT * FROM staff ORDER BY created_at')).map(shape) };
}

/** Checked name / email / role / password from the body. */
async function fields(db, config, body, { id, partial }) {
  const has = k => !partial || body[k] !== undefined;
  const out = {};
  const errors = {};
  if (has('name')) {
    out.name = str(body, 'name', 80).replace(/\s+/g, ' ');
    if (out.name.length < 2) errors.name = 'Enter their name';
  }
  if (has('email')) {
    out.email = str(body, 'email', 200).toLowerCase();
    if (!isEmail(out.email)) errors.email = 'Enter a valid email address';
    else if (out.email === config.email) errors.email = 'That is the owner\'s email';
    else {
      const [taken] = await db('SELECT id FROM staff WHERE email = $1 AND id <> $2', [out.email, id || '']);
      if (taken) errors.email = 'Someone on the staff already uses this email';
    }
  }
  if (has('role')) {
    out.role = ROLES.includes(body.role) ? body.role : '';
    if (!out.role) errors.role = 'Choose a role';
  }
  const pwKey = partial ? 'newPassword' : 'password';
  if (has(pwKey)) {
    const pw = typeof body[pwKey] === 'string' ? body[pwKey] : '';
    if (pw.length > 200) fail(400, 'too_long');
    if (pw.length < 12) errors[pwKey] = 'Use at least 12 characters';
    else out.password_hash = hashPassword(pw);
  }
  check(errors);
  return out;
}

async function create({ db, body, config }) {
  const f = await fields(db, config, body, {});
  const id = newId('s');
  await db(
    'INSERT INTO staff (id, email, name, role, password_hash, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
    [id, f.email, f.name, f.role, f.password_hash, Date.now()],
  );
  const [r] = await db('SELECT * FROM staff WHERE id = $1', [id]);
  return [201, { member: shape(r) }];
}

async function update({ db, body, config, admin }) {
  const id = str(body, 'id', 40);
  const [r] = await db('SELECT * FROM staff WHERE id = $1', [id]);
  if (!r) fail(404, 'not_found');
  if (id === admin.id && body.role !== undefined && body.role !== r.role) {
    fail(409, 'self', { message: "You can't change your own role." });
  }
  const f = await fields(db, config, body, { id, partial: true });
  // A new password or email ends their current sessions.
  if (f.password_hash || (f.email && f.email !== r.email)) f.pw_changed_at = Date.now();
  const cols = Object.keys(f);
  if (cols.length) {
    await db(`UPDATE staff SET ${cols.map((c, i) => `${c} = $${i + 1}`).join(', ')} WHERE id = $${cols.length + 1}`, [...cols.map(c => f[c]), id]);
  }
  const [u] = await db('SELECT * FROM staff WHERE id = $1', [id]);
  return { member: shape(u) };
}

async function remove({ db, query, admin }) {
  const id = String(query.id || '');
  if (id === admin.id) fail(409, 'self', { message: "You can't remove yourself." });
  const [r] = await db('DELETE FROM staff WHERE id = $1 RETURNING id', [id]);
  if (!r) fail(404, 'not_found');
  return { deleted: id };
}

module.exports = route({
  GET: { auth: 'admin', owner: true, run: list },
  POST: { auth: 'admin', owner: true, run: create },
  PATCH: { auth: 'admin', owner: true, run: update },
  DELETE: { auth: 'admin', owner: true, run: remove },
});
