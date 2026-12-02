import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  AuthLayout,
  Field,
  FooterLink,
  isEmail,
  isPhone,
  Notice,
  PrimaryButton,
  Rise,
} from '../components/Form';
import { COLORS } from '../theme';

/** Who is receiving: a person at home, or a business taking deliveries. */
type ReceiverType = 'individual' | 'business';
type Errors = Partial<Record<'name' | 'company' | 'contact' | 'password' | 'agree', string>>;

type Props = {
  onLogin: () => void;
  /** Called with the user's name once the account is created. */
  onSuccess: (name: string) => void;
};

/** 0 to 3: length, mixed case/digits, symbols. */
function strength(pw: string) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[a-z]/.test(pw) && /[A-Z0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw) && pw.length >= 10) score++;
  return score;
}
const STRENGTH_LABEL = ['Too short', 'Okay', 'Good', 'Strong'];
const STRENGTH_COLOR = [COLORS.error, '#FFB547', COLORS.orange, COLORS.success];

export default function SignUpScreen({ onLogin, onSuccess }: Props) {
  const [receiver, setReceiver] = useState<ReceiverType>('individual');
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [contact, setContact] = useState('');
  const [password, setPassword] = useState('');
  const [agree, setAgree] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const score = strength(password);

  const submit = () => {
    const e: Errors = {};
    if (name.trim().length < 2) e.name = 'Enter your full name';
    if (receiver === 'business' && company.trim().length < 2) e.company = 'Enter your company name';
    if (!isEmail(contact) && !isPhone(contact)) e.contact = 'Enter a valid email or phone number';
    if (password.length < 8) e.password = 'Use at least 8 characters';
    if (!agree) e.agree = 'Please accept the terms to continue';
    setErrors(e);
    if (Object.keys(e).length) return;

    // No backend yet: simulate the request.
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      setDone(true);
      setTimeout(() => onSuccess(name.trim()), 700);
    }, 900);
  };

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Track every delivery headed your way, live."
    >
      <Rise index={1}>
        <Text style={styles.sectionLabel}>I'm receiving as</Text>
        <View style={styles.segment} accessibilityRole="radiogroup">
          {(
            [
              ['individual', 'Individual'],
              ['business', 'Business'],
            ] as const
          ).map(([value, label]) => {
            const active = receiver === value;
            return (
              <Pressable
                key={value}
                onPress={() => setReceiver(value)}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                style={[styles.segmentItem, active && styles.segmentActive]}
              >
                <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Rise>

      <Rise index={2}>
        <Field
          label="Full name"
          placeholder="e.g. Ravi Kumar"
          value={name}
          onChangeText={setName}
          error={errors.name}
          autoCapitalize="words"
          textContentType="name"
          autoComplete="name"
        />
        {receiver === 'business' && (
          <Field
            label="Company name"
            placeholder="e.g. Sharma Traders"
            value={company}
            onChangeText={setCompany}
            error={errors.company}
            autoCapitalize="words"
            textContentType="organizationName"
            autoComplete="organization"
          />
        )}
      </Rise>

      <Rise index={3}>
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

      <Rise index={4}>
        <Field
          label="Password"
          placeholder="At least 8 characters"
          value={password}
          onChangeText={setPassword}
          error={errors.password}
          password
          textContentType="newPassword"
          autoComplete="new-password"
        />
        {password.length > 0 && (
          <View style={styles.meterRow}>
            {[0, 1, 2].map(i => (
              <View
                key={i}
                style={[
                  styles.meterBar,
                  { backgroundColor: i < Math.max(score, 1) ? STRENGTH_COLOR[score] : COLORS.ring },
                ]}
              />
            ))}
            <Text style={[styles.meterText, { color: STRENGTH_COLOR[score] }]}>
              {STRENGTH_LABEL[score]}
            </Text>
          </View>
        )}
      </Rise>

      <Rise index={5}>
        <Pressable
          onPress={() => setAgree(a => !a)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: agree }}
          style={styles.checkRow}
        >
          <View style={[styles.checkbox, agree && styles.checkboxOn, !!errors.agree && styles.checkboxError]}>
            {agree && <Text style={styles.check}>✓</Text>}
          </View>
          <Text style={styles.checkText}>
            I agree to the <Text style={styles.inlineLink}>Terms</Text> and{' '}
            <Text style={styles.inlineLink}>Privacy Policy</Text>
          </Text>
        </Pressable>
        {!!errors.agree && <Text style={styles.error}>{errors.agree}</Text>}
      </Rise>

      <Rise index={6}>
        <View style={styles.submit}>
          {done && <Notice text={`Account created for ${
                receiver === 'business' && company.trim() ? company.trim() : name.trim()
              }. Welcome to TAC!`} />}
          <PrimaryButton title="Create account" onPress={submit} loading={loading} />
        </View>
        <FooterLink text="Already have an account?" action="Log in" onPress={onLogin} />
      </Rise>
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  sectionLabel: {
    color: COLORS.muted,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: COLORS.field,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.ring,
    padding: 4,
    marginBottom: 20,
  },
  segmentItem: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentActive: {
    backgroundColor: COLORS.orange,
  },
  segmentText: {
    color: COLORS.muted,
    fontSize: 14,
    fontWeight: '700',
  },
  segmentTextActive: {
    color: COLORS.bg,
  },
  meterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: -6,
    marginBottom: 16,
  },
  meterBar: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    marginRight: 6,
  },
  meterText: {
    fontSize: 12,
    fontWeight: '700',
    marginLeft: 4,
    minWidth: 62,
    textAlign: 'right',
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: COLORS.ring,
    backgroundColor: COLORS.field,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  checkboxOn: {
    backgroundColor: COLORS.orange,
    borderColor: COLORS.orange,
  },
  checkboxError: {
    borderColor: COLORS.error,
  },
  check: {
    color: COLORS.bg,
    fontSize: 14,
    fontWeight: '800',
  },
  checkText: {
    flex: 1,
    color: COLORS.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  inlineLink: {
    color: COLORS.white,
    fontWeight: '700',
  },
  error: {
    color: COLORS.error,
    fontSize: 12,
    marginTop: 6,
  },
  submit: {
    marginTop: 28,
  },
});
