import React, { useEffect, useState } from 'react';
import {
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Field, isEmail, isPhone, PrimaryButton, Rise } from '../components/Form';
import { Address, useStore } from '../data/store';
import { COLORS } from '../theme';
import { initials } from './DashboardScreen';

type Page = 'main' | 'edit' | 'addresses' | 'address' | 'instructions' | 'help';
type Props = { onLogout: () => void };

/* ------------------------------------------------------------------ */
/* shared bits                                                         */
/* ------------------------------------------------------------------ */

function Row({
  label,
  value,
  onPress,
  right,
}: {
  label: string;
  value?: string;
  onPress?: () => void;
  right?: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Text style={styles.rowLabel}>{label}</Text>
      {right ?? (
        <View style={styles.rowRight}>
          {!!value && (
            <Text style={styles.rowValue} numberOfLines={1}>
              {value}
            </Text>
          )}
          {onPress && <Text style={styles.chev}>›</Text>}
        </View>
      )}
    </Pressable>
  );
}

function Page({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: insets.top + 20, paddingBottom: 24, paddingHorizontal: 20 }}
      >
        <Rise index={0}>
          <Text style={styles.title}>{title}</Text>
          {!!sub && <Text style={styles.sub}>{sub}</Text>}
        </Rise>
        <Rise index={1}>{children}</Rise>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function SecondaryButton({ title, onPress, danger }: { title: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.secondary, danger && styles.secondaryDanger, pressed && styles.pressed]}
    >
      <Text style={[styles.secondaryText, danger && styles.dangerText]}>{title}</Text>
    </Pressable>
  );
}

function Pills({ options, value, onChange }: { options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <View style={styles.pills} accessibilityRole="radiogroup">
      {options.map(o => (
        <Pressable
          key={o}
          onPress={() => onChange(o)}
          accessibilityRole="radio"
          accessibilityState={{ selected: o === value }}
          style={[styles.pill, o === value && styles.pillOn]}
        >
          <Text style={[styles.pillText, o === value && styles.pillTextOn]}>{o}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* sub-pages                                                           */
/* ------------------------------------------------------------------ */

function EditProfile({ onDone }: { onDone: () => void }) {
  const { profile, updateProfile } = useStore();
  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone);
  const [email, setEmail] = useState(profile.email);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = () => {
    const e: Record<string, string> = {};
    if (name.trim().length < 2) e.name = 'Enter your full name';
    if (phone.trim() && !isPhone(phone)) e.phone = 'Enter a valid phone number';
    if (email.trim() && !isEmail(email)) e.email = 'Enter a valid email';
    setErrors(e);
    if (Object.keys(e).length) return;
    updateProfile({ name: name.trim(), phone: phone.trim(), email: email.trim() });
    onDone();
  };

  return (
    <Page title="Edit profile" sub="Drivers and our team use these to reach you.">
      <Field label="Full name" value={name} onChangeText={setName} error={errors.name} autoCapitalize="words" />
      <Field
        label="Phone"
        value={phone}
        onChangeText={setPhone}
        error={errors.phone}
        placeholder="+91 98765 43210"
        keyboardType="phone-pad"
        textContentType="telephoneNumber"
      />
      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        error={errors.email}
        placeholder="you@company.com"
        keyboardType="email-address"
        autoCapitalize="none"
      />
      <View style={styles.gap} />
      <PrimaryButton title="Save changes" onPress={save} />
      <SecondaryButton title="Cancel" onPress={onDone} />
    </Page>
  );
}

const LABELS = ['Home', 'Shop', 'Warehouse', 'Office', 'Other'];

function AddressForm({ address, onDone }: { address?: Address; onDone: () => void }) {
  const { saveAddress, deleteAddress, addresses } = useStore();
  const [label, setLabel] = useState(address?.label ?? 'Home');
  const [line, setLine] = useState(address?.line ?? '');
  const [isDefault, setIsDefault] = useState(address?.isDefault ?? addresses.length === 0);
  const [error, setError] = useState('');

  const save = () => {
    if (line.trim().length < 8) return setError('Enter the full address, with area and city');
    saveAddress({ id: address?.id ?? `a${Date.now()}`, label, line: line.trim(), isDefault });
    onDone();
  };

  return (
    <Page title={address ? 'Edit address' : 'Add address'}>
      <Text style={styles.fieldLabel}>Label</Text>
      <Pills options={LABELS} value={label} onChange={setLabel} />
      <View style={styles.gap} />
      <Field
        label="Full address"
        value={line}
        onChangeText={t => {
          setLine(t);
          setError('');
        }}
        error={error}
        placeholder="Shop no., building, street, area, city"
        multiline
        style={styles.multiline}
      />
      <View style={styles.box}>
        <Row
          label="Use as default"
          right={
            <Switch
              value={isDefault}
              onValueChange={setIsDefault}
              trackColor={{ true: COLORS.orange, false: COLORS.ring }}
              thumbColor={COLORS.white}
            />
          }
        />
      </View>
      <View style={styles.gap} />
      <PrimaryButton title="Save address" onPress={save} />
      {address && (
        <SecondaryButton
          title="Delete address"
          danger
          onPress={() =>
            Alert.alert('Delete this address?', address.line, [
              { text: 'Keep', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: () => {
                  deleteAddress(address.id);
                  onDone();
                },
              },
            ])
          }
        />
      )}
      <SecondaryButton title="Cancel" onPress={onDone} />
    </Page>
  );
}

function Addresses({ onEdit, onDone }: { onEdit: (a?: Address) => void; onDone: () => void }) {
  const { addresses, setDefaultAddress } = useStore();
  return (
    <Page title="Saved addresses" sub="Tap one to edit. They appear as shortcuts when you book.">
      {addresses.map(a => (
        <Pressable
          key={a.id}
          onPress={() => onEdit(a)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.addr, a.isDefault && styles.addrDefault, pressed && styles.pressed]}
        >
          <View style={styles.flex}>
            <View style={styles.addrHead}>
              <Text style={styles.addrLabel}>{a.label}</Text>
              {a.isDefault && <Text style={styles.defaultTag}>Default</Text>}
            </View>
            <Text style={styles.addrLine}>{a.line}</Text>
            {!a.isDefault && (
              <Pressable onPress={() => setDefaultAddress(a.id)} hitSlop={8} accessibilityRole="button">
                <Text style={styles.makeDefault}>Make default</Text>
              </Pressable>
            )}
          </View>
          <Text style={styles.chev}>›</Text>
        </Pressable>
      ))}
      {addresses.length === 0 && <Text style={styles.empty}>No saved addresses yet.</Text>}
      <View style={styles.gap} />
      <PrimaryButton title="+ Add address" onPress={() => onEdit()} />
      <SecondaryButton title="Done" onPress={onDone} />
    </Page>
  );
}

const QUICK = ['Call before arriving', 'Leave with security', 'Deliver after 10 AM', 'Gate pass needed', 'Use the back entrance'];

function Instructions({ onDone }: { onDone: () => void }) {
  const { instructions, setInstructions } = useStore();
  const [text, setText] = useState(instructions);
  const add = (q: string) =>
    setText(t => (t.includes(q) ? t : t.trim() ? `${t.trim().replace(/[.,]$/, '')}. ${q}` : q));

  return (
    <Page title="Delivery instructions" sub="Shared with the driver on every booking.">
      <Text style={styles.fieldLabel}>Quick add</Text>
      <View style={styles.pills}>
        {QUICK.map(q => (
          <Pressable key={q} onPress={() => add(q)} accessibilityRole="button" style={styles.pill}>
            <Text style={styles.pillText}>+ {q}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.gap} />
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder="e.g. Call 10 minutes before. Unload at gate 2."
        placeholderTextColor={COLORS.subtle}
        selectionColor={COLORS.orange}
        multiline
        maxLength={300}
        style={[styles.textarea]}
        accessibilityLabel="Delivery instructions"
      />
      <Text style={styles.counter}>{text.length}/300</Text>
      <PrimaryButton
        title="Save instructions"
        onPress={() => {
          setInstructions(text.trim());
          onDone();
        }}
      />
      {!!text && <SecondaryButton title="Clear" onPress={() => setText('')} />}
      <SecondaryButton title="Cancel" onPress={onDone} />
    </Page>
  );
}

const FAQ = [
  ['How do I book a vehicle?', 'Tap the orange + Book button, enter pickup and drop, choose a time, your goods and a vehicle, then tap Book vehicle.'],
  ['Can I cancel a booking?', 'Yes. Open the booking in Track and tap Cancel booking. Cancelling is free until the vehicle picks up your goods.'],
  ['How is the fare worked out?', 'Each vehicle has a fixed charge plus a per-km rate. The final fare uses the actual distance of the trip. Loading help is ₹300 extra.'],
  ['When do I pay?', 'After the trip, by cash, UPI or card, whichever you chose when booking.'],
  ['How do I contact my driver?', "Once a driver is assigned, their name, vehicle number and phone appear on the booking's Track screen."],
];
const TOPICS = ['Booking', 'Payment', 'Delivery issue', 'Other'];

function Help({ onDone }: { onDone: () => void }) {
  const { shipments, tickets, addTicket } = useStore();
  const [open, setOpen] = useState<number | null>(null);
  const [topic, setTopic] = useState('Booking');
  const [shipmentId, setShipmentId] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');

  const send = () => {
    if (message.trim().length < 10) return setError('Tell us a little more (at least 10 characters)');
    const t = addTicket({ topic, shipmentId: shipmentId || undefined, message: message.trim() });
    setSent(t.id);
    setMessage('');
    setShipmentId('');
    setError('');
  };

  return (
    <Page title="Help & support" sub="Answers to common questions, or send us a message.">
      <Text style={styles.group}>Common questions</Text>
      <View style={styles.box}>
        {FAQ.map(([q, a], i) => (
          <View key={q}>
            {i > 0 && <View style={styles.sep} />}
            <Pressable
              onPress={() => setOpen(open === i ? null : i)}
              accessibilityRole="button"
              accessibilityState={{ expanded: open === i }}
              style={styles.faqQ}
            >
              <Text style={styles.faqQText}>{q}</Text>
              <Text style={styles.chev}>{open === i ? '−' : '+'}</Text>
            </Pressable>
            {open === i && <Text style={styles.faqA}>{a}</Text>}
          </View>
        ))}
      </View>

      <Text style={styles.group}>Contact support</Text>
      {!!sent && (
        <View style={styles.notice}>
          <Text style={styles.noticeText}>
            Thanks! Request #{sent} received. We usually reply within a few hours.
          </Text>
        </View>
      )}
      <Text style={styles.fieldLabel}>Topic</Text>
      <Pills options={TOPICS} value={topic} onChange={setTopic} />
      <View style={styles.gap} />
      <Text style={styles.fieldLabel}>Related shipment (optional)</Text>
      <Pills
        options={['None', ...shipments.slice(0, 5).map(s => s.id)]}
        value={shipmentId || 'None'}
        onChange={v => setShipmentId(v === 'None' ? '' : v)}
      />
      <View style={styles.gap} />
      <TextInput
        value={message}
        onChangeText={t => {
          setMessage(t);
          setError('');
        }}
        placeholder="How can we help?"
        placeholderTextColor={COLORS.subtle}
        selectionColor={COLORS.orange}
        multiline
        style={[styles.textarea, !!error && styles.textareaError]}
        accessibilityLabel="Message"
      />
      {!!error && <Text style={styles.error}>{error}</Text>}
      <View style={styles.gap} />
      <PrimaryButton title="Send message" onPress={send} />

      {tickets.length > 0 && (
        <>
          <Text style={styles.group}>Your requests</Text>
          <View style={styles.box}>
            {tickets.map((t, i) => (
              <View key={t.id}>
                {i > 0 && <View style={styles.sep} />}
                <View style={styles.ticket}>
                  <Text style={styles.rowLabel}>
                    #{t.id} · {t.topic}
                    {t.shipmentId ? ` · ${t.shipmentId}` : ''}
                  </Text>
                  <Text style={styles.ticketMsg} numberOfLines={2}>
                    {t.message}
                  </Text>
                  <Text style={styles.ticketStatus}>Open · we'll reply soon</Text>
                </View>
              </View>
            ))}
          </View>
        </>
      )}
      <SecondaryButton title="Done" onPress={onDone} />
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* main profile page                                                   */
/* ------------------------------------------------------------------ */

export default function ProfileScreen({ onLogout }: Props) {
  const { profile, addresses, instructions } = useStore();
  const [page, setPage] = useState<Page>('main');
  const [editing, setEditing] = useState<Address | undefined>();
  const [notify, setNotify] = useState(true);
  const [sms, setSms] = useState(false);

  const back = () => setPage(p => (p === 'address' ? 'addresses' : 'main'));

  // Android back: sub-page -> previous page (this handler runs before the tab one).
  useEffect(() => {
    if (page === 'main') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  }, [page]);

  if (page === 'edit') return <EditProfile onDone={back} />;
  if (page === 'addresses')
    return (
      <Addresses
        onEdit={a => {
          setEditing(a);
          setPage('address');
        }}
        onDone={back}
      />
    );
  if (page === 'address') return <AddressForm address={editing} onDone={back} />;
  if (page === 'instructions') return <Instructions onDone={back} />;
  if (page === 'help') return <Help onDone={back} />;

  const def = addresses.find(a => a.isDefault);
  const confirmLogout = () =>
    Alert.alert('Log out?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: onLogout },
    ]);

  return (
    <Page title="Profile">
      <Pressable
        onPress={() => setPage('edit')}
        accessibilityRole="button"
        accessibilityLabel="Edit profile"
        style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      >
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initials(profile.name)}</Text>
        </View>
        <View style={styles.flex}>
          <Text style={styles.name} numberOfLines={1}>
            {profile.name || 'TAC member'}
          </Text>
          <Text style={styles.member} numberOfLines={1}>
            {[profile.phone, profile.email].filter(Boolean).join(' · ') || 'Add your phone and email'}
          </Text>
        </View>
        <Text style={styles.edit}>Edit</Text>
      </Pressable>

      <Text style={styles.group}>Delivery</Text>
      <View style={styles.box}>
        <Row
          label="Saved addresses"
          value={def ? `${def.label} + ${addresses.length - 1}` : 'Add one'}
          onPress={() => setPage('addresses')}
        />
        <View style={styles.sep} />
        <Row
          label="Delivery instructions"
          value={instructions ? 'Set' : 'None'}
          onPress={() => setPage('instructions')}
        />
      </View>

      <Text style={styles.group}>Notifications</Text>
      <View style={styles.box}>
        <Row
          label="Delivery updates"
          right={
            <Switch
              value={notify}
              onValueChange={setNotify}
              trackColor={{ true: COLORS.orange, false: COLORS.ring }}
              thumbColor={COLORS.white}
            />
          }
        />
        <View style={styles.sep} />
        <Row
          label="SMS alerts"
          right={
            <Switch
              value={sms}
              onValueChange={setSms}
              trackColor={{ true: COLORS.orange, false: COLORS.ring }}
              thumbColor={COLORS.white}
            />
          }
        />
      </View>

      <Text style={styles.group}>Support</Text>
      <View style={styles.box}>
        <Row label="Help & support" onPress={() => setPage('help')} />
        <View style={styles.sep} />
        <Row label="App version" value="0.0.1" />
      </View>

      <SecondaryButton title="Log out" danger onPress={confirmLogout} />
    </Page>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  flex: { flex: 1 },
  gap: { height: 14 },
  title: { color: COLORS.white, fontSize: 26, fontWeight: '800', letterSpacing: -0.6, marginBottom: 6 },
  sub: { color: COLORS.muted, fontSize: 14, marginBottom: 12, lineHeight: 20 },
  pressed: { opacity: 0.75 },

  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.ring,
    backgroundColor: COLORS.field,
    padding: 16,
    marginTop: 12,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.orange,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  avatarText: { color: COLORS.bg, fontSize: 20, fontWeight: '800' },
  name: { color: COLORS.white, fontSize: 18, fontWeight: '800' },
  member: { color: COLORS.muted, fontSize: 13, marginTop: 2 },
  edit: { color: COLORS.orange, fontSize: 14, fontWeight: '700', marginLeft: 8 },

  group: {
    color: COLORS.subtle,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginTop: 24,
    marginBottom: 8,
  },
  box: { borderRadius: 16, borderWidth: 1, borderColor: COLORS.ring, backgroundColor: COLORS.field },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 52,
    paddingHorizontal: 16,
  },
  rowLabel: { color: COLORS.white, fontSize: 15 },
  rowRight: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, marginLeft: 12 },
  rowValue: { color: COLORS.muted, fontSize: 14, flexShrink: 1 },
  chev: { color: COLORS.subtle, fontSize: 22, marginLeft: 8, marginTop: -2 },
  sep: { height: 1, backgroundColor: COLORS.ring, marginLeft: 16 },

  secondary: {
    height: 52,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.ring,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  secondaryDanger: { borderColor: 'rgba(255,107,107,0.4)', marginTop: 24 },
  secondaryText: { color: COLORS.white, fontSize: 15, fontWeight: '700' },
  dangerText: { color: COLORS.error },

  fieldLabel: { color: COLORS.muted, fontSize: 13, fontWeight: '600', marginBottom: 8, marginTop: 6 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: -8 },
  pill: {
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.ring,
    justifyContent: 'center',
    marginRight: 8,
    marginBottom: 8,
  },
  pillOn: { backgroundColor: COLORS.orange, borderColor: COLORS.orange },
  pillText: { color: COLORS.muted, fontSize: 13, fontWeight: '700' },
  pillTextOn: { color: COLORS.bg },
  multiline: { height: 80, paddingTop: 14, textAlignVertical: 'top' },

  addr: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.ring,
    backgroundColor: COLORS.field,
    padding: 14,
    marginTop: 10,
  },
  addrDefault: { borderColor: 'rgba(255,122,47,0.45)' },
  addrHead: { flexDirection: 'row', alignItems: 'center' },
  addrLabel: { color: COLORS.white, fontSize: 15, fontWeight: '800' },
  defaultTag: {
    color: COLORS.orange,
    fontSize: 11,
    fontWeight: '800',
    borderWidth: 1,
    borderColor: 'rgba(255,122,47,0.45)',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
    marginLeft: 8,
    overflow: 'hidden',
  },
  addrLine: { color: COLORS.muted, fontSize: 13, marginTop: 4, lineHeight: 18 },
  makeDefault: { color: COLORS.orange, fontSize: 12, fontWeight: '700', marginTop: 8 },
  empty: { color: COLORS.muted, fontSize: 14, textAlign: 'center', marginTop: 20 },

  textarea: {
    minHeight: 110,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.ring,
    backgroundColor: COLORS.field,
    color: COLORS.white,
    fontSize: 15,
    padding: 14,
    textAlignVertical: 'top',
  },
  textareaError: { borderColor: COLORS.error },
  counter: { color: COLORS.subtle, fontSize: 12, textAlign: 'right', marginTop: 6, marginBottom: 12 },
  error: { color: COLORS.error, fontSize: 12, marginTop: 6 },

  faqQ: { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 16 },
  faqQText: { flex: 1, color: COLORS.white, fontSize: 15, fontWeight: '600' },
  faqA: { color: COLORS.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 16, paddingBottom: 14 },

  notice: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(61,214,140,0.4)',
    backgroundColor: 'rgba(61,214,140,0.1)',
    padding: 12,
    marginBottom: 14,
  },
  noticeText: { color: COLORS.success, fontSize: 14, fontWeight: '600' },
  ticket: { padding: 14 },
  ticketMsg: { color: COLORS.muted, fontSize: 13, marginTop: 4 },
  ticketStatus: { color: COLORS.orange, fontSize: 12, fontWeight: '700', marginTop: 6 },
});
