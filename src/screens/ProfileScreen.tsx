import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Rise } from '../components/Form';
import { COLORS } from '../theme';
import { initials } from './DashboardScreen';

type Props = { name: string; onLogout: () => void };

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
          {!!value && <Text style={styles.rowValue}>{value}</Text>}
          {onPress && <Text style={styles.chev}>›</Text>}
        </View>
      )}
    </Pressable>
  );
}

export default function ProfileScreen({ name, onLogout }: Props) {
  const insets = useSafeAreaInsets();
  const [notify, setNotify] = useState(true);
  const [sms, setSms] = useState(false);
  const soon = (what: string) => Alert.alert(what, 'Coming soon.');

  const confirmLogout = () =>
    Alert.alert('Log out?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: onLogout },
    ]);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ paddingTop: insets.top + 20, paddingBottom: 24, paddingHorizontal: 20 }}
    >
      <Rise index={0}>
        <Text style={styles.title}>Profile</Text>
        <View style={styles.card}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initials(name)}</Text>
          </View>
          <View style={styles.cardBody}>
            <Text style={styles.name} numberOfLines={1}>
              {name || 'TAC member'}
            </Text>
            <Text style={styles.member}>Receiver · Surat</Text>
          </View>
        </View>
      </Rise>

      <Rise index={1}>
        <Text style={styles.group}>Delivery</Text>
        <View style={styles.box}>
          <Row label="Delivery address" value="Surat" onPress={() => soon('Delivery address')} />
          <View style={styles.sep} />
          <Row label="Delivery instructions" onPress={() => soon('Delivery instructions')} />
        </View>
      </Rise>

      <Rise index={2}>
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
      </Rise>

      <Rise index={3}>
        <Text style={styles.group}>Support</Text>
        <View style={styles.box}>
          <Row label="Help & support" onPress={() => soon('Help & support')} />
          <View style={styles.sep} />
          <Row label="App version" value="0.0.1" />
        </View>

        <Pressable
          onPress={confirmLogout}
          accessibilityRole="button"
          style={({ pressed }) => [styles.logout, pressed && styles.pressed]}
        >
          <Text style={styles.logoutText}>Log out</Text>
        </Pressable>
      </Rise>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  title: { color: COLORS.white, fontSize: 26, fontWeight: '800', letterSpacing: -0.6, marginBottom: 18 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.ring,
    backgroundColor: COLORS.field,
    padding: 16,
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
  cardBody: { flex: 1 },
  name: { color: COLORS.white, fontSize: 18, fontWeight: '800' },
  member: { color: COLORS.muted, fontSize: 13, marginTop: 2 },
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
  pressed: { opacity: 0.7 },
  rowLabel: { color: COLORS.white, fontSize: 15 },
  rowRight: { flexDirection: 'row', alignItems: 'center' },
  rowValue: { color: COLORS.muted, fontSize: 14 },
  chev: { color: COLORS.subtle, fontSize: 22, marginLeft: 8, marginTop: -2 },
  sep: { height: 1, backgroundColor: COLORS.ring, marginLeft: 16 },
  logout: {
    height: 52,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,107,107,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 24,
  },
  logoutText: { color: COLORS.error, fontSize: 15, fontWeight: '800' },
});
