import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Rise } from '../components/Form';
import { timeAgo } from '../data/notifications';
import { useStore } from '../data/store';
import { COLORS } from '../theme';

type Props = {
  onOpenShipment: (id: string) => void;
  onDone: () => void;
};

export default function NotificationsScreen({ onOpenShipment, onDone }: Props) {
  const insets = useSafeAreaInsets();
  const { notifications, readAt, unread, markAllRead } = useStore();

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ paddingTop: insets.top + 20, paddingBottom: 24, paddingHorizontal: 20 }}
    >
      <Rise index={0}>
        <View style={styles.head}>
          <View style={styles.flex}>
            <Text style={styles.title}>Notifications</Text>
            <Text style={styles.sub}>{unread ? `${unread} new` : "You're all caught up"}</Text>
          </View>
          {unread > 0 && (
            <Pressable onPress={markAllRead} accessibilityRole="button" hitSlop={8}>
              <Text style={styles.link}>Mark all read</Text>
            </Pressable>
          )}
        </View>
      </Rise>

      <Rise index={1}>
        {notifications.map(n => {
          const isNew = n.at > readAt;
          return (
            <Pressable
              key={n.id}
              onPress={() => n.shipmentId && onOpenShipment(n.shipmentId)}
              disabled={!n.shipmentId}
              accessibilityRole={n.shipmentId ? 'button' : undefined}
              accessibilityLabel={`${isNew ? 'New. ' : ''}${n.title}. ${n.body}`}
              style={({ pressed }) => [styles.item, isNew && styles.itemNew, pressed && styles.pressed]}
            >
              <View style={[styles.dot, isNew && styles.dotNew]} />
              <View style={styles.flex}>
                <View style={styles.row}>
                  <Text style={styles.itemTitle}>{n.title}</Text>
                  <Text style={styles.time}>{timeAgo(n.at)}</Text>
                </View>
                <Text style={styles.body}>{n.body}</Text>
              </View>
            </Pressable>
          );
        })}

        <Pressable onPress={onDone} accessibilityRole="button" style={styles.done}>
          <Text style={styles.doneText}>Back to home</Text>
        </Pressable>
      </Rise>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  flex: { flex: 1 },
  title: { color: COLORS.white, fontSize: 26, fontWeight: '800', letterSpacing: -0.6 },
  sub: { color: COLORS.muted, fontSize: 14, marginTop: 4 },
  link: { color: COLORS.orange, fontSize: 14, fontWeight: '700' },
  item: {
    flexDirection: 'row',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.ring,
    backgroundColor: COLORS.field,
    padding: 14,
    marginBottom: 10,
  },
  itemNew: { borderColor: 'rgba(255,122,47,0.4)', backgroundColor: 'rgba(255,122,47,0.06)' },
  pressed: { opacity: 0.8 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'transparent', marginTop: 6, marginRight: 12 },
  dotNew: { backgroundColor: COLORS.orange },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  itemTitle: { color: COLORS.white, fontSize: 15, fontWeight: '700', flex: 1, marginRight: 8 },
  time: { color: COLORS.subtle, fontSize: 12 },
  body: { color: COLORS.muted, fontSize: 13, marginTop: 4, lineHeight: 18 },
  done: {
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.ring,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  doneText: { color: COLORS.white, fontSize: 15, fontWeight: '700' },
});
