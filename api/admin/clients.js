// Client accounts, for the signed-in admin.
//   GET    /api/admin/clients             -> { clients: [...] } newest first, with booking counts
//   GET    /api/admin/clients?id=u_…      -> { client: {..., addresses, tickets} }
//   POST   /api/admin/clients  { name, kind, company, contact, password }
//   PATCH  /api/admin/clients  { id, name, kind, company, phone, email, contact?, newPassword? }
//   DELETE /api/admin/clients?id=u_…      not while they have active bookings
// Password hashes are never sent. A new password signs the client out everywhere.
const { route, fail, str, check } = require('../_lib/app');
const { hashPassword } = require('../_lib/auth');
const { createUser, identity, passwordOf, CONTACT_TAKEN } = require('../_lib/users');
const { isEmail, isPhone, normLogin } = require('../_lib/catalog');

const LIST = `SELECT u.id, u.login, u.kind, u.name, u.company, u.phone, u.email, u.instructions, u.created_at,
    (SELECT COUNT(*) FROM bookings b WHERE b.user_id = u.id) AS bookings,
    (SELECT COUNT(*) FROM bookings b WHERE b.user_id = u.id AND b.status NOT IN ('delivered', 'cancelled')) AS active
  FROM users u`;

const shape = u => ({
  id: u.id,
  login: u.login, // what they sign in with: email or phone
  kind: u.kind,
  name: u.name,
  company: u.company || '',
  phone: u.phone || '',
  email: u.email || '',
  instructions: u.instructions || '',
  createdAt: Number(u.created_at),
  bookings: Number(u.bookings) || 0,
  active: Number(u.active) || 0,
});

async function one(db, id) {
  const [u] = await db(`${LIST} WHERE u.id = $1`, [id]);
  return u ? shape(u) : fail(404, 'not_found');
}

async function detail(db, id) {
  const client = await one(db, id);
  const addresses = await db('SELECT id, label, line, is_default FROM addresses WHERE user_id = $1 ORDER BY created_at, id', [id]);
  const [{ n }] = await db('SELECT COUNT(*) AS n FROM tickets WHERE user_id = $1', [id]);
  return {
    client: {
      ...client,
      addresses: addresses.map(a => ({ id: a.id, label: a.label, line: a.line, isDefault: Boolean(Number(a.is_default)) })),
      tickets: Number(n) || 0,
    },
  };
}

async function update({ db, body }) {
  const c = await one(db, str(body, 'id', 40));
  const { name, kind, company, errors } = identity(body);
  const phone = str(body, 'phone', 20);
  const email = str(body, 'email', 120);
  const contact = str(body, 'contact', 120) || c.login;
  const newPassword = passwordOf(body, 'newPassword');
  check({
    ...errors,
    phone: phone && !isPhone(phone) ? 'Enter a valid phone number' : '',
    email: email && !isEmail(email) ? 'Enter a valid email' : '',
    contact: !isEmail(contact) && !isPhone(contact) ? 'Enter a valid email or phone number' : '',
    newPassword: newPassword && newPassword.length < 8 ? 'Use at least 8 characters' : '',
  });
  try {
    await db(
      'UPDATE users SET name = $1, kind = $2, company = $3, phone = $4, email = $5, login = $6 WHERE id = $7',
      [name, kind, company || null, phone || null, email || null, normLogin(contact), c.id],
    );
  } catch (e) {
    if (e.code === '23505') fail(409, 'account_exists', { fields: { contact: CONTACT_TAKEN.replace(' Log in instead.', '') } });
    throw e;
  }
  if (newPassword) {
    await db('UPDATE users SET password_hash = $1, pw_changed_at = $2 WHERE id = $3', [hashPassword(newPassword), Date.now(), c.id]);
  }
  // Their bookings show the client's current name.
  await db("UPDATE bookings SET client = $1 WHERE user_id = $2 AND status NOT IN ('delivered', 'cancelled')", [company || name, c.id]);
  return detail(db, c.id);
}

async function remove({ db, query }) {
  const c = await one(db, String(query.id || ''));
  if (c.active) {
    const rows = await db("SELECT id FROM bookings WHERE user_id = $1 AND status NOT IN ('delivered', 'cancelled')", [c.id]);
    fail(409, 'active_bookings', {
      message: `${c.name} has active bookings (${rows.map(r => r.id).join(', ')}). Cancel or finish them first.`,
    });
  }
  // Past bookings stay for the records (with the client's name), no longer linked to an account.
  await db('UPDATE bookings SET user_id = NULL WHERE user_id = $1', [c.id]);
  await db('DELETE FROM addresses WHERE user_id = $1', [c.id]);
  await db('DELETE FROM tickets WHERE user_id = $1', [c.id]);
  await db('DELETE FROM users WHERE id = $1', [c.id]);
  return { deleted: c.id };
}

module.exports = route({
  GET: {
    auth: 'admin',
    run: async ({ db, query }) => (query.id
      ? detail(db, String(query.id))
      : { clients: (await db(`${LIST} ORDER BY u.created_at DESC LIMIT 1000`)).map(shape) }),
  },
  POST: {
    auth: 'admin',
    run: async ({ db, body }) => {
      const id = await createUser(db, body);
      return [201, await detail(db, id)];
    },
  },
  PATCH: { auth: 'admin', run: update },
  DELETE: { auth: 'admin', owner: true, run: remove },
});
