/**
 * TAC Logistics
 *
 * @format
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  PanResponder,
  StatusBar,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import DashboardScreen from './src/screens/DashboardScreen';
import HomeScreen from './src/screens/HomeScreen';
import LoginScreen from './src/screens/LoginScreen';
import SignUpScreen from './src/screens/SignUpScreen';
import { COLORS } from './src/theme';

type Route = 'home' | 'signup' | 'login' | 'dashboard';

const EDGE = 32; // swipe must start this close to the left edge

/**
 * Minimal screen switcher with a slide transition (no navigation library).
 * Going back: the phone's back button, or swiping right from the left edge.
 */
function App() {
  const { width } = useWindowDimensions();
  const [route, setRoute] = useState<Route>('home');
  const [userName, setUserName] = useState('');
  const [dir, setDir] = useState<1 | -1>(1); // 1 = forward (from right), -1 = back
  const progress = useRef(new Animated.Value(1)).current; // screen enter (native driver)
  const drag = useRef(new Animated.Value(0)).current; // finger drag (JS driver)

  const go = useCallback(
    (next: Route) => {
      setDir(next === 'home' ? -1 : 1);
      setRoute(next);
      drag.setValue(0);
      progress.setValue(0);
      Animated.timing(progress, {
        toValue: 1,
        duration: 320,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    },
    [progress, drag],
  );

  const signedIn = (name: string) => {
    setUserName(name);
    go('dashboard');
  };

  // Android back button returns to the home screen (on home or the dashboard it exits the app).
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (route === 'home' || route === 'dashboard') return false;
      go('home');
      return true;
    });
    return () => sub.remove();
  }, [route, go]);

  // Swipe right from the left edge to go back.
  const routeRef = useRef(route);
  routeRef.current = route;
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (e, g) =>
          (routeRef.current === 'signup' || routeRef.current === 'login') &&
          g.x0 <= EDGE && // started at the left edge
          g.dx > 12 &&
          Math.abs(g.dx) > Math.abs(g.dy) * 2,
        onPanResponderMove: (e, g) => drag.setValue(Math.max(0, g.dx)),
        onPanResponderRelease: (e, g) => {
          if (g.dx > width * 0.33 || g.vx > 0.6) {
            Animated.timing(drag, {
              toValue: width,
              duration: 180,
              easing: Easing.out(Easing.quad),
              useNativeDriver: false,
            }).start(() => go('home'));
          } else {
            Animated.spring(drag, { toValue: 0, bounciness: 0, useNativeDriver: false }).start();
          }
        },
        onPanResponderTerminate: () =>
          Animated.spring(drag, { toValue: 0, bounciness: 0, useNativeDriver: false }).start(),
      }),
    [drag, width, go],
  );

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" />
      <Animated.View
        style={[styles.root, { transform: [{ translateX: drag }] }]}
        {...pan.panHandlers}
      >
        <Animated.View
          style={[
            styles.root,
            {
              opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }),
              transform: [
                {
                  translateX: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [dir * width * 0.25, 0],
                  }),
                },
              ],
            },
          ]}
        >
          {route === 'home' && (
            <HomeScreen onGetStarted={() => go('signup')} onLogin={() => go('login')} />
          )}
          {route === 'signup' && (
            <SignUpScreen onLogin={() => go('login')} onSuccess={signedIn} />
          )}
          {route === 'login' && (
            <LoginScreen onSignUp={() => go('signup')} onSuccess={signedIn} />
          )}
          {route === 'dashboard' && (
            <DashboardScreen
              name={userName}
              onLogout={() => {
                setUserName('');
                go('home');
              }}
            />
          )}
        </Animated.View>
      </Animated.View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
});

export default App;
