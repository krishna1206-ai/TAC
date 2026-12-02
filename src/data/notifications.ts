import { HistoryItem, Shipment } from './shipments';

export type Notification = {
  id: string;
  at: number;
  title: string;
  body: string;
  shipmentId?: string;
};

const now = Date.now();
const MIN = 60e3;
const HOUR = 60 * MIN;

/** Notifications about the sample shipments (until a backend sends real ones). */
export const SAMPLE_NOTIFICATIONS: Notification[] = [
  {
    id: 'n1',
    at: now - 25 * MIN,
    title: 'Out for delivery',
    body: 'TAC-48213 from Mehta Textiles arrives today, 4:30 – 6:00 PM.',
    shipmentId: 'TAC-48213',
  },
  {
    id: 'n2',
    at: now - 3 * HOUR,
    title: 'On the way',
    body: 'TAC-47155 from Kerala Spices Co. left Kochi by air.',
    shipmentId: 'TAC-47155',
  },
  {
    id: 'n3',
    at: now - 50 * HOUR,
    title: 'Delivered',
    body: 'TAC-46022 from Patel Hardware was delivered. Tap to rate it.',
    shipmentId: 'TAC-46022',
  },
  {
    id: 'n4',
    at: now - 74 * HOUR,
    title: 'Welcome to TAC',
    body: 'Track deliveries and book vehicles, all in one place.',
  },
];

/** Notifications older than this start out as read. */
export const INITIAL_READ_AT = now - 4 * HOUR;

/** Turns one history entry of a booking into a notification. */
function fromHistory(s: Shipment, h: HistoryItem, i: number): Notification | null {
  const base = { id: `${s.id}-${i}`, at: h.at, shipmentId: s.id };
  const t = h.text;
  if (t.startsWith('Booked')) return { ...base, title: 'Booking confirmed', body: `${s.id}: we're finding a driver for your ${s.sender.replace(/ booking$/, '').toLowerCase()}.` };
  if (t.startsWith('Driver assigned')) return { ...base, title: 'Driver assigned', body: `${s.id}: ${t.replace('Driver assigned: ', '')} will pick up your goods.` };
  if (t === 'Picked up') return { ...base, title: 'Picked up', body: `${s.id} was picked up from ${s.from}.` };
  if (t === 'In transit') return { ...base, title: 'On the way', body: `${s.id} is on its way to ${s.to}.` };
  if (t === 'Out for delivery') return { ...base, title: 'Out for delivery', body: `${s.id} is nearly at ${s.to}.` };
  if (t === 'Delivered') return { ...base, title: 'Delivered', body: `${s.id} was delivered to ${s.to}. Tap to rate it.` };
  if (t === 'Cancelled by you') return { ...base, title: 'Booking cancelled', body: `You cancelled ${s.id}.` };
  if (t.startsWith('Cancelled')) return { ...base, title: 'Booking cancelled', body: `${s.id} was cancelled by TAC.` };
  return null; // e.g. ratings: no notification
}

/** All notifications, newest first. */
export function buildNotifications(shipments: Shipment[]): Notification[] {
  const fromBookings = shipments.flatMap(s =>
    (s.history ?? []).map((h, i) => fromHistory(s, h, i)).filter((n): n is Notification => !!n),
  );
  return [...fromBookings, ...SAMPLE_NOTIFICATIONS].sort((a, b) => b.at - a.at);
}

export function timeAgo(t: number) {
  const m = Math.round((Date.now() - t) / MIN);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
}
