import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS } from '../theme';

/** Simple checks shared by the auth screens. */
export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
export const isPhone = (v: string) => /^\+?[\d\s-]{10,15}$/.test(v.trim());

/** Fades + slides a child up, staggered by `index`. */
export function Rise({ index, children }: { index: number; children: React.ReactNode }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.timing(v, {
      toValue: 1,
      duration: 500,
      delay: 80 + index * 70,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    a.start();
    return () => a.stop();
  }, [v, index]);
  return (
    <Animated.View
      style={{
        opacity: v,
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

/**
 * Page frame for the auth screens: title, subtitle, scrolling body.
 * No on-screen back button: users go back with the phone's back button or an edge swipe.
 */
export function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 28 },
        ]}
      >
        <Rise index={0}>
          <View style={styles.logoRow}>
            <View style={styles.logoBox}>
              <Text style={styles.logoText}>TAC</Text>
            </View>
          </View>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </Rise>

        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

type FieldProps = TextInputProps & {
  label: string;
  error?: string;
  /** Password field with a Show / Hide toggle. */
  password?: boolean;
  right?: React.ReactNode;
};

/** Labelled text input with focus highlight, error text and optional password toggle. */
export function Field({ label, error, password, right, style, ...input }: FieldProps) {
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  return (
    <View style={styles.field}>
      <View style={styles.labelRow}>
        <Text style={styles.label}>{label}</Text>
        {right}
      </View>
      <View
        style={[
          styles.inputBox,
          focused && styles.inputFocused,
          !!error && styles.inputError,
        ]}
      >
        <TextInput
          {...input}
          style={[styles.input, style]}
          placeholderTextColor={COLORS.subtle}
          selectionColor={COLORS.orange}
          secureTextEntry={password && hidden}
          autoCapitalize={password ? 'none' : input.autoCapitalize}
          autoCorrect={password ? false : input.autoCorrect}
          onFocus={e => {
            setFocused(true);
            input.onFocus?.(e);
          }}
          onBlur={e => {
            setFocused(false);
            input.onBlur?.(e);
          }}
        />
        {password && (
          <Pressable
            onPress={() => setHidden(h => !h)}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
            hitSlop={8}
          >
            <Text style={styles.toggle}>{hidden ? 'Show' : 'Hide'}</Text>
          </Pressable>
        )}
      </View>
      {!!error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

/** Full-width orange button with press scale and a loading state. */
export function PrimaryButton({
  title,
  onPress,
  loading,
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v: number) =>
    Animated.spring(scale, { toValue: v, speed: 40, bounciness: 6, useNativeDriver: true }).start();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy: !!loading, disabled: !!loading }}
      disabled={loading}
      onPress={onPress}
      onPressIn={() => to(0.97)}
      onPressOut={() => to(1)}
    >
      <Animated.View style={[styles.primaryBtn, { transform: [{ scale }] }]}>
        {loading ? (
          <ActivityIndicator color={COLORS.bg} />
        ) : (
          <Text style={styles.primaryText}>{title}</Text>
        )}
      </Animated.View>
    </Pressable>
  );
}

/** "Question? Action" line at the bottom of a form. */
export function FooterLink({
  text,
  action,
  onPress,
}: {
  text: string;
  action: string;
  onPress: () => void;
}) {
  return (
    <View style={styles.footer}>
      <Text style={styles.footerText}>{text} </Text>
      <Pressable onPress={onPress} accessibilityRole="link" hitSlop={8}>
        <Text style={styles.link}>{action}</Text>
      </Pressable>
    </View>
  );
}

/** Message shown above the submit button after a successful (demo) submit. */
export function Notice({ text }: { text: string }) {
  return (
    <View style={styles.notice}>
      <Text style={styles.noticeText}>{text}</Text>
    </View>
  );
}

export const formStyles = StyleSheet.create({
  link: {
    color: COLORS.orange,
    fontSize: 14,
    fontWeight: '700',
  },
});

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: 28,
  },
  logoRow: {
    flexDirection: 'row',
    marginBottom: 20,
  },
  logoBox: {
    borderWidth: 2,
    borderColor: COLORS.orange,
    borderRadius: 9,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  logoText: {
    color: COLORS.orange,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  title: {
    color: COLORS.white,
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  subtitle: {
    color: COLORS.muted,
    fontSize: 15,
    lineHeight: 21,
    marginTop: 8,
    marginBottom: 28,
  },
  field: {
    marginBottom: 16,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  label: {
    color: COLORS.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.ring,
    backgroundColor: COLORS.field,
    paddingHorizontal: 16,
  },
  inputFocused: {
    borderColor: COLORS.orange,
  },
  inputError: {
    borderColor: COLORS.error,
  },
  input: {
    flex: 1,
    color: COLORS.white,
    fontSize: 16,
    paddingVertical: 0,
  },
  toggle: {
    color: COLORS.orange,
    fontSize: 13,
    fontWeight: '700',
    marginLeft: 12,
  },
  error: {
    color: COLORS.error,
    fontSize: 12,
    marginTop: 6,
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
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 24,
  },
  footerText: {
    color: COLORS.muted,
    fontSize: 14,
  },
  link: formStyles.link,
  notice: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(61,214,140,0.4)',
    backgroundColor: 'rgba(61,214,140,0.1)',
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 16,
  },
  noticeText: {
    color: COLORS.success,
    fontSize: 14,
    fontWeight: '600',
  },
});
