// Bookings: database rows -> what the client app and the admin panel see,
// the trip details rules, and the status steps an admin can apply.
const { str, check } = require('./app');
const { VEHICLES, GOODS, SLOTS, PAYMENTS, PROGRESS, fmtKg } = require('./catalog');
const { getRates, snapshot } = require('./rates');

const parseHistory = h => {
  try {
    const list = typeof h === 'string' ? JSON.parse(h) : h;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

// Bookings with their driver's details (drivers are kept after removal, so this always resolves).
const SELECT = `SELECT b.*, d.name AS driver_name, d.plate AS driver_plate, d.phone AS driver_phone
  FROM bookings b LEFT JOIN drivers d ON d.id = b.driver_id`;

const num = v => (v === null || v === undefined ? null : Number(v));

function common(r) {
  const stars = num(r.rating_stars);
  return {
    id: r.id,
    client: r.client,
    from: r.from_addr,
    to: r.to_addr,
    vehicleId: r.vehicle_id,
    goods: r.goods,
    weightKg: num(r.weight_kg),
    helper: Boolean(num(r.helper)),
    payment: r.payment,
    eta: r.eta,
    instructions: r.instructions || undefined,
    status: r.status,
    step: num(r.step),
    rating: stars ? { stars, comment: r.rating_comment || '' } : undefined,
    history: parseHistory(r.history),
    createdAt: num(r.created_at),
    acceptedAt: num(r.accepted_at) || undefined, // TAC accepted it
    distanceKm: num(r.distance_km) || undefined,
    fare: num(r.fare) || undefined, // final fare in rupees, once TAC sets it
    paidAt: num(r.paid_at) || undefined,
    cancelReason: (r.status === 'cancelled' && r.cancel_reason) || undefined,
    // Prices when booked (older bookings: none; the current prices apply).
    rate: r.rate_base == null ? undefined : { base: num(r.rate_base), perKm: num(r.rate_per_km), helpFee: num(r.rate_help) },
    driver: r.driver_id && r.driver_name ? { name: r.driver_name, plate: r.driver_plate, phone: r.driver_phone } : undefined,
  };
}

/** The client app's shipment shape (see web/dashboard.html and src/data/shipments.ts). */
function forClient(r) {
  const b = common(r);
  const v = VEHICLES[b.vehicleId];
  return {
    ...b,
    history: b.history.map(({ at, text }) => ({ at, text })), // without staff names
    sender: `${v ? v.name : 'Vehicle'} booking`,
    mode: 'Road',
    progress: PROGRESS[b.step] ?? 0,
    contents: `${b.goods} · ${fmtKg(b.weightKg)}`,
  };
}

/** The admin panel's booking shape. */
function forAdmin(r) {
  return {
    ...common(r),
    driverId: r.driver_id || undefined,
    userId: r.user_id || undefined,
    pickupDate: r.pickup_date || undefined,
    slot: r.slot || undefined,
  };
}

/* ---------------- dates (India time) ---------------- */

const IST = 'Asia/Kolkata';
/** "2026-12-04": the date in India `offset` days from now. */
const istDate = (offset = 0, now = Date.now()) => new Date(now + offset * 864e5).toLocaleDateString('en-CA', { timeZone: IST });
/** "Fri, 4 Dec" for "2026-12-04". */
const dateLabel = ymd => new Date(`${ymd}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: IST });
/** "Thu, 3 Dec" in India time, `offset` days from now. */
const dayLabel = (offset, now = Date.now()) => dateLabel(istDate(offset, now));
const isYmd = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/**
 * Checked trip details from a request body (422 with field messages if wrong).
 * The day comes as `dayOffset` 0–2 (client app) or `date` YYYY-MM-DD up to 90
 * days ahead (admin). `keepDate` lets an edit keep a date that has passed.
 */
function tripFields(body, { keepDate } = {}) {
  const pickup = str(body, 'pickup', 200);
  const drop = str(body, 'drop', 200);
  const weightKg = Math.round(Number(body.weightKg));
  const vehicleId = typeof body.vehicleId === 'string' && VEHICLES[body.vehicleId] ? body.vehicleId : '';
  const v = VEHICLES[vehicleId];
  const goods = GOODS.includes(body.goods) ? body.goods : '';
  const slot = SLOTS.includes(body.slot) ? body.slot : '';

  let pickupDate = '';
  if (body.date !== undefined) {
    const d = typeof body.date === 'string' ? body.date : '';
    if (isYmd(d) && ((d >= istDate(0) && d <= istDate(90)) || d === keepDate)) pickupDate = d;
  } else if ([0, 1, 2].includes(Number(body.dayOffset))) {
    pickupDate = istDate(Number(body.dayOffset));
  }

  check({
    pickup: pickup.length < 3 ? 'Enter the pickup address' : '',
    drop: drop.length < 3 ? 'Enter the drop address' : '',
    weight: !(weightKg > 0 && weightKg <= 100000) ? 'Enter the approximate weight' : '',
    goods: !goods ? 'Choose what you are sending' : '',
    vehicle: !v ? 'Choose a vehicle' : weightKg > v.cap ? `${v.name} carries up to ${fmtKg(v.cap)}. Choose a bigger vehicle.` : '',
    when: !pickupDate || !slot ? 'Choose a day and time' : '',
  });
  return {
    pickup, drop, weightKg, goods, vehicleId, pickupDate, slot,
    payment: PAYMENTS.includes(body.payment) ? body.payment : 'Cash',
    helper: body.helper ? 1 : 0,
    eta: `${dateLabel(pickupDate)}, ${slot}`, // e.g. "Fri, 4 Dec, 2 – 5 PM"
  };
}

/** Fare for a trip: the vehicle's fixed charge + per km, plus loading help. */
/** Final fare for a distance, at the booking's own prices (or the current ones for older bookings). */
function fareFor(b, km, rates) {
  const cur = rates.vehicles[b.vehicle_id || b.vehicleId];
  if (!cur) return 0;
  const base = b.rate_base ?? cur.base, perKm = b.rate_per_km ?? cur.perKm, help = b.rate_help ?? rates.helpFee;
  return Number(base) + Number(perKm) * km + (Number(b.helper) ? Number(help) : 0);
}
const rupees = n => '₹' + Number(n).toLocaleString('en-IN');

/**
 * The cancel reason from a request: one from `list`, or the typed text for "Other"
 * (`reasonText`). Returns '' when none is given; 422 if "Other" has no text.
 */
function cancelReason(body, list) {
  const clean = v => (typeof v === 'string' ? v : '').trim().replace(/\s+/g, ' ').slice(0, 200);
  const pick = clean(body.reason);
  if (pick !== 'Other' && list.includes(pick)) return pick;
  const text = pick === 'Other' ? clean(body.reasonText) : pick;
  if (pick && text.length < 3) check({ reason: 'Write the reason' });
  return text;
}

const crypto = require('crypto');
/** Inserts a booking with a fresh TAC-B id (retrying on the rare clash); returns the id. */
async function insertBooking(db, { userId, client, trip, instructions, text, accepted = false, by }) {
  const now = Date.now();
  const rate = snapshot(await getRates(db), trip.vehicleId);
  for (let i = 0; i < 5; i++) {
    const id = 'TAC-B' + crypto.randomInt(100000, 1000000);
    const rows = await db(
      `INSERT INTO bookings (id, user_id, client, from_addr, to_addr, vehicle_id, goods, weight_kg, helper, payment, eta,
         pickup_date, slot, instructions, status, step, history, created_at, updated_at, accepted_at, rate_base, rate_per_km, rate_help)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'booked', -1, $15, $16, $16, $17, $18, $19, $20)
       ON CONFLICT (id) DO NOTHING RETURNING id`,
      [id, userId || null, client, trip.pickup, trip.drop, trip.vehicleId, trip.goods, trip.weightKg, trip.helper, trip.payment,
        trip.eta, trip.pickupDate, trip.slot, instructions || null, JSON.stringify([by ? { at: now, text, by } : { at: now, text }]), now, accepted ? now : null,
        rate.rate_base, rate.rate_per_km, rate.rate_help],
    );
    if (rows.length) return id;
  }
  throw new Error('Could not create a booking id');
}

/**
 * Admin stage of a booking (matches web/admin.html):
 * new (waiting for TAC to accept) → accepted → assigned (driver) → picked → transit → out → delivered,
 * or cancelled.
 */
function stage(b) {
  if (b.status === 'cancelled' || b.status === 'delivered' || b.status === 'out') return b.status;
  // transit: step 0 picked up, 1 reached the city ("transit"), 2 reached the TAC center
  if (b.status === 'transit') return ['picked', 'transit', 'center'][Number(b.step)] || 'transit';
  if (b.driver_id || b.driverId) return 'assigned';
  return b.accepted_at || b.acceptedAt ? 'accepted' : 'new';
}
const isActiveStatus = s => s !== 'delivered' && s !== 'cancelled';

// Next step an admin can apply from each stage.
const NEXT = {
  assigned: { status: 'transit', step: 0, text: 'Picked up' },
  picked: { status: 'transit', step: 1, text: 'Reached city' },
  transit: { status: 'transit', step: 2, text: 'Reached center' },
  center: { status: 'out', step: 3, text: 'Out for delivery' },
  out: { status: 'delivered', step: 4, text: 'Delivered' },
};

module.exports = {
  SELECT, forClient, forAdmin, parseHistory, dayLabel, dateLabel, istDate, tripFields, insertBooking,
  stage, isActiveStatus, NEXT, fareFor, rupees, cancelReason,
};
