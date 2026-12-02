import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Rise } from '../components/Form';
import { isActive } from '../data/shipments';
import { useShipments } from '../data/store';
import { COLORS } from '../theme';
import { ShipmentRow } from './DashboardScreen';

type Filter = 'all' | 'incoming' | 'delivered';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'incoming', label: 'Incoming' },
  { key: 'delivered', label: 'Delivered' },
];

export default function ShipmentsScreen({ onOpen }: { onOpen: (id: string) => void }) {
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<Filter>('all');
  const { shipments } = useShipments();

  const match = (f: Filter) =>
    shipments.filter(s =>
      f === 'all' ? true : f === 'delivered' ? s.status === 'delivered' : isActive(s),
    );
  const list = match(filter);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ paddingTop: insets.top + 20, paddingBottom: 24, paddingHorizontal: 20 }}
    >
      <Rise index={0}>
        <Text style={styles.title}>Shipments</Text>
        <Text style={styles.sub}>Everything sent to you. Tap one to track it.</Text>
      </Rise>

      <Rise index={1}>
        <View style={styles.filters} accessibilityRole="tablist">
          {FILTERS.map(f => {
            const on = f.key === filter;
            return (
              <Pressable
                key={f.key}
                onPress={() => setFilter(f.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                style={[styles.filter, on && styles.filterOn]}
              >
                <Text style={[styles.filterText, on && styles.filterTextOn]}>
                  {f.label} · {match(f.key).length}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Rise>

      <Rise index={2}>
        {list.map(s => (
          <ShipmentRow key={s.id} s={s} onPress={() => onOpen(s.id)} />
        ))}
        {list.length === 0 && <Text style={styles.empty}>Nothing here yet.</Text>}
        <Text style={styles.sample}>Sample data</Text>
      </Rise>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  title: { color: COLORS.white, fontSize: 26, fontWeight: '800', letterSpacing: -0.6 },
  sub: { color: COLORS.muted, fontSize: 14, marginTop: 4, marginBottom: 18 },
  filters: { flexDirection: 'row', marginBottom: 16 },
  filter: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.ring,
    justifyContent: 'center',
    marginRight: 8,
  },
  filterOn: { backgroundColor: COLORS.orange, borderColor: COLORS.orange },
  filterText: { color: COLORS.muted, fontSize: 13, fontWeight: '700' },
  filterTextOn: { color: COLORS.bg },
  empty: { color: COLORS.muted, fontSize: 14, textAlign: 'center', marginTop: 20 },
  sample: { color: COLORS.subtle, fontSize: 12, textAlign: 'center', marginTop: 8 },
});
