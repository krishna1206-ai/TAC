// The signed-in client's vehicle bookings.
//   GET   /api/bookings                 -> { bookings: [...] } newest first
//   POST  /api/bookings  { pickup, drop, weightKg, goods, vehicleId, dayOffset, slot, payment, helper }
//   PATCH /api/bookings  { id, action: 'cancel' }
//   PATCH /api/bookings  { id, action: 'rate', stars, comment }
const crypto = require('crypto');
const { route, fail, str, check } = require('./_lib/app');
const { VEHICLES, GOODS, SLOTS, PAYMENTS, fmtKg } = require('./_lib/catalog');
const { SELECT, forClient, parseHistory, dayLabel } = require('./_lib/bookings');

async function one(db, userId, id) {
  const [r] = await db(`${SELECT} WHERE b.id = $1 AND b.user_id = $2`, [id, userId]);
  return r || fail(404, 'not_found');
}

async function create({ db, userId, body }) {
  const pickup = str(body, 'pickup', 200);
  const drop = str(body, 'drop', 200);
  const weightKg = Math.round(Number(body.weightKg));
  const v = VEHICLES[body.vehicleId];
  const goods = GOODS.includes(body.goods) ? body.goods : '';
  const dayOffset = [0, 1, 2].includes(Number(body.dayOffset)) ? Number(body.dayOffset) : -1;
  check({
    pickup: pickup.length < 3 ? 'Enter the pickup address' : '',
    drop: drop.length < 3 ? 'Enter the drop address' : '',
    weight: !(weightKg > 0 && weightKg <= 100000) ? 'Enter the approximate weight' : '',
    goods: !goods ? 'Choose what you are sending' : '',
    vehicle: !v ? 'Choose a vehicle' : weightKg > v.cap ? `${v.name} carries up to ${fmtKg(v.cap)}. Choose a bigger vehicle.` : '',
    when: dayOffset < 0 || !SLOTS.includes(body.slot) ? 'Choose a day and time' : '',
  });
  const payment = PAYMENTS.includes(body.payment) ? body.payment : 'Cash';

  const [u] = await db('SELECT name, company, instructions FROM users WHERE id = $1', [userId]);
  if (!u) fail(401, 'not_signed_in');
  const now = Date.now();
  // A real date ("Thu, 3 Dec, 11 AM – 2 PM"), so it stays right after today.
  const eta = `${dayLabel(dayOffset, now)}, ${body.slot}`;

  // TAC-B + 6 digits; try again on the rare clash.
  for (let i = 0; i < 5; i++) {
    const id = 'TAC-B' + crypto.randomInt(100000, 1000000);
    const rows = await db(
      `INSERT INTO bookings (id, user_id, client, from_addr, to_addr, vehicle_id, goods, weight_kg, helper, payment, eta,
         instructions, status, step, history, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'booked', -1, $13, $14, $14)
       ON CONFLICT (id) DO NOTHING RETURNING id`,
      [id, userId, u.company || u.name, pickup, drop, body.vehicleId, goods, weightKg, body.helper ? 1 : 0, payment, eta,
        u.instructions || null, JSON.stringify([{ at: now, text: 'Booked by client' }]), now],
    );
    if (rows.length) return [201, { booking: forClient(await one(db, userId, id)) }];
  }
  throw new Error('Could not create a booking id');
}

async function change({ db, userId, body }) {
  const id = str(body, 'id', 20);
  const r = await one(db, userId, id);
  const history = parseHistory(r.history);
  const now = Date.now();

  if (body.action === 'cancel') {
    if (r.status !== 'booked') fail(409, 'cannot_cancel', { message: 'This booking can no longer be cancelled.' });
    history.push({ at: now, text: 'Cancelled by you' });
    // Only if still "booked" (the admin may have just changed it).
    const done = await db(
      `UPDATE bookings SET status = 'cancelled', driver_id = NULL, history = $1, updated_at = $2
       WHERE id = $3 AND user_id = $4 AND status = 'booked' RETURNING id`,
      [JSON.stringify(history), now, id, userId],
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

module.exports = route({
  GET: {
    run: async ({ db, userId }) => ({
      bookings: (await db(`${SELECT} WHERE b.user_id = $1 ORDER BY b.created_at DESC LIMIT 200`, [userId])).map(forClient),
    }),
  },
  POST: { run: create },
  PATCH: { run: change },
});
