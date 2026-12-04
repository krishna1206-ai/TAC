// All bookings, for the signed-in admin.
//   GET   /api/admin/bookings  -> { bookings: [...] } newest first
//   PATCH /api/admin/bookings  { id, action: 'accept' }   accept a new booking, or accept a cancelled one again
//   PATCH /api/admin/bookings  { id, action: 'assign', driverId }   (also accepts it, if not yet)
//   PATCH /api/admin/bookings  { id, action: 'advance' }   next status step
//   PATCH /api/admin/bookings  { id, action: 'checkpoint', city, kind: 'arrived' | 'dispatched' }   a stop between
//         cities, while the goods are on the way (after pickup, before "Reached city"); shown in the client's journey
//   PATCH /api/admin/bookings  { id, action: 'price', distanceKm, fare? }   final fare (defaults to the rate card)
//   PATCH /api/admin/bookings  { id, action: 'paid', method }   payment received (Cash / UPI / Card)
//   PATCH /api/admin/bookings  { id, action: 'unpaid' }   undo a payment
//   PATCH /api/admin/bookings  { id, action: 'cancel', reason, reasonText? }   reason required; not once paid
//   PATCH /api/admin/bookings  { id, action: 'edit', pickup, drop, weightKg, goods, vehicleId, date, slot, payment, helper, instructions, client }
//   POST  /api/admin/bookings  { clientId | client, pickup, drop, weightKg, goods, vehicleId, date, slot, payment, helper, instructions }
//   DELETE /api/admin/bookings?id=TAC-B123456   cancelled or delivered only; owners only
// New history entries record the admin's name (by), shown in the panel, not to clients.
// Accept, driver, pickup, delivery and TAC cancels text the client when SMS is set up
// (api/_lib/sms.js); the response says how it went: sms: 'sent' | 'failed' | 'off' | 'no_number' | 'no_client'.
// Each change only applies if the booking is still in the state the admin saw
// (status, step and driver); otherwise 409 "changed" and the panel reloads.
const { route, fail, str } = require('../_lib/app');
const { SELECT, forAdmin, tripFields, insertBooking } = require('../_lib/bookings');
const { smsClient, one, change } = require('../_lib/tripActions');

/** New booking made by TAC: for a registered client (they see it in their app) or a walk-in. */
async function create({ db, body, admin }) {
  const trip = tripFields(body);
  const clientId = str(body, 'clientId', 40);
  let client, userId = null;
  if (clientId) {
    const [u] = await db('SELECT id, name, company FROM users WHERE id = $1', [clientId]);
    if (!u) fail(422, 'invalid', { fields: { client: 'That client no longer exists' } });
    userId = u.id;
    client = u.company || u.name;
  } else {
    client = str(body, 'client', 80).replace(/\s+/g, ' ');
    if (client.length < 2) fail(422, 'invalid', { fields: { client: "Choose a client or enter the walk-in client's name" } });
  }
  // TAC made it, so it is accepted straight away.
  const id = await insertBooking(db, { userId, client, trip, instructions: str(body, 'instructions', 300), text: 'Booked by TAC', accepted: true, by: admin.name });
  const booking = forAdmin(await one(db, id));
  return [201, { booking, sms: await smsClient(db, userId, 'accepted', { id, when: booking.eta }) }];
}

/** Permanently delete a finished or cancelled booking. Active ones must be cancelled first. */
async function remove({ db, query }) {
  const r = await one(db, String(query.id || ''));
  if (r.status !== 'cancelled' && r.status !== 'delivered') {
    fail(409, 'active', { message: 'Cancel this booking first. Only cancelled or delivered bookings can be deleted.' });
  }
  await db("DELETE FROM bookings WHERE id = $1 AND status IN ('cancelled', 'delivered')", [r.id]);
  // Support requests about it stay, without the link.
  await db('UPDATE tickets SET shipment_id = NULL WHERE shipment_id = $1', [r.id]);
  return { deleted: r.id };
}

module.exports = route({
  GET: {
    auth: 'admin',
    run: async ({ db }) => ({ bookings: (await db(`${SELECT} ORDER BY b.created_at DESC LIMIT 500`)).map(forAdmin) }),
  },
  POST: { auth: 'admin', run: create },
  PATCH: { auth: 'admin', run: change },
  DELETE: { auth: 'admin', owner: true, run: remove },
});
