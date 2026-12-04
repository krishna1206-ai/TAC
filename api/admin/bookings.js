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
const { route, fail, str, check } = require('../_lib/app');
const { SELECT, forAdmin, parseHistory, stage, NEXT, tripFields, insertBooking, fareFor, rupees, cancelReason } = require('../_lib/bookings');
const { PAYMENTS, CANCEL_REASONS_TAC, citiesBetween } = require('../_lib/catalog');
const { getPlaces, routeOf } = require('../_lib/places');
const { sendSms } = require('../_lib/sms');
const { getRates, snapshot } = require('../_lib/rates');

/** Texts the booking's client (registered clients only); returns the SMS result. */
async function smsClient(db, userId, event, vars) {
  if (!userId) return 'no_client';
  const [u] = await db('SELECT phone, login FROM users WHERE id = $1', [userId]);
  return u ? sendSms(event, u.phone || u.login, vars) : 'no_client';
}

const ACTIVE = "b.status NOT IN ('delivered', 'cancelled')";

async function one(db, id) {
  const [r] = await db(`${SELECT} WHERE b.id = $1`, [id]);
  return r || fail(404, 'not_found');
}

async function change({ db, body, admin }) {
  const id = str(body, 'id', 20);
  const r = await one(db, id);
  const st = stage(r);
  const history = parseHistory(r.history);
  const before = history.length; // entries added below get the admin's name
  const now = Date.now();
  const set = {};
  let extra = ''; // more WHERE conditions for this change
  let sms = null; // [event, vars] to text the client after saving

  if (body.action === 'accept') {
    sms = ['accepted', { id, when: r.eta }];
    if (st === 'new') {
      set.accepted_at = now;
      extra = ' AND accepted_at IS NULL'; // never accepted twice
      history.push({ at: now, text: 'Accepted by TAC' });
    } else if (st === 'cancelled') {
      // Bring a cancelled booking back: accepted, no driver, waiting for pickup.
      Object.assign(set, { status: 'booked', step: -1, driver_id: null, accepted_at: now, cancel_reason: null });
      history.push({ at: now, text: 'Accepted again by TAC' });
    } else {
      fail(409, 'cannot_accept', { message: 'This booking is already accepted.' });
    }
  } else if (body.action === 'assign') {
    if (!['new', 'accepted', 'assigned'].includes(st)) fail(409, 'cannot_assign', { message: 'Drivers can only be changed before pickup.' });
    const driverId = str(body, 'driverId', 40);
    const [d] = await db('SELECT * FROM drivers WHERE id = $1 AND removed = 0', [driverId]);
    if (!d) fail(422, 'invalid', { message: 'Choose a driver.' });
    if (d.vehicle !== r.vehicle_id) fail(422, 'invalid', { message: `${d.name} drives a different vehicle type.` });
    if (d.id === r.driver_id) return { booking: forAdmin(r) };
    const [busy] = await db(`SELECT b.id FROM bookings b WHERE b.driver_id = $1 AND ${ACTIVE} AND b.id <> $2`, [d.id, id]);
    if (busy) fail(409, 'driver_busy', { message: `${d.name} is on ${busy.id}.` });
    set.driver_id = d.id;
    if (st === 'new') {
      // Assigning a driver also accepts the booking.
      set.accepted_at = now;
      history.push({ at: now, text: 'Accepted by TAC' });
    }
    history.push({ at: now, text: `Driver assigned: ${d.name} (${d.plate})` });
    sms = ['driver', { id, driver: d.name, phone: d.phone }];
  } else if (body.action === 'advance') {
    const next = NEXT[st];
    if (!next) fail(409, 'cannot_advance', { message: st === 'new' ? 'Assign a driver first.' : 'This trip is finished.' });
    set.status = next.status;
    set.step = next.step;
    if (next.status === 'delivered') {
      set.eta = 'Delivered ' + new Date(now).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
    }
    history.push({ at: now, text: next.text });
    if (next.status === 'transit' && next.step === 0) sms = ['picked', { id, to: r.to_addr }];
    if (next.status === 'delivered') sms = ['delivered', { id }];
  } else if (body.action === 'price') {
    // Final fare from the actual distance. The fare defaults to the rate card; TAC can change it (e.g. a discount).
    if (r.status === 'cancelled') fail(409, 'cannot_price', { message: 'This booking was cancelled.' });
    if (r.paid_at) fail(409, 'paid', { message: 'This booking is paid. Mark it as not paid first to change the fare.' });
    const km = Number(body.distanceKm);
    const fare = body.fare === undefined || body.fare === '' || body.fare === null ? fareFor(r, km, await getRates(db)) : Number(body.fare);
    check({
      distanceKm: !(Number.isInteger(km) && km >= 1 && km <= 5000) ? 'Enter the distance in km (1 to 5000)' : '',
      fare: !(Number.isInteger(fare) && fare >= 1 && fare <= 10000000) ? 'Enter the fare in rupees' : '',
    });
    set.distance_km = km;
    set.fare = fare;
    extra = ' AND paid_at IS NULL';
    history.push({ at: now, text: `${r.fare ? 'Fare changed' : 'Fare set'}: ${rupees(fare)} for ${km} km` });
  } else if (body.action === 'paid') {
    if (r.status === 'cancelled') fail(409, 'cannot_pay', { message: 'This booking was cancelled.' });
    if (!r.fare) fail(409, 'no_fare', { message: 'Set the fare first.' });
    if (r.paid_at) fail(409, 'paid', { message: 'This booking is already paid.' });
    const method = PAYMENTS.includes(body.method) ? body.method : r.payment;
    set.paid_at = now;
    set.payment = method;
    extra = ' AND paid_at IS NULL';
    history.push({ at: now, text: `Payment received: ${rupees(r.fare)} by ${method}` });
  } else if (body.action === 'unpaid') {
    if (admin.role !== 'owner') fail(403, 'owner_only', { message: 'Only the owner can undo a payment.' });
    if (!r.paid_at) fail(409, 'not_paid', { message: 'This booking is not marked as paid.' });
    set.paid_at = null;
    extra = ' AND paid_at IS NOT NULL';
    history.push({ at: now, text: 'Payment marked as not received' });
  } else if (body.action === 'cancel') {
    if (r.status !== 'booked') fail(409, 'cannot_cancel', { message: 'Only bookings not yet picked up can be cancelled.' });
    if (r.paid_at) fail(409, 'paid', { message: 'This booking is paid. Mark it as not paid (after refunding) before cancelling.' });
    const reason = cancelReason(body, CANCEL_REASONS_TAC);
    if (!reason) fail(422, 'invalid', { fields: { reason: 'Choose why you are cancelling' } });
    set.status = 'cancelled';
    set.driver_id = null;
    set.cancel_reason = reason;
    history.push({ at: now, text: `Cancelled by TAC: ${reason}` });
    sms = ['cancelled', { id, reason }];
  } else if (body.action === 'edit') {
    // Trip details can change until pickup. The old date is kept if not changed.
    if (r.status !== 'booked') fail(409, 'cannot_edit', { message: 'Details can only be changed before pickup.' });
    const t = tripFields(body, { keepDate: r.pickup_date });
    Object.assign(set, {
      from_addr: t.pickup, to_addr: t.drop, vehicle_id: t.vehicleId, goods: t.goods, weight_kg: t.weightKg,
      helper: t.helper, payment: t.payment, eta: t.eta, pickup_date: t.pickupDate, slot: t.slot,
      instructions: str(body, 'instructions', 300) || null,
    });
    // A different vehicle takes today's prices; otherwise the prices from booking stay.
    if (t.vehicleId !== r.vehicle_id || r.rate_base == null) Object.assign(set, snapshot(await getRates(db), t.vehicleId));
    if (!r.user_id) {
      const client = str(body, 'client', 80);
      if (client.length < 2) fail(422, 'invalid', { fields: { client: "Enter the client's name" } });
      set.client = client;
    }
    history.push({ at: now, text: 'Details updated by TAC' });
    // A driver with a different vehicle type can't do the new trip.
    if (r.driver_id && t.vehicleId !== r.vehicle_id) {
      set.driver_id = null;
      history.push({ at: now, text: `Driver removed: ${r.driver_name} has a different vehicle` });
    }
  } else if (body.action === 'checkpoint') {
    // A stop on the way between cities, e.g. "Arrived at Bharuch" / "Dispatched from Bharuch".
    if (st !== 'picked') fail(409, 'cannot_checkpoint', { message: 'Stops can be added after pickup, before the goods reach the city.' });
    const city = str(body, 'city', 40).replace(/\s+/g, ' ').replace(/,/g, '');
    const kind = body.kind === 'dispatched' ? 'dispatched' : body.kind === 'arrived' ? 'arrived' : '';
    // Only cities on the road between pickup and drop (any city if either end is off the route).
    const between = citiesBetween(r.from_addr, r.to_addr, routeOf(await getPlaces(db)));
    if (between && !between.length) fail(409, 'no_stops', { message: 'There are no cities between pickup and drop.' });
    check({
      city: city.length < 2 ? 'Choose the city'
        : between && !between.some(c => c.toLowerCase() === city.toLowerCase()) ? `Choose a city between pickup and drop: ${between.join(', ')}` : '',
      kind: kind ? '' : 'Choose arrived or dispatched',
    });
    history.push({ at: now, text: kind === 'arrived' ? `Arrived at ${city}` : `Dispatched from ${city}` });
    // Status and step stay the same, so make sure nobody else changed the booking meanwhile.
    extra = r.updated_at == null ? ' AND updated_at IS NULL' : ` AND updated_at = ${Number(r.updated_at)}`;
  } else {
    fail(400, 'bad_request');
  }

  for (const h of history.slice(before)) h.by = admin.name; // who did it (admin panel only)
  const cols = Object.keys(set);
  const params = [...cols.map(c => set[c]), JSON.stringify(history), now, id, r.status, Number(r.step)];
  const n = cols.length;
  const sameDriver = r.driver_id ? `driver_id = $${n + 6}` : 'driver_id IS NULL';
  if (r.driver_id) params.push(r.driver_id);
  const done = await db(
    `UPDATE bookings SET ${cols.map((c, i) => `${c} = $${i + 1}, `).join('')}history = $${n + 1}, updated_at = $${n + 2}
     WHERE id = $${n + 3} AND status = $${n + 4} AND step = $${n + 5} AND ${sameDriver}${extra} RETURNING id`,
    params,
  );
  if (!done.length) fail(409, 'changed', { message: 'This booking was just changed. Showing the latest.' });
  const booking = forAdmin(await one(db, id));
  return sms ? { booking, sms: await smsClient(db, r.user_id, ...sms) } : { booking };
}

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
