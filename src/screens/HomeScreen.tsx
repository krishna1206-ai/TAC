import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ADMIN_URL } from '../config';
import { COLORS } from '../theme';

// Hero artwork is laid out on a 390 x 470 design grid and scaled to screen width.
const DESIGN_W = 390;
const DESIGN_H = 470;

type Pt = { x: number; y: number };
type Cubic = [Pt, Pt, Pt, Pt];

const ROUTE: Cubic[] = [
  [{ x: 50, y: 400 }, { x: 65, y: 350 }, { x: 100, y: 330 }, { x: 130, y: 318 }],
  [{ x: 130, y: 318 }, { x: 160, y: 306 }, { x: 178, y: 292 }, { x: 190, y: 270 }],
  [{ x: 190, y: 270 }, { x: 240, y: 215 }, { x: 295, y: 165 }, { x: 340, y: 120 }],
];
const START = { x: 50, y: 400 };
const HUB = { x: 190, y: 270 };
const END = { x: 340, y: 120 };
const RING_CENTER = { x: 195, y: 330 };

function bezier([p0, p1, p2, p3]: Cubic, t: number): Pt {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

/** Evenly spaced points along the whole route. */
function samplePath(spacing: number): Pt[] {
  const pts: Pt[] = [ROUTE[0][0]];
  let prev = ROUTE[0][0];
  let travelled = 0;
  for (const seg of ROUTE) {
    for (let i = 1; i <= 200; i++) {
      const p = bezier(seg, i / 200);
      travelled += Math.hypot(p.x - prev.x, p.y - prev.y);
      prev = p;
      if (travelled >= spacing) {
        travelled = 0;
        pts.push(p);
      }
    }
  }
  pts.push(END);
  return pts;
}

const clear = (p: Pt, c: Pt, r: number) => Math.hypot(p.x - c.x, p.y - c.y) > r;

/** Respect the OS "reduce motion" setting. */
function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

// Location pin geometry (design units): a teardrop whose tip sits on the point.
const PIN_W = 18; // head diameter
const PIN_TIP = PIN_W / Math.SQRT2; // tip distance below the head's centre
const pinHead = (p: Pt): Pt => ({ x: p.x, y: p.y - PIN_TIP });

/** Map pin that drops into place as `anim` goes 0 -> 1. */
function LocationPin({
  at,
  s,
  color,
  anim,
}: {
  at: Pt;
  s: number;
  color: string;
  anim: Animated.Value;
}) {
  const head = pinHead(at);
  const w = PIN_W * s;
  return (
    <>
      {/* soft ground mark under the tip */}
      <Animated.View
        style={{
          position: 'absolute',
          left: (at.x - 6) * s,
          top: (at.y - 2) * s,
          width: 12 * s,
          height: 4 * s,
          borderRadius: 6 * s,
          backgroundColor: color,
          opacity: anim.interpolate({ inputRange: [0, 1], outputRange: [0, 0.3] }),
          transform: [{ scaleX: anim }],
        }}
      />
      <Animated.View
        style={{
          position: 'absolute',
          left: head.x * s - w / 2,
          top: head.y * s - w / 2,
          width: w,
          height: w,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: anim.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }),
          transform: [
            { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-16 * s, 0] }) },
          ],
        }}
      >
        <View
          style={{
            position: 'absolute',
            width: w,
            height: w,
            borderRadius: w / 2,
            borderBottomRightRadius: 0,
            backgroundColor: color,
            transform: [{ rotate: '45deg' }],
          }}
        />
        <View
          style={{
            width: 7 * s,
            height: 7 * s,
            borderRadius: 3.5 * s,
            backgroundColor: COLORS.bg,
          }}
        />
      </Animated.View>
    </>
  );
}

const timing = (v: Animated.Value, toValue: number, duration: number, delay = 0) =>
  Animated.timing(v, {
    toValue,
    duration,
    delay,
    easing: Easing.out(Easing.cubic),
    useNativeDriver: true,
  });

function Hero({ width, reduceMotion }: { width: number; reduceMotion: boolean }) {
  const s = width / DESIGN_W;

  const path = useMemo(() => samplePath(4), []);
  // Visible dashes: every other sample, hidden under the markers.
  const dots = useMemo(
    () =>
      path
        .map((p, i) => ({ p, t: i / (path.length - 1) }))
        .filter(
          ({ p }, i) =>
            i % 2 === 0 &&
            clear(p, START, 8) &&
            clear(p, pinHead(START), 13) &&
            clear(p, HUB, 22) &&
            clear(p, END, 8) &&
            clear(p, pinHead(END), 13),
        ),
    [path],
  );

  const rings = useRef(new Animated.Value(0)).current; // rings fade/scale in
  const draw = useRef(new Animated.Value(0)).current; // route draws on
  const endPop = useRef(new Animated.Value(0)).current; // destination pops in
  const pulse = useRef(new Animated.Value(0)).current; // looping hub ripple
  const glow = useRef(new Animated.Value(0)).current; // looping glow breathing

  useEffect(() => {
    if (reduceMotion) {
      [rings, draw, endPop].forEach(v => v.setValue(1));
      return;
    }
    const loops = [
      Animated.loop(timing(pulse, 1, 1800)),
      Animated.loop(
        Animated.sequence([
          Animated.timing(glow, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(glow, { toValue: 0, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ]),
      ),
    ];

    const intro = Animated.sequence([
      timing(rings, 1, 700),
      Animated.timing(draw, {
        toValue: 1,
        duration: 1400,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(endPop, { toValue: 1, friction: 5, tension: 120, useNativeDriver: true }),
    ]);
    intro.start(({ finished }) => finished && loops.forEach(l => l.start()));
    return () => {
      intro.stop();
      loops.forEach(l => l.stop());
    };
  }, [reduceMotion, rings, draw, endPop, pulse, glow]);

  const box = (p: Pt, r: number) => ({
    position: 'absolute' as const,
    left: (p.x - r) * s,
    top: (p.y - r) * s,
    width: r * 2 * s,
    height: r * 2 * s,
    borderRadius: r * s,
  });

  return (
    <View style={[styles.hero, { width, height: DESIGN_H * s }]}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            styles.glow,
            {
              opacity: Animated.multiply(
                rings,
                glow.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] }),
              ),
            },
          ]}
        />

        {[200, 140, 80].map((r, i) => (
          <Animated.View
            key={r}
            style={[
              box(RING_CENTER, r),
              styles.ring,
              {
                opacity: rings,
                transform: [
                  {
                    scale: rings.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.85 - i * 0.05, 1],
                    }),
                  },
                ],
              },
            ]}
          />
        ))}

        {dots.map(({ p, t }, i) => (
          <Animated.View
            key={i}
            style={[
              box(p, 1.6),
              {
                backgroundColor: COLORS.orange,
                opacity: draw.interpolate({
                  inputRange: [Math.max(0, t - 0.02), t],
                  outputRange: [0, 1],
                  extrapolate: 'clamp',
                }),
              },
            ]}
          />
        ))}

        {/* Pickup and destination pins */}
        <LocationPin at={START} s={s} color={COLORS.white} anim={rings} />
        <LocationPin at={END} s={s} color={COLORS.orange} anim={endPop} />

        {/* Hub ripple */}
        <Animated.View
          style={[
            box(HUB, 15),
            {
              borderWidth: 2 * s,
              borderColor: COLORS.orange,
              opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }),
              transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }],
            },
          ]}
        />

        {/* Hub (current location) */}
        <Animated.View
          style={[
            box(HUB, 15),
            {
              backgroundColor: COLORS.bg,
              borderWidth: 3 * s,
              borderColor: COLORS.orange,
              opacity: draw.interpolate({ inputRange: [0, 0.45, 0.55], outputRange: [0, 0, 1] }),
              transform: [
                {
                  scale: draw.interpolate({
                    inputRange: [0, 0.45, 0.6, 0.7],
                    outputRange: [0.4, 0.4, 1.15, 1],
                    extrapolate: 'clamp',
                  }),
                },
              ],
            },
          ]}
        />
      </View>
    </View>
  );
}

/** Fades + slides a child up, staggered by `index`. */
function Reveal({
  index,
  reduceMotion,
  children,
}: {
  index: number;
  reduceMotion: boolean;
  children: React.ReactNode;
}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduceMotion) {
      v.setValue(1);
      return;
    }
    const a = timing(v, 1, 600, 500 + index * 110);
    a.start();
    return () => a.stop();
  }, [v, index, reduceMotion]);
  return (
    <Animated.View
      style={{
        opacity: v,
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

/** Button that gently scales down while pressed. */
function PressScale({
  onPress,
  style,
  children,
}: {
  onPress?: () => void;
  style: object;
  children: React.ReactNode;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v: number) =>
    Animated.spring(scale, { toValue: v, speed: 40, bounciness: 6, useNativeDriver: true }).start();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      onPressIn={() => to(0.97)}
      onPressOut={() => to(1)}
    >
      <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

/**
 * Primary call to action: a light shine sweeps across it, the arrow nudges
 * forward and a soft glow pulses out, on a loop. Scales down when pressed.
 */
function GetStartedButton({
  onPress,
  reduceMotion,
}: {
  onPress?: () => void;
  reduceMotion: boolean;
}) {
  const [btnWidth, setBtnWidth] = useState(0);
  const shine = useRef(new Animated.Value(0)).current;
  const nudge = useRef(new Animated.Value(0)).current;
  const halo = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (reduceMotion) return;
    const native = { useNativeDriver: true };
    const loops = [
      // shine sweep, then rest
      Animated.loop(
        Animated.sequence([
          Animated.timing(shine, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), ...native }),
          Animated.delay(2200),
          Animated.timing(shine, { toValue: 0, duration: 0, ...native }),
        ]),
      ),
      // arrow nudges forward twice, then rests
      Animated.loop(
        Animated.sequence([
          Animated.timing(nudge, { toValue: 1, duration: 220, easing: Easing.out(Easing.quad), ...native }),
          Animated.timing(nudge, { toValue: 0, duration: 220, easing: Easing.in(Easing.quad), ...native }),
          Animated.timing(nudge, { toValue: 1, duration: 220, easing: Easing.out(Easing.quad), ...native }),
          Animated.timing(nudge, { toValue: 0, duration: 220, easing: Easing.in(Easing.quad), ...native }),
          Animated.delay(1600),
        ]),
      ),
      // glow ring pulses outward
      Animated.loop(
        Animated.sequence([
          Animated.timing(halo, { toValue: 1, duration: 1600, easing: Easing.out(Easing.cubic), ...native }),
          Animated.delay(500),
          Animated.timing(halo, { toValue: 0, duration: 0, ...native }),
        ]),
      ),
    ];
    // Start once the button has slid into view.
    const start = setTimeout(() => loops.forEach(l => l.start()), 1400);
    return () => {
      clearTimeout(start);
      loops.forEach(l => l.stop());
    };
  }, [reduceMotion, shine, nudge, halo]);

  const to = (v: number) =>
    Animated.spring(press, { toValue: v, speed: 40, bounciness: 6, useNativeDriver: true }).start();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Get started"
      onPress={onPress}
      onPressIn={() => to(0.97)}
      onPressOut={() => to(1)}
    >
      <Animated.View style={{ transform: [{ scale: press }] }}>
        {/* glow pulse behind the button */}
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            styles.halo,
            {
              opacity: halo.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }),
              transform: [
                { scaleX: halo.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }) },
                { scaleY: halo.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] }) },
              ],
            },
          ]}
        />
        <View
          style={[styles.primaryBtn, styles.clip]}
          onLayout={e => setBtnWidth(e.nativeEvent.layout.width)}
        >
          {/* shine sweep */}
          {btnWidth > 0 && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.shine,
                {
                  transform: [
                    {
                      translateX: shine.interpolate({
                        inputRange: [0, 1],
                        outputRange: [-80, btnWidth + 20],
                      }),
                    },
                    { skewX: '-20deg' },
                  ],
                },
              ]}
            />
          )}
          <View style={styles.ctaRow}>
            <Text style={styles.primaryText}>Get started</Text>
            <Animated.Text
              style={[
                styles.primaryText,
                styles.arrow,
                {
                  transform: [
                    { translateX: nudge.interpolate({ inputRange: [0, 1], outputRange: [0, 5] }) },
                  ],
                },
              ]}
            >
              →
            </Animated.Text>
          </View>
        </View>
      </Animated.View>
    </Pressable>
  );
}

type Props = {
  onGetStarted?: () => void;
  onLogin?: () => void;
};

export default function HomeScreen({ onGetStarted, onLogin }: Props) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();

  const brand = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduceMotion) {
      brand.setValue(1);
      return;
    }
    const a = timing(brand, 1, 600, 150);
    a.start();
    return () => a.stop();
  }, [brand, reduceMotion]);

  return (
    <View style={styles.screen}>
      <ScrollView
        bounces={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      >
        <Hero width={width} reduceMotion={reduceMotion} />

        <Animated.View
          style={[
            styles.brand,
            {
              top: insets.top + 24,
              opacity: brand,
              transform: [
                { translateY: brand.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] }) },
              ],
            },
          ]}
        >
          <View style={styles.logoBox}>
            <Text style={styles.logoText}>TAC</Text>
          </View>
          <Text style={styles.brandSub}>Logistics</Text>
        </Animated.View>

        <View style={styles.content}>
          <Reveal index={0} reduceMotion={reduceMotion}>
            <Text style={styles.headline}>Move smarter.</Text>
          </Reveal>
          <Reveal index={1} reduceMotion={reduceMotion}>
            <Text style={[styles.headline, styles.accent]}>Deliver faster.</Text>
          </Reveal>
          <Reveal index={2} reduceMotion={reduceMotion}>
            <Text style={styles.body}>
              Book cargo by road, rail or air, and follow every shipment live
              from pickup to doorstep.
            </Text>
          </Reveal>
          <Reveal index={3} reduceMotion={reduceMotion}>
            <GetStartedButton onPress={onGetStarted} reduceMotion={reduceMotion} />
          </Reveal>
          <Reveal index={4} reduceMotion={reduceMotion}>
            <PressScale onPress={onLogin} style={styles.secondaryBtn}>
              <Text style={styles.secondaryText}>Log in</Text>
            </PressScale>
          </Reveal>
          <Reveal index={5} reduceMotion={reduceMotion}>
            {/* The admin panel is a web page; open it in the phone's browser. */}
            <Pressable
              onPress={() => Linking.openURL(ADMIN_URL)}
              accessibilityRole="link"
              accessibilityLabel="TAC staff: open admin login"
              hitSlop={8}
              style={styles.adminLink}
            >
              <Text style={styles.adminText}>
                TAC staff? <Text style={styles.adminStrong}>Admin login →</Text>
              </Text>
            </Pressable>
          </Reveal>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  hero: {
    overflow: 'hidden',
    backgroundColor: COLORS.bg,
  },
  glow: {
    experimental_backgroundImage:
      'radial-gradient(circle at 50% 85%, rgba(255,122,47,0.45) 0%, rgba(120,55,30,0.25) 35%, rgba(13,18,32,0) 70%)',
  },
  ring: {
    borderWidth: 1,
    borderColor: COLORS.ring,
  },
  brand: {
    position: 'absolute',
    left: 28,
    flexDirection: 'row',
    alignItems: 'center',
  },
  logoBox: {
    borderWidth: 2,
    borderColor: COLORS.orange,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  logoText: {
    color: COLORS.orange,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  brandSub: {
    color: COLORS.muted,
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 12,
  },
  content: {
    paddingHorizontal: 28,
    paddingTop: 36,
  },
  headline: {
    color: COLORS.white,
    fontSize: 36,
    lineHeight: 42,
    fontWeight: '800',
    letterSpacing: -1,
  },
  accent: {
    color: COLORS.orange,
  },
  body: {
    color: COLORS.muted,
    fontSize: 16,
    lineHeight: 22,
    marginTop: 18,
    marginBottom: 32,
  },
  primaryBtn: {
    height: 54,
    borderRadius: 16,
    backgroundColor: COLORS.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    color: COLORS.bg,
    fontSize: 16,
    fontWeight: '700',
  },
  clip: {
    overflow: 'hidden',
  },
  halo: {
    borderRadius: 16,
    backgroundColor: COLORS.orange,
  },
  shine: {
    position: 'absolute',
    top: -10,
    bottom: -10,
    left: 0,
    width: 50,
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  arrow: {
    marginLeft: 8,
    fontSize: 18,
  },
  secondaryBtn: {
    height: 54,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.ring,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  secondaryText: {
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '700',
  },
  adminLink: {
    alignSelf: 'center',
    marginTop: 20,
    padding: 8,
  },
  adminText: {
    color: COLORS.muted,
    fontSize: 13,
  },
  adminStrong: {
    color: COLORS.orange,
    fontWeight: '700',
  },
});
