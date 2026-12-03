// All bookings, for the signed-in admin.
//   GET   /api/admin/bookings  -> { bookings: [...] } newest first
//   PATCH /api/admin/bookings  { id, action: 'assign', driverId }
//   PATCH /api/admin/bookings  { id, action: 'advance' }   next status step
//   PATCH /api/admin/bookings  { id, action: 'cancel' }
// Each change only applies if the booking is still in the state the admin saw
// (status, step and driver); otherwise 409 "changed" and the panel reloads.
const { route, fail, str } = require('../_lib/app');
const { SELECT, forAdmin, parseHistory, stage, NEXT } = require('../_lib/bookings');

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

  if (body.action === 'assign') {
    if (st !== 'new' && st !== 'assigned') fail(409, 'cannot_assign', { message: 'Drivers can only be changed before pickup.' });
    const driverId = str(body, 'driverId', 40);
    const [d] = await db('SELECT * FROM drivers WHERE id = $1 AND removed = 0', [driverId]);
    if (!d) fail(422, 'invalid', { message: 'Choose a driver.' });
    if (d.vehicle !== r.vehicle_id) fail(422, 'invalid', { message: `${d.name} drives a different vehicle type.` });
    if (d.id === r.driver_id) return { booking: forAdmin(r) };
    const [busy] = await db(`SELECT b.id FROM bookings b WHERE b.driver_id = $1 AND ${ACTIVE} AND b.id <> $2`, [d.id, id]);
    if (busy) fail(409, 'driver_busy', { message: `${d.name} is on ${busy.id}.` });
    set.driver_id = d.id;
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
     WHERE id = $${n + 3} AND status = $${n + 4} AND step = $${n + 5} AND ${sameDriver} RETURNING id`,
    params,
  );
  if (!done.length) fail(409, 'changed', { message: 'This booking was just changed. Showing the latest.' });
  return { booking: forAdmin(await one(db, id)) };
}

module.exports = route({
  GET: {
    auth: 'admin',
    run: async ({ db }) => ({ bookings: (await db(`${SELECT} ORDER BY b.created_at DESC LIMIT 500`)).map(forAdmin) }),
  },
  PATCH: { auth: 'admin', run: change },
});
