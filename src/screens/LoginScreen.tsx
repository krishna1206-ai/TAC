import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  AuthLayout,
  Field,
  FooterLink,
  formStyles,
  isEmail,
  isPhone,
  Notice,
  PrimaryButton,
  Rise,
} from '../components/Form';
import { COLORS } from '../theme';

type Errors = Partial<Record<'contact' | 'password', string>>;

type Props = {
  onSignUp: () => void;
  /** Called with a display name once logged in. */
  onSuccess: (name: string) => void;
};

/** Until there is a backend, derive a display name from the email ("ravi.kumar@x" -> "Ravi Kumar"). */
function nameFrom(contact: string) {
  if (!isEmail(contact)) return '';
  return contact
    .trim()
    .split('@')[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map(w => w[0].toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

export default function LoginScreen({ onSignUp, onSuccess }: Props) {
  const [contact, setContact] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');

  const submit = () => {
    const e: Errors = {};
    if (!isEmail(contact) && !isPhone(contact)) e.contact = 'Enter a valid email or phone number';
    if (!password) e.password = 'Enter your password';
    setErrors(e);
    setNotice('');
    if (Object.keys(e).length) return;

    // No backend yet: simulate the request.
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      onSuccess(nameFrom(contact));
    }, 900);
  };

  const forgot = () => {
    if (!isEmail(contact) && !isPhone(contact)) {
      setErrors({ contact: 'Enter your email or phone first' });
      return;
    }
    setErrors({});
    setNotice(`We'll send a reset link to ${contact.trim()}.`);
  };

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Log in to track the shipments coming your way."
    >
      <Rise index={1}>
        <Field
          label="Email or phone"
          placeholder="you@company.com"
          value={contact}
          onChangeText={setContact}
          error={errors.contact}
          autoCapitalize="none"
          keyboardType="email-address"
          textContentType="username"
          autoComplete="username"
        />
      </Rise>

      <Rise index={2}>
        <Field
          label="Password"
          placeholder="Your password"
          value={password}
          onChangeText={setPassword}
          error={errors.password}
          password
          textContentType="password"
          autoComplete="password"
          right={
            <Pressable onPress={forgot} accessibilityRole="button" hitSlop={8}>
              <Text style={[formStyles.link, styles.forgot]}>Forgot password?</Text>
            </Pressable>
          }
        />
      </Rise>

      <Rise index={3}>
        <View style={styles.submit}>
          {!!notice && <Notice text={notice} />}
          <PrimaryButton title="Log in" onPress={submit} loading={loading} />
        </View>

        <View style={styles.divider}>
          <View style={styles.line} />
          <Text style={styles.or}>or</Text>
          <View style={styles.line} />
        </View>

        <Pressable
          accessibilityRole="button"
          onPress={() =>
            isPhone(contact)
              ? setNotice(`We'll text a one-time code to ${contact.trim()}.`)
              : setErrors({ contact: 'Enter your phone number to get a code' })
          }
          style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
        >
          <Text style={styles.secondaryText}>Log in with OTP</Text>
        </Pressable>

        <FooterLink text="New to TAC?" action="Create account" onPress={onSignUp} />
      </Rise>
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  forgot: {
    fontSize: 13,
  },
  submit: {
    marginTop: 12,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 20,
  },
  line: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.ring,
  },
  or: {
    color: COLORS.subtle,
    fontSize: 13,
    marginHorizontal: 12,
  },
  secondaryBtn: {
    height: 54,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.ring,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: {
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.8,
  },
});
