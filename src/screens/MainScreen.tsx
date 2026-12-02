import React, { useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, StyleSheet, View } from 'react-native';
import TabBar, { Tab } from '../components/TabBar';
import { ShipmentsProvider } from '../data/store';
import { COLORS } from '../theme';
import BookScreen from './BookScreen';
import DashboardScreen from './DashboardScreen';
import ProfileScreen from './ProfileScreen';
import ShipmentsScreen from './ShipmentsScreen';
import TrackScreen from './TrackScreen';

type Props = { name: string; onLogout: () => void };

/** Signed-in area: five tabs with a bottom navigation bar. */
export default function MainScreen({ name, onLogout }: Props) {
  const [tab, setTab] = useState<Tab>('home');
  const [trackId, setTrackId] = useState<string | undefined>();
  const fade = useRef(new Animated.Value(1)).current;

  const switchTo = (t: Tab) => {
    if (t === tab) return;
    setTab(t);
    fade.setValue(0);
    Animated.timing(fade, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  };

  const openShipment = (id: string) => {
    setTrackId(id);
    switchTo('track');
  };

  // Android back: other tabs go to Home first, Home exits the app.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tab === 'home') return false;
      switchTo('home');
      return true;
    });
    return () => sub.remove();
  });

  return (
    <ShipmentsProvider>
      <View style={styles.root}>
        <Animated.View style={[styles.root, { opacity: fade }]}>
          {tab === 'home' && (
            <DashboardScreen
              name={name}
              onOpenProfile={() => switchTo('profile')}
              onOpenShipment={openShipment}
              onBook={() => switchTo('book')}
            />
          )}
          {tab === 'shipments' && <ShipmentsScreen onOpen={openShipment} />}
          {tab === 'book' && <BookScreen onTrack={openShipment} />}
          {tab === 'track' && <TrackScreen initialId={trackId} />}
          {tab === 'profile' && <ProfileScreen name={name} onLogout={onLogout} />}
        </Animated.View>
        <TabBar
          active={tab}
          onChange={t => {
            if (t === 'track') setTrackId(undefined);
            switchTo(t);
          }}
        />
      </View>
    </ShipmentsProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
});
