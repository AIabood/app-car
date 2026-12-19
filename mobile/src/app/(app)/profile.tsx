/**
 * Profile Screen
 * Premium user profile screen with Safety Score, stats, and settings in Arabic
 */

import React from 'react';
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'expo-router';
import { colors } from '@/constants/colors';
import { spacing } from '@/constants/spacing';
import { typography } from '@/constants/typography';

interface MenuOption {
  id: string;
  labelAr: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
}

const FROST_CARD = 'rgba(228, 238, 236, 0.14)';
const FROST_PILL = 'rgba(235, 244, 242, 0.18)';
const FROST_BORDER = 'rgba(255, 255, 255, 0.16)';
const DEEP_TEAL = '#142627';

export default function ProfileScreen() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const isCompact = width < 370;

  const handleLogout = async () => {
    await logout();
    router.replace('/(auth)');
  };

  const handleMenuPress = (label: string) => {
    alert(`تم فتح قسم: ${label}`);
  };

  const menuOptions: MenuOption[] = [
    {
      id: 'settings',
      labelAr: 'الإعدادات',
      icon: 'settings-outline',
      onPress: () => handleMenuPress('الإعدادات'),
    },
    {
      id: 'notifications',
      labelAr: 'التنبيهات',
      icon: 'notifications-outline',
      onPress: () => handleMenuPress('التنبيهات'),
    },
    {
      id: 'privacy',
      labelAr: 'الخصوصية والأمان',
      icon: 'shield-checkmark-outline',
      onPress: () => handleMenuPress('الخصوصية والأمان'),
    },
    {
      id: 'help',
      labelAr: 'المساعدة والدعم',
      icon: 'help-circle-outline',
      onPress: () => handleMenuPress('المساعدة والدعم'),
    },
  ];

  const displayName = user?.name || 'عبدالله';
  const displayEmail = user?.email || 'abdullah@appcar.com';
  const topScrollPadding = Math.max(insets.top, spacing.sm);
  const bottomScrollPadding = Math.max(insets.bottom, 12) + 96;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView
        contentContainerStyle={[
          styles.container,
          {
            paddingHorizontal: isCompact ? spacing.sm + 4 : spacing.md,
            paddingTop: topScrollPadding,
            paddingBottom: bottomScrollPadding,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Top Header Bar */}
        <View style={styles.topBar}>
          <View style={styles.topBarSpacer} />
          <Text style={styles.topBarTitle}>الملف الشخصي</Text>
          <Pressable
            onPress={() => handleMenuPress('الإعدادات')}
            style={({ pressed }) => [
              styles.topActionBtn,
              pressed && styles.pressedSoft,
            ]}
          >
            <Ionicons name="settings-outline" size={18} color={colors.white} />
          </Pressable>
        </View>

        {/* Hero Profile Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroTopRow}>
            <View style={styles.avatarContainer}>
              <Ionicons name="person" size={32} color={colors.white} />
            </View>
            <View style={styles.userMeta}>
              <Text style={styles.userName} numberOfLines={1}>
                {displayName}
              </Text>
              <Text style={styles.userEmail} numberOfLines={1}>
                {displayEmail}
              </Text>
            </View>
          </View>

          {/* Compact Driving Context Pills (non-duplicated with stats below) */}
          <View style={styles.heroPillsRow}>
            <View style={styles.heroMiniPill}>
              <Ionicons name="shield-checkmark-outline" size={14} color={colors.success} />
              <Text style={styles.heroMiniText}>حالة الحساب: نشط</Text>
            </View>
            <View style={styles.heroMiniPill}>
              <Ionicons name="navigate-outline" size={14} color="#DCEAE8" />
              <Text style={styles.heroMiniText}>وضع القيادة: جاهز</Text>
            </View>
          </View>
        </View>

        {/* Safety Score Section */}
        <View style={styles.scoreCard}>
          <View style={styles.scoreHeaderRow}>
            <View style={styles.scoreHeader}>
              <View style={styles.scoreIconBox}>
                <Ionicons name="shield-checkmark" size={19} color={colors.success} />
              </View>
              <Text style={styles.scoreTitle}>مؤشر القيادة الآمنة</Text>
            </View>
            <View style={styles.scoreValueContainer}>
              <Text style={styles.scoreSubtext}>/ 100</Text>
              <Text style={styles.scoreNumber}>88</Text>
            </View>
          </View>

          <View style={styles.progressBarBg}>
            <View style={[styles.progressBarFill, { width: '88%' }]} />
          </View>

          <Text style={styles.scoreFeedback}>
            قيادتك ممتازة وآمنة جداً! استمر على هذا الأداء 👍
          </Text>
        </View>

        {/* Driving Stats Section */}
        <View style={styles.statsSection}>
          <Text style={styles.sectionTitle}>إحصائيات القيادة</Text>
          <View style={styles.statsGrid}>
            <View style={styles.statCard}>
              <View style={[styles.statIconCircle, { backgroundColor: 'rgba(0, 122, 255, 0.2)' }]}>
                <Ionicons name="car-sport" size={20} color={colors.primary} />
              </View>
              <Text style={styles.statValue}>24</Text>
              <Text style={styles.statLabel}>إجمالي الرحلات</Text>
            </View>

            <View style={styles.statCard}>
              <View style={[styles.statIconCircle, { backgroundColor: 'rgba(16, 185, 129, 0.2)' }]}>
                <Ionicons name="trail-sign" size={20} color={colors.success} />
              </View>
              <Text style={styles.statValue}>426 كم</Text>
              <Text style={styles.statLabel}>إجمالي المسافة</Text>
            </View>

            <View style={styles.statCard}>
              <View style={[styles.statIconCircle, { backgroundColor: 'rgba(245, 158, 11, 0.2)' }]}>
                <Ionicons name="time" size={20} color={colors.warning} />
              </View>
              <Text style={styles.statValue}>18س و 32د</Text>
              <Text style={styles.statLabel}>وقت القيادة</Text>
            </View>
          </View>
        </View>

        {/* Settings Menu Options */}
        <View style={styles.menuSection}>
          <Text style={styles.sectionTitle}>إعدادات الحساب</Text>
          <View style={styles.menuList}>
            {menuOptions.map((opt) => (
              <Pressable
                key={opt.id}
                onPress={opt.onPress}
                style={({ pressed }) => [
                  styles.menuItem,
                  pressed && styles.pressedSoft,
                ]}
              >
                <Ionicons name="chevron-back" size={18} color={colors.textSecondary} />
                <View style={styles.menuItemContent}>
                  <Text style={styles.menuItemLabel}>{opt.labelAr}</Text>
                  <View style={styles.menuIconContainer}>
                    <Ionicons name={opt.icon} size={19} color={colors.white} />
                  </View>
                </View>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Logout Button */}
        <Pressable
          onPress={handleLogout}
          style={({ pressed }) => [
            styles.logoutBtn,
            pressed && styles.logoutBtnPressed,
          ]}
        >
          <Ionicons
            name="log-out-outline"
            size={20}
            color={colors.error}
            style={{ marginLeft: 8 }}
          />
          <Text style={styles.logoutBtnText}>تسجيل الخروج</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: DEEP_TEAL,
  },
  container: {
    alignItems: 'center',
  },
  topBar: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  topBarSpacer: {
    width: 38,
    height: 38,
  },
  topBarTitle: {
    ...typography.heading2,
    color: colors.white,
    fontWeight: '700',
  },
  topActionBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: FROST_PILL,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCard: {
    width: '100%',
    backgroundColor: FROST_CARD,
    borderRadius: 22,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    marginBottom: spacing.md,
  },
  heroTopRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.sm + 4,
  },
  avatarContainer: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: FROST_PILL,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  userMeta: {
    flex: 1,
    alignItems: 'flex-end',
  },
  userName: {
    ...typography.heading2,
    color: colors.white,
    fontWeight: 'bold',
    textAlign: 'right',
  },
  userEmail: {
    ...typography.caption,
    color: '#DCEAE8',
    marginTop: 2,
    textAlign: 'right',
  },
  heroPillsRow: {
    flexDirection: 'row-reverse',
    gap: spacing.sm,
  },
  heroMiniPill: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: 14,
    paddingVertical: spacing.xs + 3,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
  },
  heroMiniText: {
    fontSize: 11,
    color: '#DCEAE8',
    fontWeight: '600',
  },
  scoreCard: {
    width: '100%',
    backgroundColor: FROST_CARD,
    borderRadius: 22,
    padding: spacing.md + 2,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    marginBottom: spacing.md,
  },
  scoreHeaderRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs + 2,
  },
  scoreHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: spacing.sm,
  },
  scoreIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreTitle: {
    ...typography.bodyMedium,
    color: colors.white,
    fontWeight: 'bold',
  },
  scoreValueContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  scoreNumber: {
    fontSize: 36,
    fontWeight: '900',
    color: colors.success,
    lineHeight: 40,
    fontVariant: ['tabular-nums'],
  },
  scoreSubtext: {
    ...typography.caption,
    color: '#DCEAE8',
    marginLeft: 4,
    marginBottom: 4,
    fontWeight: '600',
  },
  progressBarBg: {
    height: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderRadius: 999,
    width: '100%',
    overflow: 'hidden',
    marginVertical: spacing.sm,
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: colors.success,
    borderRadius: 999,
  },
  scoreFeedback: {
    ...typography.caption,
    color: colors.success,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  statsSection: {
    width: '100%',
    marginBottom: spacing.md,
  },
  sectionTitle: {
    ...typography.bodyMedium,
    color: colors.white,
    fontWeight: 'bold',
    textAlign: 'right',
    marginBottom: spacing.sm,
  },
  statsGrid: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    width: '100%',
    gap: spacing.sm,
  },
  statCard: {
    flex: 1,
    backgroundColor: FROST_CARD,
    borderRadius: 18,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: FROST_BORDER,
  },
  statIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  statValue: {
    ...typography.bodyMedium,
    fontWeight: '800',
    color: colors.white,
    marginBottom: 2,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 10,
    color: '#DCEAE8',
    fontWeight: '600',
    textAlign: 'center',
  },
  menuSection: {
    width: '100%',
    marginBottom: spacing.md,
  },
  menuList: {
    gap: spacing.sm,
  },
  menuItem: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    backgroundColor: FROST_CARD,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: FROST_BORDER,
  },
  menuItemContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  menuItemLabel: {
    ...typography.bodyMedium,
    color: colors.white,
    fontWeight: '600',
  },
  menuIconContainer: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: FROST_PILL,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressedSoft: {
    opacity: 0.82,
    backgroundColor: FROST_PILL,
  },
  logoutBtn: {
    width: '100%',
    height: 52,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.error,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Platform.OS === 'ios' ? spacing.md : spacing.sm,
  },
  logoutBtnPressed: {
    backgroundColor: 'rgba(239, 68, 68, 0.22)',
  },
  logoutBtnText: {
    color: colors.error,
    ...typography.bodyMedium,
    fontWeight: 'bold',
  },
});