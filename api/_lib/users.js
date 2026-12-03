// Client accounts: shared rules for sign-up and the admin's Clients page.
const { fail, str, check } = require('./app');
const { hashPassword } = require('./auth');
const { newId } = require('./db');
const { isEmail, isPhone, normLogin } = require('./catalog');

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

/** Password from a request body (type and length checked). */
function passwordOf(body, key = 'password') {
  const p = body[key];
  if (p === undefined || p === null || p === '') return '';
  if (typeof p !== 'string' || p.length > 200) fail(400, 'bad_request', { field: key });
  return p;
}

/** Name, kind and company from a body, checked. */
function identity(body) {
  const name = str(body, 'name', 80).replace(/\s+/g, ' ');
  const kind = body.kind === 'business' ? 'business' : 'individual';
  const company = kind === 'business' ? str(body, 'company', 80) : '';
  return {
    name, kind, company,
    errors: {
      name: name.length < 2 ? 'Enter your full name' : '',
      company: kind === 'business' && company.length < 2 ? 'Enter your company name' : '',
    },
  };
}

const CONTACT_TAKEN = 'An account with this email or phone already exists. Log in instead.';

/** Creates a client account; returns its id. Used by sign-up and by admins. */
async function createUser(db, body) {
  const { name, kind, company, errors } = identity(body);
  const contact = str(body, 'contact', 120);
  const pw = passwordOf(body);
  check({
    ...errors,
    contact: !isEmail(contact) && !isPhone(contact) ? 'Enter a valid email or phone number' : '',
    password: pw.length < 8 ? 'Use at least 8 characters' : '',
  });
  const id = newId('u_');
  const loginKey = normLogin(contact);
  try {
    await db(
      `INSERT INTO users (id, login, password_hash, kind, name, company, phone, email, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, loginKey, hashPassword(pw), kind, name, company || null,
        isEmail(contact) ? null : contact, isEmail(contact) ? loginKey : null, Date.now()],
    );
  } catch (e) {
    if (e.code === '23505') fail(409, 'account_exists', { fields: { contact: CONTACT_TAKEN } });
    throw e;
  }
  return id;
}

module.exports = { loadMe, createUser, identity, passwordOf, CONTACT_TAKEN };
