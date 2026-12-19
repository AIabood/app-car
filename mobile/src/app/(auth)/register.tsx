/**
 * Register Screen
 * New user registration
 */

import React, { useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppButton } from '@/components/ui/AppButton';
import { AppInput } from '@/components/ui/AppInput';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { useAuth } from '@/context/AuthContext';
import { ApiError } from '@/services/api';
import {
  validateName,
  validateEmail2,
  validatePassword,
} from '@/utils/validation';
import { colors } from '@/constants/colors';
import { spacing } from '@/constants/spacing';
import { typography } from '@/constants/typography';

const FROST_CARD = 'rgba(228, 238, 236, 0.16)';
const FROST_PILL = 'rgba(235, 244, 242, 0.2)';
const FROST_BORDER = 'rgba(255, 255, 255, 0.18)';
const DEEP_TEAL = '#172A2B';

export default function RegisterScreen() {
  const router = useRouter();
  const { register, loading } = useAuth();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const isCompactWidth = width < 370;
  const isCompactHeight = height < 700;

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [nameError, setNameError] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [confirmPasswordError, setConfirmPasswordError] = useState('');
  const [generalError, setGeneralError] = useState('');

  const handleRegister = async () => {
    // Reset errors
    setNameError('');
    setEmailError('');
    setPasswordError('');
    setConfirmPasswordError('');
    setGeneralError('');

    // Validate
    const nameErr = validateName(name);
    const emailErr = validateEmail2(email);
    const passwordErr = validatePassword(password);
    let confirmPasswordErr = '';

    if (password !== confirmPassword) {
      confirmPasswordErr = 'Passwords do not match';
    }

    if (nameErr) setNameError(nameErr);
    if (emailErr) setEmailError(emailErr);
    if (passwordErr) setPasswordError(passwordErr);
    if (confirmPasswordErr) setConfirmPasswordError(confirmPasswordErr);

    if (nameErr || emailErr || passwordErr || confirmPasswordErr) {
      return;
    }

    try {
      await register(name, email, password);
      router.replace('/(app)');
    } catch (error) {
      if (error instanceof ApiError) {
        // Surface exact backend message (e.g. "Email already registered")
        setGeneralError(error.message);
      } else if (error instanceof Error) {
        setGeneralError(error.message);
      } else {
        setGeneralError('An unexpected error occurred. Please try again.');
      }
    }
  };

  const handleSignIn = () => {
    router.push('/(auth)/login');
  };

  const handleGoogleSignIn = () => {
    alert('Google Sign-In will be available soon.');
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.keyboardAvoid}
    >
      <View style={styles.screenBackdrop}>
        {/* Ambient frosted layers matching the reference aesthetic */}
        <View style={styles.ambientTopRight} />
        <View style={styles.ambientBottomLeft} />

        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingHorizontal: isCompactWidth ? spacing.md : spacing.lg,
              paddingTop:
                Math.max(insets.top, spacing.md) +
                (isCompactHeight ? spacing.xs : spacing.md),
              paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.lg,
            },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View
            style={[
              styles.header,
              { marginBottom: isCompactHeight ? spacing.md : spacing.lg },
            ]}
          >
            <View style={styles.brandOuterRing}>
              <View style={styles.brandIconContainer}>
                <Text style={styles.brandEmoji}>✨</Text>
              </View>
            </View>
            <Text style={styles.title}>إنشاء حساب جديد</Text>
            <Text style={styles.subtitle}>
              انضم إلى AppCar واستمتع بتجربة قيادة وملاحة ذكية
            </Text>
          </View>

          {generalError ? (
            <View style={styles.errorBox}>
              <ErrorMessage message={generalError} />
            </View>
          ) : null}

          <View style={styles.formCard}>
            <AppInput
              label="الاسم الكامل"
              placeholder="أدخل اسمك"
              value={name}
              onChangeText={setName}
              error={nameError}
              editable={!loading}
            />

            <AppInput
              label="البريد الإلكتروني"
              placeholder="أدخل بريدك الإلكتروني"
              value={email}
              onChangeText={setEmail}
              error={emailError}
              keyboardType="email-address"
              autoCapitalize="none"
              editable={!loading}
              style={styles.inputSpacing}
            />

            <AppInput
              label="كلمة المرور"
              placeholder="أنشئ كلمة مرور قوية"
              value={password}
              onChangeText={setPassword}
              error={passwordError}
              secureTextEntry
              editable={!loading}
              style={styles.inputSpacing}
            />

            <AppInput
              label="تأكيد كلمة المرور"
              placeholder="أعد إدخال كلمة المرور"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              error={confirmPasswordError}
              secureTextEntry
              editable={!loading}
              style={styles.inputSpacing}
            />
          </View>

          <View style={styles.actionsSection}>
            <AppButton
              title="إنشاء الحساب"
              onPress={handleRegister}
              loading={loading}
              disabled={loading}
              style={styles.createButton}
            />

            <View style={styles.divider}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>أو</Text>
              <View style={styles.dividerLine} />
            </View>

            <AppButton
              title="المتابعة باستخدام Google"
              onPress={handleGoogleSignIn}
              variant="secondary"
              disabled={loading}
              style={styles.googleButton}
            />
          </View>

          <View style={styles.footer}>
            <Text style={styles.footerText}>لديك حساب بالفعل؟</Text>
            <AppButton
              title="تسجيل الدخول"
              onPress={handleSignIn}
              variant="outline"
              disabled={loading}
              style={styles.signInButton}
            />
          </View>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboardAvoid: {
    flex: 1,
    backgroundColor: DEEP_TEAL,
  },
  screenBackdrop: {
    flex: 1,
    backgroundColor: DEEP_TEAL,
    paddingVertical: spacing.lg,
    position: 'relative',
    overflow: 'hidden',
  },
  ambientTopRight: {
    position: 'absolute',
    top: -90,
    right: -75,
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(130, 168, 164, 0.22)',
  },
  ambientBottomLeft: {
    position: 'absolute',
    bottom: -100,
    left: -85,
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: 'rgba(165, 192, 188, 0.16)',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  header: {
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  brandOuterRing: {
    width: 78,
    height: 78,
    borderRadius: 39,
    padding: 5,
    backgroundColor: 'rgba(235, 244, 242, 0.1)',
    borderWidth: 1,
    borderColor: FROST_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  brandIconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: FROST_PILL,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandEmoji: {
    fontSize: 30,
  },
  title: {
    ...typography.heading2,
    color: colors.white,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  subtitle: {
    ...typography.caption,
    color: '#DCEAE8',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  errorBox: {
    width: '100%',
    marginBottom: spacing.md,
  },
  formCard: {
    width: '100%',
    backgroundColor: FROST_CARD,
    borderRadius: 24,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    marginBottom: spacing.lg,
  },
  inputSpacing: {
    marginTop: spacing.md,
  },
  actionsSection: {
    width: '100%',
  },
  createButton: {
    width: '100%',
    borderRadius: 16,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: spacing.lg,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  dividerText: {
    ...typography.labelSmall,
    color: '#DCEAE8',
    marginHorizontal: spacing.md,
    fontWeight: '600',
  },
  googleButton: {
    width: '100%',
    borderRadius: 16,
  },
  footer: {
    alignItems: 'center',
    marginTop: spacing.xl,
    width: '100%',
  },
  footerText: {
    ...typography.body,
    color: '#DCEAE8',
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  signInButton: {
    width: '100%',
    borderRadius: 16,
  },
});