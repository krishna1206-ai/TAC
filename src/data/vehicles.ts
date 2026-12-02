// Vehicle types a client can book. Rates are sample values until real pricing exists.

export type Vehicle = {
  id: string;
  name: string;
  /** body type / length */
  body: string;
  capacityKg: number;
  /** fixed charge in ₹ */
  base: number;
  /** per-km charge in ₹ */
  perKm: number;
};

export const VEHICLES: Vehicle[] = [
  { id: 'mini', name: 'Mini truck', body: '7 ft · open', capacityKg: 750, base: 350, perKm: 18 },
  { id: 'pickup', name: 'Pickup', body: '8 ft · open', capacityKg: 1500, base: 500, perKm: 24 },
  { id: 'truck14', name: '14 ft truck', body: 'Closed body', capacityKg: 4000, base: 1200, perKm: 38 },
  { id: 'truck19', name: '19 ft truck', body: 'Closed body', capacityKg: 9000, base: 2000, perKm: 52 },
  { id: 'container32', name: '32 ft container', body: 'Closed container', capacityKg: 15000, base: 3500, perKm: 75 },
];

export const GOODS = ['Textiles', 'Electronics', 'Furniture', 'Food items', 'Machinery', 'Other'];
export const SLOTS = ['8 – 11 AM', '11 AM – 2 PM', '2 – 5 PM', '5 – 8 PM'];
export const PAYMENTS = ['Cash', 'UPI', 'Card'];
export const LOADING_HELP_FEE = 300;

export const formatKg = (kg: number) =>
  kg >= 1000 ? `${kg / 1000 % 1 === 0 ? kg / 1000 : (kg / 1000).toFixed(1)} t` : `${kg} kg`;

export const rupees = (n: number) => '₹' + n.toLocaleString('en-IN');

/** Next three days as booking options: Today, Tomorrow, and the day after. */
export function bookingDays(now = new Date()) {
  const fmt = (d: Date) =>
    d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  return [0, 1, 2].map(offset => {
    const d = new Date(now);
    d.setDate(now.getDate() + offset);
    return { label: offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : fmt(d), date: fmt(d) };
  });
}
