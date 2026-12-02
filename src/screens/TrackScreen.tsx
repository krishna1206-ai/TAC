import React, { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PrimaryButton, Rise } from '../components/Form';
import { isActive, Shipment } from '../data/shipments';
import { useStore } from '../data/store';
import { COLORS } from '../theme';
import { NextDelivery } from './DashboardScreen';

/** Timeline entries for a shipment, built from its current step. */
function timeline(s: Shipment) {
  const mine = !!s.vehicleId; // a vehicle this client booked
  const events = [
    {
      title: 'Booked',
      place: mine ? `You booked a ${s.sender.replace(/ booking$/, '').toLowerCase()}` : 'Vehicle booked by sender',
    },
    { title: 'Picked up', place: mine ? s.from : `${s.sender}, ${s.from}` },
    {
      title: 'In transit',
      place: s.driver ? `With ${s.driver.name} · ${s.driver.plate}` : `On the way by ${s.mode.toLowerCase()}`,
    },
    { title: 'Out for delivery', place: mine ? `Nearing ${s.to}` : `Local hub, ${s.to}` },
    { title: 'Delivered', place: mine ? s.to : `Your address, ${s.to}` },
  ].map((e, i) => ({
    ...e,
    // index 0 is "Booked", so timeline index i matches shipment step i - 1
    done: i - 1 <= s.step,
    current: i - 1 === s.step && isActive(s),
  }));
  if (s.status === 'cancelled') {
    return [events[0], { title: 'Cancelled', place: 'This booking was cancelled', done: true, current: false }];
  }
  return events;
}

const STAR_LABEL = ['', 'Poor', 'Okay', 'Good', 'Great', 'Excellent'];

/** 1–5 stars and an optional comment, shown after delivery. */
function RateDelivery({ s }: { s: Shipment }) {
  const { rateShipment } = useStore();
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');

  if (s.rating) {
    return (
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Your rating</Text>
        <Text style={styles.starsDone}>
          {'★'.repeat(s.rating.stars)}
          <Text style={styles.starsOff}>{'★'.repeat(5 - s.rating.stars)}</Text>
        </Text>
        {!!s.rating.comment && <Text style={styles.comment}>“{s.rating.comment}”</Text>}
        <Text style={styles.thanks}>Thanks for the feedback!</Text>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Rate this delivery</Text>
      <Text style={styles.cardSub}>
        {s.driver ? `How was ${s.driver.name}?` : 'How did it go?'}
      </Text>
      <View style={styles.starsRow} accessibilityRole="adjustable" accessibilityLabel={`Rating, ${stars} of 5`}>
        {[1, 2, 3, 4, 5].map(n => (
          <Pressable
            key={n}
            onPress={() => setStars(n)}
            accessibilityRole="button"
            accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`}
            hitSlop={4}
          >
            <Text style={[styles.star, n <= stars && styles.starOn]}>★</Text>
          </Pressable>
        ))}
        {stars > 0 && <Text style={styles.starLabel}>{STAR_LABEL[stars]}</Text>}
      </View>
      <TextInput
        value={comment}
        onChangeText={setComment}
        placeholder="Anything to add? (optional)"
        placeholderTextColor={COLORS.subtle}
        selectionColor={COLORS.orange}
        multiline
        style={styles.commentInput}
      />
      <PrimaryButton
        title="Submit rating"
        onPress={() =>
          stars ? rateShipment(s.id, stars, comment.trim()) : Alert.alert('Choose 1 to 5 stars first')
        }
      />
    </View>
  );
}

type Props = {
  initialId?: string;
  /** Open the Book tab pre-filled from this booking. */
  onBookAgain: (s: Shipment) => void;
};

export default function TrackScreen({ initialId, onBookAgain }: Props) {
  const insets = useSafeAreaInsets();
  const { shipments, cancelShipment } = useStore();
  const [input, setInput] = useState(initialId ?? '');
  const [searched, setSearched] = useState(initialId ?? '');

  // Opening a shipment from another tab fills it in.
  useEffect(() => {
    if (initialId) {
      setInput(initialId);
      setSearched(initialId);
    }
  }, [initialId]);

  const found = searched
    ? shipments.find(s => s.id.toLowerCase() === searched.trim().toLowerCase())
    : undefined;

  const confirmCancel = (s: Shipment) =>
    Alert.alert(`Cancel ${s.id}?`, 'Your vehicle booking will be cancelled. There is no charge before pickup.', [
      { text: 'Keep booking', style: 'cancel' },
      { text: 'Cancel booking', style: 'destructive', onPress: () => cancelShipment(s.id) },
    ]);

  return (
    <ScrollView
      style={styles.screen}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingTop: insets.top + 20, paddingBottom: 24, paddingHorizontal: 20 }}
    >
      <Rise index={0}>
        <Text style={styles.title}>Track a shipment</Text>
        <Text style={styles.sub}>Enter the tracking ID from your sender.</Text>
      </Rise>

      <Rise index={1}>
        <View style={styles.searchRow}>
          <TextInput
            value={input}
            onChangeText={setInput}
            onSubmitEditing={() => setSearched(input)}
            placeholder="e.g. TAC-48213"
            placeholderTextColor={COLORS.subtle}
            selectionColor={COLORS.orange}
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="search"
            style={styles.input}
          />
          <Pressable
            onPress={() => setSearched(input)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.trackBtn, pressed && styles.pressed]}
          >
            <Text style={styles.trackText}>Track</Text>
          </Pressable>
        </View>
      </Rise>

      {!searched && (
        <Rise index={2}>
          <Text style={styles.hint}>Try one of yours:</Text>
          <View style={styles.suggestions}>
            {shipments.filter(isActive).slice(0, 4).map(s => (
              <Pressable
                key={s.id}
                onPress={() => {
                  setInput(s.id);
                  setSearched(s.id);
                }}
                style={styles.suggestion}
              >
                <Text style={styles.suggestionText}>{s.id}</Text>
              </Pressable>
            ))}
          </View>
        </Rise>
      )}

      {!!searched && !found && (
        <Text style={styles.notFound}>
          No shipment found for “{searched.trim()}”. Check the ID and try again.
        </Text>
      )}

      {found && (
        <Rise index={2} key={found.id}>
          <NextDelivery s={found} />

          {/* actions on the client's own bookings */}
          {!!found.vehicleId && (
            <View style={styles.actions}>
              {found.status === 'booked' && (
                <Pressable
                  onPress={() => confirmCancel(found)}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.action, styles.actionDanger, pressed && styles.pressed]}
                >
                  <Text style={[styles.actionText, styles.dangerText]}>Cancel booking</Text>
                </Pressable>
              )}
              <Pressable
                onPress={() => onBookAgain(found)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.action, pressed && styles.pressed]}
              >
                <Text style={styles.actionText}>Book again</Text>
              </Pressable>
            </View>
          )}
          {found.status === 'booked' && !!found.vehicleId && (
            <Text style={styles.small}>Free cancellation until the vehicle picks up your goods.</Text>
          )}

          {found.status === 'delivered' && <RateDelivery s={found} />}

          <Text style={styles.section}>Journey</Text>
          {timeline(found).map((e, i, all) => (
            <View key={e.title} style={styles.event}>
              <View style={styles.rail}>
                <View style={[styles.dot, e.done && styles.dotDone, e.current && styles.dotCurrent]} />
                {i < all.length - 1 && <View style={[styles.line, all[i + 1].done && styles.lineDone]} />}
              </View>
              <View style={styles.eventBody}>
                <Text style={[styles.eventTitle, !e.done && styles.muted]}>{e.title}</Text>
                <Text style={styles.eventPlace}>{e.place}</Text>
              </View>
            </View>
          ))}
        </Rise>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  title: { color: COLORS.white, fontSize: 26, fontWeight: '800', letterSpacing: -0.6 },
  sub: { color: COLORS.muted, fontSize: 14, marginTop: 4, marginBottom: 18 },
  searchRow: { flexDirection: 'row', marginBottom: 18 },
  input: {
    flex: 1,
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.ring,
    backgroundColor: COLORS.field,
    color: COLORS.white,
    fontSize: 15,
    paddingHorizontal: 14,
    marginRight: 10,
  },
  trackBtn: {
    height: 50,
    paddingHorizontal: 20,
    borderRadius: 14,
    backgroundColor: COLORS.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackText: { color: COLORS.bg, fontSize: 15, fontWeight: '800' },
  pressed: { opacity: 0.85 },
  hint: { color: COLORS.muted, fontSize: 13, marginBottom: 10 },
  suggestions: { flexDirection: 'row', flexWrap: 'wrap' },
  suggestion: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.ring,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginRight: 8,
    marginBottom: 8,
  },
  suggestionText: { color: COLORS.white, fontSize: 13, fontWeight: '700' },
  notFound: { color: COLORS.muted, fontSize: 14, textAlign: 'center', marginTop: 20, lineHeight: 20 },

  actions: { flexDirection: 'row', marginTop: 12 },
  action: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.ring,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  actionDanger: { borderColor: 'rgba(255,107,107,0.4)' },
  actionText: { color: COLORS.white, fontSize: 14, fontWeight: '700' },
  dangerText: { color: COLORS.error },
  small: { color: COLORS.subtle, fontSize: 12, marginTop: 8 },

  card: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.ring,
    backgroundColor: COLORS.field,
    padding: 16,
    marginTop: 14,
  },
  cardTitle: { color: COLORS.white, fontSize: 16, fontWeight: '800' },
  cardSub: { color: COLORS.muted, fontSize: 13, marginTop: 2 },
  starsRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 10 },
  star: { color: COLORS.ring, fontSize: 34, marginRight: 6 },
  starOn: { color: '#FFC24B' },
  starLabel: { color: COLORS.white, fontSize: 14, fontWeight: '700', marginLeft: 6 },
  starsDone: { color: '#FFC24B', fontSize: 26, marginTop: 6 },
  starsOff: { color: COLORS.ring },
  comment: { color: COLORS.muted, fontSize: 14, marginTop: 6, fontStyle: 'italic' },
  thanks: { color: COLORS.success, fontSize: 13, fontWeight: '700', marginTop: 8 },
  commentInput: {
    minHeight: 70,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.ring,
    backgroundColor: COLORS.bg,
    color: COLORS.white,
    fontSize: 14,
    padding: 12,
    textAlignVertical: 'top',
    marginBottom: 12,
  },

  section: { color: COLORS.white, fontSize: 18, fontWeight: '800', marginTop: 24, marginBottom: 14 },
  event: { flexDirection: 'row' },
  rail: { width: 24, alignItems: 'center' },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: COLORS.ring,
    backgroundColor: COLORS.bg,
    marginTop: 3,
  },
  dotDone: { backgroundColor: COLORS.orange, borderColor: COLORS.orange },
  dotCurrent: { borderColor: '#FFD0B3', borderWidth: 3 },
  line: { flex: 1, width: 2, backgroundColor: COLORS.ring, marginVertical: 2 },
  lineDone: { backgroundColor: COLORS.orange },
  eventBody: { flex: 1, paddingLeft: 10, paddingBottom: 20 },
  eventTitle: { color: COLORS.white, fontSize: 15, fontWeight: '700' },
  muted: { color: COLORS.subtle },
  eventPlace: { color: COLORS.muted, fontSize: 13, marginTop: 2 },
});
