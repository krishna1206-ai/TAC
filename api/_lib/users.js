// Client accounts: row -> what the client app sees.

/** The signed-in client's details, as sent to the app. */
async function loadMe(db, userId) {
  const [u] = await db('SELECT * FROM users WHERE id = $1', [userId]);
  if (!u) return null;
  const addresses = await db(
    'SELECT id, label, line, is_default FROM addresses WHERE user_id = $1 ORDER BY created_at, id',
    [userId],
  );
  return {
    profile: {
      name: u.name,
      phone: u.phone || '',
      email: u.email || '',
      kind: u.kind,
      company: u.company || '',
    },
    instructions: u.instructions || '',
    notifReadAt: Number(u.notif_read_at) || 0,
    createdAt: Number(u.created_at),
    addresses: addresses.map(a => ({ id: a.id, label: a.label, line: a.line, isDefault: Boolean(Number(a.is_default)) })),
  };
}

module.exports = { loadMe };
