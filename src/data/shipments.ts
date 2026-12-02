// Sample data until there is a backend. Replace with an API call later.

export type Status = 'booked' | 'out' | 'transit' | 'delivered' | 'cancelled';
export type Mode = 'Road' | 'Rail' | 'Air';

export type HistoryItem = { at: number; text: string };

export const isActive = (s: { status: Status }) => s.status !== 'delivered' && s.status !== 'cancelled';

export type Shipment = {
  id: string;
  sender: string;
  from: string;
  to: string;
  mode: Mode;
  status: Status;
  /** -1 booked (not picked up yet), 0 picked up, 1 in transit, 2 out for delivery, 3 delivered */
  step: -1 | 0 | 1 | 2 | 3;
  /** how far along the route the parcel is, 0..1 */
  progress: number;
  eta: string;
  contents: string;

  // Only on vehicles the client booked:
  vehicleId?: string;
  goods?: string;
  weightKg?: number;
  helper?: boolean;
  payment?: string;
  instructions?: string;
  history?: HistoryItem[];
  driver?: { name: string; plate: string; phone: string };

  /** Client's rating after delivery. */
  rating?: { stars: number; comment: string };
};

export const STEPS = ['Picked up', 'In transit', 'Out for delivery', 'Delivered'];

export const STATUS_LABEL: Record<Status, string> = {
  booked: 'Booked',
  out: 'Out for delivery',
  transit: 'In transit',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export const SHIPMENTS: Shipment[] = [
  {
    id: 'TAC-48213',
    sender: 'Mehta Textiles',
    from: 'Ahmedabad',
    to: 'Surat',
    mode: 'Road',
    status: 'out',
    step: 2,
    progress: 0.82,
    eta: 'Today, 4:30 – 6:00 PM',
    contents: '2 cartons · 18 kg',
  },
  {
    id: 'TAC-47155',
    sender: 'Kerala Spices Co.',
    from: 'Kochi',
    to: 'Surat',
    mode: 'Air',
    status: 'transit',
    step: 1,
    progress: 0.55,
    eta: 'Thu, 3 Dec',
    contents: '1 box · 6 kg',
  },
  {
    id: 'TAC-47790',
    sender: 'Bharat Electronics',
    from: 'Delhi',
    to: 'Surat',
    mode: 'Rail',
    status: 'transit',
    step: 1,
    progress: 0.35,
    eta: 'Fri, 4 Dec',
    contents: '1 pallet · 120 kg',
  },
  {
    id: 'TAC-46022',
    sender: 'Patel Hardware',
    from: 'Rajkot',
    to: 'Surat',
    mode: 'Road',
    status: 'delivered',
    step: 3,
    progress: 1,
    eta: 'Delivered Mon, 30 Nov',
    contents: '3 cartons · 42 kg',
  },
];
