import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS } from '../theme';

export type Tab = 'home' | 'shipments' | 'track' | 'profile';

export const TABS: { key: Tab; label: string }[] = [
  { key: 'home', label: 'Home' },
  { key: 'shipments', label: 'Shipments' },
  { key: 'track', label: 'Track' },
  { key: 'profile', label: 'Profile' },
];

/** Simple line icons drawn with views on a 24 x 24 grid. */
function TabIcon({ tab, color }: { tab: Tab; color: string }) {
  const line = { borderColor: color, borderWidth: 2 };
  return (
    <View style={styles.icon}>
      {tab === 'home' && (
        <>
          {/* roof */}
          <View
            style={[
              line,
              styles.abs,
              { left: 5, top: 3, width: 14, height: 14, borderRadius: 2, transform: [{ rotate: '45deg' }], borderRightWidth: 0, borderBottomWidth: 0 },
            ]}
          />
          {/* walls */}
          <View style={[line, styles.abs, { left: 5, top: 10, width: 14, height: 11, borderRadius: 2, borderTopWidth: 0 }]} />
          {/* door */}
          <View style={[styles.abs, { left: 10, top: 15, width: 4, height: 6, borderRadius: 1, backgroundColor: color }]} />
        </>
      )}
      {tab === 'shipments' && (
        <>
          <View style={[line, styles.abs, { left: 3, top: 6, width: 18, height: 15, borderRadius: 3 }]} />
          <View style={[line, styles.abs, { left: 3, top: 3, width: 18, height: 5, borderRadius: 2 }]} />
          <View style={[styles.abs, { left: 9, top: 11, width: 6, height: 2, borderRadius: 1, backgroundColor: color }]} />
        </>
      )}
      {tab === 'track' && (
        <>
          {/* map pin */}
          <View
            style={[
              line,
              styles.abs,
              { left: 5, top: 2, width: 14, height: 14, borderRadius: 7, borderBottomRightRadius: 0, transform: [{ rotate: '45deg' }] },
            ]}
          />
          <View style={[styles.abs, { left: 10, top: 7, width: 4, height: 4, borderRadius: 2, backgroundColor: color }]} />
          <View style={[styles.abs, { left: 6, top: 21, width: 12, height: 2, borderRadius: 1, backgroundColor: color }]} />
        </>
      )}
      {tab === 'profile' && (
        <>
          <View style={[line, styles.abs, { left: 7, top: 2, width: 10, height: 10, borderRadius: 5 }]} />
          <View
            style={[
              line,
              styles.abs,
              { left: 3, top: 14, width: 18, height: 12, borderTopLeftRadius: 9, borderTopRightRadius: 9, borderBottomWidth: 0 },
            ]}
          />
        </>
      )}
    </View>
  );
}

/** Bottom navigation with a sliding orange indicator. */
export default function TabBar({ active, onChange }: { active: Tab; onChange: (t: Tab) => void }) {
  const insets = useSafeAreaInsets();
  const [w, setW] = useState(0);
  const index = TABS.findIndex(t => t.key === active);
  const x = useRef(new Animated.Value(index)).current;

  useEffect(() => {
    Animated.spring(x, { toValue: index, speed: 18, bounciness: 6, useNativeDriver: true }).start();
  }, [index, x]);

  const tabW = w / TABS.length;

  return (
    <View
      style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}
      onLayout={e => setW(e.nativeEvent.layout.width)}
      accessibilityRole="tablist"
    >
      {w > 0 && (
        <Animated.View
          style={[
            styles.indicator,
            {
              left: tabW / 2 - 16,
              transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, tabW] }) }],
            },
          ]}
        />
      )}
      {TABS.map(t => {
        const on = t.key === active;
        const color = on ? COLORS.orange : COLORS.subtle;
        return (
          <Pressable
            key={t.key}
            onPress={() => onChange(t.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={t.label}
            style={styles.item}
          >
            <TabIcon tab={t.key} color={color} />
            <Text style={[styles.label, { color }, on && styles.labelOn]}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: '#0A0E19',
    borderTopWidth: 1,
    borderTopColor: COLORS.ring,
    paddingTop: 10,
  },
  indicator: {
    position: 'absolute',
    top: -1,
    width: 32,
    height: 3,
    borderRadius: 2,
    backgroundColor: COLORS.orange,
  },
  item: {
    flex: 1,
    alignItems: 'center',
  },
  icon: {
    width: 24,
    height: 24,
    overflow: 'hidden',
  },
  abs: {
    position: 'absolute',
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 4,
  },
  labelOn: {
    fontWeight: '800',
  },
});
