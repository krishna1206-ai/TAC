/**
 * Booking SMS through MSG91 (api/_lib/sms.js) with a fake MSG91, and the admin
 * booking actions that send them.
 *
 * @jest-environment node
 */
jest.setTimeout(20000);

const { Readable } = require('stream');
const { sendSms, smsNumber, smsStatus } = require('../api/_lib/sms');
const auth = require('../api/_lib/auth');
const db = require('../api/_lib/db');

const fakeMsg91 = (status = 200, body = { type: 'success', message: 'req-1' }) => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, ...opts, body: JSON.parse(opts.body) });
    return { ok: status < 400, status, json: async () => body };
  };
  return { calls, fetchImpl };
};
const ON = { MSG91_AUTH_KEY: 'test-key', MSG91_TEMPLATE_ACCEPTED: 'tpl-acc', MSG91_TEMPLATE_DRIVER: 'tpl-drv' };

describe('sms helper', () => {
  test('Indian mobile numbers in any common format', () => {
    expect(smsNumber('98250 12345')).toBe('919825012345');
    expect(smsNumber('+91 98250-12345')).toBe('919825012345');
    expect(smsNumber('09825012345')).toBe('919825012345');
    expect(smsNumber('919825012345')).toBe('919825012345');
    expect(smsNumber('12345')).toBe('');
    expect(smsNumber('5825012345')).toBe(''); // not a mobile
    expect(smsNumber('ravi@example.com')).toBe('');
  });

  test('off until the key and that template are set; status lists names only', async () => {
    const f = fakeMsg91();
    expect(await sendSms('accepted', '9825012345', { id: 'X' }, { env: {}, fetchImpl: f.fetchImpl })).toBe('off');
    expect(await sendSms('picked', '9825012345', { id: 'X' }, { env: ON, fetchImpl: f.fetchImpl })).toBe('off');
    expect(f.calls).toHaveLength(0);
    expect(smsStatus(ON)).toEqual({ configured: true, events: ['accepted', 'driver'] });
    expect(smsStatus({})).toEqual({ configured: false, events: [] });
  });

  test('sends the MSG91 flow request with the template and variables', async () => {
    const f = fakeMsg91();
    const r = await sendSms('accepted', '+91 98250 12345', { id: 'TAC-B123456', when: 'Fri, 4 Dec, 2 – 5 PM and a very long tail' }, { env: ON, fetchImpl: f.fetchImpl });
    expect(r).toBe('sent');
    expect(f.calls[0].url).toBe('https://control.msg91.com/api/v5/flow');
    expect(f.calls[0].method).toBe('POST');
    expect(f.calls[0].headers).toMatchObject({ authkey: 'test-key', 'content-type': 'application/json' });
    expect(f.calls[0].body).toEqual({
      template_id: 'tpl-acc', short_url: '0',
      recipients: [{ mobiles: '919825012345', id: 'TAC-B123456', when: 'Fri, 4 Dec, 2 – 5 PM and a ver' }], // 30 chars max
    });
    expect(await sendSms('accepted', 'not a phone', { id: 'X' }, { env: ON, fetchImpl: f.fetchImpl })).toBe('no_number');
  });

  test('failures are reported, never thrown, and never log the key', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await sendSms('accepted', '9825012345', { id: 'X' }, { env: ON, fetchImpl: fakeMsg91(401, { type: 'error', message: 'Authentication failure' }).fetchImpl })).toBe('failed');
    expect(await sendSms('accepted', '9825012345', { id: 'X' }, { env: ON, fetchImpl: fakeMsg91(200, { type: 'error', message: 'Invalid template' }).fetchImpl })).toBe('failed');
    expect(await sendSms('accepted', '9825012345', { id: 'X' }, { env: ON, fetchImpl: async () => { throw new Error('network'); } })).toBe('failed');
    expect(JSON.stringify(spy.mock.calls)).not.toContain('test-key');
    spy.mockRestore();
  });
});

describe('booking actions text the client', () => {
  const ADMIN_PASSWORD = 'correct horse battery staple';
  const ENV = {
    ADMIN_EMAIL: 'admin@tac.in', ADMIN_PASSWORD_HASH: auth.hashPassword(ADMIN_PASSWORD), SESSION_SECRET: 's'.repeat(40), TAC_DB: 'memory',
    ...ON, MSG91_TEMPLATE_PICKED: 'tpl-pick', MSG91_TEMPLATE_DELIVERED: 'tpl-del', MSG91_TEMPLATE_CANCELLED: 'tpl-can',
  };
  function call(handler, { method = 'GET', body, jar, url = '/' } = {}) {
    const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
    Object.assign(req, { method, url, headers: { host: 'tac.example' }, socket: {} });
    if (jar && jar.cookie) req.headers.cookie = jar.cookie;
    return new Promise(resolve => {
      const res = {
        statusCode: 200, headers: {},
        setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
        end(data) {
          const set = this.headers['set-cookie'];
          if (jar && set) jar.cookie = set.split(';')[0];
          resolve({ status: this.statusCode, body: data ? JSON.parse(data) : null });
        },
      };
      handler(req, res);
    });
  }
  let saved, f;
  beforeEach(() => {
    saved = { ...process.env };
    Object.assign(process.env, ENV);
    db.resetDb();
    f = fakeMsg91();
    global.__realFetch = global.fetch;
    global.fetch = f.fetchImpl;
  });
  afterEach(() => { process.env = saved; global.fetch = global.__realFetch; });

  test('accept, driver, pickup, delivery and cancel each send one SMS; walk-ins and other steps none', async () => {
    const routes = { auth: require('../api/auth'), bookings: require('../api/bookings'), login: require('../api/admin/login'), admin: require('../api/admin/bookings'), me: require('../api/admin/me') };
    const admin = {};
    await call(routes.login, { method: 'POST', jar: admin, body: { email: 'admin@tac.in', password: ADMIN_PASSWORD } });
    const client = {};
    await call(routes.auth, { method: 'POST', jar: client, body: { action: 'signup', name: 'Ravi', kind: 'individual', contact: '98250 12345', password: 'secret-pass-1' } });
    const b = (await call(routes.bookings, { method: 'POST', jar: client, body: {
      pickup: 'Ring Road, Surat', drop: 'Vapi', weightKg: 600, goods: 'Textiles', vehicleId: 'mini', dayOffset: 1, slot: '2 – 5 PM' } })).body.booking;
    expect(f.calls).toHaveLength(0); // the client's own booking: no SMS
    const act = body => call(routes.admin, { method: 'PATCH', jar: admin, body: { id: b.id, ...body } });

    let r = await act({ action: 'accept' });
    expect(r.body.sms).toBe('sent');
    expect(f.calls.at(-1).body).toMatchObject({ template_id: 'tpl-acc', recipients: [{ mobiles: '919825012345', id: b.id }] });
    r = await act({ action: 'assign', driverId: 'd1' });
    expect(f.calls.at(-1).body.recipients[0]).toMatchObject({ driver: 'Ramesh Patel', phone: '+91 90000 00001' });
    await act({ action: 'advance' }); // picked up
    expect(f.calls.at(-1).body).toMatchObject({ template_id: 'tpl-pick', recipients: [{ to: 'Vapi' }] });
    await act({ action: 'advance' }); // reached city: no SMS
    await act({ action: 'advance' }); // reached center: no SMS
    await act({ action: 'advance' }); // out for delivery: no SMS
    expect(f.calls).toHaveLength(3);
    r = await act({ action: 'advance' }); // delivered
    expect(r.body.sms).toBe('sent');
    expect(f.calls.at(-1).body.template_id).toBe('tpl-del');
    r = await act({ action: 'price', distanceKm: 10 });
    expect(r.body.sms).toBeUndefined();

    // Cancel by TAC (a second booking), with the reason.
    const b2 = (await call(routes.bookings, { method: 'POST', jar: client, body: {
      pickup: 'Ring Road, Surat', drop: 'Navsari', weightKg: 100, goods: 'Textiles', vehicleId: 'mini', dayOffset: 1, slot: '2 – 5 PM' } })).body.booking;
    r = await call(routes.admin, { method: 'PATCH', jar: admin, body: { id: b2.id, action: 'cancel', reason: 'No vehicle available' } });
    expect(f.calls.at(-1).body).toMatchObject({ template_id: 'tpl-can', recipients: [{ id: b2.id, reason: 'No vehicle available' }] });

    // A walk-in booking made by TAC: nobody to text.
    const n = f.calls.length;
    const walk = await call(routes.admin, { method: 'POST', jar: admin, body: {
      client: 'Walk In Co', pickup: 'Udhna, Surat', drop: 'Bharuch', weightKg: 100, goods: 'Textiles', vehicleId: 'mini', dayOffset: 1, slot: '2 – 5 PM' } });
    expect(walk.body.sms).toBe('no_client');
    expect(f.calls).toHaveLength(n);

    // MSG91 down: the booking change still goes through.
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    global.fetch = async () => { throw new Error('network'); };
    r = await call(routes.admin, { method: 'PATCH', jar: admin, body: { id: b2.id, action: 'accept' } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ sms: 'failed', booking: { status: 'booked' } });
    spy.mockRestore();

    // Owner test message, and status.
    global.fetch = f.fetchImpl;
    expect((await call(routes.me, { jar: admin })).body.sms).toEqual({ configured: true, events: ['accepted', 'driver', 'picked', 'delivered', 'cancelled'] });
    r = await call(routes.me, { method: 'POST', jar: admin, body: { action: 'testSms', event: 'driver', phone: '98250 99999' } });
    expect(r.body.sms).toBe('sent');
    expect(f.calls.at(-1).body.recipients[0].mobiles).toBe('919825099999');
    expect((await call(routes.me, { method: 'POST', jar: admin, body: { action: 'testSms', event: 'driver', phone: '123' } })).status).toBe(422);
  });
});

describe('forgot password by SMS code', () => {
  const routes = { auth: require('../api/auth'), me: require('../api/me') };
  const ENV = { SESSION_SECRET: 's'.repeat(40), TAC_DB: 'memory', MSG91_AUTH_KEY: 'test-key', MSG91_TEMPLATE_RESET: 'tpl-reset' };
  function call(handler, { method = 'POST', body, jar } = {}) {
    const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
    Object.assign(req, { method, url: '/', headers: { host: 'tac.example' }, socket: {} });
    if (jar && jar.cookie) req.headers.cookie = jar.cookie;
    return new Promise(resolve => {
      const res = {
        statusCode: 200, headers: {},
        setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
        end(data) {
          const set = this.headers['set-cookie'];
          if (jar && set) jar.cookie = set.split(';')[0];
          resolve({ status: this.statusCode, body: data ? JSON.parse(data) : null });
        },
      };
      handler(req, res);
    });
  }
  let saved, f;
  beforeEach(() => {
    saved = { ...process.env };
    Object.assign(process.env, ENV);
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    db.resetDb();
    f = fakeMsg91();
    global.__realFetch = global.fetch;
    global.fetch = f.fetchImpl;
  });
  afterEach(() => { process.env = saved; global.fetch = global.__realFetch; });
  const lastCode = () => f.calls.at(-1).body.recipients[0].otp;

  test('code by SMS, new password, other sessions signed out, code used once', async () => {
    const old = {};
    await call(routes.auth, { jar: old, body: { action: 'signup', name: 'Ravi', kind: 'individual', contact: '98250 12345', password: 'secret-pass-1' } });

    let r = await call(routes.auth, { body: { action: 'forgot', contact: '+91 98250 12345' } });
    expect(r.body).toEqual({ ok: true, minutes: 10 });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].body).toMatchObject({ template_id: 'tpl-reset', recipients: [{ mobiles: '919825012345' }] });
    const code = lastCode();
    expect(code).toMatch(/^\d{6}$/);

    // Within a minute: same answer, no second SMS.
    r = await call(routes.auth, { body: { action: 'forgot', contact: '9825012345' } });
    expect(r.body.ok).toBe(true);
    expect(f.calls).toHaveLength(1);

    // Unknown account: same answer, nothing sent.
    r = await call(routes.auth, { body: { action: 'forgot', contact: '9000000000' } });
    expect(r.body).toEqual({ ok: true, minutes: 10 });
    expect(f.calls).toHaveLength(1);

    const wrong = code === '000000' ? '111111' : '000000';
    r = await call(routes.auth, { body: { action: 'reset', contact: '9825012345', code: wrong, password: 'brand-new-pass' } });
    expect(r.status).toBe(422);
    expect(r.body.fields.code).toMatch(/wrong or has expired/);
    r = await call(routes.auth, { body: { action: 'reset', contact: '9825012345', code, password: 'short' } });
    expect(r.body.fields.password).toBeTruthy();

    await new Promise(res => setTimeout(res, 1100)); // sessions are timed in whole seconds
    const fresh = {};
    r = await call(routes.auth, { jar: fresh, body: { action: 'reset', contact: '9825012345', code, password: 'brand-new-pass' } });
    expect(r.status).toBe(200);
    expect(r.body.profile.name).toBe('Ravi');
    expect((await call(routes.me, { method: 'GET', jar: fresh })).status).toBe(200);
    expect((await call(routes.me, { method: 'GET', jar: old })).status).toBe(401);

    // Code can't be used again; old password is gone, new one works.
    r = await call(routes.auth, { body: { action: 'reset', contact: '9825012345', code, password: 'another-pass-2' } });
    expect(r.status).toBe(422);
    expect((await call(routes.auth, { body: { action: 'login', contact: '9825012345', password: 'secret-pass-1' } })).status).toBe(401);
    expect((await call(routes.auth, { body: { action: 'login', contact: '9825012345', password: 'brand-new-pass' } })).status).toBe(200);
  });

  test('five wrong tries use up the code; email accounts without a mobile get nothing', async () => {
    await call(routes.auth, { body: { action: 'signup', name: 'Ravi', kind: 'individual', contact: '98250 12345', password: 'secret-pass-1' } });
    await call(routes.auth, { body: { action: 'forgot', contact: '9825012345' } });
    const code = lastCode();
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      expect((await call(routes.auth, { body: { action: 'reset', contact: '9825012345', code: wrong, password: 'brand-new-pass' } })).status).toBe(422);
    }
    const r = await call(routes.auth, { body: { action: 'reset', contact: '9825012345', code, password: 'brand-new-pass' } });
    expect(r.status).toBe(422); // right code, but too late

    await call(routes.auth, { body: { action: 'signup', name: 'Asha', kind: 'individual', contact: 'asha@example.com', password: 'secret-pass-1' } });
    const n = f.calls.length;
    expect((await call(routes.auth, { body: { action: 'forgot', contact: 'asha@example.com' } })).body.ok).toBe(true);
    expect(f.calls).toHaveLength(n);
  });

  test('off without the reset template; a failed SMS can be retried at once', async () => {
    await call(routes.auth, { body: { action: 'signup', name: 'Ravi', kind: 'individual', contact: '98250 12345', password: 'secret-pass-1' } });
    delete process.env.MSG91_TEMPLATE_RESET;
    let r = await call(routes.auth, { body: { action: 'forgot', contact: '9825012345' } });
    expect(r.status).toBe(503);
    expect(r.body.error).toBe('reset_off');
    process.env.MSG91_TEMPLATE_RESET = 'tpl-reset';

    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    global.fetch = async () => { throw new Error('network'); };
    r = await call(routes.auth, { body: { action: 'forgot', contact: '9825012345' } });
    expect(r.body.ok).toBe(true);
    spy.mockRestore();
    global.fetch = f.fetchImpl;
    await call(routes.auth, { body: { action: 'forgot', contact: '9825012345' } });
    expect(f.calls).toHaveLength(1);
  });
});

describe('forgot password by email (Resend)', () => {
  const routes = { auth: require('../api/auth'), login: require('../api/admin/login'), me: require('../api/admin/me') };
  const ADMIN_PASSWORD = 'correct horse battery staple';
  const ENV = {
    SESSION_SECRET: 's'.repeat(40), TAC_DB: 'memory', ADMIN_EMAIL: 'admin@tac.in', ADMIN_PASSWORD_HASH: auth.hashPassword(ADMIN_PASSWORD),
    RESEND_API_KEY: 're_test', EMAIL_FROM: 'TAC Logistics <no-reply@tac.example>',
  };
  function call(handler, { method = 'POST', body, jar } = {}) {
    const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
    Object.assign(req, { method, url: '/', headers: { host: 'tac.example' }, socket: {} });
    if (jar && jar.cookie) req.headers.cookie = jar.cookie;
    return new Promise(resolve => {
      const res = {
        statusCode: 200, headers: {},
        setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
        end(data) {
          const set = this.headers['set-cookie'];
          if (jar && set) jar.cookie = set.split(';')[0];
          resolve({ status: this.statusCode, body: data ? JSON.parse(data) : null });
        },
      };
      handler(req, res);
    });
  }
  let saved, f;
  beforeEach(() => {
    saved = { ...process.env };
    for (const k of Object.keys(process.env)) if (/^(MSG91|RESEND|EMAIL)_/.test(k)) delete process.env[k];
    Object.assign(process.env, ENV);
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    db.resetDb();
    f = fakeMsg91(200, { id: 'email-1' });
    global.__realFetch = global.fetch;
    global.fetch = f.fetchImpl;
  });
  afterEach(() => { process.env = saved; global.fetch = global.__realFetch; });

  test('code by email resets the password; owner can send a test email', async () => {
    await call(routes.auth, { body: { action: 'signup', name: 'Asha', kind: 'individual', contact: 'Asha@Example.com', password: 'secret-pass-1' } });
    let r = await call(routes.auth, { body: { action: 'forgot', contact: 'asha@example.com' } });
    expect(r.body).toEqual({ ok: true, minutes: 10 });
    expect(f.calls).toHaveLength(1);
    const mail = f.calls[0];
    expect(mail.url).toBe('https://api.resend.com/emails');
    expect(mail.headers.authorization).toBe('Bearer re_test');
    expect(mail.body.from).toBe(ENV.EMAIL_FROM);
    expect(mail.body.to).toEqual(['asha@example.com']);
    const code = mail.body.subject.match(/^(\d{6}) is your TAC password reset code$/)[1];
    expect(mail.body.text).toContain(code);

    // A phone-only account gets nothing by email (SMS is off here); same answer.
    await call(routes.auth, { body: { action: 'signup', name: 'Ravi', kind: 'individual', contact: '98250 12345', password: 'secret-pass-1' } });
    expect((await call(routes.auth, { body: { action: 'forgot', contact: '9825012345' } })).body.ok).toBe(true);
    expect(f.calls).toHaveLength(1);

    r = await call(routes.auth, { body: { action: 'reset', contact: 'asha@example.com', code, password: 'brand-new-pass' } });
    expect(r.status).toBe(200);
    expect((await call(routes.auth, { body: { action: 'login', contact: 'asha@example.com', password: 'brand-new-pass' } })).status).toBe(200);

    const admin = {};
    await call(routes.login, { jar: admin, body: { email: 'admin@tac.in', password: ADMIN_PASSWORD } });
    expect((await call(routes.me, { method: 'GET', jar: admin })).body.email_out).toEqual({ configured: true, provider: 'resend' });
    r = await call(routes.me, { jar: admin, body: { action: 'testEmail', to: 'owner@example.com' } });
    expect(r.body.email).toBe('sent');
    expect(f.calls.at(-1).body.subject).toMatch(/^\[Test\] 123456/);
    expect((await call(routes.me, { jar: admin, body: { action: 'testEmail', to: 'nope' } })).status).toBe(422);
  });
});

describe('log in with OTP', () => {
  const routes = { auth: require('../api/auth'), me: require('../api/me') };
  const ENV = { SESSION_SECRET: 's'.repeat(40), TAC_DB: 'memory', MSG91_AUTH_KEY: 'test-key', MSG91_TEMPLATE_LOGIN: 'tpl-login', MSG91_TEMPLATE_RESET: 'tpl-reset' };
  function call(handler, { method = 'POST', body, jar } = {}) {
    const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
    Object.assign(req, { method, url: '/', headers: { host: 'tac.example' }, socket: {} });
    if (jar && jar.cookie) req.headers.cookie = jar.cookie;
    return new Promise(resolve => {
      const res = {
        statusCode: 200, headers: {},
        setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
        end(data) {
          const set = this.headers['set-cookie'];
          if (jar && set) jar.cookie = set.split(';')[0];
          resolve({ status: this.statusCode, body: data ? JSON.parse(data) : null });
        },
      };
      handler(req, res);
    });
  }
  let saved, f;
  beforeEach(() => {
    saved = { ...process.env };
    for (const k of Object.keys(process.env)) if (/^(MSG91|RESEND|EMAIL)_/.test(k)) delete process.env[k];
    Object.assign(process.env, ENV);
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    db.resetDb();
    f = fakeMsg91();
    global.__realFetch = global.fetch;
    global.fetch = f.fetchImpl;
  });
  afterEach(() => { process.env = saved; global.fetch = global.__realFetch; });
  const lastOtp = () => f.calls.at(-1).body.recipients[0].otp;

  test('code by SMS logs in; it works once; a log-in code cannot reset the password', async () => {
    await call(routes.auth, { body: { action: 'signup', name: 'Ravi', kind: 'individual', contact: '98250 12345', password: 'secret-pass-1' } });
    let r = await call(routes.auth, { body: { action: 'otp', contact: '+91 98250 12345' } });
    expect(r.body).toEqual({ ok: true, minutes: 10 });
    expect(f.calls.at(-1).body.template_id).toBe('tpl-login');
    const code = lastOtp();

    // Not usable to reset the password.
    r = await call(routes.auth, { body: { action: 'reset', contact: '9825012345', code, password: 'hijacked-pass' } });
    expect(r.status).toBe(422);

    const jar = {};
    r = await call(routes.auth, { jar, body: { action: 'otpLogin', contact: '9825012345', code } });
    expect(r.status).toBe(200);
    expect(r.body.profile.name).toBe('Ravi');
    expect((await call(routes.me, { method: 'GET', jar })).status).toBe(200);
    // Used once; the password still works and is unchanged.
    expect((await call(routes.auth, { body: { action: 'otpLogin', contact: '9825012345', code } })).status).toBe(422);
    expect((await call(routes.auth, { body: { action: 'login', contact: '9825012345', password: 'secret-pass-1' } })).status).toBe(200);
    expect((await call(routes.auth, { body: { action: 'otpLogin', contact: '9825012345', code: '12' } })).body.fields.code).toBe('Enter the 6-digit code');
  });

  test('a reset code cannot log in; email accounts get the code by email; off when nothing is set up', async () => {
    await call(routes.auth, { body: { action: 'signup', name: 'Ravi', kind: 'individual', contact: '98250 12345', password: 'secret-pass-1' } });
    await call(routes.auth, { body: { action: 'forgot', contact: '9825012345' } });
    expect((await call(routes.auth, { body: { action: 'otpLogin', contact: '9825012345', code: lastOtp() } })).status).toBe(422);

    Object.assign(process.env, { RESEND_API_KEY: 're_test', EMAIL_FROM: 'TAC <no-reply@tac.example>' });
    await call(routes.auth, { body: { action: 'signup', name: 'Asha', kind: 'individual', contact: 'asha@example.com', password: 'secret-pass-1' } });
    await call(routes.auth, { body: { action: 'otp', contact: 'asha@example.com' } });
    const mail = f.calls.at(-1).body;
    expect(mail.to).toEqual(['asha@example.com']);
    const code = mail.subject.match(/^(\d{6}) is your TAC log-in code$/)[1];
    expect((await call(routes.auth, { body: { action: 'otpLogin', contact: 'asha@example.com', code } })).status).toBe(200);

    for (const k of Object.keys(process.env)) if (/^(MSG91|RESEND|EMAIL)_/.test(k)) delete process.env[k];
    const r = await call(routes.auth, { body: { action: 'otp', contact: 'asha@example.com' } });
    expect(r.status).toBe(503);
    expect(r.body.error).toBe('otp_off');
  });
});

describe('email through Brevo', () => {
  const { sendEmail, emailStatus } = require('../api/_lib/email');
  test('Brevo is used when its key is set; sender parsed from EMAIL_FROM', async () => {
    const f = fakeMsg91(201, { messageId: '<m1>' });
    const env = { BREVO_API_KEY: 'xkeysib-test', RESEND_API_KEY: 're_unused', EMAIL_FROM: 'TAC Logistics <tac.office@gmail.com>' };
    expect(emailStatus(env)).toEqual({ configured: true, provider: 'brevo' });
    expect(await sendEmail(' asha@example.com ', '123456 is your TAC log-in code', 'Hello', { env, fetchImpl: f.fetchImpl })).toBe('sent');
    expect(f.calls[0].url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(f.calls[0].headers['api-key']).toBe('xkeysib-test');
    expect(f.calls[0].body).toEqual({
      sender: { name: 'TAC Logistics', email: 'tac.office@gmail.com' },
      to: [{ email: 'asha@example.com' }], subject: '123456 is your TAC log-in code', textContent: 'Hello',
    });
    const bare = await sendEmail('a@b.in', 's', 't', { env: { ...env, EMAIL_FROM: 'tac.office@gmail.com' }, fetchImpl: f.fetchImpl });
    expect(bare).toBe('sent');
    expect(f.calls[1].body.sender).toEqual({ name: 'TAC Logistics', email: 'tac.office@gmail.com' });
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await sendEmail('a@b.in', 's', 't', { env, fetchImpl: fakeMsg91(401, { message: 'Key not found' }).fetchImpl })).toBe('failed');
    expect(JSON.stringify(spy.mock.calls)).not.toContain('xkeysib-test');
    spy.mockRestore();
    expect(emailStatus({ BREVO_API_KEY: 'k' })).toEqual({ configured: false, provider: 'brevo' });
    expect(emailStatus({})).toEqual({ configured: false });
  });
});
