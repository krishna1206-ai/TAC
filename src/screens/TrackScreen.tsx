import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Rise } from '../components/Form';
import { Shipment } from '../data/shipments';
import { useShipments } from '../data/store';
import { COLORS } from '../theme';
import { NextDelivery } from './DashboardScreen';

/** Timeline entries for a shipment, built from its current step. */
function timeline(s: Shipment) {
  const booked = s.status === 'booked';
  return [
    { title: 'Booked', place: booked ? `${s.sender} · pickup ${s.eta}` : 'Vehicle booked by sender' },
    { title: 'Picked up', place: booked ? s.from : `${s.sender}, ${s.from}` },
    { title: 'In transit', place: `On the way by ${s.mode.toLowerCase()}` },
    { title: 'Out for delivery', place: `Local hub, ${s.to}` },
    { title: 'Delivered', place: booked ? s.to : `Your address, ${s.to}` },
  ].map((e, i) => ({
    ...e,
    // index 0 is "Booked", so timeline index i matches shipment step i - 1
    done: i - 1 <= s.step,
    current: i - 1 === s.step && s.status !== 'delivered',
  }));
}

export default function TrackScreen({ initialId }: { initialId?: string }) {
  const insets = useSafeAreaInsets();
  const [input, setInput] = useState(initialId ?? '');
  const [searched, setSearched] = useState(initialId ?? '');

  // Opening a shipment from another tab fills it in.
  useEffect(() => {
    if (initialId) {
      setInput(initialId);
      setSearched(initialId);
    }
  }, [initialId]);

  const { shipments } = useShipments();
  const found = searched
    ? shipments.find(s => s.id.toLowerCase() === searched.trim().toLowerCase())
    : undefined;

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
            {shipments.filter(s => s.status !== 'delivered').slice(0, 4).map(s => (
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
