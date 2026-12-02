import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Rise } from '../components/Form';
import { Shipment, Status, STATUS_LABEL, STEPS } from '../data/shipments';
import { isActive } from '../data/shipments';
import { featured, useStore } from '../data/store';
import { COLORS } from '../theme';

const BLUE = '#5B8CFF';
export const STATUS_COLOR: Record<Status, string> = {
  booked: '#B98CFF',
  out: COLORS.orange,
  transit: BLUE,
  delivered: COLORS.success,
  cancelled: '#8A93A8',
};

type Props = {
  onOpenProfile: () => void;
  onOpenShipment: (id: string) => void;
  onBook: () => void;
  onOpenNotifications: () => void;
};

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0].toUpperCase())
    .join('') || 'T';

/** Small pulsing "live" dot. */
function LiveDot({ color = COLORS.orange }: { color?: string }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.loop(
      Animated.timing(v, { toValue: 1, duration: 1400, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    );
    a.start();
    return () => a.stop();
  }, [v]);
  return (
    <View style={styles.liveWrap}>
      <Animated.View
        style={[
          styles.livePulse,
          {
            backgroundColor: color,
            opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }),
            transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }],
          },
        ]}
      />
      <View style={[styles.liveDot, { backgroundColor: color }]} />
    </View>
  );
}

export function Chip({ status }: { status: Status }) {
  const c = STATUS_COLOR[status];
  return (
    <View style={[styles.chip, { borderColor: c + '55', backgroundColor: c + '1A' }]}>
      <Text style={[styles.chipText, { color: c }]}>{STATUS_LABEL[status]}</Text>
    </View>
  );
}

/** Featured card: the next delivery, with a live route bar and step tracker. */
export function NextDelivery({ s, label = 'Arriving' }: { s: Shipment; label?: string }) {
  const fill = useRef(new Animated.Value(0)).current;
  const [trackW, setTrackW] = useState(0);
  useEffect(() => {
    const a = Animated.timing(fill, {
      toValue: s.progress,
      duration: 1200,
      delay: 400,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    a.start();
    return () => a.stop();
  }, [fill, s.progress]);

  return (
    <View style={styles.hero}>
      <View style={styles.heroTop}>
        {s.status === 'delivered' || s.status === 'booked' || s.status === 'cancelled' ? (
          <Chip status={s.status} />
        ) : (
          <View style={styles.liveRow}>
            <LiveDot />
            <Text style={styles.liveText}>LIVE</Text>
          </View>
        )}
        <Text style={styles.heroId}>{s.id}</Text>
      </View>

      <Text style={styles.heroLabel}>
        {s.status === 'delivered' || s.status === 'cancelled'
          ? 'Status'
          : s.status === 'booked'
          ? 'Pickup'
          : label}
      </Text>
      <Text style={styles.heroEta}>{s.status === 'cancelled' ? 'Cancelled' : s.eta}</Text>
      <Text style={styles.heroSender}>
        {s.vehicleId ? `${s.sender} · ${s.contents}` : `From ${s.sender} · ${s.mode}`}
      </Text>
      {s.driver && (
        <Text style={styles.heroSender}>
          Driver: <Text style={styles.heroDriver}>{s.driver.name}</Text> · {s.driver.plate} · {s.driver.phone}
        </Text>
      )}

      {/* route bar */}
      <View style={styles.routeRow}>
        <Text style={styles.city}>{s.from}</Text>
        <Text style={[styles.city, styles.cityRight]}>{s.to}</Text>
      </View>
      <View style={styles.track} onLayout={e => setTrackW(e.nativeEvent.layout.width)}>
        <Animated.View
          style={[
            styles.trackFill,
            { width: fill.interpolate({ inputRange: [0, 1], outputRange: [0, trackW] }) },
          ]}
        />
        <Animated.View
          style={[
            styles.parcel,
            { left: fill.interpolate({ inputRange: [0, 1], outputRange: [-7, trackW - 7] }) },
          ]}
        />
        <View style={[styles.trackEnd, styles.trackEndRight]} />
      </View>

      {/* steps */}
      <View style={styles.steps}>
        {STEPS.map((label, i) => {
          const done = i <= s.step;
          return (
            <View key={label} style={styles.step}>
              <View style={[styles.stepDot, done && styles.stepDotDone]}>
                {done && <Text style={styles.stepTick}>✓</Text>}
              </View>
              <Text style={[styles.stepText, done && styles.stepTextDone]} numberOfLines={2}>
                {label}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export function ShipmentRow({ s, onPress }: { s: Shipment; onPress?: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${s.sender}, ${s.id}, ${STATUS_LABEL[s.status]}`}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={[styles.rowIcon, { borderColor: STATUS_COLOR[s.status] + '66' }]}>
        <Text style={[styles.rowIconText, { color: STATUS_COLOR[s.status] }]}>
          {s.mode === 'Air' ? 'AIR' : s.mode === 'Rail' ? 'RAIL' : 'ROAD'}
        </Text>
      </View>
      <View style={styles.rowBody}>
        <View style={styles.rowTop}>
          <Text style={styles.rowSender} numberOfLines={1}>
            {s.sender}
          </Text>
          <Chip status={s.status} />
        </View>
        <Text style={styles.rowMeta}>
          {s.id} · {s.from} → {s.to}
        </Text>
        <Text style={styles.rowEta}>
          {s.status === 'delivered'
            ? s.eta
            : s.status === 'booked'
            ? `Pickup ${s.eta}`
            : `ETA ${s.eta}`}{' '}
          · {s.contents}
        </Text>
      </View>
    </Pressable>
  );
}

export default function DashboardScreen({
  onOpenProfile,
  onOpenShipment,
  onBook,
  onOpenNotifications,
}: Props) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');

  const { shipments, profile, unread } = useStore();
  const name = profile.name;
  const next = featured(shipments);
  const counts = {
    incoming: shipments.filter(isActive).length,
    out: shipments.filter(s => s.status === 'out').length,
    delivered: shipments.filter(s => s.status === 'delivered').length,
  };

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return shipments;
    return shipments.filter(
      s =>
        s.id.toLowerCase().includes(q) ||
        s.sender.toLowerCase().includes(q) ||
        s.from.toLowerCase().includes(q),
    );
  }, [query, shipments]);

  const firstName = name.trim().split(/\s+/)[0];

  return (
    <View style={styles.screen}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: insets.top + 20,
          paddingBottom: 24, // the tab bar below handles the bottom inset
          paddingHorizontal: 20,
        }}
      >
        <Rise index={0}>
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.hello}>{greeting()}{firstName ? ',' : ''}</Text>
              {!!firstName && (
                <Text style={styles.name} numberOfLines={1}>
                  {firstName}
                </Text>
              )}
            </View>
            <Pressable
              onPress={onOpenNotifications}
              accessibilityRole="button"
              accessibilityLabel={unread ? `Notifications, ${unread} new` : 'Notifications'}
              style={styles.iconBtn}
            >
              <Text style={styles.bell}>🔔</Text>
              {unread > 0 && (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{unread > 9 ? '9+' : unread}</Text>
                </View>
              )}
            </Pressable>
            <Pressable
              onPress={onOpenProfile}
              accessibilityRole="button"
              accessibilityLabel="Account"
              style={styles.avatar}
            >
              <Text style={styles.avatarText}>{initials(name)}</Text>
            </Pressable>
          </View>
        </Rise>

        <Rise index={1}>
          <View style={styles.search}>
            <Text style={styles.searchIcon}>⌕</Text>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search tracking ID or sender"
              placeholderTextColor={COLORS.subtle}
              selectionColor={COLORS.orange}
              autoCapitalize="characters"
              autoCorrect={false}
              style={styles.searchInput}
              returnKeyType="search"
            />
            {!!query && (
              <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Clear search">
                <Text style={styles.clear}>✕</Text>
              </Pressable>
            )}
          </View>
        </Rise>

        {!query && (
          <>
            <Rise index={2}>
              <NextDelivery s={next} />
            </Rise>

            <Rise index={3}>
              <View style={styles.stats}>
                {(
                  [
                    ['Incoming', counts.incoming, COLORS.white],
                    ['Out today', counts.out, COLORS.orange],
                    ['Delivered', counts.delivered, COLORS.success],
                  ] as const
                ).map(([label, n, color]) => (
                  <View key={label} style={styles.stat}>
                    <Text style={[styles.statNum, { color }]}>{n}</Text>
                    <Text style={styles.statLabel}>{label}</Text>
                  </View>
                ))}
              </View>
            </Rise>

            <Rise index={4}>
              <Pressable
                onPress={onBook}
                accessibilityRole="button"
                style={({ pressed }) => [styles.bookCard, pressed && styles.rowPressed]}
              >
                <View style={styles.bookPlus}>
                  <Text style={styles.bookPlusText}>+</Text>
                </View>
                <View style={styles.rowBody}>
                  <Text style={styles.bookTitle}>Book a vehicle</Text>
                  <Text style={styles.bookSub}>Mini truck to 32 ft container</Text>
                </View>
                <Text style={styles.bookArrow}>→</Text>
              </Pressable>
            </Rise>
          </>
        )}

        <Rise index={5}>
          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle}>
              {query ? `Results (${list.length})` : 'Your shipments'}
            </Text>
            <Text style={styles.sample}>Sample data</Text>
          </View>
          {list.map(s => (
            <ShipmentRow key={s.id} s={s} onPress={() => onOpenShipment(s.id)} />
          ))}
          {list.length === 0 && (
            <Text style={styles.empty}>No shipment matches “{query.trim()}”.</Text>
          )}
        </Rise>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },

  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 20 },
  headerText: { flex: 1 },
  hello: { color: COLORS.muted, fontSize: 15 },
  name: { color: COLORS.white, fontSize: 26, fontWeight: '800', letterSpacing: -0.6, marginTop: 2 },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.ring,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  bell: { fontSize: 18 },
  badge: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: COLORS.orange,
    borderWidth: 2,
    borderColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: COLORS.bg, fontSize: 9, fontWeight: '800' },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: COLORS.bg, fontSize: 16, fontWeight: '800' },

  search: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.ring,
    backgroundColor: COLORS.field,
    paddingHorizontal: 14,
    marginBottom: 18,
  },
  searchIcon: { color: COLORS.subtle, fontSize: 20, marginRight: 8 },
  searchInput: { flex: 1, color: COLORS.white, fontSize: 15, paddingVertical: 0 },
  clear: { color: COLORS.subtle, fontSize: 14, marginLeft: 8 },

  hero: {
    borderRadius: 22,
    padding: 20,
    backgroundColor: '#1A1414',
    borderWidth: 1,
    borderColor: 'rgba(255,122,47,0.35)',
    experimental_backgroundImage:
      'radial-gradient(circle at 85% 0%, rgba(255,122,47,0.35) 0%, rgba(255,122,47,0) 60%)',
  },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  liveRow: { flexDirection: 'row', alignItems: 'center' },
  liveWrap: { width: 10, height: 10, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  livePulse: { position: 'absolute', width: 10, height: 10, borderRadius: 5 },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  liveText: { color: COLORS.orange, fontSize: 12, fontWeight: '800', letterSpacing: 1.2 },
  heroId: { color: COLORS.muted, fontSize: 13, fontWeight: '600' },
  heroLabel: { color: COLORS.muted, fontSize: 13, marginTop: 16 },
  heroEta: { color: COLORS.white, fontSize: 22, fontWeight: '800', letterSpacing: -0.4, marginTop: 2 },
  heroSender: { color: COLORS.muted, fontSize: 14, marginTop: 4 },
  heroDriver: { color: COLORS.white, fontWeight: '700' },

  routeRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 20, marginBottom: 10 },
  city: { color: COLORS.white, fontSize: 13, fontWeight: '700' },
  cityRight: { textAlign: 'right' },
  track: { height: 6, borderRadius: 3, backgroundColor: COLORS.ring, justifyContent: 'center' },
  trackFill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 3, backgroundColor: COLORS.orange },
  parcel: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: COLORS.white,
    borderWidth: 3,
    borderColor: COLORS.orange,
  },
  trackEnd: { position: 'absolute', width: 10, height: 10, borderRadius: 5 },
  trackEndRight: { right: -2, borderWidth: 2, borderColor: COLORS.muted, backgroundColor: COLORS.bg },

  steps: { flexDirection: 'row', marginTop: 22 },
  step: { flex: 1, alignItems: 'center' },
  stepDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: COLORS.ring,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bg,
  },
  stepDotDone: { backgroundColor: COLORS.orange, borderColor: COLORS.orange },
  stepTick: { color: COLORS.bg, fontSize: 12, fontWeight: '800' },
  stepText: { color: COLORS.subtle, fontSize: 11, textAlign: 'center', marginTop: 6, lineHeight: 14 },
  stepTextDone: { color: COLORS.white, fontWeight: '600' },

  stats: { flexDirection: 'row', marginTop: 14 },
  stat: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.ring,
    backgroundColor: COLORS.field,
    paddingVertical: 14,
    paddingHorizontal: 14,
    marginHorizontal: 4,
  },
  statNum: { fontSize: 24, fontWeight: '800' },
  statLabel: { color: COLORS.muted, fontSize: 12, marginTop: 2 },

  sectionHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 26,
    marginBottom: 12,
  },
  sectionTitle: { color: COLORS.white, fontSize: 18, fontWeight: '800' },
  sample: { color: COLORS.subtle, fontSize: 12 },

  row: {
    flexDirection: 'row',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.ring,
    backgroundColor: COLORS.field,
    padding: 14,
    marginBottom: 10,
  },
  rowPressed: { opacity: 0.8 },
  bookCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,122,47,0.4)',
    backgroundColor: 'rgba(255,122,47,0.08)',
    padding: 14,
    marginTop: 14,
  },
  bookPlus: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: COLORS.orange,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  bookPlusText: { color: COLORS.bg, fontSize: 24, fontWeight: '800', marginTop: -2 },
  bookTitle: { color: COLORS.white, fontSize: 15, fontWeight: '800' },
  bookSub: { color: COLORS.muted, fontSize: 13, marginTop: 2 },
  bookArrow: { color: COLORS.orange, fontSize: 20, fontWeight: '700' },
  rowIcon: {
    width: 46,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  rowIconText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  rowBody: { flex: 1 },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowSender: { flex: 1, color: COLORS.white, fontSize: 15, fontWeight: '700', marginRight: 8 },
  rowMeta: { color: COLORS.muted, fontSize: 13, marginTop: 4 },
  rowEta: { color: COLORS.subtle, fontSize: 12, marginTop: 4 },

  chip: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 3 },
  chipText: { fontSize: 11, fontWeight: '700' },

  empty: { color: COLORS.muted, fontSize: 14, textAlign: 'center', marginTop: 20 },
});
