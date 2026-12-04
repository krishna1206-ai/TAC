/**
 * Client + admin API on a fresh in-memory SQLite database.
 *
 * @jest-environment node
 */

// Some tests hash passwords and wait for whole-second session times.
jest.setTimeout(20000);

const { Readable } = require('stream');
const auth = require('../api/_lib/auth');
const db = require('../api/_lib/db');

const ADMIN_PASSWORD = 'correct horse battery staple';
const ENV = {
  ADMIN_EMAIL: 'admin@tac.in',
  ADMIN_PASSWORD_HASH: auth.hashPassword(ADMIN_PASSWORD),
  SESSION_SECRET: 's'.repeat(40),
  TAC_DB: 'memory',
};

const routes = {
  auth: require('../api/auth'),
  me: require('../api/me'),
  bookings: require('../api/bookings'),
  tickets: require('../api/tickets'),
  adminLogin: require('../api/admin/login'),
  adminBookings: require('../api/admin/bookings'),
  adminDrivers: require('../api/admin/drivers'),
  adminClients: require('../api/admin/clients'),
  adminTickets: require('../api/admin/tickets'),
  adminStaff: require('../api/admin/staff'),
  adminMe: require('../api/admin/me'),
};

/** Calls a handler like Vercel would; `jar` keeps cookies between calls. */
function call(handler, { method = 'GET', body, jar, url = '/' } = {}) {
  const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
  Object.assign(req, { method, url, headers: { host: 'tac.example' }, socket: {} });
  if (jar && jar.cookie) req.headers.cookie = jar.cookie;
  return new Promise(resolve => {
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      end(data) {
        const set = this.headers['set-cookie'];
        if (jar && set) jar.cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
        resolve({ status: this.statusCode, body: data ? JSON.parse(data) : null });
      },
    };
    handler(req, res);
  });
}

const signup = (jar, extra = {}) => call(routes.auth, {
  method: 'POST', jar,
  body: { action: 'signup', name: 'Ravi Kumar', kind: 'individual', contact: 'ravi@example.com', password: 'secret-pass-1', ...extra },
});
const adminJar = async () => {
  const jar = {};
  await call(routes.adminLogin, { method: 'POST', jar, body: { email: ENV.ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  return jar;
};
const booking = (over = {}) => ({
  pickup: 'Ring Road, Surat', drop: 'Vapi', weightKg: 600, goods: 'Textiles', vehicleId: 'mini',
  dayOffset: 1, slot: '2 – 5 PM', payment: 'UPI', helper: true, ...over,
});

let saved;
beforeEach(() => {
  saved = { ...process.env };
  Object.assign(process.env, ENV);
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  delete process.env.VERCEL;
  db.resetDb();
});
afterEach(() => { process.env = saved; });

describe('client accounts', () => {
  test('sign up, stay signed in, log out', async () => {
    const jar = {};
    const r = await signup(jar);
    expect(r.status).toBe(201);
    expect(r.body.profile).toMatchObject({ name: 'Ravi Kumar', email: 'ravi@example.com', kind: 'individual' });
    expect(jar.cookie).toMatch(/^tac_session=/);

    expect((await call(routes.me, { jar })).body.profile.name).toBe('Ravi Kumar');
    await call(routes.auth, { method: 'POST', jar, body: { action: 'logout' } });
    expect((await call(routes.me, { jar })).status).toBe(401);
  });

  test('log in with the right password only; same account cannot sign up twice', async () => {
    await signup({});
    expect((await signup({}, { contact: 'RAVI@example.com' })).status).toBe(409);

    const bad = await call(routes.auth, { method: 'POST', body: { action: 'login', contact: 'ravi@example.com', password: 'nope-nope' } });
    expect(bad.status).toBe(401);
    const jar = {};
    const ok = await call(routes.auth, { method: 'POST', jar, body: { action: 'login', contact: ' Ravi@Example.com ', password: 'secret-pass-1' } });
    expect(ok.status).toBe(200);
    expect(jar.cookie).toMatch(/^tac_session=/);
  });

  test('phone sign-up and form errors', async () => {
    const r = await signup({}, { contact: '+91 98250 12345', kind: 'business', company: '' });
    expect(r.status).toBe(422);
    expect(r.body.fields.company).toBeTruthy();
    const ok = await signup({}, { contact: '+91 98250 12345', kind: 'business', company: 'Sharma Traders' });
    expect(ok.status).toBe(201);
    const login = await call(routes.auth, { method: 'POST', body: { action: 'login', contact: '+919825012345', password: 'secret-pass-1' } });
    expect(login.status).toBe(200);
  });

  test('a client session is not an admin session', async () => {
    const jar = {};
    await signup(jar);
    expect((await call(routes.adminBookings, { jar })).status).toBe(401);
  });
});

describe('profile', () => {
  test('profile, instructions, addresses (one default) and notification read time', async () => {
    const jar = {};
    await signup(jar);
    const r = await call(routes.me, {
      method: 'PATCH', jar,
      body: {
        profile: { name: 'Ravi K', phone: '+91 90000 11111', email: 'ravi@example.com' },
        instructions: 'Call before arriving',
        notifReadAt: 123,
        addresses: [
          { label: 'Shop', line: '12, Textile Market, Surat' },
          { label: 'Warehouse', line: 'Plot 45, Sachin GIDC, Surat' },
        ],
      },
    });
    expect(r.status).toBe(200);
    expect(r.body.profile.name).toBe('Ravi K');
    expect(r.body.instructions).toBe('Call before arriving');
    expect(r.body.notifReadAt).toBe(123);
    expect(r.body.addresses.map(a => a.isDefault)).toEqual([true, false]);

    const again = await call(routes.me, { method: 'PATCH', jar, body: { addresses: r.body.addresses.map((a, i) => ({ ...a, isDefault: i === 1 })) } });
    expect(again.body.addresses.map(a => a.isDefault)).toEqual([false, true]);
    expect(again.body.addresses[0].id).toBe(r.body.addresses[0].id);

    const bad = await call(routes.me, { method: 'PATCH', jar, body: { profile: { name: 'R', phone: '12' } } });
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.body.fields).sort()).toEqual(['name', 'phone']);
  });
});

describe('bookings, end to end', () => {
  test('client books, admin assigns and moves it along, client sees it and rates', async () => {
    const client = {};
    await signup(client);
    await call(routes.me, { method: 'PATCH', jar: client, body: { instructions: 'Gate 2' } });

    const made = await call(routes.bookings, { method: 'POST', jar: client, body: booking() });
    expect(made.status).toBe(201);
    const b = made.body.booking;
    expect(b.id).toMatch(/^TAC-B\d{6}$/);
    expect(b).toMatchObject({ status: 'booked', step: -1, sender: 'Mini truck booking', contents: 'Textiles · 600 kg', instructions: 'Gate 2', helper: true });
    expect(b.eta).toMatch(/, 2 – 5 PM$/);

    const admin = await adminJar();
    const list = await call(routes.adminBookings, { jar: admin });
    expect(list.body.bookings.map(x => x.id)).toContain(b.id);

    // Wrong vehicle type, then the right driver.
    const wrong = await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b.id, action: 'assign', driverId: 'd3' } });
    expect(wrong.status).toBe(422);
    const assigned = await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b.id, action: 'assign', driverId: 'd1' } });
    expect(assigned.body.booking.driverId).toBe('d1');

    // Driver d1 is now busy for another mini booking.
    const other = (await call(routes.bookings, { method: 'POST', jar: client, body: booking() })).body.booking;
    expect((await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: other.id, action: 'assign', driverId: 'd1' } })).status).toBe(409);

    // Client sees the driver; can't rate yet.
    let mine = (await call(routes.bookings, { jar: client })).body.bookings.find(x => x.id === b.id);
    expect(mine.driver).toEqual({ name: 'Ramesh Patel', plate: 'GJ 05 AB 1234', phone: '+91 90000 00001' });
    expect((await call(routes.bookings, { method: 'PATCH', jar: client, body: { id: b.id, action: 'rate', stars: 5 } })).status).toBe(409);

    for (const expected of [['transit', 0], ['transit', 1], ['transit', 2], ['out', 3], ['delivered', 4]]) {
      const r = await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b.id, action: 'advance' } });
      expect([r.body.booking.status, r.body.booking.step]).toEqual(expected);
    }
    expect((await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b.id, action: 'advance' } })).status).toBe(409);

    mine = (await call(routes.bookings, { jar: client })).body.bookings.find(x => x.id === b.id);
    expect(mine.progress).toBe(1);
    expect(mine.history.map(h => h.text)).toEqual(['Booked by client', 'Accepted by TAC', 'Driver assigned: Ramesh Patel (GJ 05 AB 1234)', 'Picked up', 'Reached city', 'Reached center', 'Out for delivery', 'Delivered']);

    const rated = await call(routes.bookings, { method: 'PATCH', jar: client, body: { id: b.id, action: 'rate', stars: 4, comment: 'On time' } });
    expect(rated.body.booking.rating).toEqual({ stars: 4, comment: 'On time' });
    expect((await call(routes.bookings, { method: 'PATCH', jar: client, body: { id: b.id, action: 'rate', stars: 1 } })).status).toBe(409);
  });

  test('server checks bookings; clients only see and change their own', async () => {
    const a = {}, bJar = {};
    await signup(a);
    await signup(bJar, { contact: 'other@example.com' });

    const tooHeavy = await call(routes.bookings, { method: 'POST', jar: a, body: booking({ weightKg: 2000 }) });
    expect(tooHeavy.status).toBe(422);
    expect(tooHeavy.body.fields.vehicle).toMatch(/carries up to 750 kg/);

    const mineB = (await call(routes.bookings, { method: 'POST', jar: a, body: booking() })).body.booking;
    expect((await call(routes.bookings, { jar: bJar })).body.bookings).toEqual([]);
    expect((await call(routes.bookings, { method: 'PATCH', jar: bJar, body: { id: mineB.id, action: 'cancel' } })).status).toBe(404);

    const cancelled = await call(routes.bookings, { method: 'PATCH', jar: a, body: { id: mineB.id, action: 'cancel' } });
    expect(cancelled.body.booking.status).toBe('cancelled');
    expect((await call(routes.bookings, { method: 'PATCH', jar: a, body: { id: mineB.id, action: 'cancel' } })).status).toBe(409);
    expect((await call(routes.bookings, { method: 'POST', body: booking() })).status).toBe(401);
  });
});

describe('drivers', () => {
  test('starter drivers; add, edit, remove with trip rules', async () => {
    const admin = await adminJar();
    const start = (await call(routes.adminDrivers, { jar: admin })).body.drivers;
    expect(start).toHaveLength(6);

    const dup = await call(routes.adminDrivers, { method: 'POST', jar: admin, body: { name: 'X Y', phone: '+91 90000 11111', vehicle: 'pickup', plate: 'gj-05-ab-1234' } });
    expect(dup.status).toBe(422);
    expect(dup.body.fields.plate).toMatch(/Ramesh Patel/);

    const add = await call(routes.adminDrivers, { method: 'POST', jar: admin, body: { name: ' Nilesh  Chauhan ', phone: '+91 98250 12345', vehicle: 'pickup', plate: 'gj 05 xy 7788' } });
    expect(add.status).toBe(201);
    expect(add.body.driver).toMatchObject({ name: 'Nilesh Chauhan', plate: 'GJ 05 XY 7788', trips: 0 });
    const nid = add.body.driver.id;

    // Put the new driver on a trip.
    const client = {};
    await signup(client);
    const b = (await call(routes.bookings, { method: 'POST', jar: client, body: booking({ vehicleId: 'pickup' }) })).body.booking;
    await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b.id, action: 'assign', driverId: nid } });

    const rm = await call(routes.adminDrivers, { method: 'DELETE', jar: admin, url: `/api/admin/drivers?id=${nid}` });
    expect(rm.status).toBe(409);
    expect(rm.body.bookingId).toBe(b.id);

    // Vehicle type is locked on a trip; phone change reaches the client.
    const ed = await call(routes.adminDrivers, { method: 'PATCH', jar: admin, body: { id: nid, name: 'Nilesh Chauhan', phone: '+91 98250 99999', vehicle: 'truck19', plate: 'GJ 05 XY 7788' } });
    expect(ed.body.driver).toMatchObject({ vehicle: 'pickup', phone: '+91 98250 99999' });
    const seen = (await call(routes.bookings, { jar: client })).body.bookings[0];
    expect(seen.driver.phone).toBe('+91 98250 99999');

    const free = await call(routes.adminDrivers, { method: 'DELETE', jar: admin, url: '/api/admin/drivers?id=d5' });
    expect(free.status).toBe(200);
    expect(free.body.drivers.find(d => d.id === 'd5').removed).toBe(true);
    // Removed drivers can't be assigned.
    const c19 = (await call(routes.bookings, { method: 'POST', jar: client, body: booking({ vehicleId: 'truck19', weightKg: 5000 }) })).body.booking;
    expect((await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: c19.id, action: 'assign', driverId: 'd5' } })).status).toBe(422);
  });

  test('admin routes need the admin', async () => {
    expect((await call(routes.adminDrivers, {})).status).toBe(401);
    expect((await call(routes.adminDrivers, { method: 'POST', body: {} })).status).toBe(401);
  });
});

describe('support and setup', () => {
  test('tickets link only your own shipment', async () => {
    const jar = {};
    await signup(jar);
    const b = (await call(routes.bookings, { method: 'POST', jar, body: booking() })).body.booking;
    expect((await call(routes.tickets, { method: 'POST', jar, body: { topic: 'Booking', message: 'short' } })).status).toBe(422);
    const t = await call(routes.tickets, { method: 'POST', jar, body: { topic: 'Payment', shipmentId: b.id, message: 'Can I pay by UPI later?' } });
    expect(t.status).toBe(201);
    const fake = await call(routes.tickets, { method: 'POST', jar, body: { topic: 'Payment', shipmentId: 'TAC-B000000', message: 'Not my shipment at all' } });
    expect(fake.body.ticket.shipmentId).toBe('');
    expect((await call(routes.tickets, { jar })).body.tickets).toHaveLength(2);
  });

  test('on Vercel without a database: 503 that names the missing setting', async () => {
    process.env.VERCEL = '1';
    const r = await signup({});
    expect(r.status).toBe(503);
    expect(r.body.problems.join(' ')).toMatch(/POSTGRES_URL is missing/);
  });

  test('cross-site writes are refused', async () => {
    const req = { method: 'POST', headers: { host: 'tac.example', origin: 'https://evil.example' } };
    const r = await new Promise(resolve => routes.auth(req, {
      setHeader() {}, end(d) { resolve({ status: this.statusCode, body: JSON.parse(d) }); },
    }));
    expect(r.status).toBe(403);
  });
});

const istYmd = (offset = 0) => new Date(Date.now() + offset * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

describe('admin: bookings CRUD', () => {
  test('create for a client or a walk-in, edit before pickup, delete when finished', async () => {
    const admin = await adminJar();
    const client = {};
    const me = (await signup(client)).body;
    const clients = (await call(routes.adminClients, { jar: admin })).body.clients;
    const ravi = clients.find(c => c.name === me.profile.name);

    // For a registered client: they see it in their app.
    const trip = { ...booking(), dayOffset: undefined, date: istYmd(5) };
    const made = await call(routes.adminBookings, { method: 'POST', jar: admin, body: { ...trip, clientId: ravi.id } });
    expect(made.status).toBe(201);
    expect(made.body.booking).toMatchObject({ client: 'Ravi Kumar', userId: ravi.id, pickupDate: istYmd(5), slot: '2 – 5 PM' });
    expect(made.body.booking.history[0].text).toBe('Booked by TAC');
    const seen = (await call(routes.bookings, { jar: client })).body.bookings.map(b => b.id);
    expect(seen).toContain(made.body.booking.id);

    // Walk-in needs a name; dates must be today to 90 days ahead.
    expect((await call(routes.adminBookings, { method: 'POST', jar: admin, body: trip })).body.fields.client).toBeTruthy();
    const past = await call(routes.adminBookings, { method: 'POST', jar: admin, body: { ...trip, client: 'Walk In', date: istYmd(-2) } });
    expect(past.body.fields.when).toBeTruthy();
    const walk = (await call(routes.adminBookings, { method: 'POST', jar: admin, body: { ...trip, client: 'Shah Fabrics' } })).body.booking;
    expect(walk.userId).toBeUndefined();

    // Edit: assign d1 (mini), then change to a pickup -> driver removed.
    await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: walk.id, action: 'assign', driverId: 'd1' } });
    const ed = await call(routes.adminBookings, {
      method: 'PATCH', jar: admin,
      body: { ...trip, id: walk.id, action: 'edit', client: 'Shah Fabrics Pvt', vehicleId: 'pickup', weightKg: 1200, drop: 'Navsari', instructions: 'Gate 3' },
    });
    expect(ed.status).toBe(200);
    expect(ed.body.booking).toMatchObject({ client: 'Shah Fabrics Pvt', vehicleId: 'pickup', to: 'Navsari', weightKg: 1200, instructions: 'Gate 3' });
    expect(ed.body.booking.driverId).toBeUndefined();
    expect(ed.body.booking.history.map(h => h.text).slice(-2)).toEqual(['Details updated by TAC', 'Driver removed: Ramesh Patel has a different vehicle']);
    const tooHeavy = await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { ...trip, id: walk.id, action: 'edit', client: 'X Y', weightKg: 5000 } });
    expect(tooHeavy.status).toBe(422);

    // Delete: not while active; yes once cancelled.
    expect((await call(routes.adminBookings, { method: 'DELETE', jar: admin, url: `/x?id=${walk.id}` })).status).toBe(409);
    await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: walk.id, action: 'cancel', reason: 'Duplicate booking' } });
    expect((await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { ...trip, id: walk.id, action: 'edit', client: 'X Y' } })).status).toBe(409);
    expect((await call(routes.adminBookings, { method: 'DELETE', jar: admin, url: `/x?id=${walk.id}` })).status).toBe(200);
    expect((await call(routes.adminBookings, { jar: admin })).body.bookings.map(b => b.id)).not.toContain(walk.id);
  });
});

describe('admin: accept and cancel', () => {
  test('accept a new booking; cancel it; accept it again', async () => {
    const admin = await adminJar();
    const client = {};
    await signup(client);
    const b = (await call(routes.bookings, { method: 'POST', jar: client, body: booking() })).body.booking;
    expect(b.acceptedAt).toBeUndefined();
    const patch = body => call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b.id, ...body } });

    const acc = await patch({ action: 'accept' });
    expect(acc.status).toBe(200);
    expect(acc.body.booking.acceptedAt).toBeGreaterThan(0);
    expect((await patch({ action: 'accept' })).status).toBe(409); // already accepted

    // Client sees it was accepted.
    let mine = (await call(routes.bookings, { jar: client })).body.bookings[0];
    expect(mine.acceptedAt).toBeGreaterThan(0);
    expect(mine.history.map(h => h.text)).toEqual(['Booked by client', 'Accepted by TAC']);

    // Cancel (with a driver assigned), then accept again: back to accepted, no driver.
    await patch({ action: 'assign', driverId: 'd1' });
    const noReason = await patch({ action: 'cancel' });
    expect(noReason.status).toBe(422); // TAC must say why
    expect(noReason.body.fields.reason).toBeTruthy();
    expect((await patch({ action: 'cancel', reason: 'Other' })).status).toBe(422); // "Other" needs the text
    const cx = await patch({ action: 'cancel', reason: 'Other', reasonText: '  Road closed   for repairs ' });
    expect(cx.body.booking).toMatchObject({ status: 'cancelled', cancelReason: 'Road closed for repairs' });
    mine = (await call(routes.bookings, { jar: client })).body.bookings[0];
    expect(mine.cancelReason).toBe('Road closed for repairs');
    const again = await patch({ action: 'accept' });
    expect(again.body.booking).toMatchObject({ status: 'booked', step: -1 });
    expect(again.body.booking.driverId).toBeUndefined();
    expect(again.body.booking.history.map(h => h.text).slice(-2)).toEqual(['Cancelled by TAC: Road closed for repairs', 'Accepted again by TAC']);
    expect(again.body.booking.cancelReason).toBeUndefined();
    mine = (await call(routes.bookings, { jar: client })).body.bookings[0];
    expect(mine.status).toBe('booked');

    // The client can still cancel it; TAC can accept it again after that too.
    const byClient = await call(routes.bookings, { method: 'PATCH', jar: client, body: { id: b.id, action: 'cancel', reason: 'Plans changed' } });
    expect(byClient.body.booking.cancelReason).toBe('Plans changed');
    expect(byClient.body.booking.history.at(-1).text).toBe('Cancelled by you: Plans changed');
    expect((await patch({ action: 'accept' })).body.booking.status).toBe('booked');

    // Not once on the road.
    await patch({ action: 'assign', driverId: 'd1' });
    await patch({ action: 'advance' });
    expect((await patch({ action: 'accept' })).status).toBe(409);
  });

  test('assigning a driver to a new booking accepts it; TAC-made bookings start accepted', async () => {
    const admin = await adminJar();
    const client = {};
    await signup(client);
    const b = (await call(routes.bookings, { method: 'POST', jar: client, body: booking() })).body.booking;
    const r = await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b.id, action: 'assign', driverId: 'd2' } });
    expect(r.body.booking.acceptedAt).toBeGreaterThan(0);
    const made = await call(routes.adminBookings, {
      method: 'POST', jar: admin, body: { ...booking(), dayOffset: undefined, date: istYmd(3), client: 'Walk In Co' },
    });
    expect(made.body.booking.acceptedAt).toBeGreaterThan(0);
  });
});

describe('admin: fare and payment', () => {
  test('set the fare from the distance, change it, mark paid and undo; client sees it', async () => {
    const admin = await adminJar();
    const client = {};
    await signup(client);
    // Mini truck (₹350 + ₹18/km) with loading help (₹300).
    const b = (await call(routes.bookings, { method: 'POST', jar: client, body: booking({ helper: true }) })).body.booking;
    expect(b.vehicleId).toBe('mini');
    const patch = body => call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b.id, ...body } });

    expect((await patch({ action: 'paid', method: 'UPI' })).status).toBe(409); // no fare yet
    const bad = await patch({ action: 'price', distanceKm: 0 });
    expect(bad.status).toBe(422);
    expect(bad.body.fields.distanceKm).toBeTruthy();

    let r = await patch({ action: 'price', distanceKm: 100 });
    expect(r.body.booking).toMatchObject({ distanceKm: 100, fare: 350 + 1800 + 300 });
    r = await patch({ action: 'price', distanceKm: 100, fare: 2200 }); // discount
    expect(r.body.booking.fare).toBe(2200);

    r = await patch({ action: 'paid', method: 'UPI' });
    expect(r.body.booking.paidAt).toBeGreaterThan(0);
    expect(r.body.booking.payment).toBe('UPI');
    expect((await patch({ action: 'paid', method: 'UPI' })).status).toBe(409);
    expect((await patch({ action: 'price', distanceKm: 120 })).status).toBe(409); // paid: fare locked
    expect((await patch({ action: 'cancel', reason: 'Client asked to cancel' })).status).toBe(409); // paid: can't cancel
    const cc = await call(routes.bookings, { method: 'PATCH', jar: client, body: { id: b.id, action: 'cancel' } });
    expect(cc.status).toBe(409);

    let mine = (await call(routes.bookings, { jar: client })).body.bookings[0];
    expect(mine).toMatchObject({ fare: 2200, distanceKm: 100, payment: 'UPI' });
    expect(mine.paidAt).toBeGreaterThan(0);
    expect(mine.history.map(h => h.text).slice(-3)).toEqual(['Fare set: ₹2,450 for 100 km', 'Fare changed: ₹2,200 for 100 km', 'Payment received: ₹2,200 by UPI']);

    r = await patch({ action: 'unpaid' });
    expect(r.body.booking.paidAt).toBeUndefined();
    expect((await patch({ action: 'unpaid' })).status).toBe(409);
    mine = (await call(routes.bookings, { jar: client })).body.bookings[0];
    expect(mine.paidAt).toBeUndefined();
    expect((await patch({ action: 'cancel', reason: 'Client asked to cancel' })).status).toBe(200); // unpaid again: can cancel
    expect((await patch({ action: 'price', distanceKm: 50 })).status).toBe(409); // cancelled
  });
});

describe('admin: staff accounts', () => {
  const staffJar = async (email, password) => {
    const jar = {};
    const r = await call(routes.adminLogin, { method: 'POST', jar, body: { email, password } });
    return r.status === 200 ? jar : null;
  };
  const wait = ms => new Promise(r => setTimeout(r, ms));

  test('owner adds staff; staff work but cannot delete, undo payments or manage staff; names in history', async () => {
    const owner = await adminJar();
    const add = body => call(routes.adminStaff, { method: 'POST', jar: owner, body });
    const bad = await add({});
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.body.fields).sort()).toEqual(['email', 'name', 'password', 'role']);
    expect((await add({ name: 'X Y', email: ENV.ADMIN_EMAIL, password: 'long enough pass', role: 'staff' })).body.fields.email).toMatch(/owner/);
    const priya = (await add({ name: 'Priya Shah', email: 'Priya@TAC.in', password: 'priya-pass-123', role: 'staff' })).body.member;
    expect(priya).toMatchObject({ name: 'Priya Shah', email: 'priya@tac.in', role: 'staff' });
    expect((await add({ name: 'Other', email: 'priya@tac.in', password: 'another-pass-12', role: 'staff' })).body.fields.email).toMatch(/already/);
    expect((await call(routes.adminStaff, { jar: owner })).body.staff.map(m => m.name)).toEqual(['Priya Shah']);

    expect(await staffJar('priya@tac.in', 'wrong-password')).toBeNull();
    const p = await staffJar('priya@tac.in', 'priya-pass-123');
    expect((await call(routes.adminMe, { jar: p })).body).toEqual({ email: 'priya@tac.in', name: 'Priya Shah', role: 'staff', main: false });

    // Daily work: accept a client booking; the history says who.
    const client = {};
    await signup(client);
    const b = (await call(routes.bookings, { method: 'POST', jar: client, body: booking() })).body.booking;
    const patch = (jar, body) => call(routes.adminBookings, { method: 'PATCH', jar, body: { id: b.id, ...body } });
    const acc = await patch(p, { action: 'accept' });
    expect(acc.status).toBe(200);
    expect(acc.body.booking.history.at(-1)).toMatchObject({ text: 'Accepted by TAC', by: 'Priya Shah' });
    const mine = (await call(routes.bookings, { jar: client })).body.bookings[0];
    expect(mine.history.at(-1)).toEqual({ at: expect.any(Number), text: 'Accepted by TAC' }); // clients don't see staff names
    const made = await call(routes.adminBookings, { method: 'POST', jar: p, body: { ...booking(), client: 'Walk In Co' } });
    expect(made.body.booking.history[0]).toMatchObject({ text: 'Booked by TAC', by: 'Priya Shah' });

    // Owner-only.
    await patch(owner, { action: 'price', distanceKm: 10 });
    await patch(p, { action: 'paid', method: 'Cash' });
    expect((await patch(p, { action: 'unpaid' })).status).toBe(403);
    expect((await patch(owner, { action: 'unpaid' })).status).toBe(200);
    expect((await call(routes.adminStaff, { jar: p })).status).toBe(403);
    expect((await call(routes.adminStaff, { method: 'POST', jar: p, body: { name: 'Sneaky', email: 'x@tac.in', password: 'sneaky-pass-12', role: 'owner' } })).status).toBe(403);
    await patch(owner, { action: 'cancel', reason: 'Duplicate booking' });
    expect((await call(routes.adminBookings, { method: 'DELETE', jar: p, url: '/?id=' + b.id })).status).toBe(403);
    expect((await call(routes.adminDrivers, { method: 'DELETE', jar: p, url: '/?id=d6' })).status).toBe(403);
    expect((await call(routes.adminBookings, { method: 'DELETE', jar: owner, url: '/?id=' + b.id })).status).toBe(200);

    // Staff change their own password; the owner can reset it (signs them out) and remove them.
    await wait(1100); // sessions are timed in whole seconds
    const own = await call(routes.adminMe, { method: 'PATCH', jar: p, body: { currentPassword: 'priya-pass-123', newPassword: 'priya-new-pass-1' } });
    expect(own.status).toBe(200);
    expect((await call(routes.adminMe, { jar: p })).status).toBe(200); // this browser stays in
    expect(await staffJar('priya@tac.in', 'priya-pass-123')).toBeNull();
    await wait(1100);
    await call(routes.adminStaff, { method: 'PATCH', jar: owner, body: { id: priya.id, newPassword: 'reset-by-owner-1' } });
    expect((await call(routes.adminMe, { jar: p })).status).toBe(401); // signed out
    const p2 = await staffJar('priya@tac.in', 'reset-by-owner-1');
    expect(p2).not.toBeNull();
    expect((await call(routes.adminStaff, { method: 'DELETE', jar: owner, url: '/?id=' + priya.id })).status).toBe(200);
    expect((await call(routes.adminMe, { jar: p2 })).status).toBe(401);
    expect(await staffJar('priya@tac.in', 'reset-by-owner-1')).toBeNull();
  });

  test('a staff member with the owner role can manage staff, but not remove or demote themselves', async () => {
    const owner = await adminJar();
    const amit = (await call(routes.adminStaff, { method: 'POST', jar: owner, body: { name: 'Amit', email: 'amit@tac.in', password: 'amit-pass-1234', role: 'owner' } })).body.member;
    const a = await staffJar('amit@tac.in', 'amit-pass-1234');
    expect((await call(routes.adminStaff, { jar: a })).status).toBe(200);
    expect((await call(routes.adminStaff, { method: 'DELETE', jar: a, url: '/?id=' + amit.id })).status).toBe(409);
    expect((await call(routes.adminStaff, { method: 'PATCH', jar: a, body: { id: amit.id, role: 'staff' } })).status).toBe(409);
    expect((await call(routes.adminMe, { jar: a })).body).toMatchObject({ role: 'owner', main: false });
  });
});

describe('admin: clients CRUD', () => {
  test('add, view, edit, reset password (signs out), delete', async () => {
    const admin = await adminJar();
    const add = await call(routes.adminClients, {
      method: 'POST', jar: admin,
      body: { name: 'Meera Shah', kind: 'business', company: 'Shah Fabrics', contact: '+91 98250 55555', password: 'first-pass-1' },
    });
    expect(add.status).toBe(201);
    const id = add.body.client.id;
    expect(add.body.client).toMatchObject({ name: 'Meera Shah', company: 'Shah Fabrics', login: '+919825055555', bookings: 0 });
    expect(JSON.stringify(add.body)).not.toMatch(/password|scrypt/);
    expect((await call(routes.adminClients, { method: 'POST', jar: admin, body: { name: 'Other', contact: '+919825055555', password: 'whatever-1' } })).status).toBe(409);

    // The client logs in; an admin password reset signs them out.
    const jar = {};
    expect((await call(routes.auth, { method: 'POST', jar, body: { action: 'login', contact: '+91 98250 55555', password: 'first-pass-1' } })).status).toBe(200);
    expect((await call(routes.me, { jar })).status).toBe(200);
    await new Promise(r => setTimeout(r, 1100)); // sessions are compared in whole seconds
    const ed = await call(routes.adminClients, {
      method: 'PATCH', jar: admin,
      body: { id, name: 'Meera S', kind: 'business', company: 'Shah Fabrics', phone: '', email: 'meera@example.com', contact: 'meera@example.com', newPassword: 'second-pass-2' },
    });
    expect(ed.status).toBe(200);
    expect(ed.body.client).toMatchObject({ name: 'Meera S', email: 'meera@example.com', login: 'meera@example.com' });
    expect((await call(routes.me, { jar })).status).toBe(401);
    expect((await call(routes.auth, { method: 'POST', body: { action: 'login', contact: 'meera@example.com', password: 'second-pass-2' } })).status).toBe(200);
    expect((await call(routes.adminClients, { method: 'PATCH', jar: admin, body: { id, name: 'M', newPassword: 'short' } })).body.fields)
      .toMatchObject({ name: expect.any(String), newPassword: expect.any(String) });

    // Delete: blocked by an active booking; afterwards past bookings stay, unlinked.
    const relog = {};
    await call(routes.auth, { method: 'POST', jar: relog, body: { action: 'login', contact: 'meera@example.com', password: 'second-pass-2' } });
    const b = (await call(routes.bookings, { method: 'POST', jar: relog, body: booking() })).body.booking;
    const blocked = await call(routes.adminClients, { method: 'DELETE', jar: admin, url: `/x?id=${id}` });
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toContain(b.id);
    await call(routes.bookings, { method: 'PATCH', jar: relog, body: { id: b.id, action: 'cancel' } });
    expect((await call(routes.adminClients, { method: 'DELETE', jar: admin, url: `/x?id=${id}` })).status).toBe(200);
    expect((await call(routes.me, { jar: relog })).status).toBe(401);
    const kept = (await call(routes.adminBookings, { jar: admin })).body.bookings.find(x => x.id === b.id);
    expect(kept).toMatchObject({ client: 'Shah Fabrics', status: 'cancelled' });
    expect(kept.userId).toBeUndefined();
  });
});

describe('admin: support', () => {
  test('admin replies and closes; client sees it; delete', async () => {
    const admin = await adminJar();
    const jar = {};
    await signup(jar);
    const t = (await call(routes.tickets, { method: 'POST', jar, body: { topic: 'Payment', message: 'Can I pay by UPI later?' } })).body.ticket;

    const list = (await call(routes.adminTickets, { jar: admin })).body.tickets;
    expect(list[0]).toMatchObject({ id: t.id, client: 'Ravi Kumar', contact: 'ravi@example.com', status: 'open', reply: '' });
    expect((await call(routes.adminTickets, { method: 'PATCH', jar: admin, body: { id: t.id, reply: ' ' } })).status).toBe(422);
    const r = await call(routes.adminTickets, { method: 'PATCH', jar: admin, body: { id: t.id, reply: 'Yes, UPI after the trip is fine.', status: 'closed' } });
    expect(r.body.ticket).toMatchObject({ reply: 'Yes, UPI after the trip is fine.', status: 'closed' });

    const mine = (await call(routes.tickets, { jar })).body.tickets[0];
    expect(mine).toMatchObject({ reply: 'Yes, UPI after the trip is fine.', status: 'closed' });
    expect(mine.repliedAt).toBeGreaterThan(0);

    expect((await call(routes.adminTickets, { method: 'DELETE', jar: admin, url: `/x?id=${t.id}` })).status).toBe(200);
    expect((await call(routes.tickets, { jar })).body.tickets).toEqual([]);
    expect((await call(routes.adminTickets, { jar })).status).toBe(401); // client session is not admin
  });
});

describe('Neon value parsing', () => {
  test('text values come back as JS types', () => {
    expect(db.parseValue('42', 20)).toBe(42);
    expect(db.parseValue('t', 16)).toBe(true);
    expect(db.parseValue('{"a":1}', 3802)).toEqual({ a: 1 });
    expect(db.parseValue('hi', 25)).toBe('hi');
    expect(db.parseValue(null, 20)).toBeNull();
  });
});

describe('admin: delete test data', () => {
  test('owner deletes bookings, tickets and sample drivers; clients stay; samples do not come back', async () => {
    const client = {};
    await signup(client);
    const b = (await call(routes.bookings, { method: 'POST', jar: client, body: booking() })).body.booking;
    await call(routes.tickets, { method: 'POST', jar: client, body: { topic: 'Other', message: 'Test request please ignore', bookingId: b.id } });
    const admin = await adminJar();
    const real = (await call(routes.adminDrivers, { method: 'POST', jar: admin, body: { name: 'Real Driver', phone: '9825011111', vehicle: 'mini', plate: 'GJ 05 ZZ 9999' } })).body;
    await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b.id, action: 'assign', driverId: 'd1' } });

    expect((await call(routes.adminMe, { method: 'POST', jar: admin, body: { action: 'clearTestData', confirm: 'yes' } })).status).toBe(422);
    const r = await call(routes.adminMe, { method: 'POST', jar: admin, body: { action: 'clearTestData', confirm: 'DELETE' } });
    expect(r.status).toBe(200);
    expect(r.body.cleared).toMatchObject({ bookings: 1, drivers: 6 });
    expect((await call(routes.adminBookings, { jar: admin })).body.bookings).toHaveLength(0);
    expect((await call(routes.adminTickets, { jar: admin })).body.tickets).toHaveLength(0);
    const drivers = (await call(routes.adminDrivers, { jar: admin })).body.drivers;
    expect(drivers.map(d => d.name)).toEqual(['Real Driver']);
    expect(real).toBeTruthy();
    expect((await call(routes.adminClients, { jar: admin })).body.clients).toHaveLength(1);
    expect((await call(routes.me, { jar: client })).status).toBe(200);
    expect((await call(routes.adminMe, { jar: admin })).body.testDataClearedAt).toBeGreaterThan(0);
  });

  test('staff cannot delete test data', async () => {
    const admin = await adminJar();
    await call(routes.adminStaff, { method: 'POST', jar: admin, body: { name: 'Sam', email: 'sam@tac.in', password: 'staff-password-1', role: 'staff' } });
    const staff = {};
    await call(routes.adminLogin, { method: 'POST', jar: staff, body: { email: 'sam@tac.in', password: 'staff-password-1' } });
    expect((await call(routes.adminMe, { method: 'POST', jar: staff, body: { action: 'clearTestData', confirm: 'DELETE' } })).status).toBe(403);
  });
});

describe('driver app', () => {
  const D = '?as=driver';
  async function giveApp(admin, id, password, extra = {}) {
    const d = (await call(routes.adminDrivers, { jar: admin })).body.drivers.find(x => x.id === id);
    return call(routes.adminDrivers, { method: 'PATCH', jar: admin, body: { id, name: d.name, phone: d.phone, vehicle: d.vehicle, plate: d.plate, password, ...extra } });
  }

  test('TAC gives a driver app access; they log in with their phone and run the trip', async () => {
    const admin = await adminJar();
    expect((await giveApp(admin, 'd1', 'short')).body.fields.password).toBe('Use at least 8 characters');
    let r = await giveApp(admin, 'd1', 'driver-pass-1');
    expect(r.status).toBe(200);
    expect(r.body.driver.app).toBe(true);
    expect(r.body.drivers.find(x => x.id === 'd2').app).toBeUndefined();

    const drv = {};
    expect((await call(routes.bookings, { url: '/api/bookings' + D, jar: drv })).status).toBe(401);
    expect((await call(routes.auth, { method: 'POST', jar: drv, body: { action: 'driverLogin', phone: '9000000001', password: 'wrong-pass-1' } })).status).toBe(401);
    expect((await call(routes.auth, { method: 'POST', jar: drv, body: { action: 'driverLogin', phone: '90000 00002', password: 'driver-pass-1' } })).status).toBe(401); // no app access
    r = await call(routes.auth, { method: 'POST', jar: drv, body: { action: 'driverLogin', phone: '09000000001', password: 'driver-pass-1' } });
    expect(r.status).toBe(200);
    expect(r.body.driver.name).toBe('Ramesh Patel');
    // A driver session is not a client session.
    expect((await call(routes.bookings, { url: '/api/bookings', jar: drv })).status).toBe(401);

    const client = {};
    await signup(client);
    const b = (await call(routes.bookings, { method: 'POST', jar: client, body: booking({ drop: 'Plot 2, Link Road, Bharuch' }) })).body.booking;
    r = await call(routes.bookings, { url: '/api/bookings' + D, jar: drv });
    expect(r.body.driver).toMatchObject({ name: 'Ramesh Patel', plate: 'GJ 05 AB 1234', vehicle: 'Mini truck' });
    expect(r.body.trips).toEqual([]);
    await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b.id, action: 'assign', driverId: 'd1' } });
    r = await call(routes.bookings, { url: '/api/bookings' + D, jar: drv });
    const t = r.body.trips[0];
    expect(t).toMatchObject({ id: b.id, from: 'Ring Road, Surat', to: 'Plot 2, Link Road, Bharuch', stage: 'assigned', next: 'Picked up', helper: true, payment: 'UPI', paid: false });
    expect(t.fare).toBeUndefined();

    const step = body => call(routes.bookings, { method: 'PATCH', url: '/api/bookings' + D, jar: drv, body: { id: b.id, ...body } });
    expect((await step({ action: 'advance', stage: 'new' })).status).toBe(409); // screen was out of date
    expect((await step({ action: 'cancel', stage: 'assigned' })).status).toBe(400); // drivers can't cancel
    r = await step({ action: 'advance', stage: 'assigned' });
    expect(r.status).toBe(200);
    expect(r.body.trip).toMatchObject({ stage: 'picked', next: 'Reached city', stops: ['Ankleshwar'] });
    expect((await step({ action: 'advance', stage: 'assigned' })).status).toBe(409); // double tap
    expect((await step({ action: 'checkpoint', stage: 'picked', kind: 'arrived', city: 'Vadodara' })).status).toBe(422);
    r = await step({ action: 'checkpoint', stage: 'picked', kind: 'arrived', city: 'Ankleshwar' });
    expect(r.body.trip.history.at(-1).text).toBe('Arrived at Ankleshwar');
    for (const st of ['picked', 'transit', 'center', 'out']) expect((await step({ action: 'advance', stage: st })).status).toBe(200);
    r = await call(routes.bookings, { url: '/api/bookings' + D, jar: drv });
    expect(r.body.trips).toEqual([]);
    expect(r.body.done[0].id).toBe(b.id);
    // The admin panel shows who did it; the client doesn't.
    const adm = (await call(routes.adminBookings, { jar: admin })).body.bookings.find(x => x.id === b.id);
    expect(adm.history.find(h => h.text === 'Picked up').by).toBe('Ramesh Patel (driver)');
    const mine = (await call(routes.bookings, { jar: client })).body.bookings[0];
    expect(mine.status).toBe('delivered');
    expect(mine.history.every(h => h.by === undefined)).toBe(true);
  });

  test("drivers only see their own trips; a new password or removing access signs them out", async () => {
    const admin = await adminJar();
    await giveApp(admin, 'd1', 'driver-pass-1');
    const drv = {};
    await call(routes.auth, { method: 'POST', jar: drv, body: { action: 'driverLogin', phone: '+91 90000 00001', password: 'driver-pass-1' } });
    const client = {};
    await signup(client);
    const b = (await call(routes.bookings, { method: 'POST', jar: client, body: booking() })).body.booking;
    await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b.id, action: 'assign', driverId: 'd2' } });
    expect((await call(routes.bookings, { method: 'PATCH', url: '/api/bookings' + D, jar: drv, body: { id: b.id, action: 'advance', stage: 'assigned' } })).status).toBe(404);

    // Same phone as another driver is refused (it's their log-in).
    const d2 = (await call(routes.adminDrivers, { jar: admin })).body.drivers.find(x => x.id === 'd2');
    let r = await call(routes.adminDrivers, { method: 'PATCH', jar: admin, body: { ...d2, phone: '9000000001' } });
    expect(r.body.fields.phone).toBe('Ramesh Patel already has this phone number');

    await new Promise(res => setTimeout(res, 1100)); // sessions are compared in whole seconds
    await giveApp(admin, 'd1', 'driver-pass-2');
    expect((await call(routes.bookings, { url: '/api/bookings' + D, jar: drv })).status).toBe(401);
    await call(routes.auth, { method: 'POST', jar: drv, body: { action: 'driverLogin', phone: '9000000001', password: 'driver-pass-2' } });
    expect((await call(routes.bookings, { url: '/api/bookings' + D, jar: drv })).status).toBe(200);
    r = await giveApp(admin, 'd1', '', { appOff: true });
    expect(r.body.driver.app).toBeUndefined();
    expect((await call(routes.bookings, { url: '/api/bookings' + D, jar: drv })).status).toBe(401);
    expect((await call(routes.auth, { method: 'POST', jar: drv, body: { action: 'driverLogin', phone: '9000000001', password: 'driver-pass-2' } })).status).toBe(401);
  });
});

describe('admin: stops between cities', () => {
  test('arrived / dispatched only while on the way; client sees them in order', async () => {
    const client = {};
    await signup(client);
    const b = (await call(routes.bookings, { method: 'POST', jar: client, body: booking({ drop: 'Ahmedabad' }) })).body.booking;
    const admin = await adminJar();
    const act = body => call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b.id, ...body } });
    expect((await act({ action: 'checkpoint', kind: 'arrived', city: 'Bharuch' })).status).toBe(409); // not picked up yet
    await act({ action: 'assign', driverId: 'd1' });
    await act({ action: 'advance' }); // picked up
    expect((await act({ action: 'checkpoint', kind: 'arrived', city: '' })).status).toBe(422);
    expect((await act({ action: 'checkpoint', kind: 'left', city: 'Bharuch' })).status).toBe(422);
    let r = await act({ action: 'checkpoint', kind: 'arrived', city: 'Bharuch' });
    expect(r.status).toBe(200);
    expect(r.body.booking).toMatchObject({ status: 'transit', step: 0 });
    await act({ action: 'checkpoint', kind: 'dispatched', city: 'Bharuch' });
    r = await act({ action: 'checkpoint', kind: 'arrived', city: 'Navsari' }); // not between Surat and Ahmedabad
    expect(r.status).toBe(422);
    expect(r.body.fields.city).toBe('Choose a city between pickup and drop: Ankleshwar, Bharuch, Vadodara');
    await act({ action: 'checkpoint', kind: 'arrived', city: 'Vadodara' });
    await act({ action: 'advance' }); // reached city
    expect((await act({ action: 'checkpoint', kind: 'arrived', city: 'Nadiad' })).status).toBe(409); // too late
    const mine = (await call(routes.bookings, { jar: client })).body.bookings[0];
    expect(mine.history.map(h => h.text).slice(-5)).toEqual(['Picked up', 'Arrived at Bharuch', 'Dispatched from Bharuch', 'Arrived at Vadodara', 'Reached city']);
    expect(mine.history.every(h => h.by === undefined)).toBe(true);

    // Surat to Navsari: no cities in between.
    const b2 = (await call(routes.bookings, { method: 'POST', jar: client, body: booking({ drop: 'Station Road, Navsari' }) })).body.booking;
    await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b2.id, action: 'assign', driverId: 'd2' } });
    await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b2.id, action: 'advance' } });
    r = await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b2.id, action: 'checkpoint', kind: 'arrived', city: 'Surat' } });
    expect(r.status).toBe(409);
  });
});

describe('admin: prices', () => {
  test('owner changes prices; new bookings use them, existing bookings keep theirs', async () => {
    let r = await call(routes.auth, { method: 'GET' });
    expect(r.body.rates.vehicles.mini).toEqual({ base: 350, perKm: 18 });
    expect(r.body.rates.helpFee).toBe(300);

    const client = {};
    await signup(client);
    const old = (await call(routes.bookings, { method: 'POST', jar: client, body: booking() })).body.booking; // mini, helper
    expect(old.rate).toEqual({ base: 350, perKm: 18, helpFee: 300 });

    const admin = await adminJar();
    const vehicles = { ...r.body.rates.vehicles, mini: { base: 400, perKm: 20 } };
    expect((await call(routes.adminMe, { method: 'POST', jar: admin, body: { action: 'saveRates', vehicles: { ...vehicles, mini: { base: -1, perKm: 20 } }, helpFee: 300 } })).body.fields['mini.base']).toMatch(/Mini truck/);
    expect((await call(routes.adminMe, { method: 'POST', jar: admin, body: { action: 'saveRates', vehicles, helpFee: 2.5 } })).status).toBe(422);
    r = await call(routes.adminMe, { method: 'POST', jar: admin, body: { action: 'saveRates', vehicles, helpFee: '350' } });
    expect(r.status).toBe(200);
    expect(r.body.rates.vehicles.mini).toEqual({ base: 400, perKm: 20 });
    expect(r.body.rates.helpFee).toBe(350);
    expect((await call(routes.auth, { method: 'GET' })).body.rates.vehicles.mini.base).toBe(400);

    // The old booking's fare uses the old prices: 350 + 18 x 10 + 300.
    r = await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: old.id, action: 'price', distanceKm: 10 } });
    expect(r.body.booking.fare).toBe(830);
    const oldDate = r.body.booking.pickupDate;
    // A new booking uses the new ones: 400 + 20 x 10 + 350.
    const fresh = (await call(routes.bookings, { method: 'POST', jar: client, body: booking() })).body.booking;
    expect(fresh.rate).toEqual({ base: 400, perKm: 20, helpFee: 350 });
    r = await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: fresh.id, action: 'price', distanceKm: 10 } });
    expect(r.body.booking.fare).toBe(950);
    // Changing the vehicle takes today's prices.
    r = await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: old.id, action: 'edit', pickup: 'Ring Road, Surat', drop: 'Vapi', weightKg: 600, goods: 'Textiles', vehicleId: 'pickup', date: oldDate, slot: '2 – 5 PM', payment: 'UPI', helper: true } });
    expect(r.status).toBe(200);
    expect(r.body.booking.rate).toEqual({ base: 500, perKm: 24, helpFee: 350 });
  });

  test('staff and clients cannot change prices', async () => {
    const admin = await adminJar();
    await call(routes.adminStaff, { method: 'POST', jar: admin, body: { name: 'Sam', email: 'sam@tac.in', password: 'staff-password-1', role: 'staff' } });
    const staff = {};
    await call(routes.adminLogin, { method: 'POST', jar: staff, body: { email: 'sam@tac.in', password: 'staff-password-1' } });
    expect((await call(routes.adminMe, { method: 'POST', jar: staff, body: { action: 'saveRates', vehicles: {}, helpFee: 1 } })).status).toBe(403);
    expect((await call(routes.adminMe, { method: 'POST', body: { action: 'saveRates', vehicles: {}, helpFee: 1 } })).status).toBe(401);
  });

  test('owners edit the cities and areas; stops follow the saved road order', async () => {
    let r = await call(routes.auth, { method: 'GET' });
    expect(r.body.places.cities.map(c => c.name)).toEqual(['Silvassa', 'Vapi', 'Valsad', 'Navsari', 'Surat', 'Ankleshwar', 'Bharuch', 'Vadodara', 'Ahmedabad']);
    expect(r.body.places.cities[4].areas).toContain('Vesu');
    const admin = await adminJar();
    const save = cities => call(routes.adminMe, { method: 'POST', jar: admin, body: { action: 'savePlaces', cities } });
    r = await save([]);
    expect(r.body.fields.cities).toBe('Add at least one city');
    r = await save([{ name: 'Surat', areas: ['Vesu'] }, { name: ' surat ', areas: [] }, { name: 'Vapi, Gujarat', areas: ['Chala, East'] }]);
    expect(r.status).toBe(422);
    expect(r.body.fields).toEqual({ '1.name': 'surat is in the list twice', '1.areas': 'Add at least one area',
      '2.name': 'Use letters and numbers only (no commas)', '2.areas': '"Chala, East": use letters and numbers only (no commas)' });
    // Kim added between Surat and Ankleshwar; Daman served but off the main road.
    r = await save([
      { name: 'Surat', areas: ['Vesu', ' Adajan ', 'vesu'], onRoute: true },
      { name: 'Kim', areas: ['Kim GIDC'], onRoute: true },
      { name: 'Daman', areas: ['Nani Daman'], onRoute: false },
      { name: 'Ankleshwar', areas: ['Ankleshwar GIDC'] },
      { name: 'Bharuch', areas: ['Dahej SEZ'] },
    ]);
    expect(r.status).toBe(200);
    expect(r.body.places.cities[0]).toEqual({ name: 'Surat', areas: ['Vesu', 'Adajan'], onRoute: true });
    expect((await call(routes.auth, { method: 'GET' })).body.places.cities.map(c => c.name)).toEqual(['Surat', 'Kim', 'Daman', 'Ankleshwar', 'Bharuch']);

    const client = {};
    await signup(client);
    const b = (await call(routes.bookings, { method: 'POST', jar: client, body: booking({ drop: 'Dahej SEZ, Bharuch' }) })).body.booking;
    const act = body => call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b.id, ...body } });
    await act({ action: 'assign', driverId: 'd1' });
    await act({ action: 'advance' });
    r = await act({ action: 'checkpoint', kind: 'arrived', city: 'Daman' });
    expect(r.body.fields.city).toBe('Choose a city between pickup and drop: Kim, Ankleshwar');
    expect((await act({ action: 'checkpoint', kind: 'arrived', city: 'Kim' })).status).toBe(200);

    const staff = {};
    await call(routes.adminStaff, { method: 'POST', jar: admin, body: { name: 'Sam', email: 'sam@tac.in', password: 'staff-password-1', role: 'staff' } });
    await call(routes.adminLogin, { method: 'POST', jar: staff, body: { email: 'sam@tac.in', password: 'staff-password-1' } });
    expect((await call(routes.adminMe, { method: 'POST', jar: staff, body: { action: 'savePlaces', cities: [{ name: 'X', areas: ['Y'] }] } })).status).toBe(403);
  });

  test('owners set the business details printed on receipts', async () => {
    let r = await call(routes.auth, { method: 'GET' });
    expect(r.body.business).toEqual({ name: 'TAC Logistics', address: '', phone: '', email: '', gstin: '' });
    const admin = await adminJar();
    r = await call(routes.adminMe, { method: 'POST', jar: admin, body: { action: 'saveBusiness', name: '', email: 'nope', gstin: '123', phone: 'abc' } });
    expect(r.status).toBe(422);
    expect(Object.keys(r.body.fields).sort()).toEqual(['email', 'gstin', 'name', 'phone']);
    r = await call(routes.adminMe, { method: 'POST', jar: admin, body: { action: 'saveBusiness', name: ' TAC Logistics ', address: 'Ring Road\n  Surat 395002', phone: '+91 98250 12345', email: 'Office@TAC.in', gstin: '24abcde1234f1z5' } });
    expect(r.status).toBe(200);
    expect(r.body.business).toEqual({ name: 'TAC Logistics', address: 'Ring Road\nSurat 395002', phone: '+91 98250 12345', email: 'office@tac.in', gstin: '24ABCDE1234F1Z5' });
    expect((await call(routes.auth, { method: 'GET' })).body.business.gstin).toBe('24ABCDE1234F1Z5');
    const staff = {};
    await call(routes.adminStaff, { method: 'POST', jar: admin, body: { name: 'Sam', email: 'sam@tac.in', password: 'staff-password-1', role: 'staff' } });
    await call(routes.adminLogin, { method: 'POST', jar: staff, body: { email: 'sam@tac.in', password: 'staff-password-1' } });
    expect((await call(routes.adminMe, { method: 'POST', jar: staff, body: { action: 'saveBusiness', name: 'X' } })).status).toBe(403);
  });
});
