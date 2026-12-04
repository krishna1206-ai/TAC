// The signed-in admin (the owner or a staff member).
//   GET   /api/admin/me  ->  200 { email, name, role, main } when signed in, 401 otherwise
//         (main: the owner set up on Vercel, who manages staff)
//   PATCH /api/admin/me  { currentPassword, newPassword }  change your own password.
//         Your other sessions are signed out; this browser gets a fresh session.
//   POST  /api/admin/me  { action: 'testSms', event, phone }  owners: send one booking SMS with sample
//         values to a number, to check the MSG91 setup. GET includes sms: { configured, events } for owners.
//   POST  /api/admin/me  { action: 'testEmail', to }  owners: send a sample reset email (Resend setup).
//         GET includes email_out: { configured } for owners.
//   POST  /api/admin/me  { action: 'saveRates', vehicles: { mini: { base, perKm }, ... }, helpFee }  owners:
//         change the prices (new bookings only; each booking keeps its prices from when it was made).
//   POST  /api/admin/me  { action: 'saveBusiness', name, address, phone, email, gstin }  owners: the business
//         details printed on receipts.
//   POST  /api/admin/me  { action: 'savePlaces', cities: [{ name, areas: [...], onRoute }] }  owners: the cities and
//         areas clients choose from, in road order (main-road cities give the stops between pickup and drop).
//   POST  /api/admin/me  { action: 'clearTestData', confirm: 'DELETE' }  owners: delete all bookings,
//         support requests and the sample drivers before going live (client accounts stay).
const auth = require('../_lib/auth');
const { route, fail, check } = require('../_lib/app');
const adminPassword = require('../_lib/adminPassword');
const { sendSms, smsNumber, smsStatus, EVENTS } = require('../_lib/sms');
const { sendEmail, emailStatus, resetEmail, isAddress } = require('../_lib/email');
const { STARTER_DRIVERS } = require('../_lib/db');
const { saveRates } = require('../_lib/rates');
const { saveBusiness } = require('../_lib/business');
const { savePlaces } = require('../_lib/places');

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

// Sample values for a test message, per template.
const SAMPLE = {
  accepted: { id: 'TAC-B123456', when: 'Fri, 4 Dec, 2 - 5 PM' },
  driver: { id: 'TAC-B123456', driver: 'Ramesh Patel', phone: '+91 90000 00001' },
  picked: { id: 'TAC-B123456', to: 'Vapi' },
  delivered: { id: 'TAC-B123456' },
  cancelled: { id: 'TAC-B123456', reason: 'No vehicle available' },
  reset: { otp: '123456' },
  login: { otp: '123456' },
};

async function testEmail({ body }) {
  const to = typeof body.to === 'string' ? body.to.trim().slice(0, 120) : '';
  check({ to: isAddress(to) ? '' : 'Enter an email address' });
  const mail = resetEmail('123456', 10);
  return { email: await sendEmail(to, '[Test] ' + mail.subject, mail.text) };
}

// One-time clean-up before going live: test bookings, support requests and the sample
// drivers go; client accounts, staff and settings stay. Remaining drivers' trip counts restart.
async function clearTestData({ db, body }) {
  check({ confirm: body.confirm === 'DELETE' ? '' : 'Type DELETE to confirm' });
  const now = Date.now();
  const ids = STARTER_DRIVERS.map(d => d[0]);
  const tickets = await db('DELETE FROM tickets RETURNING id');
  const bookings = await db('DELETE FROM bookings RETURNING id');
  const drivers = await db(`DELETE FROM drivers WHERE id IN (${ids.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, ids);
  await db('UPDATE drivers SET trips = 0');
  for (const key of ['starter_drivers_removed', 'test_data_cleared']) {
    await db('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [key, String(now)]);
  }
  return { cleared: { bookings: bookings.length, tickets: tickets.length, drivers: drivers.length }, clearedAt: now };
}

async function testSms(ctx) {
  const { body } = ctx;
  if (body.action === 'clearTestData') return clearTestData(ctx);
  if (body.action === 'saveRates') return { rates: await saveRates(ctx.db, body) };
  if (body.action === 'savePlaces') return { places: await savePlaces(ctx.db, body) };
  if (body.action === 'saveBusiness') return { business: await saveBusiness(ctx.db, body) };
  if (body.action === 'testEmail') return testEmail({ body });
  if (body.action !== 'testSms') fail(400, 'bad_request');
  const event = Object.keys(EVENTS).includes(body.event) ? body.event : '';
  const phone = typeof body.phone === 'string' ? body.phone.slice(0, 30) : '';
  check({ event: event ? '' : 'Choose a message', phone: smsNumber(phone) ? '' : 'Enter an Indian mobile number' });
  const result = await sendSms(event, phone, SAMPLE[event]);
  return { sms: result };
}

module.exports = route({
  GET: {
    auth: 'admin',
    run: async ({ db, admin }) => {
      const me = { email: admin.email, name: admin.name, role: admin.role, main: Boolean(admin.main) };
      if (admin.role !== 'owner') return me;
      const [c] = await db("SELECT value FROM settings WHERE key = 'test_data_cleared'");
      return { ...me, sms: smsStatus(), email_out: emailStatus(), testDataClearedAt: c ? Number(c.value) : 0 };
    },
  },
  POST: { auth: 'admin', owner: true, run: testSms },
  PATCH: { auth: 'admin', run: changePassword },
});
