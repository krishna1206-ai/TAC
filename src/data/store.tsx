import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Shipment, SHIPMENTS } from './shipments';

type Store = {
  shipments: Shipment[];
  addShipment: (s: Shipment) => void;
};

const ShipmentsContext = createContext<Store>({ shipments: SHIPMENTS, addShipment: () => {} });

/** Holds the shipment list for the signed-in area (in memory until there is a backend). */
export function ShipmentsProvider({ children }: { children: React.ReactNode }) {
  const [shipments, setShipments] = useState<Shipment[]>(SHIPMENTS);
  const addShipment = useCallback((s: Shipment) => setShipments(list => [s, ...list]), []);
  const value = useMemo(() => ({ shipments, addShipment }), [shipments, addShipment]);
  return <ShipmentsContext.Provider value={value}>{children}</ShipmentsContext.Provider>;
}

export const useShipments = () => useContext(ShipmentsContext);

/** The most relevant shipment to feature: out for delivery, then in transit, then booked. */
export function featured(list: Shipment[]) {
  return (
    list.find(s => s.status === 'out') ??
    list.find(s => s.status === 'transit') ??
    list.find(s => s.status === 'booked') ??
    list[0]
  );
}
