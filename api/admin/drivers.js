// Drivers, for the signed-in admin.
//   GET    /api/admin/drivers               -> { drivers: [...] } (removed ones too, flagged)
//   POST   /api/admin/drivers  { name, phone, vehicle, plate, password? }
//   PATCH  /api/admin/drivers  { id, name, phone, vehicle, plate, password?, appOff? }
//          password: the driver's log-in for the driver app (web/driver.html, phone + password);
//          a new one signs them out on their other phones. appOff: true removes app access.
//   DELETE /api/admin/drivers?id=d1          soft remove: kept for past bookings
// A driver on an active trip can't be removed or change vehicle type.
const { route, fail, str, check } = require('../_lib/app');
const { newId } = require('../_lib/db');
const { VEHICLES, isPhone, isPlate, normPlate } = require('../_lib/catalog');
const { hashPassword } = require('../_lib/auth');
const { smsNumber } = require('../_lib/sms');

const shape = d => ({
  id: d.id, name: d.name, phone: d.phone, vehicle: d.vehicle, plate: d.plate, trips: Number(d.trips) || 0,
  removed: Boolean(Number(d.removed)) || undefined, addedAt: Number(d.created_at),
  app: Boolean(d.password_hash) || undefined, // can sign in to the driver app
});

const all = async db => ({ drivers: (await db('SELECT * FROM drivers ORDER BY created_at, id')).map(shape) });

async function currentTrip(db, driverId) {
  const [b] = await db("SELECT id FROM bookings WHERE driver_id = $1 AND status NOT IN ('delivered', 'cancelled')", [driverId]);
  return b ? b.id : null;
}

/** Validated fields, or 422 with field messages (same wording as the form). */
async function fields(db, body, existing, trip) {
  const name = str(body, 'name', 60).replace(/\s+/g, ' ');
  const phone = str(body, 'phone', 20);
  const vehicle = trip ? existing.vehicle : str(body, 'vehicle', 20);
  const plate = normPlate(str(body, 'plate', 20));
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length > 200) fail(400, 'too_long');
  const others = await db('SELECT id, name, phone, plate FROM drivers WHERE removed = 0');
  const taken = others.find(x => x.id !== existing?.id && normPlate(x.plate) === plate);
  // The phone number is the driver's log-in, so no two drivers share one.
  const ten = smsNumber(phone).slice(2);
  const samePhone = ten && others.find(x => x.id !== existing?.id && smsNumber(x.phone).slice(2) === ten);
  check({
    name: name.length < 2 ? "Enter the driver's full name" : '',
    phone: !isPhone(phone) ? 'Enter a valid phone number' : samePhone ? `${samePhone.name} already has this phone number` : '',
    password: password && password.length < 8 ? 'Use at least 8 characters' : '',
    vehicle: !VEHICLES[vehicle] ? 'Choose the vehicle type' : '',
    plate: !isPlate(plate) ? 'Enter a valid vehicle number, e.g. GJ 05 AB 1234' : taken ? `${taken.name} already has this vehicle number` : '',
  });
  return { name, phone, vehicle, plate, password };
}

async function find(db, id) {
  const [d] = await db('SELECT * FROM drivers WHERE id = $1 AND removed = 0', [id]);
  return d || fail(404, 'not_found');
}

module.exports = route({
  GET: { auth: 'admin', run: ({ db }) => all(db) },

  POST: {
    auth: 'admin',
    run: async ({ db, body }) => {
      const f = await fields(db, body);
      const id = newId('d_');
      const now = Date.now();
      await db(
        'INSERT INTO drivers (id, name, phone, vehicle, plate, trips, removed, created_at, password_hash, pw_changed_at) VALUES ($1, $2, $3, $4, $5, 0, 0, $6, $7, $8)',
        [id, f.name, f.phone, f.vehicle, f.plate, now, f.password ? hashPassword(f.password) : null, f.password ? now : null],
      );
      return [201, { driver: shape(await find(db, id)), ...(await all(db)) }];
    },
  },

  PATCH: {
    auth: 'admin',
    run: async ({ db, body }) => {
      const d = await find(db, str(body, 'id', 40));
      const trip = await currentTrip(db, d.id);
      const f = await fields(db, body, d, trip);
      await db('UPDATE drivers SET name = $1, phone = $2, vehicle = $3, plate = $4 WHERE id = $5', [f.name, f.phone, f.vehicle, f.plate, d.id]);
      if (f.password || body.appOff === true) {
        // New password, or app access removed: either way their app sessions end.
        await db('UPDATE drivers SET password_hash = $1, pw_changed_at = $2 WHERE id = $3',
          [f.password && body.appOff !== true ? hashPassword(f.password) : null, Date.now(), d.id]);
      }
      return { driver: shape(await find(db, d.id)), ...(await all(db)) };
    },
  },

  DELETE: {
    auth: 'admin',
    owner: true,
    run: async ({ db, query }) => {
      const d = await find(db, String(query.id || ''));
      const trip = await currentTrip(db, d.id);
      if (trip) fail(409, 'on_trip', { bookingId: trip, message: `${d.name} is on ${trip}. Assign another driver or finish the trip first.` });
      await db('UPDATE drivers SET removed = 1, removed_at = $1 WHERE id = $2', [Date.now(), d.id]);
      return all(db);
    },
  },
});
