/**
 * Client + admin API on a fresh in-memory SQLite database.
 *
 * @jest-environment node
 */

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

    for (const expected of [['transit', 0], ['transit', 1], ['out', 2], ['delivered', 3]]) {
      const r = await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b.id, action: 'advance' } });
      expect([r.body.booking.status, r.body.booking.step]).toEqual(expected);
    }
    expect((await call(routes.adminBookings, { method: 'PATCH', jar: admin, body: { id: b.id, action: 'advance' } })).status).toBe(409);

    mine = (await call(routes.bookings, { jar: client })).body.bookings.find(x => x.id === b.id);
    expect(mine.progress).toBe(1);
    expect(mine.history.map(h => h.text)).toEqual(['Booked by client', 'Driver assigned: Ramesh Patel (GJ 05 AB 1234)', 'Picked up', 'In transit', 'Out for delivery', 'Delivered']);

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

describe('Neon value parsing', () => {
  test('text values come back as JS types', () => {
    expect(db.parseValue('42', 20)).toBe(42);
    expect(db.parseValue('t', 16)).toBe(true);
    expect(db.parseValue('{"a":1}', 3802)).toEqual({ a: 1 });
    expect(db.parseValue('hi', 25)).toBe('hi');
    expect(db.parseValue(null, 20)).toBeNull();
  });
});
