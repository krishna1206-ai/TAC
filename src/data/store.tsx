import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { buildNotifications, INITIAL_READ_AT, Notification } from './notifications';
import { Shipment, SHIPMENTS } from './shipments';

export type Profile = { name: string; phone: string; email: string };
export type Address = { id: string; label: string; line: string; isDefault: boolean };
export type Ticket = { id: string; topic: string; shipmentId?: string; message: string; at: number };

type Store = {
  shipments: Shipment[];
  addShipment: (s: Shipment) => void;
  cancelShipment: (id: string) => void;
  rateShipment: (id: string, stars: number, comment: string) => void;

  profile: Profile;
  updateProfile: (p: Profile) => void;

  addresses: Address[];
  saveAddress: (a: Address) => void;
  deleteAddress: (id: string) => void;
  setDefaultAddress: (id: string) => void;

  instructions: string;
  setInstructions: (t: string) => void;

  notifications: Notification[];
  unread: number;
  readAt: number;
  markAllRead: () => void;

  tickets: Ticket[];
  addTicket: (t: Omit<Ticket, 'id' | 'at'>) => Ticket;
};

const StoreContext = createContext<Store | null>(null);

/** Keeps exactly one default address (the first, if none is marked). */
const withOneDefault = (list: Address[]) =>
  list.some(x => x.isDefault) ? list : list.map((x, i) => ({ ...x, isDefault: i === 0 }));

const SAMPLE_ADDRESSES: Address[] = [
  { id: 'a1', label: 'Shop', line: '12, Textile Market, Ring Road, Surat', isDefault: true },
  { id: 'a2', label: 'Warehouse', line: 'Plot 45, Sachin GIDC, Surat', isDefault: false },
];

/**
 * Everything the signed-in client sees: shipments, profile, addresses,
 * notifications and support requests. In memory until there is a backend.
 */
export function StoreProvider({ name, children }: { name: string; children: React.ReactNode }) {
  const [shipments, setShipments] = useState<Shipment[]>(SHIPMENTS);
  const [profile, setProfile] = useState<Profile>({ name, phone: '', email: '' });
  const [addresses, setAddresses] = useState<Address[]>(SAMPLE_ADDRESSES);
  const [instructions, setInstructions] = useState('');
  const [readAt, setReadAt] = useState(INITIAL_READ_AT);
  const [tickets, setTickets] = useState<Ticket[]>([]);

  const patch = useCallback(
    (id: string, f: (s: Shipment) => Shipment) =>
      setShipments(list => list.map(s => (s.id === id ? f(s) : s))),
    [],
  );

  const value = useMemo<Store>(() => {
    const notifications = buildNotifications(shipments);
    return {
      shipments,
      addShipment: s => setShipments(list => [s, ...list]),
      cancelShipment: id =>
        patch(id, s => ({
          ...s,
          status: 'cancelled',
          history: [...(s.history ?? []), { at: Date.now(), text: 'Cancelled by you' }],
        })),
      rateShipment: (id, stars, comment) =>
        patch(id, s => ({
          ...s,
          rating: { stars, comment },
          history: [...(s.history ?? []), { at: Date.now(), text: `Rated ${stars} stars` }],
        })),

      profile,
      updateProfile: setProfile,

      addresses,
      saveAddress: a =>
        setAddresses(list => {
          let next = list.some(x => x.id === a.id) ? list.map(x => (x.id === a.id ? a : x)) : [...list, a];
          if (a.isDefault) next = next.map(x => ({ ...x, isDefault: x.id === a.id }));
          return withOneDefault(next);
        }),
      deleteAddress: id => setAddresses(list => withOneDefault(list.filter(x => x.id !== id))),
      setDefaultAddress: id => setAddresses(list => list.map(x => ({ ...x, isDefault: x.id === id }))),

      instructions,
      setInstructions,

      notifications,
      unread: notifications.filter(n => n.at > readAt).length,
      readAt,
      markAllRead: () => setReadAt(Date.now()),

      tickets,
      addTicket: t => {
        const ticket = { ...t, id: `S${Math.floor(1000 + Math.random() * 9000)}`, at: Date.now() };
        setTickets(list => [ticket, ...list]);
        return ticket;
      },
    };
  }, [shipments, profile, addresses, instructions, readAt, tickets, patch]);

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore must be used inside <StoreProvider>');
  return s;
}

/** Kept for existing screens: the shipment list and adding to it. */
export const useShipments = () => {
  const { shipments, addShipment } = useStore();
  return { shipments, addShipment };
};

/** The most relevant shipment to feature: out for delivery, then in transit, then booked. */
export function featured(list: Shipment[]) {
  return (
    list.find(s => s.status === 'out') ??
    list.find(s => s.status === 'transit') ??
    list.find(s => s.status === 'booked') ??
    list[0]
  );
}
