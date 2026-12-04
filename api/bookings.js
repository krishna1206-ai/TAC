// The signed-in client's vehicle bookings.
//   GET   /api/bookings                 -> { bookings: [...] } newest first
//   POST  /api/bookings  { pickup, drop, weightKg, goods, vehicleId, dayOffset, slot, payment, helper }
//   PATCH /api/bookings  { id, action: 'cancel', reason?, reasonText? }
//   PATCH /api/bookings  { id, action: 'rate', stars, comment }
// The signed-in driver's trips (driver app, web/driver.html):
//   GET   /api/bookings?as=driver   -> { driver, trips: [active], done: [last 10 delivered] }
//   PATCH /api/bookings?as=driver  { id, stage, action: 'advance' }   next trip step (picked up ... delivered)
//   PATCH /api/bookings?as=driver  { id, stage, action: 'checkpoint', city, kind }   a stop on the way
//         stage: the step the driver's screen showed, so a double tap can't skip a step.
const { route, fail, str } = require('./_lib/app');
const { SELECT, forClient, parseHistory, tripFields, insertBooking, cancelReason, stage, NEXT } = require('./_lib/bookings');
const { CANCEL_REASONS_CLIENT, VEHICLES, citiesBetween } = require('./_lib/catalog');
const { getPlaces, routeOf } = require('./_lib/places');
const tripActions = require('./_lib/tripActions');

async function one(db, userId, id) {
  const [r] = await db(`${SELECT} WHERE b.id = $1 AND b.user_id = $2`, [id, userId]);
  return r || fail(404, 'not_found');
}

async function create({ db, userId, body }) {
  const trip = tripFields(body); // dayOffset 0–2 from the app
  const [u] = await db('SELECT name, company, instructions FROM users WHERE id = $1', [userId]);
  if (!u) fail(401, 'not_signed_in');
  const id = await insertBooking(db, { userId, client: u.company || u.name, trip, instructions: u.instructions, text: 'Booked by client' });
  return [201, { booking: forClient(await one(db, userId, id)) }];
}

async function change({ db, userId, body }) {
  const id = str(body, 'id', 20);
  const r = await one(db, userId, id);
  const history = parseHistory(r.history);
  const now = Date.now();

  if (body.action === 'cancel') {
    if (r.status !== 'booked') fail(409, 'cannot_cancel', { message: 'This booking can no longer be cancelled.' });
    if (r.paid_at) fail(409, 'paid', { message: 'This booking is already paid. Please contact TAC to cancel it.' });
    const reason = cancelReason(body, CANCEL_REASONS_CLIENT); // optional for the client
    history.push({ at: now, text: reason ? 'Cancelled by you: ' + reason : 'Cancelled by you' });
    // Only if still "booked" and unpaid (the admin may have just changed it).
    const done = await db(
      `UPDATE bookings SET status = 'cancelled', driver_id = NULL, cancel_reason = $5, history = $1, updated_at = $2
       WHERE id = $3 AND user_id = $4 AND status = 'booked' AND paid_at IS NULL RETURNING id`,
      [JSON.stringify(history), now, id, userId, reason || null],
    );
    if (!done.length) fail(409, 'cannot_cancel', { message: 'This booking can no longer be cancelled.' });
  } else if (body.action === 'rate') {
    const stars = Number(body.stars);
    if (![1, 2, 3, 4, 5].includes(stars)) fail(422, 'invalid', { fields: { stars: 'Choose 1 to 5 stars' } });
    const comment = str(body, 'comment', 500);
    if (r.status !== 'delivered') fail(409, 'not_delivered');
    if (r.rating_stars) fail(409, 'already_rated');
    history.push({ at: now, text: `Rated ${stars} stars` });
    await db(
      `UPDATE bookings SET rating_stars = $1, rating_comment = $2, history = $3, updated_at = $4
       WHERE id = $5 AND user_id = $6 AND rating_stars IS NULL`,
      [stars, comment || null, JSON.stringify(history), now, id, userId],
    );
  } else {
    fail(400, 'bad_request');
  }
  return { booking: forClient(await one(db, userId, id)) };
}

/* ---------------- driver app ---------------- */

/** What a driver sees of a trip: where, what, the client's number, and what to collect. */
async function forDriver(db, r, route) {
  let phone = '';
  if (r.user_id) {
    const [u] = await db('SELECT phone, login FROM users WHERE id = $1', [r.user_id]);
    phone = u ? u.phone || (/^\+?\d{10,15}$/.test(u.login) ? u.login : '') : '';
  }
  const st = stage(r);
  const num = v => (v == null ? undefined : Number(v));
  return {
    id: r.id, client: r.client, phone: phone || undefined,
    from: r.from_addr, to: r.to_addr, goods: r.goods, weightKg: num(r.weight_kg), helper: Boolean(Number(r.helper)),
    vehicle: VEHICLES[r.vehicle_id] ? VEHICLES[r.vehicle_id].name : r.vehicle_id,
    pickupDate: r.pickup_date || undefined, slot: r.slot || undefined, eta: r.eta,
    instructions: r.instructions || undefined,
    stage: st, next: NEXT[st] ? NEXT[st].text : undefined,
    // Cities on the main road between pickup and drop (stops), while the goods are on the way.
    stops: st === 'picked' ? citiesBetween(r.from_addr, r.to_addr, route) || [] : undefined,
    fare: num(r.fare), payment: r.payment, paid: Boolean(r.paid_at),
    history: parseHistory(r.history).map(({ at, text }) => ({ at, text })),
  };
}

async function driverTrips({ db, driver }) {
  const route = routeOf(await getPlaces(db));
  const active = await db(`${SELECT} WHERE b.driver_id = $1 AND b.status NOT IN ('delivered', 'cancelled') ORDER BY b.pickup_date, b.created_at`, [driver.id]);
  const done = await db(`${SELECT} WHERE b.driver_id = $1 AND b.status = 'delivered' ORDER BY b.updated_at DESC LIMIT 10`, [driver.id]);
  return {
    driver: { name: driver.name, phone: driver.phone, plate: driver.plate,
      vehicle: VEHICLES[driver.vehicle] ? VEHICLES[driver.vehicle].name : driver.vehicle },
    trips: await Promise.all(active.map(r => forDriver(db, r, route))),
    done: done.map(r => ({ id: r.id, from: r.from_addr, to: r.to_addr, at: Number(r.updated_at) || undefined })),
  };
}

async function driverStep({ db, driver, body }) {
  const id = str(body, 'id', 20);
  const [r] = await db(`${SELECT} WHERE b.id = $1 AND b.driver_id = $2`, [id, driver.id]);
  if (!r) fail(404, 'not_found', { message: 'This trip is no longer yours. Ask TAC.' });
  if (!['advance', 'checkpoint'].includes(body.action)) fail(400, 'bad_request');
  if (body.stage !== stage(r)) fail(409, 'changed', { message: 'This trip was just updated. Showing the latest.' });
  const out = await tripActions.change({ db, body: { ...body, id }, admin: { name: `${driver.name} (driver)`, role: 'driver' } });
  const [fresh] = await db(`${SELECT} WHERE b.id = $1`, [id]);
  return { trip: await forDriver(db, fresh, routeOf(await getPlaces(db))), sms: out.sms };
}

module.exports = route({
  'GET:driver': { auth: 'driver', run: driverTrips },
  'PATCH:driver': { auth: 'driver', run: driverStep },
  GET: {
    run: async ({ db, userId }) => ({
      bookings: (await db(`${SELECT} WHERE b.user_id = $1 ORDER BY b.created_at DESC LIMIT 200`, [userId])).map(forClient),
    }),
  },
  POST: { run: create },
  PATCH: { run: change },
});
