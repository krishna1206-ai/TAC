// The signed-in client.
//   GET   /api/me  -> { profile, instructions, notifReadAt, createdAt, addresses }
//   PATCH /api/me  { profile?: {name, phone, email}, instructions?, notifReadAt?, addresses?: [...] }
//         Only the parts sent are changed. Addresses replace the whole list.
const { route, fail, str, check } = require('./_lib/app');
const { newId } = require('./_lib/db');
const { loadMe } = require('./_lib/users');
const { isEmail, isPhone, ADDRESS_LABELS } = require('./_lib/catalog');

async function me(db, userId) {
  const out = await loadMe(db, userId);
  if (!out) fail(401, 'not_signed_in'); // account no longer exists
  return out;
}

async function saveAddresses(db, userId, list) {
  if (!Array.isArray(list) || list.length > 20) fail(400, 'bad_request', { field: 'addresses' });
  const clean = list.map((a, i) => {
    if (!a || typeof a !== 'object') fail(400, 'bad_request', { field: 'addresses' });
    const line = str(a, 'line', 200);
    const label = ADDRESS_LABELS.includes(a.label) ? a.label : 'Other';
    if (line.length < 8) fail(422, 'invalid', { fields: { line: 'Enter the full address, with area and city' } });
    const id = typeof a.id === 'string' && /^[\w-]{1,40}$/.test(a.id) ? a.id : newId('a_');
    return { id, label, line, isDefault: Boolean(a.isDefault), order: i };
  });
  // Exactly one default (the first one marked, else the first address).
  const def = Math.max(0, clean.findIndex(a => a.isDefault));
  clean.forEach((a, i) => (a.isDefault = i === def));

  // Replace this user's list. Deletes and inserts are scoped to user_id, so a
  // client can never change another user's addresses.
  await db('DELETE FROM addresses WHERE user_id = $1', [userId]);
  const now = Date.now();
  for (const a of clean) {
    await db(
      'INSERT INTO addresses (id, user_id, label, line, is_default, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
      [a.id, userId, a.label, a.line, a.isDefault ? 1 : 0, now + a.order],
    ).catch(async e => {
      // Id already used by another user's address: store under a fresh id.
      if (e.code !== '23505') throw e;
      await db(
        'INSERT INTO addresses (id, user_id, label, line, is_default, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
        [newId('a_'), userId, a.label, a.line, a.isDefault ? 1 : 0, now + a.order],
      );
    });
  }
}

module.exports = route({
  GET: { run: ({ db, userId }) => me(db, userId) },

  PATCH: {
    run: async ({ db, userId, body }) => {
      await me(db, userId);

      if (body.profile !== undefined) {
        const p = body.profile && typeof body.profile === 'object' ? body.profile : fail(400, 'bad_request');
        const name = str(p, 'name', 80).replace(/\s+/g, ' ');
        const phone = str(p, 'phone', 20);
        const email = str(p, 'email', 120);
        check({
          name: name.length < 2 ? 'Enter your full name' : '',
          phone: phone && !isPhone(phone) ? 'Enter a valid phone number' : '',
          email: email && !isEmail(email) ? 'Enter a valid email' : '',
        });
        await db('UPDATE users SET name = $1, phone = $2, email = $3 WHERE id = $4', [name, phone || null, email || null, userId]);
      }

      if (body.instructions !== undefined) {
        const t = str(body, 'instructions', 300);
        await db('UPDATE users SET instructions = $1 WHERE id = $2', [t || null, userId]);
      }

      if (body.notifReadAt !== undefined) {
        const t = Number(body.notifReadAt);
        if (!Number.isFinite(t) || t < 0) fail(400, 'bad_request', { field: 'notifReadAt' });
        await db('UPDATE users SET notif_read_at = $1 WHERE id = $2', [Math.min(Math.round(t), Date.now()), userId]);
      }

      if (body.addresses !== undefined) await saveAddresses(db, userId, body.addresses);

      return me(db, userId);
    },
  },
});
