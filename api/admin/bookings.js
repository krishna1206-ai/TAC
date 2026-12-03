// All bookings, for the signed-in admin.
//   GET   /api/admin/bookings  -> { bookings: [...] } newest first
//   PATCH /api/admin/bookings  { id, action: 'accept' }   accept a new booking, or accept a cancelled one again
//   PATCH /api/admin/bookings  { id, action: 'assign', driverId }   (also accepts it, if not yet)
//   PATCH /api/admin/bookings  { id, action: 'advance' }   next status step
//   PATCH /api/admin/bookings  { id, action: 'cancel' }
//   PATCH /api/admin/bookings  { id, action: 'edit', pickup, drop, weightKg, goods, vehicleId, date, slot, payment, helper, instructions, client }
//   POST  /api/admin/bookings  { clientId | client, pickup, drop, weightKg, goods, vehicleId, date, slot, payment, helper, instructions }
//   DELETE /api/admin/bookings?id=TAC-B123456   cancelled or delivered only
// Each change only applies if the booking is still in the state the admin saw
// (status, step and driver); otherwise 409 "changed" and the panel reloads.
const { route, fail, str } = require('../_lib/app');
const { SELECT, forAdmin, parseHistory, stage, NEXT, tripFields, insertBooking } = require('../_lib/bookings');

const ACTIVE = "b.status NOT IN ('delivered', 'cancelled')";

async function one(db, id) {
  const [r] = await db(`${SELECT} WHERE b.id = $1`, [id]);
  return r || fail(404, 'not_found');
}

async function change({ db, body }) {
  const id = str(body, 'id', 20);
  const r = await one(db, id);
  const st = stage(r);
  const history = parseHistory(r.history);
  const now = Date.now();
  const set = {};
  let extra = ''; // more WHERE conditions for this change

  if (body.action === 'accept') {
    if (st === 'new') {
      set.accepted_at = now;
      extra = ' AND accepted_at IS NULL'; // never accepted twice
      history.push({ at: now, text: 'Accepted by TAC' });
    } else if (st === 'cancelled') {
      // Bring a cancelled booking back: accepted, no driver, waiting for pickup.
      Object.assign(set, { status: 'booked', step: -1, driver_id: null, accepted_at: now });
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
  } else if (body.action === 'advance') {
    const next = NEXT[st];
    if (!next) fail(409, 'cannot_advance', { message: st === 'new' ? 'Assign a driver first.' : 'This trip is finished.' });
    set.status = next.status;
    set.step = next.step;
    if (next.status === 'delivered') {
      set.eta = 'Delivered ' + new Date(now).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
    }
    history.push({ at: now, text: next.text });
  } else if (body.action === 'cancel') {
    if (r.status !== 'booked') fail(409, 'cannot_cancel', { message: 'Only bookings not yet picked up can be cancelled.' });
    set.status = 'cancelled';
    set.driver_id = null;
    history.push({ at: now, text: 'Cancelled by admin' });
  } else if (body.action === 'edit') {
    // Trip details can change until pickup. The old date is kept if not changed.
    if (r.status !== 'booked') fail(409, 'cannot_edit', { message: 'Details can only be changed before pickup.' });
    const t = tripFields(body, { keepDate: r.pickup_date });
    Object.assign(set, {
      from_addr: t.pickup, to_addr: t.drop, vehicle_id: t.vehicleId, goods: t.goods, weight_kg: t.weightKg,
      helper: t.helper, payment: t.payment, eta: t.eta, pickup_date: t.pickupDate, slot: t.slot,
      instructions: str(body, 'instructions', 300) || null,
    });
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
  } else {
    fail(400, 'bad_request');
  }

  const cols = Object.keys(set);
  const params = [...cols.map(c => set[c]), JSON.stringify(history), now, id, r.status, Number(r.step)];
  const n = cols.length;
  const sameDriver = r.driver_id ? `driver_id = $${n + 6}` : 'driver_id IS NULL';
  if (r.driver_id) params.push(r.driver_id);
  const done = await db(
    `UPDATE bookings SET ${cols.map((c, i) => `${c} = $${i + 1}`).join(', ')}, history = $${n + 1}, updated_at = $${n + 2}
     WHERE id = $${n + 3} AND status = $${n + 4} AND step = $${n + 5} AND ${sameDriver}${extra} RETURNING id`,
    params,
  );
  if (!done.length) fail(409, 'changed', { message: 'This booking was just changed. Showing the latest.' });
  return { booking: forAdmin(await one(db, id)) };
}

/** New booking made by TAC: for a registered client (they see it in their app) or a walk-in. */
async function create({ db, body }) {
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
  const id = await insertBooking(db, { userId, client, trip, instructions: str(body, 'instructions', 300), text: 'Booked by TAC', accepted: true });
  return [201, { booking: forAdmin(await one(db, id)) }];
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
  DELETE: { auth: 'admin', run: remove },
});
