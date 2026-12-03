// Bookings: database rows -> what the client app and the admin panel see,
// plus the status steps an admin can apply.
const { VEHICLES, PROGRESS, fmtKg } = require('./catalog');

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
    driver: r.driver_id && r.driver_name ? { name: r.driver_name, plate: r.driver_plate, phone: r.driver_phone } : undefined,
  };
}

/** The client app's shipment shape (see web/dashboard.html and src/data/shipments.ts). */
function forClient(r) {
  const b = common(r);
  const v = VEHICLES[b.vehicleId];
  return {
    ...b,
    sender: `${v ? v.name : 'Vehicle'} booking`,
    mode: 'Road',
    progress: PROGRESS[b.step] ?? 0,
    contents: `${b.goods} · ${fmtKg(b.weightKg)}`,
  };
}

/** The admin panel's booking shape. */
function forAdmin(r) {
  return { ...common(r), driverId: r.driver_id || undefined };
}

/** "Thu, 3 Dec" in India time, `offset` days from now. */
function dayLabel(offset, now = Date.now()) {
  return new Date(now + offset * 864e5).toLocaleDateString('en-IN', {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata',
  });
}

/** Admin stage of a booking (matches web/admin.html). */
function stage(b) {
  if (b.status === 'cancelled' || b.status === 'delivered' || b.status === 'out') return b.status;
  if (b.status === 'transit') return Number(b.step) === 0 ? 'picked' : 'transit';
  return b.driver_id || b.driverId ? 'assigned' : 'new';
}
const isActiveStatus = s => s !== 'delivered' && s !== 'cancelled';

// Next step an admin can apply from each stage.
const NEXT = {
  assigned: { status: 'transit', step: 0, text: 'Picked up' },
  picked: { status: 'transit', step: 1, text: 'In transit' },
  transit: { status: 'out', step: 2, text: 'Out for delivery' },
  out: { status: 'delivered', step: 3, text: 'Delivered' },
};

module.exports = { SELECT, forClient, forAdmin, parseHistory, dayLabel, stage, isActiveStatus, NEXT };
