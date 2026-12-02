import React, { useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, StyleSheet, View } from 'react-native';
import TabBar, { Tab } from '../components/TabBar';
import { Shipment } from '../data/shipments';
import { StoreProvider } from '../data/store';
import { COLORS } from '../theme';
import BookScreen, { BookingPrefill } from './BookScreen';
import DashboardScreen from './DashboardScreen';
import NotificationsScreen from './NotificationsScreen';
import ProfileScreen from './ProfileScreen';
import ShipmentsScreen from './ShipmentsScreen';
import TrackScreen from './TrackScreen';

type Props = { name: string; onLogout: () => void };

/** A tab, or Notifications (opened from Home, so Home stays highlighted). */
type Screen = Tab | 'notifications';

/** Signed-in area: five tabs with a bottom navigation bar. */
export default function MainScreen({ name, onLogout }: Props) {
  return (
    <StoreProvider name={name}>
      <Tabs onLogout={onLogout} />
    </StoreProvider>
  );
}

function Tabs({ onLogout }: { onLogout: () => void }) {
  const [screen, setScreen] = useState<Screen>('home');
  const [trackId, setTrackId] = useState<string | undefined>();
  const [prefill, setPrefill] = useState<{ key: number; values?: BookingPrefill }>({ key: 0 });
  const fade = useRef(new Animated.Value(1)).current;

  const switchTo = (s: Screen) => {
    if (s === screen) return;
    setScreen(s);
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

  const bookAgain = (s: Shipment) => {
    setPrefill(p => ({
      key: p.key + 1,
      values: { pickup: s.from, drop: s.to, vehicleId: s.vehicleId, goods: s.goods, weightKg: s.weightKg },
    }));
    switchTo('book');
  };

  // Android back: Notifications and other tabs go to Home first, Home exits the app.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'home') return false;
      switchTo('home');
      return true;
    });
    return () => sub.remove();
  });

  return (
    <View style={styles.root}>
      <Animated.View style={[styles.root, { opacity: fade }]}>
        {screen === 'home' && (
          <DashboardScreen
            onOpenProfile={() => switchTo('profile')}
            onOpenShipment={openShipment}
            onBook={() => switchTo('book')}
            onOpenNotifications={() => switchTo('notifications')}
          />
        )}
        {screen === 'notifications' && (
          <NotificationsScreen onOpenShipment={openShipment} onDone={() => switchTo('home')} />
        )}
        {screen === 'shipments' && <ShipmentsScreen onOpen={openShipment} />}
        {screen === 'book' && (
          <BookScreen key={prefill.key} prefill={prefill.values} onTrack={openShipment} />
        )}
        {screen === 'track' && <TrackScreen initialId={trackId} onBookAgain={bookAgain} />}
        {screen === 'profile' && <ProfileScreen onLogout={onLogout} />}
      </Animated.View>
      <TabBar
        active={screen === 'notifications' ? 'home' : screen}
        onChange={t => {
          if (t === 'track') setTrackId(undefined);
          if (t === 'book' && screen !== 'book') setPrefill(p => ({ key: p.key + 1 })); // fresh form
          switchTo(t);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
});
