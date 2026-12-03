// The signed-in client's vehicle bookings.
//   GET   /api/bookings                 -> { bookings: [...] } newest first
//   POST  /api/bookings  { pickup, drop, weightKg, goods, vehicleId, dayOffset, slot, payment, helper }
//   PATCH /api/bookings  { id, action: 'cancel', reason?, reasonText? }
//   PATCH /api/bookings  { id, action: 'rate', stars, comment }
const { route, fail, str } = require('./_lib/app');
const { SELECT, forClient, parseHistory, tripFields, insertBooking, cancelReason } = require('./_lib/bookings');
const { CANCEL_REASONS_CLIENT } = require('./_lib/catalog');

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

module.exports = route({
  GET: {
    run: async ({ db, userId }) => ({
      bookings: (await db(`${SELECT} WHERE b.user_id = $1 ORDER BY b.created_at DESC LIMIT 200`, [userId])).map(forClient),
    }),
  },
  POST: { run: create },
  PATCH: { run: change },
});
