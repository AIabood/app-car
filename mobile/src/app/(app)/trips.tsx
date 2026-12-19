/**
 * My Trips Screen
 * Smart driving history with summary, filters and grouped trip cards — Frosted Dark redesign
 */

import React, { useState, useMemo, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  ActivityIndicator,
  RefreshControl,
  Animated,
  Easing,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { TripCard } from '@/components/TripCard';
import { FilterPeriod, Trip } from '@/types/trips';
import { filterTrips, groupTripsByDate, formatTotalTime } from '@/utils/trip-utils';
import { colors } from '@/constants/colors';
import { spacing } from '@/constants/spacing';
import { typography } from '@/constants/typography';
import { useAuth } from '@/context/AuthContext';
import { TripsService, TripResponse } from '@/services/trips.service';
import { MOCK_TRIPS } from '@/constants/mock-trips';

const DEEP_TEAL = '#142627';
const HEADER_TEAL = '#172A2B';
const FROST_CARD = 'rgba(228, 238, 236, 0.14)';
const FROST_PILL = 'rgba(235, 244, 242, 0.18)';
const FROST_BORDER = 'rgba(255, 255, 255, 0.16)';

const FILTER_OPTIONS: { key: FilterPeriod; label: string }[] = [
  { key: 'all', label: 'الكل' },
  { key: 'today', label: 'اليوم' },
  { key: 'week', label: 'الأسبوع' },
  { key: 'month', label: 'الشهر' },
];

export default function TripsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isCompact = width < 370;
  const horizontalPadding = isCompact ? spacing.sm + 4 : spacing.md;

  const { token, isLoading: authLoading } = useAuth();
  const [activeFilter, setActiveFilter] = useState<FilterPeriod>('all');
  const [trips, setTrips] = useState<TripResponse[]>([]);
  const [resolvedToken, setResolvedToken] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [contentOpacity] = useState(() => new Animated.Value(0));
  const [contentTranslateY] = useState(() => new Animated.Value(16));

  const loading = Boolean(!authLoading && token && resolvedToken !== token && !refreshing);

  const loadTrips = useCallback(
    async (authToken: string, isPullRefresh = false) => {
      try {
        if (isPullRefresh) {
          setRefreshing(true);
        }
        setError(null);
        const fetchedTrips = await TripsService.getTrips(authToken);
        setTrips(fetchedTrips ?? []);
        setResolvedToken(authToken);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('[Trips] Fetch error:', msg);
        setError(`فشل تحميل الرحلات: ${msg}`);
        setResolvedToken(authToken);
      } finally {
        if (isPullRefresh) {
          setRefreshing(false);
        }
      }
    },
    []
  );

  // Fetch whenever the screen is focused (and once auth finishes restoring session)
  useFocusEffect(
    useCallback(() => {
      if (authLoading) {
        return;
      }
      if (!token) {
        return;
      }
      void loadTrips(token, false);
    }, [authLoading, token, loadTrips])
  );

  useEffect(() => {
    Animated.parallel([
      Animated.timing(contentOpacity, {
        toValue: 1,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(contentTranslateY, {
        toValue: 0,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [contentOpacity, contentTranslateY]);

  const onRefresh = useCallback(() => {
    if (!token) {
      setRefreshing(false);
      return;
    }
    void loadTrips(token, true);
  }, [token, loadTrips]);

  // Convert TripResponse from database
  const displayTrips: Trip[] = useMemo(() => {
    if (trips && trips.length > 0) {
      return trips.map((trip, idx) => ({
        id: trip.id || `trip-${idx}`,
        date: new Date(trip.startedAt),
        origin: { name: 'نقطة الانطلاق', address: 'بداية المسار' },
        destination: { name: 'نقطة الوصول', address: 'نهاية المسار' },
        distanceKm: Number(trip.distanceKm ?? 0),
        durationMinutes: Number(trip.durationMin ?? 0),
        averageSpeedKmh: Number(trip.avgSpeed ?? 0),
        maxSpeedKmh: Number(trip.maxSpeed ?? 0),
        safetyScore: Number(trip.drivingScore ?? 85),
        drivingStatus: ((trip.drivingScore ?? 85) >= 90
          ? 'excellent'
          : (trip.drivingScore ?? 85) >= 75
          ? 'safe'
          : 'caution') as 'excellent' | 'safe' | 'caution',
        speedWarnings: Number(trip.speedViolations ?? 0),
        camerasEncountered: 0,
        roadEvents: 0,
      }));
    }
    // Only return mock trips if token is absent (guest demo)
    return token ? [] : MOCK_TRIPS;
  }, [trips, token]);

  const filtered = useMemo(
    () => filterTrips(displayTrips, activeFilter),
    [activeFilter, displayTrips]
  );

  const grouped = useMemo(() => groupTripsByDate(filtered), [filtered]);

  // Calculate summary stats
  const summary = useMemo(() => {
    if (displayTrips.length === 0) return null;

    const totalDistance = displayTrips.reduce((sum, t) => sum + (t.distanceKm ?? 0), 0);
    const totalDuration = displayTrips.reduce((sum, t) => sum + (t.durationMinutes ?? 0), 0);
    const avgScore =
      displayTrips.reduce((sum, t) => sum + (t.safetyScore ?? 0), 0) / displayTrips.length;

    return {
      totalTrips: displayTrips.length,
      totalDistance: parseFloat(totalDistance.toFixed(1)),
      totalDuration,
      overallSafetyScore: Math.round(avgScore),
    };
  }, [displayTrips]);

  const handleTripPress = (tripId: string) => {
    router.push({ pathname: '/(app)/trip-details', params: { tripId } });
  };

  const scoreColor =
    summary && summary.overallSafetyScore >= 90
      ? colors.success
      : summary && summary.overallSafetyScore >= 75
      ? colors.info
      : colors.warning;

  const bottomPadding = Math.max(insets.bottom, 12) + 28;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {/* Header */}
      <View style={[styles.header, { paddingHorizontal: horizontalPadding }]}>
        <View style={styles.headerTopRow}>
          <View style={styles.headerBadge}>
            <Ionicons name="navigate" size={20} color="#DCEAE8" />
          </View>
          <View style={styles.headerTextWrap}>
            <View style={styles.headerTitleRow}>
              {loading && (
                <ActivityIndicator size="small" color={colors.white} style={styles.headerLoader} />
              )}
              <Text style={styles.headerTitle}>رحلاتي 🚗</Text>
            </View>
            <Text style={styles.headerSub}>سجل القيادة والأداء</Text>
          </View>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: horizontalPadding,
            paddingBottom: bottomPadding,
          },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.white}
            colors={[colors.white]}
            progressBackgroundColor={HEADER_TEAL}
          />
        }
      >
        <Animated.View
          style={{
            opacity: contentOpacity,
            transform: [{ translateY: contentTranslateY }],
          }}
        >
          {error && (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle" size={16} color={colors.error} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          {/* Driving Summary Card */}
          {summary && (
            <View style={styles.summaryCard}>
              <View style={styles.summaryRow}>
                {/* Score */}
                <View style={styles.scoreBox}>
                  <Text style={[styles.scoreValue, { color: scoreColor }]}>
                    {summary.overallSafetyScore}
                  </Text>
                  <Text style={styles.scoreSubLabel}>/ 100</Text>
                  <Text style={styles.scoreTitle}>مؤشر الأمان</Text>
                </View>

                <View style={styles.summaryDivider} />

                {/* Stats */}
                <View style={styles.statsGrid}>
                  <View style={styles.statItem}>
                    <View style={[styles.statIconBox, { backgroundColor: 'rgba(0, 122, 255, 0.2)' }]}>
                      <Ionicons name="car-sport" size={15} color={colors.primary} />
                    </View>
                    <Text style={styles.statValue}>{summary.totalTrips}</Text>
                    <Text style={styles.statLabel}>رحلة</Text>
                  </View>
                  <View style={styles.statItem}>
                    <View style={[styles.statIconBox, { backgroundColor: 'rgba(16, 185, 129, 0.2)' }]}>
                      <Ionicons name="trail-sign" size={15} color={colors.success} />
                    </View>
                    <Text style={styles.statValue}>{summary.totalDistance}</Text>
                    <Text style={styles.statLabel}>كم</Text>
                  </View>
                  <View style={styles.statItem}>
                    <View style={[styles.statIconBox, { backgroundColor: 'rgba(245, 158, 11, 0.2)' }]}>
                      <Ionicons name="time" size={15} color={colors.warning} />
                    </View>
                    <Text style={styles.statValue}>
                      {formatTotalTime(summary.totalDuration)}
                    </Text>
                    <Text style={styles.statLabel}>وقت القيادة</Text>
                  </View>
                </View>
              </View>

              {/* Score progress bar */}
              <View style={styles.progressBg}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${summary.overallSafetyScore}%`,
                      backgroundColor: scoreColor,
                    },
                  ]}
                />
              </View>
            </View>
          )}

          {/* Filter Chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}
          >
            {FILTER_OPTIONS.map((opt) => {
              const active = activeFilter === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => setActiveFilter(opt.key)}
                  style={({ pressed }) => [
                    styles.chip,
                    active && styles.chipActive,
                    pressed && styles.chipPressed,
                  ]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Grouped Trip List */}
          {displayTrips.length === 0 ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="car-outline" size={32} color="#DCEAE8" />
              </View>
              <Text style={styles.emptyTitle}>لا توجد رحلات</Text>
              <Text style={styles.emptySubtitle}>ابدأ برحلتك الأولى الآن!</Text>
            </View>
          ) : grouped.length === 0 ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="filter" size={32} color="#DCEAE8" />
              </View>
              <Text style={styles.emptyTitle}>لا توجد نتائج</Text>
              <Text style={styles.emptySubtitle}>جرب تغيير الفلتر</Text>
            </View>
          ) : (
            grouped.map((group) => (
              <View key={group.label}>
                <Text style={styles.groupLabel}>{group.label}</Text>
                {group.trips.map((trip, idx) => (
                  <TripCard
                    key={trip.id || `${group.label}-${idx}`}
                    trip={trip}
                    onPress={(t) => handleTripPress(t.id)}
                  />
                ))}
              </View>
            ))
          )}
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: DEEP_TEAL,
  },
  header: {
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    backgroundColor: HEADER_TEAL,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  headerTopRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: spacing.md,
  },
  headerBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: FROST_PILL,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: {
    flex: 1,
    alignItems: 'flex-end',
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  headerLoader: {
    marginRight: spacing.sm,
  },
  headerTitle: {
    ...typography.heading2,
    color: colors.white,
    fontWeight: '900',
    textAlign: 'right',
  },
  headerSub: {
    ...typography.caption,
    color: '#DCEAE8',
    textAlign: 'right',
    marginTop: 2,
  },
  scrollContent: {
    paddingTop: spacing.md,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  summaryCard: {
    backgroundColor: FROST_CARD,
    borderRadius: 22,
    padding: spacing.md + 2,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: FROST_BORDER,
  },
  summaryRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  scoreBox: {
    alignItems: 'center',
    minWidth: 76,
  },
  scoreValue: {
    fontSize: 38,
    fontWeight: '900',
    lineHeight: 42,
    fontVariant: ['tabular-nums'],
  },
  scoreSubLabel: {
    color: '#DCEAE8',
    fontSize: 12,
    fontWeight: '600',
    marginTop: -2,
  },
  scoreTitle: {
    color: '#DCEAE8',
    fontSize: 10,
    fontWeight: '600',
    marginTop: 2,
  },
  summaryDivider: {
    width: 1,
    height: 64,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    marginHorizontal: spacing.md,
  },
  statsGrid: {
    flex: 1,
    flexDirection: 'row-reverse',
    justifyContent: 'space-around',
    gap: spacing.xs,
  },
  statItem: {
    alignItems: 'center',
    gap: 3,
    minWidth: 0,
  },
  statIconBox: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statValue: {
    ...typography.bodyMedium,
    color: colors.white,
    fontWeight: '800',
    textAlign: 'center',
    marginTop: 1,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 10,
    color: '#DCEAE8',
    fontWeight: '600',
  },
  progressBg: {
    height: 7,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  filterRow: {
    flexDirection: 'row-reverse',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 3,
    borderRadius: 999,
    backgroundColor: FROST_CARD,
    borderWidth: 1,
    borderColor: FROST_BORDER,
  },
  chipActive: {
    backgroundColor: FROST_PILL,
    borderColor: 'rgba(255, 255, 255, 0.32)',
  },
  chipPressed: {
    opacity: 0.82,
  },
  chipText: {
    ...typography.caption,
    fontWeight: '700',
    color: '#DCEAE8',
  },
  chipTextActive: {
    color: colors.white,
  },
  groupLabel: {
    ...typography.bodyMedium,
    color: '#DCEAE8',
    fontWeight: '700',
    textAlign: 'right',
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: spacing.xl * 1.5,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
    backgroundColor: FROST_CARD,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    marginTop: spacing.xs,
  },
  emptyIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: FROST_PILL,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  emptyTitle: {
    ...typography.heading3,
    color: colors.white,
    fontWeight: '700',
  },
  emptySubtitle: {
    ...typography.body,
    color: '#DCEAE8',
    textAlign: 'center',
  },
  errorBanner: {
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    borderRadius: 16,
    padding: spacing.md,
    marginBottom: spacing.md,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
  },
  errorText: {
    color: '#FCA5A5',
    flex: 1,
    textAlign: 'right',
    ...typography.caption,
    fontWeight: '600',
  },
});