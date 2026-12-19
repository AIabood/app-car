/**
 * Trip Details Screen
 * Comprehensive breakdown of a single trip with map surface and stats — Frosted Dark redesign
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Alert,
  ActivityIndicator,
  Animated,
  Easing,
  useWindowDimensions,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MOCK_TRIPS } from '@/constants/mock-trips';
import { colors } from '@/constants/colors';
import { spacing } from '@/constants/spacing';
import { typography } from '@/constants/typography';
import {
  formatDuration,
  formatTime,
  formatDateAr,
  getDrivingStatusLabel,
  getDrivingStatusColor,
  getSafetyScoreColor,
} from '@/utils/trip-utils';
import { useAuth } from '@/context/AuthContext';
import { TripsService, TripDetailsResponse } from '@/services/trips.service';
import MapSurface from '@/components/map-surface';

const DEEP_TEAL = '#142627';
const FROST_CARD = 'rgba(228, 238, 236, 0.14)';
const FROST_PILL = 'rgba(235, 244, 242, 0.18)';
const FROST_BORDER = 'rgba(255, 255, 255, 0.16)';

export default function TripDetailsScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isCompact = width < 370;
  const horizontalPadding = isCompact ? spacing.sm + 4 : spacing.md;
  const contentWidth = Math.max(0, Math.min(width, 720) - horizontalPadding * 2);
  const statCellWidth = (contentWidth - spacing.sm) / 2;
  const mapHeight = Math.min(280, Math.max(168, contentWidth * 0.56));

  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const router = useRouter();
  const { token } = useAuth();

  const [dbTrip, setDbTrip] = useState<TripDetailsResponse['trip'] | null>(null);
  const [resolvedKey, setResolvedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [contentOpacity] = useState(() => new Animated.Value(0));
  const [contentTranslateY] = useState(() => new Animated.Value(16));

  const requestKey = `${tripId ?? ''}|${token ?? ''}`;
  const loading = Boolean(tripId && token && resolvedKey !== requestKey);

  // Fetch trip and its GPS points (from trip_points table) from database
  useEffect(() => {
    if (!tripId || !token) {
      return;
    }

    let cancelled = false;

    TripsService.getTripDetails(tripId, token)
      .then((data) => {
        if (cancelled) return;
        setDbTrip(data);
        setError(null);
        setResolvedKey(requestKey);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : String(err);
        console.warn('Failed to fetch trip from database:', message);
        const mock = MOCK_TRIPS.find((t) => t.id === tripId);
        setDbTrip(null);
        setError(mock ? null : 'تعذر استيراد بيانات الرحلة من قاعدة البيانات');
        setResolvedKey(requestKey);
      });

    return () => {
      cancelled = true;
    };
  }, [tripId, token, requestKey]);

  useEffect(() => {
    if (loading) return;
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
  }, [loading, contentOpacity, contentTranslateY]);

  const points = useMemo(() => dbTrip?.points || [], [dbTrip]);

  const trip = useMemo(() => {
    if (dbTrip) {
      const p = dbTrip.points || [];
      const originName =
        p.length > 0
          ? `${p[0].latitude.toFixed(4)}, ${p[0].longitude.toFixed(4)}`
          : 'نقطة الانطلاق';
      const destName =
        p.length > 0
          ? `${p[p.length - 1].latitude.toFixed(4)}, ${p[p.length - 1].longitude.toFixed(4)}`
          : 'نقطة الوصول';
      const score = Number(dbTrip.drivingScore ?? 85);

      return {
        id: dbTrip.id,
        date: new Date(dbTrip.startedAt),
        endedDate: dbTrip.endedAt ? new Date(dbTrip.endedAt) : null,
        origin: { name: originName, address: 'بداية مسار القيادة' },
        destination: { name: destName, address: 'نهاية مسار القيادة' },
        distanceKm: Number(dbTrip.distanceKm ?? 0),
        durationMinutes: Number(dbTrip.durationMin ?? 0),
        averageSpeedKmh: Number(dbTrip.avgSpeed ?? 0),
        maxSpeedKmh: Number(dbTrip.maxSpeed ?? 0),
        safetyScore: score,
        drivingStatus: (score >= 90 ? 'excellent' : score >= 75 ? 'safe' : 'caution') as
          | 'excellent'
          | 'safe'
          | 'caution',
        speedWarnings: Number(dbTrip.speedViolations ?? 0),
        camerasEncountered: 0,
        roadEvents: 0,
        pointsCount: p.length,
      };
    }

    const mock = MOCK_TRIPS.find((t) => t.id === tripId) || MOCK_TRIPS[0];
    return {
      ...mock,
      endedDate: null,
      pointsCount: 0,
    };
  }, [dbTrip, tripId]);

  const routeGeometry = useMemo(() => {
    if (points.length < 2) return undefined;
    return points.map((pt) => ({
      latitude: pt.latitude,
      longitude: pt.longitude,
    }));
  }, [points]);

  if (loading) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.loaderContainer}>
          <View style={styles.loaderCard}>
            <ActivityIndicator size="large" color={colors.white} />
          </View>
          <Text style={styles.loaderText}>جاري استيراد نقاط الرحلة من قاعدة البيانات...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (error && !trip) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.notFound}>
          <Ionicons name="alert-circle-outline" size={56} color={colors.error} />
          <Text style={styles.notFoundText}>{error}</Text>
          <Pressable
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressedSoft]}
          >
            <Text style={styles.backBtnText}>رجوع</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const statusColor = getDrivingStatusColor(trip.drivingStatus);
  const scoreColor = getSafetyScoreColor(trip.safetyScore);
  const bottomPadding = Math.max(insets.bottom, 12) + 28;

  const handleReplay = () => {
    Alert.alert(
      'مسار الرحلة المستورد 🗺️',
      `تم تسجيل ${points.length} نقطة تتبع في جدول trip_points على قاعدة البيانات.\nالمسافة: ${trip.distanceKm} كم\nالمدة: ${trip.durationMinutes} دقيقة`,
      [{ text: 'حسناً' }]
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {/* Header */}
      <View style={[styles.header, { paddingHorizontal: horizontalPadding }]}>
        <Pressable
          onPress={() => router.back()}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressedSoft]}
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-forward" size={22} color={colors.white} />
        </Pressable>
        <View style={styles.headerText}>
          <Text style={styles.headerTitle}>تفاصيل الرحلة</Text>
          <Text style={styles.headerSub}>
            {formatDateAr(trip.date)} - {formatTime(trip.date)}
          </Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingHorizontal: horizontalPadding,
            paddingBottom: bottomPadding,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View
          style={{
            opacity: contentOpacity,
            transform: [{ translateY: contentTranslateY }],
          }}
        >
          {/* Real Map Surface rendered from trip_points */}
          {points.length >= 2 ? (
            <View style={[styles.mapContainer, { height: mapHeight }]}>
              <MapSurface
                startLocation={{
                  id: 'start-point',
                  name: 'نقطة الانطلاق',
                  nameAr: 'نقطة الانطلاق',
                  nameEn: 'Start Point',
                  latitude: points[0].latitude,
                  longitude: points[0].longitude,
                }}
                destination={{
                  id: 'dest-point',
                  name: 'نقطة الوصول',
                  nameAr: 'نقطة الوصول',
                  nameEn: 'Destination',
                  latitude: points[points.length - 1].latitude,
                  longitude: points[points.length - 1].longitude,
                }}
                routeGeometry={routeGeometry}
              />
              <View style={styles.mapLabel}>
                <Ionicons name="location" size={13} color="#DCEAE8" />
                <Text style={styles.mapLabelText}>
                  {points.length} نقطة مسار (جدول trip_points)
                </Text>
              </View>
            </View>
          ) : (
            <View style={[styles.mapPlaceholder, { height: mapHeight }]}>
              <View style={[styles.mapPin, { top: '50%', left: '50%' }]}>
                <View style={[styles.pinDot, { backgroundColor: statusColor }]} />
              </View>
              <View style={styles.mapLabel}>
                <Ionicons name="map" size={13} color="#DCEAE8" />
                <Text style={styles.mapLabelText}>
                  {points.length === 1 ? 'نقطة GPS واحدة في قاعدة البيانات' : 'معاينة المسار'}
                </Text>
              </View>
            </View>
          )}

          {/* Route Summary */}
          <View style={styles.routeCard}>
            <View style={styles.routeRow}>
              <View style={styles.routeIconCol}>
                <View style={styles.routeOriginDot} />
              </View>
              <View style={styles.routeTextCol}>
                <Text style={styles.routePointLabel}>نقطة الانطلاق</Text>
                <Text style={styles.routePointName}>{trip.origin.name}</Text>
                <Text style={styles.routePointAddress}>{formatTime(trip.date)}</Text>
              </View>
            </View>

            <View style={styles.routeConnector}>
              <View style={styles.routeConnectorLine} />
              <View style={styles.routeConnectorBadge}>
                <Text style={styles.routeConnectorText}>
                  {trip.distanceKm} كم · {formatDuration(trip.durationMinutes)}
                </Text>
              </View>
              <View style={styles.routeConnectorLine} />
            </View>

            <View style={styles.routeRow}>
              <View style={styles.routeIconCol}>
                <View style={[styles.routeDestDot, { backgroundColor: statusColor }]} />
              </View>
              <View style={styles.routeTextCol}>
                <Text style={styles.routePointLabel}>نقطة الوصول</Text>
                <Text style={styles.routePointName}>{trip.destination.name}</Text>
                <Text style={styles.routePointAddress}>
                  {trip.endedDate ? formatTime(trip.endedDate) : 'تم الوصول'}
                </Text>
              </View>
            </View>
          </View>

          {/* Safety Score Banner */}
          <View style={[styles.scoreBanner, { borderColor: `${scoreColor}88` }]}>
            <View style={styles.scoreBannerLeft}>
              <Text style={[styles.scoreBannerNumber, { color: scoreColor }]}>
                {trip.safetyScore}
              </Text>
              <Text style={styles.scoreBannerLabel}>/ 100</Text>
            </View>
            <View style={styles.scoreBannerRight}>
              <Text style={styles.scoreBannerTitle}>مؤشر القيادة الآمنة</Text>
              <View style={[styles.statusPill, { backgroundColor: `${statusColor}24` }]}>
                <Text style={[styles.statusPillText, { color: statusColor }]}>
                  {getDrivingStatusLabel(trip.drivingStatus)}
                </Text>
              </View>
            </View>
          </View>

          {/* Stats Grid */}
          <Text style={styles.sectionTitle}>إحصائيات الرحلة (من قاعدة البيانات)</Text>
          <View style={styles.statsGrid}>
            <StatCell
              width={statCellWidth}
              icon="speedometer"
              label="متوسط السرعة"
              value={`${trip.averageSpeedKmh} كم/س`}
              color={colors.primary}
            />
            <StatCell
              width={statCellWidth}
              icon="flash"
              label="أقصى سرعة"
              value={`${trip.maxSpeedKmh} كم/س`}
              color={colors.error}
            />
            <StatCell
              width={statCellWidth}
              icon="time"
              label="مدة الرحلة"
              value={formatDuration(trip.durationMinutes)}
              color={colors.info}
            />
            <StatCell
              width={statCellWidth}
              icon="trail-sign"
              label="المسافة"
              value={`${trip.distanceKm} كم`}
              color={colors.success}
            />
          </View>

          {/* Events Section */}
          <Text style={styles.sectionTitle}>بيانات التتبع ونقاط الـ GPS</Text>
          <View style={styles.eventsCard}>
            <EventRow
              icon="location"
              label="نقاط الـ GPS المسجلة (trip_points)"
              value={trip.pointsCount}
              color={colors.primary}
            />
            <EventRow
              icon="warning"
              label="مخالفات السرعة المسجلة"
              value={trip.speedWarnings}
              color={trip.speedWarnings === 0 ? colors.success : colors.warning}
              isLast
            />
          </View>

          {/* Replay Button */}
          <Pressable
            onPress={handleReplay}
            style={({ pressed }) => [styles.replayBtn, pressed && styles.replayBtnPressed]}
          >
            <Ionicons
              name="information-circle"
              size={22}
              color={colors.white}
              style={{ marginLeft: spacing.xs }}
            />
            <Text style={styles.replayBtnText}>تفاصيل التتبع ونقاط المسار</Text>
          </Pressable>
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

function StatCell({
  width,
  icon,
  label,
  value,
  color,
}: {
  width: number;
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  color: string;
}) {
  return (
    <View style={[statStyles.cell, { width }]}>
      <View style={[statStyles.iconBox, { backgroundColor: `${color}22` }]}>
        <Ionicons name={icon} size={20} color={color} />
      </View>
      <Text style={statStyles.value}>{value}</Text>
      <Text style={statStyles.label}>{label}</Text>
    </View>
  );
}

function EventRow({
  icon,
  label,
  value,
  color,
  isLast = false,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: number;
  color: string;
  isLast?: boolean;
}) {
  return (
    <View style={[eventStyles.row, isLast && eventStyles.rowLast]}>
      <View style={[eventStyles.iconBox, { backgroundColor: `${color}22` }]}>
        <Ionicons name={icon} size={18} color={color} />
      </View>
      <Text style={eventStyles.label}>{label}</Text>
      <Text style={[eventStyles.value, { color }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: DEEP_TEAL,
  },
  loaderContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.xl,
  },
  loaderCard: {
    width: 72,
    height: 72,
    borderRadius: 22,
    backgroundColor: FROST_CARD,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loaderText: {
    ...typography.bodyMedium,
    color: '#DCEAE8',
    textAlign: 'center',
  },
  notFound: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.lg,
  },
  notFoundText: {
    ...typography.heading3,
    color: colors.white,
    textAlign: 'center',
  },
  backBtn: {
    marginTop: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    backgroundColor: FROST_PILL,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    borderRadius: 14,
  },
  backBtnText: {
    color: colors.white,
    fontWeight: '700',
  },
  header: {
    backgroundColor: '#172A2B',
    paddingVertical: spacing.md,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: spacing.md,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: FROST_PILL,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
    alignItems: 'flex-end',
  },
  headerTitle: {
    ...typography.heading3,
    color: colors.white,
    fontWeight: '800',
  },
  headerSub: {
    ...typography.caption,
    color: '#DCEAE8',
    marginTop: 2,
  },
  content: {
    paddingTop: spacing.md,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  mapContainer: {
    borderRadius: 22,
    marginBottom: spacing.md,
    overflow: 'hidden',
    position: 'relative',
    borderWidth: 1,
    borderColor: FROST_BORDER,
  },
  mapPlaceholder: {
    backgroundColor: '#101F20',
    borderRadius: 22,
    marginBottom: spacing.md,
    overflow: 'hidden',
    position: 'relative',
    borderWidth: 1,
    borderColor: FROST_BORDER,
  },
  mapPin: {
    position: 'absolute',
    alignItems: 'center',
    marginLeft: -7,
    marginTop: -7,
  },
  pinDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2.5,
    borderColor: colors.white,
  },
  mapLabel: {
    position: 'absolute',
    bottom: spacing.sm,
    right: spacing.sm,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    backgroundColor: 'rgba(23, 42, 43, 0.88)',
    borderWidth: 1,
    borderColor: FROST_BORDER,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: 10,
    gap: 4,
  },
  mapLabelText: {
    color: '#DCEAE8',
    fontSize: 10,
    fontWeight: '600',
  },
  routeCard: {
    backgroundColor: FROST_CARD,
    borderRadius: 22,
    padding: spacing.md + 2,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: FROST_BORDER,
  },
  routeRow: {
    flexDirection: 'row-reverse',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  routeIconCol: {
    alignItems: 'center',
    paddingTop: 5,
  },
  routeOriginDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#DCEAE8',
    borderWidth: 2,
    borderColor: DEEP_TEAL,
  },
  routeDestDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  routeTextCol: {
    flex: 1,
    alignItems: 'flex-end',
  },
  routePointLabel: {
    fontSize: 10,
    color: '#DCEAE8',
    fontWeight: '700',
    marginBottom: 2,
  },
  routePointName: {
    ...typography.bodyMedium,
    color: colors.white,
    fontWeight: '700',
  },
  routePointAddress: {
    ...typography.caption,
    color: 'rgba(220, 234, 232, 0.72)',
    marginTop: 2,
  },
  routeConnector: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    marginVertical: spacing.sm,
    paddingRight: 5,
  },
  routeConnectorLine: {
    flex: 1,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  routeConnectorBadge: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 4,
    backgroundColor: FROST_PILL,
    borderRadius: 999,
    marginHorizontal: spacing.sm,
    borderWidth: 1,
    borderColor: FROST_BORDER,
  },
  routeConnectorText: {
    fontSize: 10,
    color: colors.white,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  scoreBanner: {
    backgroundColor: FROST_CARD,
    borderRadius: 22,
    padding: spacing.md + 2,
    marginBottom: spacing.md,
    borderWidth: 1.5,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  scoreBannerLeft: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  scoreBannerNumber: {
    fontSize: 42,
    fontWeight: '900',
    lineHeight: 46,
    fontVariant: ['tabular-nums'],
  },
  scoreBannerLabel: {
    ...typography.bodyMedium,
    color: '#DCEAE8',
    marginBottom: 4,
    marginLeft: 4,
    fontWeight: '600',
  },
  scoreBannerRight: {
    alignItems: 'flex-end',
    flex: 1,
  },
  scoreBannerTitle: {
    ...typography.bodyMedium,
    color: colors.white,
    fontWeight: '700',
    textAlign: 'right',
    marginBottom: spacing.xs,
  },
  statusPill: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  sectionTitle: {
    ...typography.bodyMedium,
    color: colors.white,
    fontWeight: '700',
    textAlign: 'right',
    marginBottom: spacing.sm,
    marginTop: spacing.xs,
  },
  statsGrid: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  eventsCard: {
    backgroundColor: FROST_CARD,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    overflow: 'hidden',
    marginBottom: spacing.lg,
  },
  replayBtn: {
    height: 54,
    backgroundColor: FROST_PILL,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.26)',
    borderRadius: 18,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  replayBtnPressed: {
    opacity: 0.82,
  },
  replayBtnText: {
    color: colors.white,
    ...typography.bodyMedium,
    fontWeight: '700',
  },
  pressedSoft: {
    opacity: 0.8,
  },
});

const statStyles = StyleSheet.create({
  cell: {
    backgroundColor: FROST_CARD,
    borderRadius: 18,
    padding: spacing.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: FROST_BORDER,
    gap: 4,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  value: {
    ...typography.bodyMedium,
    color: colors.white,
    fontWeight: '800',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  label: {
    fontSize: 10,
    color: '#DCEAE8',
    fontWeight: '600',
    textAlign: 'center',
  },
});

const eventStyles = StyleSheet.create({
  row: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md + 2,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  rowLast: {
    borderBottomWidth: 0,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    flex: 1,
    ...typography.bodyMedium,
    color: colors.white,
    textAlign: 'right',
    fontWeight: '600',
  },
  value: {
    fontSize: 20,
    fontWeight: '900',
    minWidth: 28,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
});