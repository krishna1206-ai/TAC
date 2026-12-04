// Booking options the server checks against. Keep in step with web/dashboard.html
// and src/data/vehicles.ts.
const VEHICLES = {
  mini: { name: 'Mini truck', cap: 750, base: 350, perKm: 18 },
  pickup: { name: 'Pickup', cap: 1500, base: 500, perKm: 24 },
  truck14: { name: '14 ft truck', cap: 4000, base: 1200, perKm: 38 },
  truck19: { name: '19 ft truck', cap: 9000, base: 2000, perKm: 52 },
  container32: { name: '32 ft container', cap: 15000, base: 3500, perKm: 75 },
};
const GOODS = ['Textiles', 'Electronics', 'Furniture', 'Food items', 'Machinery', 'Other'];
const SLOTS = ['8 – 11 AM', '11 AM – 2 PM', '2 – 5 PM', '5 – 8 PM'];
const PAYMENTS = ['Cash', 'UPI', 'Card'];
const HELP_FEE = 300;
// Why a booking was cancelled. TAC must give one; the client may.
const CANCEL_REASONS_TAC = ['No vehicle available', 'Client asked to cancel', 'Area not served', 'Duplicate booking', 'Other'];
const CANCEL_REASONS_CLIENT = ['Plans changed', 'Booked by mistake', 'Found another vehicle', 'Price too high', 'Other'];
const TICKET_TOPICS = ['Booking', 'Payment', 'Delivery issue', 'Other'];
const ADDRESS_LABELS = ['Home', 'Shop', 'Warehouse', 'Office', 'Other'];

const fmtKg = kg => (kg >= 1000 ? kg / 1000 + ' t' : kg + ' kg');
// Shown on the client's Track screen for each step.
const PROGRESS = { '-1': 0, 0: 0.1, 1: 0.4, 2: 0.65, 3: 0.85, 4: 1 };

// The default main-road cities in road order (Silvassa joins the highway at Vapi). Owners can change
// the cities, their order and areas in Settings → Cities (api/_lib/places.js); pass that list as `route`.
const ROUTE = ['Silvassa', 'Vapi', 'Valsad', 'Navsari', 'Surat', 'Ankleshwar', 'Bharuch', 'Vadodara', 'Ahmedabad'];
/** The route city at the end of an address ('Plot 4, Vesu, Surat' -> 'Surat'), or ''. */
const routeCity = (addr, route = ROUTE) =>
  route.find(c => c.toLowerCase() === String(addr || '').split(',').pop().trim().toLowerCase()) || '';
/** Cities between two addresses in travel order, or null when either city isn't on the route. */
function citiesBetween(from, to, route = ROUTE) {
  const a = route.indexOf(routeCity(from, route)), b = route.indexOf(routeCity(to, route));
  if (a < 0 || b < 0) return null;
  return a < b ? route.slice(a + 1, b) : route.slice(b + 1, a).reverse();
}

const isEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const isPhone = v => /^\+?[\d\s-]{10,15}$/.test(v);
const normPlate = s => String(s).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const isPlate = p => /^(?=.*[A-Z])(?=.*\d)[A-Z0-9 ]{6,13}$/.test(p);
/** Sign-in name: emails lower-cased, phones reduced to digits (keeping a leading +). */
const normLogin = v => {
  v = String(v).trim();
  return isEmail(v) ? v.toLowerCase() : v.replace(/(?!^\+)[^\d]/g, '');
};

module.exports = {
  VEHICLES, GOODS, SLOTS, PAYMENTS, HELP_FEE, CANCEL_REASONS_TAC, CANCEL_REASONS_CLIENT, TICKET_TOPICS, ADDRESS_LABELS, PROGRESS,
  fmtKg, isEmail, isPhone, normPlate, isPlate, normLogin, ROUTE, routeCity, citiesBetween,
};
