/**
 * Welcome Screen
 * Entry point for the application
 */

import React from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppButton } from '@/components/ui/AppButton';
import { colors } from '@/constants/colors';
import { spacing } from '@/constants/spacing';
import { typography } from '@/constants/typography';

const FROST_CARD = 'rgba(228, 238, 236, 0.16)';
const FROST_PILL = 'rgba(235, 244, 242, 0.2)';
const FROST_BORDER = 'rgba(255, 255, 255, 0.18)';
const DEEP_TEAL = '#172A2B';

export default function WelcomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const isCompactWidth = width < 370;
  const isCompactHeight = height < 700;
  const logoOuterSize = isCompactWidth ? 104 : 118;
  const logoInnerSize = isCompactWidth ? 82 : 94;
  const iconSize = isCompactWidth ? 42 : 48;

  const handleGetStarted = () => {
    router.push('/(auth)/register');
  };

  const handleSignIn = () => {
    router.push('/(auth)/login');
  };

  const handleGoogleSignIn = () => {
    alert('Google Sign-In will be available soon.');
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={[]}>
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
                (isCompactHeight ? spacing.md : spacing.lg),
              paddingBottom:
                Math.max(insets.bottom, spacing.md) + spacing.lg,
            },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {/* Hero Section */}
          <View
            style={[
              styles.hero,
              {
                marginTop: isCompactHeight ? spacing.sm : spacing.lg,
                marginBottom: isCompactHeight ? spacing.md : spacing.xl,
              },
            ]}
          >
            <View
              style={[
                styles.logoOuterRing,
                {
                  width: logoOuterSize,
                  height: logoOuterSize,
                  borderRadius: logoOuterSize / 2,
                },
              ]}
            >
              <View
                style={[
                  styles.logoInnerCircle,
                  {
                    width: logoInnerSize,
                    height: logoInnerSize,
                    borderRadius: logoInnerSize / 2,
                  },
                ]}
              >
                <Ionicons name="car" size={iconSize} color={colors.white} />
              </View>
            </View>

            <Text style={[styles.appName, isCompactWidth && styles.appNameCompact]}>
              AppCar
            </Text>

            <View style={styles.taglinePill}>
              <Ionicons name="navigate-outline" size={14} color="#DCEAE8" />
              <Text style={styles.tagline}>Smart Driving Assistant</Text>
            </View>
          </View>

          {/* Description Card */}
          <View style={styles.descriptionCard}>
            <Text style={styles.descriptionText}>
              Your smarter companion on every road.
            </Text>
          </View>

          {/* Primary & Secondary Auth Actions */}
          <View style={styles.actionsCard}>
            <AppButton
              title="Get Started"
              onPress={handleGetStarted}
              variant="primary"
              style={styles.primaryButton}
            />

            <AppButton
              title="Continue with Google"
              onPress={handleGoogleSignIn}
              variant="secondary"
              style={styles.secondaryButton}
            />
          </View>

          {/* Footer Sign In Section */}
          <View style={styles.footer}>
            <Text style={styles.footerText}>Already have an account?</Text>
            <AppButton
              title="Sign In"
              onPress={handleSignIn}
              variant="outline"
              style={styles.signInButton}
            />
          </View>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: DEEP_TEAL,
  },
  screenBackdrop: {
    flex: 1,
    backgroundColor: DEEP_TEAL,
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
    justifyContent: 'space-between',
  },
  hero: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoOuterRing: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(235, 244, 242, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    marginBottom: spacing.lg,
  },
  logoInnerCircle: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: FROST_PILL,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.32)',
  },
  appName: {
    ...typography.heading1,
    color: colors.white,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  appNameCompact: {
    fontSize: 28,
  },
  taglinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: spacing.sm,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: FROST_CARD,
    borderWidth: 1,
    borderColor: FROST_BORDER,
  },
  tagline: {
    ...typography.caption,
    color: '#DCEAE8',
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  descriptionCard: {
    width: '100%',
    alignItems: 'center',
    backgroundColor: FROST_CARD,
    borderRadius: 20,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    marginBottom: spacing.lg,
  },
  descriptionText: {
    ...typography.body,
    color: colors.white,
    textAlign: 'center',
    lineHeight: 22,
    fontWeight: '500',
  },
  actionsCard: {
    width: '100%',
    backgroundColor: FROST_CARD,
    borderRadius: 24,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    gap: spacing.md,
  },
  primaryButton: {
    width: '100%',
    borderRadius: 16,
  },
  secondaryButton: {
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
    color: colors.textSecondary,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  signInButton: {
    width: '100%',
    borderRadius: 16,
  },
});