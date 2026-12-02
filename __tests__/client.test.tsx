/**
 * Client-side features: store actions (cancel, rate, addresses, notifications)
 * and that the signed-in area renders.
 *
 * @format
 */

import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Shipment } from '../src/data/shipments';
import { StoreProvider, useStore } from '../src/data/store';
import MainScreen from '../src/screens/MainScreen';

type StoreValue = ReturnType<typeof useStore>;

/** Renders a StoreProvider and returns a getter for the latest store value. */
async function renderStore() {
  let latest: StoreValue | undefined;
  function Probe() {
    latest = useStore();
    return null;
  }
  await act(async () => {
    ReactTestRenderer.create(
      <StoreProvider name="Ravi Kumar">
        <Probe />
      </StoreProvider>,
    );
  });
  return () => latest!;
}

const booking: Shipment = {
  id: 'TAC-B11111',
  sender: 'Mini truck booking',
  from: 'Ring Road, Surat',
  to: 'Navsari',
  mode: 'Road',
  status: 'booked',
  step: -1,
  progress: 0,
  eta: 'Today, 11 AM – 2 PM',
  contents: 'Textiles · 500 kg',
  vehicleId: 'mini',
  history: [{ at: Date.now(), text: 'Booked by client' }],
};

test('signed-in area renders with the user name', async () => {
  let tree: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <MainScreen name="Ravi Kumar" onLogout={() => {}} />
      </SafeAreaProvider>,
    );
  });
  expect(JSON.stringify(tree!.toJSON())).toContain('Ravi');
  await act(async () => tree!.unmount()); // stop looping animations
});

test('a new booking creates a notification, and cancelling it adds another', async () => {
  const store = await renderStore();
  const before = store().unread;

  await act(async () => store().addShipment(booking));
  expect(store().notifications[0].title).toBe('Booking confirmed');
  expect(store().unread).toBe(before + 1);

  await act(async () => store().cancelShipment(booking.id));
  const s = store().shipments.find(x => x.id === booking.id)!;
  expect(s.status).toBe('cancelled');
  expect(s.history!.at(-1)!.text).toBe('Cancelled by you');
  expect(store().notifications[0].title).toBe('Booking cancelled');

  await act(async () => store().markAllRead());
  expect(store().unread).toBe(0);
});

test('rating a delivered shipment is saved', async () => {
  const store = await renderStore();
  await act(async () => store().rateShipment('TAC-46022', 4, 'On time'));
  expect(store().shipments.find(x => x.id === 'TAC-46022')!.rating).toEqual({ stars: 4, comment: 'On time' });
});

test('addresses always keep exactly one default', async () => {
  const store = await renderStore();
  const defaults = () => store().addresses.filter(a => a.isDefault).map(a => a.id);
  expect(defaults()).toEqual(['a1']);

  // Adding a new default moves the default to it.
  await act(async () => store().saveAddress({ id: 'a3', label: 'Home', line: '5 Lake View, Adajan, Surat', isDefault: true }));
  expect(defaults()).toEqual(['a3']);

  // Deleting the default makes the first remaining address the default.
  await act(async () => store().deleteAddress('a3'));
  expect(defaults()).toEqual(['a1']);

  await act(async () => store().setDefaultAddress('a2'));
  expect(defaults()).toEqual(['a2']);
});

test('profile and instructions update', async () => {
  const store = await renderStore();
  await act(async () => store().updateProfile({ name: 'Ravi K', phone: '+91 98765 43210', email: 'ravi@x.in' }));
  expect(store().profile.phone).toBe('+91 98765 43210');
  await act(async () => store().setInstructions('Call before arriving'));
  expect(store().instructions).toBe('Call before arriving');
});
