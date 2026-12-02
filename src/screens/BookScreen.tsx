import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Field, PrimaryButton, Rise } from '../components/Form';
import { Shipment } from '../data/shipments';
import { useStore } from '../data/store';
import {
  bookingDays,
  formatKg,
  GOODS,
  LOADING_HELP_FEE,
  PAYMENTS,
  rupees,
  SLOTS,
  Vehicle,
  VEHICLES,
} from '../data/vehicles';
import { COLORS } from '../theme';

type Errors = Partial<Record<'pickup' | 'drop' | 'vehicle' | 'goods' | 'weight', string>>;

export type BookingPrefill = {
  pickup?: string;
  drop?: string;
  vehicleId?: string;
  goods?: string;
  weightKg?: number;
};

type Props = {
  /** Show the new booking on the Track tab. */
  onTrack: (id: string) => void;
  /** Values to start the form with ("Book again"). */
  prefill?: BookingPrefill;
};

/** Saved addresses as one-tap shortcuts under an address field. */
function AddressChips({ onPick }: { onPick: (line: string) => void }) {
  const { addresses } = useStore();
  if (!addresses.length) return null;
  return (
    <View style={styles.chipsRow}>
      {addresses.map(a => (
        <Pressable
          key={a.id}
          onPress={() => onPick(a.line)}
          accessibilityRole="button"
          accessibilityLabel={`Use ${a.label}: ${a.line}`}
          style={styles.addrChip}
        >
          <Text style={styles.addrChipText}>⌂ {a.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Row of selectable pills. */
function Pills<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly T[];
  value: T | '';
  onChange: (v: T) => void;
  label?: (v: T) => string;
}) {
  return (
    <View style={styles.pills} accessibilityRole="radiogroup">
      {options.map(o => {
        const on = o === value;
        return (
          <Pressable
            key={o}
            onPress={() => onChange(o)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={[styles.pill, on && styles.pillOn]}
          >
            <Text style={[styles.pillText, on && styles.pillTextOn]}>{label ? label(o) : o}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function VehicleCard({
  v,
  selected,
  tooSmall,
  onPress,
}: {
  v: Vehicle;
  selected: boolean;
  tooSmall: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${v.name}, up to ${formatKg(v.capacityKg)}, from ${rupees(v.base)}`}
      style={[styles.vehicle, selected && styles.vehicleOn, tooSmall && styles.vehicleDim]}
    >
      <View style={[styles.radio, selected && styles.radioOn]}>
        {selected && <View style={styles.radioDot} />}
      </View>
      <View style={styles.vehicleBody}>
        <Text style={styles.vehicleName}>{v.name}</Text>
        <Text style={styles.vehicleMeta}>
          Up to {formatKg(v.capacityKg)} · {v.body}
        </Text>
        {tooSmall && <Text style={styles.vehicleWarn}>Too small for this load</Text>}
      </View>
      <View style={styles.vehiclePrice}>
        <Text style={styles.priceFrom}>from</Text>
        <Text style={styles.priceBase}>{rupees(v.base)}</Text>
        <Text style={styles.priceKm}>+ {rupees(v.perKm)}/km</Text>
      </View>
    </Pressable>
  );
}

export default function BookScreen({ onTrack, prefill }: Props) {
  const insets = useSafeAreaInsets();
  const { addShipment, instructions } = useStore();
  const days = useMemo(() => bookingDays(), []);

  const [pickup, setPickup] = useState(prefill?.pickup ?? '');
  const [drop, setDrop] = useState(prefill?.drop ?? '');
  const [day, setDay] = useState(days[0].label);
  const [slot, setSlot] = useState(SLOTS[1]);
  const [vehicleId, setVehicleId] = useState(prefill?.vehicleId ?? '');
  const [goods, setGoods] = useState(prefill?.goods ?? '');
  const [weight, setWeight] = useState(prefill?.weightKg ? String(prefill.weightKg) : '');
  const [helper, setHelper] = useState(false);
  const [payment, setPayment] = useState(PAYMENTS[0]);
  const [errors, setErrors] = useState<Errors>({});
  const [loading, setLoading] = useState(false);
  const [booked, setBooked] = useState<Shipment | null>(null);

  const kg = Number(weight.replace(/[^\d.]/g, '')) || 0;
  const vehicle = VEHICLES.find(v => v.id === vehicleId);
  const estimate = (vehicle?.base ?? 0) + (helper ? LOADING_HELP_FEE : 0);

  const reset = () => {
    setPickup('');
    setDrop('');
    setVehicleId('');
    setGoods('');
    setWeight('');
    setHelper(false);
    setErrors({});
    setBooked(null);
  };

  const submit = () => {
    const e: Errors = {};
    if (pickup.trim().length < 3) e.pickup = 'Enter the pickup address';
    if (drop.trim().length < 3) e.drop = 'Enter the drop address';
    if (!goods) e.goods = 'Choose what you are sending';
    if (!kg) e.weight = 'Enter the approximate weight';
    if (!vehicle) e.vehicle = 'Choose a vehicle';
    else if (kg > vehicle.capacityKg)
      e.vehicle = `${vehicle.name} carries up to ${formatKg(vehicle.capacityKg)}. Choose a bigger vehicle.`;
    setErrors(e);
    if (Object.keys(e).length || !vehicle) return;

    // No backend yet: simulate the request and add the booking locally.
    setLoading(true);
    setTimeout(() => {
      const date = days.find(d => d.label === day)?.date ?? day;
      const s: Shipment = {
        id: `TAC-B${Math.floor(10000 + Math.random() * 90000)}`,
        sender: `${vehicle.name} booking`,
        from: pickup.trim(),
        to: drop.trim(),
        mode: 'Road',
        status: 'booked',
        step: -1,
        progress: 0,
        eta: `${day === 'Today' || day === 'Tomorrow' ? day : date}, ${slot}`,
        contents: `${goods} · ${formatKg(kg)}`,
        vehicleId: vehicle.id,
        goods,
        weightKg: kg,
        helper,
        payment,
        instructions: instructions.trim() || undefined,
        history: [{ at: Date.now(), text: 'Booked by client' }],
      };
      addShipment(s);
      setLoading(false);
      setBooked(s);
    }, 1000);
  };

  // ---------- confirmation ----------
  if (booked && vehicle) {
    return (
      <ScrollView
        style={styles.screen}
        contentContainerStyle={{ paddingTop: insets.top + 48, paddingBottom: 24, paddingHorizontal: 20 }}
      >
        <Rise index={0}>
          <View style={styles.doneIcon}>
            <Text style={styles.doneTick}>✓</Text>
          </View>
          <Text style={[styles.title, styles.center]}>Vehicle booked</Text>
          <Text style={[styles.sub, styles.center]}>
            We'll assign a driver and share their details before pickup.
          </Text>
        </Rise>
        <Rise index={1}>
          <View style={styles.summary}>
            {(
              [
                ['Booking ID', booked.id],
                ['Vehicle', vehicle.name],
                ['Pickup', booked.from],
                ['Drop', booked.to],
                ['When', booked.eta],
                ['Goods', booked.contents],
                ['Loading help', helper ? 'Yes' : 'No'],
                ['Payment', `${payment} · after the trip`],
                ...(booked.instructions ? [['Instructions', booked.instructions] as const] : []),
                ['Estimate', `${rupees(estimate)} + ${rupees(vehicle.perKm)}/km`],
              ] as const
            ).map(([k, v]) => (
              <View key={k} style={styles.sumRow}>
                <Text style={styles.sumKey}>{k}</Text>
                <Text style={styles.sumVal}>{v}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.note}>Final fare is based on the actual distance. Sample rates.</Text>
          <PrimaryButton title="Track this booking" onPress={() => onTrack(booked.id)} />
          <Pressable onPress={reset} accessibilityRole="button" style={styles.secondary}>
            <Text style={styles.secondaryText}>Book another vehicle</Text>
          </Pressable>
        </Rise>
      </ScrollView>
    );
  }

  // ---------- form ----------
  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: insets.top + 20, paddingBottom: 24, paddingHorizontal: 20 }}
      >
        <Rise index={0}>
          <Text style={styles.title}>Book a vehicle</Text>
          <Text style={styles.sub}>Tell us where, when and what. We'll handle the rest.</Text>
        </Rise>

        <Rise index={1}>
          <Text style={styles.section}>Route</Text>
          <Field
            label="Pickup address"
            placeholder="e.g. Ring Road, Surat"
            value={pickup}
            onChangeText={setPickup}
            error={errors.pickup}
            autoCapitalize="words"
          />
          <AddressChips onPick={setPickup} />
          <Field
            label="Drop address"
            placeholder="e.g. GIDC, Ankleshwar"
            value={drop}
            onChangeText={setDrop}
            error={errors.drop}
            autoCapitalize="words"
          />
          <AddressChips onPick={setDrop} />
        </Rise>

        <Rise index={2}>
          <Text style={styles.section}>Pickup time</Text>
          <Pills options={days.map(d => d.label)} value={day} onChange={setDay} />
          <View style={styles.gap} />
          <Pills options={SLOTS} value={slot} onChange={setSlot} />
        </Rise>

        <Rise index={3}>
          <Text style={styles.section}>Goods</Text>
          <Pills options={GOODS} value={goods} onChange={setGoods} />
          {!!errors.goods && <Text style={styles.error}>{errors.goods}</Text>}
          <View style={styles.gap} />
          <Field
            label="Approximate weight (kg)"
            placeholder="e.g. 500"
            value={weight}
            onChangeText={setWeight}
            error={errors.weight}
            keyboardType="number-pad"
          />
        </Rise>

        <Rise index={4}>
          <Text style={styles.section}>Vehicle</Text>
          {VEHICLES.map(v => (
            <VehicleCard
              key={v.id}
              v={v}
              selected={v.id === vehicleId}
              tooSmall={kg > v.capacityKg}
              onPress={() => setVehicleId(v.id)}
            />
          ))}
          {!!errors.vehicle && <Text style={styles.error}>{errors.vehicle}</Text>}
        </Rise>

        <Rise index={5}>
          <Text style={styles.section}>Extras</Text>
          <View style={styles.extra}>
            <View style={styles.vehicleBody}>
              <Text style={styles.vehicleName}>Loading help</Text>
              <Text style={styles.vehicleMeta}>A helper to load and unload · {rupees(LOADING_HELP_FEE)}</Text>
            </View>
            <Switch
              value={helper}
              onValueChange={setHelper}
              trackColor={{ true: COLORS.orange, false: COLORS.ring }}
              thumbColor={COLORS.white}
            />
          </View>

          <Text style={styles.section}>Payment</Text>
          <Pills options={PAYMENTS} value={payment} onChange={setPayment} />
          <Text style={styles.note}>You pay after the trip.</Text>
        </Rise>

        <Rise index={6}>
          <View style={styles.total}>
            <View>
              <Text style={styles.totalLabel}>Estimated fare</Text>
              <Text style={styles.totalValue}>
                {vehicle ? `${rupees(estimate)} + ${rupees(vehicle.perKm)}/km` : 'Choose a vehicle'}
              </Text>
            </View>
            <Text style={styles.sample}>Sample rates</Text>
          </View>
          <PrimaryButton title="Book vehicle" onPress={submit} loading={loading} />
        </Rise>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  title: { color: COLORS.white, fontSize: 26, fontWeight: '800', letterSpacing: -0.6 },
  sub: { color: COLORS.muted, fontSize: 14, marginTop: 4, marginBottom: 8, lineHeight: 20 },
  center: { textAlign: 'center' },
  section: { color: COLORS.white, fontSize: 16, fontWeight: '800', marginTop: 20, marginBottom: 12 },
  gap: { height: 12 },
  error: { color: COLORS.error, fontSize: 12, marginTop: 6 },
  note: { color: COLORS.subtle, fontSize: 12, marginTop: 8, marginBottom: 4 },

  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: -6, marginBottom: 14 },
  addrChip: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.ring,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginRight: 6,
    marginBottom: 6,
  },
  addrChipText: { color: COLORS.muted, fontSize: 12, fontWeight: '700' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: -8 },
  pill: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: COLORS.ring,
    justifyContent: 'center',
    marginRight: 8,
    marginBottom: 8,
  },
  pillOn: { backgroundColor: COLORS.orange, borderColor: COLORS.orange },
  pillText: { color: COLORS.muted, fontSize: 13, fontWeight: '700' },
  pillTextOn: { color: COLORS.bg },

  vehicle: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.ring,
    backgroundColor: COLORS.field,
    padding: 14,
    marginBottom: 10,
  },
  vehicleOn: { borderColor: COLORS.orange, backgroundColor: 'rgba(255,122,47,0.08)' },
  vehicleDim: { opacity: 0.55 },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: COLORS.ring,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  radioOn: { borderColor: COLORS.orange },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: COLORS.orange },
  vehicleBody: { flex: 1 },
  vehicleName: { color: COLORS.white, fontSize: 15, fontWeight: '700' },
  vehicleMeta: { color: COLORS.muted, fontSize: 12, marginTop: 3 },
  vehicleWarn: { color: COLORS.error, fontSize: 12, marginTop: 3, fontWeight: '600' },
  vehiclePrice: { alignItems: 'flex-end', marginLeft: 8 },
  priceFrom: { color: COLORS.subtle, fontSize: 11 },
  priceBase: { color: COLORS.white, fontSize: 16, fontWeight: '800' },
  priceKm: { color: COLORS.muted, fontSize: 11 },

  extra: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.ring,
    backgroundColor: COLORS.field,
    padding: 14,
  },

  total: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginTop: 24,
    marginBottom: 14,
  },
  totalLabel: { color: COLORS.muted, fontSize: 13 },
  totalValue: { color: COLORS.white, fontSize: 20, fontWeight: '800', marginTop: 2 },
  sample: { color: COLORS.subtle, fontSize: 12 },

  doneIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.success,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  doneTick: { color: COLORS.bg, fontSize: 36, fontWeight: '800' },
  summary: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.ring,
    backgroundColor: COLORS.field,
    paddingHorizontal: 16,
    paddingVertical: 6,
    marginTop: 20,
  },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 9 },
  sumKey: { color: COLORS.muted, fontSize: 14 },
  sumVal: { color: COLORS.white, fontSize: 14, fontWeight: '700', flexShrink: 1, textAlign: 'right', marginLeft: 16 },
  secondary: {
    height: 54,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.ring,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  secondaryText: { color: COLORS.white, fontSize: 16, fontWeight: '700' },
});
