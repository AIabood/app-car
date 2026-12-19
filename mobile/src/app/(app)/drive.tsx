/**
 * Driving Mode Screen (/drive)
 *
 * Dedicated live driving HUD interface with:
 * - Real-time vehicle speed display
 * - Dynamic Turn-by-Turn navigation instructions (from OSRM)
 * - Trip progress bar & live distance/ETA countdown
 * - Fullscreen OpenStreetMap tracking the car's geographic position
 * - Safe exit / End Drive action
 * - Trip logging to backend
 */

import React, { useCallback, useState, useEffect, useRef } from 'react';
import {
  Platform,
  StyleSheet,
  View,
  Text,
  Pressable,
  Alert,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@/constants/colors';
import { spacing } from '@/constants/spacing';
import { typography } from '@/constants/typography';
import MapSurface from '@/components/map-surface';
import { MapControls } from '@/components/map/MapControls';
import { useNavigation } from '@/context/NavigationContext';
import { CAMERA_CLOSE_WARNING_DISTANCE_M, CAMERA_EARLY_WARNING_DISTANCE_M, formatCameraDistance } from '@/services/traffic-camera.service';

export default function DriveScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const compactHud = height < 700 || width < 360;
  const topSafeSpace = Math.max(insets.top, Platform.OS === 'android' ? 24 : 0);
  const bottomSafeSpace = Math.max(insets.bottom, Platform.OS === 'android' ? 24 : 0);
  const {
    startLocation,
    destination,
    routeInfo,
    simulationLocation,
    isNavigating,
    navigationProgress,
    currentSpeed,
    currentHeading,
    currentTripId,
    currentInstruction,
    distanceToNextManeuver,
    navigationState,
    currentSpeedLimit,
    nearbyCameras,
    nextCamera,
    speedViolation,
    currentRouteIndex,
    remainingDistanceKm,
    remainingMinutes: navRemainingMinutes,
    endNavigation,
    stopGpsTracking,
    saveTripToBackend,
  } = useNavigation();

  const speed = currentSpeed;
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [isSaving, setIsSaving] = useState(false);
  const [zoomInNonce, setZoomInNonce] = useState(0);
  const [zoomOutNonce, setZoomOutNonce] = useState(0);
  const [recenterTrigger, setRecenterTrigger] = useState(0);
  const [mapFollowMode, setMapFollowMode] = useState(true);
  const [reEnableFollowNonce, setReEnableFollowNonce] = useState(0);
  
  // Track GPS points collected during drive
  const collectedPointsRef = useRef<{ lat: number; lng: number; speed: number }[]>([]);
  const startTimeRef = useRef<Date>(new Date());
  const isCompletingTripRef = useRef(false);

  // Safety: if this screen is reached without an active navigation session
  // (e.g. deep-link, hot-reload), navigate back to map.
  // This runs ONCE on mount only, so it never triggers mid-trip.
  useEffect(() => {
    if (!isNavigating || !currentTripId) {
      console.warn('[Drive] No active navigation session on mount – redirecting to map.');
      router.replace('/(app)');
      return;
    }
    // Initialise per-trip accumulators
    collectedPointsRef.current = [];
    startTimeRef.current = new Date();
    isCompletingTripRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cleanup: stop GPS watcher when this screen is truly unmounted.
  // Empty dependency array ensures this only fires on unmount, not on re-renders.
  useEffect(() => {
    return () => {
      stopGpsTracking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTripCompleted = useCallback(async () => {
    if (isCompletingTripRef.current) return;
    if (!currentTripId || !routeInfo) return;
    isCompletingTripRef.current = true;

    // Calculate statistics from real GPS points collected during drive
    const avgSpeed = collectedPointsRef.current.length > 0
      ? Math.round(collectedPointsRef.current.reduce((sum, p) => sum + p.speed, 0) / collectedPointsRef.current.length)
      : 0;
    const maxSpeed = collectedPointsRef.current.length > 0
      ? Math.max(...collectedPointsRef.current.map((p) => p.speed))
      : 0;
    const durationMin = Math.max(1, Math.round((Date.now() - startTimeRef.current.getTime()) / 60000));

    const tripStats = {
      distanceKm: parseFloat(routeInfo.distanceKm.toFixed(2)),
      durationMin,
      avgSpeed,
      maxSpeed,
      speedViolations: collectedPointsRef.current.filter((p) => p.speed > 80).length,
      drivingScore: Math.max(50, Math.min(100, 100 - collectedPointsRef.current.filter((p) => p.speed > 80).length * 2)),
    };

    console.log('[Drive] Trip completed with stats:', tripStats);
    
    setIsSaving(true);
    endNavigation();
    await stopGpsTracking();

    const savedTripId = await saveTripToBackend(tripStats);
    setIsSaving(false);

    if (savedTripId) {
      Alert.alert(
        'تم الوصول إلى وجهتك! 🎉',
        `تم إنهاء وحفظ الرحلة بنجاح\nالمسافة: ${tripStats.distanceKm} كم\nالوقت: ${tripStats.durationMin} دقيقة\nدرجة القيادة: ${tripStats.drivingScore}%`,
        [{ text: 'العودة للخريطة', onPress: () => router.back() }]
      );
    } else {
      Alert.alert(
        'تم الوصول إلى وجهتك! 🎉',
        'وصلت بالسلامة وتم إيقاف تتبع الموقع بنجاح.',
        [{ text: 'العودة للخريطة', onPress: () => router.back() }]
      );
    }
  }, [currentTripId, routeInfo, endNavigation, stopGpsTracking, saveTripToBackend, router]);

  const hasArrived = navigationProgress >= 1 || navigationState === 'ARRIVED';
  const distance = (remainingDistanceKm > 0 || navigationProgress > 0)
    ? remainingDistanceKm
    : (routeInfo?.distanceKm ?? 0);
  const remainingDistance = hasArrived ? 0 : parseFloat(Math.max(0, distance).toFixed(1));
  const remainingMinutes = hasArrived
    ? 0
    : (navRemainingMinutes > 0 || navigationProgress > 0)
      ? navRemainingMinutes
      : (routeInfo?.estimatedMinutes ?? 0);
  const arrivalDate = new Date(clockNow + (hasArrived ? 0 : remainingMinutes) * 60000);
  const arrivalTime = `${String(arrivalDate.getHours()).padStart(2, '0')}:${String(arrivalDate.getMinutes()).padStart(2, '0')}`;

  useEffect(() => {
    const clockInterval = setInterval(() => setClockNow(Date.now()), 15000);
    return () => clearInterval(clockInterval);
  }, []);

  useEffect(() => {
    if (!hasArrived) return;
    const completionTimeout = setTimeout(() => {
      void handleTripCompleted();
    }, 0);
    return () => clearTimeout(completionTimeout);
  }, [hasArrived, handleTripCompleted]);

  const handleEndDrivePress = () => {
    Alert.alert('إنهاء الرحلة', 'هل ترغب في إنهاء الرحلة وحفظها في قاعدة البيانات؟', [
      { text: 'متابعة القيادة', style: 'cancel' },
      {
        text: 'إنهاء وحفظ الرحلة',
        style: 'default',
        onPress: async () => {
          await handleTripCompleted();
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      {/* 1. Fullscreen Map Surface with active car tracker */}
      {startLocation && (
        <MapSurface
          startLocation={startLocation}
          destination={destination}
          routeGeometry={routeInfo?.routeGeometry}
          trafficCameras={nearbyCameras}
          simulationLocation={simulationLocation}
          heading={currentHeading}
          isNavigating={true}
          recenterTrigger={recenterTrigger}
          zoomInNonce={zoomInNonce}
          zoomOutNonce={zoomOutNonce}
          isDrivingCamera={true}
          currentRouteIndex={currentRouteIndex}
          onFollowModeDisabled={() => setMapFollowMode(false)}
          reEnableFollowNonce={reEnableFollowNonce}
        />
      )}

      {/* Floating Map Controls in Driving Mode */}
      <View
        style={[
          styles.driveMapControls,
          {
            top: topSafeSpace + (compactHud ? 116 : 148),
            right: Math.max(insets.right, spacing.lg),
          },
        ]}
        pointerEvents="box-none"
      >
        <MapControls
          onZoomIn={() => setZoomInNonce((n) => n + 1)}
          onZoomOut={() => setZoomOutNonce((n) => n + 1)}
          onLocateMe={() => {
            setMapFollowMode(true);
            setReEnableFollowNonce((n) => n + 1);
            setRecenterTrigger((n) => n + 1);
          }}
          isDriving={true}
        />
      </View>

      {/* Driving HUD */}
      <View
        style={[
          styles.hudOverlay,
          {
            paddingTop: topSafeSpace + spacing.sm,
            paddingBottom: bottomSafeSpace + spacing.xs,
            paddingHorizontal: Math.max(insets.left, insets.right),
          },
        ]}
        pointerEvents="box-none"
      >
        <View style={styles.hudTopGroup}>
          <View style={styles.hudHeader}>
            <View style={styles.hudNavIconContainer}>
              <Ionicons
                name={navigationState === 'ARRIVED' ? 'checkmark' : 'navigate'}
                size={24}
                color="#6EE7B7"
              />
            </View>
            <View style={styles.hudInstructionTextContainer}>
              <View style={styles.instructionMetaRow}>
                <Text style={styles.instructionEyebrow}>
                  {navigationState === 'ARRIVED' ? 'وصلت إلى وجهتك' : 'توجيه مباشر'}
                </Text>
                <View style={styles.statusBadge}>
                  <View style={styles.greenDot} />
                  <Text style={styles.statusText}>
                    {isSaving ? 'جاري الحفظ' : 'GPS مباشر'}
                  </Text>
                </View>
              </View>
              <Text style={styles.hudInstructionTitle} numberOfLines={2}>
                {currentInstruction || 'تابع إلى وجهتك'}
              </Text>
              <View style={styles.hudInstructionSubtitleRow}>
                <Text style={styles.hudInstructionSubtitle}>
                  {distanceToNextManeuver > 0 && distanceToNextManeuver < 10000
                    ? `بعد ${distanceToNextManeuver < 1000 ? Math.round(distanceToNextManeuver) : (distanceToNextManeuver / 1000).toFixed(1)} ${distanceToNextManeuver < 1000 ? 'م' : 'كم'}`
                    : 'الوجهة'}
                </Text>
                <Text style={styles.hudInstructionSubtitleRight} numberOfLines={1}>
                  {destination?.nameAr || destination?.name || 'طريقك'}
                </Text>
              </View>
            </View>
          </View>

          {nextCamera && nextCamera.distanceMeters <= CAMERA_EARLY_WARNING_DISTANCE_M && (
            <View
              style={[
                styles.cameraWarningOverlay,
                nextCamera.distanceMeters <= CAMERA_CLOSE_WARNING_DISTANCE_M &&
                  styles.cameraWarningProminent,
              ]}
            >
              <Ionicons name="warning" size={20} color="#FCA5A5" />
              <View style={styles.cameraWarningText}>
                <Text style={styles.cameraWarningTitle}>كاميرا سرعة قريبة</Text>
                <Text style={styles.cameraWarningDistance}>
                  {formatCameraDistance(nextCamera.distanceMeters)}
                  {nextCamera.maxspeedKmh ? ` · الحد ${nextCamera.maxspeedKmh} كم/س` : ''}
                </Text>
              </View>
            </View>
          )}
        </View>

        <View
          style={[
            styles.speedWidgetContainer,
            {
              top: topSafeSpace + (compactHud ? 126 : 142),
              left: Math.max(insets.left, spacing.md),
            },
          ]}
          pointerEvents="box-none"
        >
          <View style={styles.speedWidgetRow}>
            <View style={[styles.speedometerCard, compactHud && styles.speedometerCardCompact]}>
              <Text style={styles.speedEyebrow}>السرعة</Text>
              <View style={styles.speedValueRow}>
            <Text style={styles.speedNumber}>{speed}</Text>
                <Text style={styles.speedLabel}>كم/س</Text>
              </View>
            </View>

            {(() => {
              const limit = currentSpeedLimit?.limitKmh ?? 60;
              const isOverspeeding = speedViolation || (limit > 0 && speed > limit);
              const isNearLimit = !isOverspeeding && limit > 0 && speed >= limit * 0.9;
              return (
                <View
                  style={[
                    styles.speedLimitBadge,
                    isNearLimit && styles.speedLimitNearLimit,
                    isOverspeeding && styles.speedLimitViolation,
                  ]}
                >
                  <Text style={styles.speedLimitEyebrow}>الحد</Text>
                  <Text
                    style={[
                      styles.speedLimitNumber,
                      isNearLimit && styles.speedLimitNumberNearLimit,
                      isOverspeeding && styles.speedLimitNumberViolation,
                    ]}
                  >
                    {limit}
                  </Text>
                  <Text
                    style={[
                      styles.speedLimitLabel,
                      isNearLimit && styles.speedLimitLabelNearLimit,
                      isOverspeeding && styles.speedLimitLabelViolation,
                    ]}
                  >
                    كم/س
                  </Text>
                </View>
              );
            })()}
          </View>

          {(speedViolation || (speed > (currentSpeedLimit?.limitKmh ?? 60))) && (
            <View style={styles.speedViolationWarning}>
              <Ionicons name="warning" size={14} color="#FCA5A5" />
              <Text style={styles.speedViolationText}>
                {speed} كم/س · الحد {currentSpeedLimit?.limitKmh ?? 60}
              </Text>
            </View>
          )}
        </View>

        <View style={styles.bottomSection} pointerEvents="box-none">
          {!mapFollowMode && (
            <Pressable
              style={({ pressed }) => [styles.recenterFollowButton, pressed && styles.pressed]}
              onPress={() => {
                setMapFollowMode(true);
                setReEnableFollowNonce((n) => n + 1);
                setRecenterTrigger((n) => n + 1);
              }}
            >
              <Ionicons name="locate" size={17} color="#D1FAE5" style={{ marginLeft: 6 }} />
              <Text style={styles.recenterFollowText}>إعادة التمركز</Text>
            </Pressable>
          )}

          <View style={[styles.hudBottomCard, compactHud && styles.hudBottomCardCompact]}>
            <View style={styles.destinationHeader}>
              <View style={styles.destinationIcon}>
                <Ionicons name="flag" size={18} color="#6EE7B7" />
              </View>
              <View style={styles.destinationText}>
                <Text style={styles.destinationEyebrow}>الوجهة</Text>
                <Text style={styles.destinationName} numberOfLines={1}>
                  {destination?.nameAr || destination?.name || 'وجهتك'}
                </Text>
              </View>
              <View style={styles.arrivalPill}>
                <Text style={styles.arrivalPillLabel}>الوصول</Text>
                <Text style={styles.arrivalPillTime}>{arrivalTime}</Text>
              </View>
            </View>

            <View style={styles.progressMetaRow}>
              <Text style={styles.progressLabel}>المسافة المتبقية</Text>
              <Text style={styles.progressPercent}>{remainingDistance} كم</Text>
            </View>
            <View style={styles.progressBarBg}>
              <View
                style={[
                  styles.progressBarFill,
                  { width: `${Math.min(100, Math.max(0, navigationProgress * 100))}%` },
                ]}
              />
            </View>

            <View style={styles.hudStatsRow}>
              <View style={styles.hudStatCol}>
                <Text style={styles.hudStatVal}>{remainingMinutes}</Text>
                <Text style={styles.hudStatLbl}>دقيقة متبقية</Text>
              </View>

              <View style={styles.statDivider} />

              <View style={styles.hudStatCol}>
                <Text style={styles.hudStatVal}>{remainingDistance}</Text>
                <Text style={styles.hudStatLbl}>كم متبقية</Text>
              </View>
            </View>

            <Pressable
              onPress={handleEndDrivePress}
              disabled={isSaving}
              style={({ pressed }) => [
                styles.endDriveButton,
                pressed && styles.pressed,
                isSaving && styles.endDriveButtonDisabled,
              ]}
            >
              {isSaving ? (
                <ActivityIndicator size="small" color={colors.white} style={{ marginLeft: 8 }} />
              ) : (
                <Ionicons name="stop-circle" size={20} color={colors.white} style={{ marginLeft: 8 }} />
              )}
              <Text style={styles.endDriveText}>
                {isSaving ? 'جاري الحفظ...' : 'إنهاء الرحلة'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B1516',
  },
  driveMapControls: {
    position: 'absolute',
    top: 150,
    zIndex: 220,
  },
  hudOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'space-between',
    zIndex: 200,
  },
  hudTopGroup: {
    marginHorizontal: spacing.md,
    gap: spacing.sm,
  },
  hudHeader: {
    backgroundColor: 'rgba(20, 38, 39, 0.96)',
    borderRadius: 22,
    padding: spacing.md,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    shadowColor: '#000000',
    shadowOpacity: 0.32,
    shadowRadius: 16,
    elevation: 9,
    gap: spacing.md,
  },
  hudNavIconContainer: {
    width: 46,
    height: 46,
    borderRadius: 16,
    backgroundColor: 'rgba(52, 211, 153, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(110, 231, 183, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hudInstructionTextContainer: {
    flex: 1,
    alignItems: 'flex-end',
  },
  instructionMetaRow: {
    width: '100%',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 5,
  },
  instructionEyebrow: {
    color: '#6EE7B7',
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'right',
  },
  hudInstructionTitle: {
    color: colors.white,
    ...typography.bodyMedium,
    fontWeight: '800',
    fontSize: 16,
    lineHeight: 23,
    textAlign: 'right',
  },
  hudInstructionSubtitle: {
    color: '#A7F3D0',
    ...typography.caption,
  },
  hudInstructionSubtitleRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
    marginTop: 5,
    gap: spacing.sm,
  },
  hudInstructionSubtitleRight: {
    flex: 1,
    color: 'rgba(220, 234, 232, 0.68)',
    ...typography.caption,
    fontSize: 11,
    textAlign: 'right',
  },
  statusBadge: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    backgroundColor: 'rgba(52, 211, 153, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(110, 231, 183, 0.2)',
    gap: 5,
  },
  greenDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#34D399',
  },
  statusText: {
    color: '#A7F3D0',
    fontSize: 10,
    fontWeight: '700',
  },
  speedWidgetContainer: {
    position: 'absolute',
    alignItems: 'flex-start',
    gap: spacing.xs,
    zIndex: 210,
  },
  speedWidgetRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: spacing.xs,
  },
  speedometerCard: {
    width: 92,
    height: 84,
    backgroundColor: 'rgba(20, 38, 39, 0.96)',
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: 'rgba(110, 231, 183, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.32,
    shadowRadius: 12,
    elevation: 7,
  },
  speedometerCardCompact: {
    width: 82,
    height: 76,
    borderRadius: 18,
  },
  speedEyebrow: {
    color: 'rgba(220, 234, 232, 0.62)',
    fontSize: 10,
    fontWeight: '600',
    marginBottom: 1,
  },
  speedValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  speedNumber: {
    color: colors.white,
    fontSize: 30,
    fontWeight: '800',
    lineHeight: 34,
    textAlign: 'center',
  },
  speedLabel: {
    color: '#6EE7B7',
    ...typography.caption,
    fontWeight: 'bold',
    fontSize: 9,
  },
  speedLimitBadge: {
    width: 64,
    height: 70,
    backgroundColor: 'rgba(20, 38, 39, 0.96)',
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 6,
  },
  speedLimitEyebrow: {
    color: 'rgba(220, 234, 232, 0.58)',
    fontSize: 9,
    fontWeight: '600',
  },
  speedLimitNearLimit: {
    borderColor: '#FCD34D',
    borderWidth: 2,
    shadowColor: '#FCD34D',
    shadowOpacity: 0.5,
    shadowRadius: 8,
  },
  speedLimitViolation: {
    borderColor: '#F87171',
    borderWidth: 2.5,
    backgroundColor: 'rgba(248, 113, 113, 0.12)',
    shadowColor: '#F87171',
    shadowOpacity: 0.65,
    shadowRadius: 10,
    elevation: 6,
  },
  speedLimitNumber: {
    color: colors.white,
    fontWeight: '800',
    fontSize: 20,
    lineHeight: 24,
  },
  speedLimitNumberNearLimit: {
    color: '#FCD34D',
  },
  speedLimitNumberViolation: {
    color: '#FCA5A5',
  },
  speedLimitLabel: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontSize: 8,
    fontWeight: '700',
  },
  speedLimitLabelNearLimit: {
    color: '#FCD34D',
  },
  speedLimitLabelViolation: {
    color: '#FCA5A5',
  },
  speedViolationWarning: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    backgroundColor: 'rgba(127, 29, 29, 0.9)',
    borderRadius: 12,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: 'rgba(252, 165, 165, 0.4)',
  },
  speedViolationText: {
    color: '#FECACA',
    fontWeight: 'bold',
    fontSize: 10,
  },
  bottomSection: {
    marginHorizontal: spacing.md,
    gap: spacing.sm,
  },
  cameraWarningOverlay: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    backgroundColor: 'rgba(65, 27, 29, 0.95)',
    borderRadius: 16,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderColor: 'rgba(252, 165, 165, 0.35)',
    gap: spacing.sm,
    elevation: 6,
  },
  cameraWarningProminent: {
    borderColor: 'rgba(248, 113, 113, 0.8)',
    backgroundColor: 'rgba(80, 25, 28, 0.98)',
  },
  cameraWarningText: {
    flex: 1,
    alignItems: 'flex-end',
  },
  cameraWarningTitle: {
    color: '#FECACA',
    fontWeight: 'bold',
    fontSize: 12,
  },
  cameraWarningDistance: {
    color: 'rgba(254, 202, 202, 0.78)',
    fontSize: 10,
    marginTop: 2,
    textAlign: 'right',
  },
  recenterFollowButton: {
    alignSelf: 'center',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    backgroundColor: 'rgba(20, 38, 39, 0.96)',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(110, 231, 183, 0.32)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  recenterFollowText: {
    color: '#D1FAE5',
    fontWeight: '700',
    fontSize: 12,
  },
  hudBottomCard: {
    backgroundColor: 'rgba(20, 38, 39, 0.97)',
    borderRadius: 24,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    shadowColor: '#000000',
    shadowOpacity: 0.4,
    shadowRadius: 18,
    elevation: 10,
  },
  hudBottomCardCompact: {
    padding: spacing.sm + 2,
  },
  destinationHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  destinationIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: 'rgba(52, 211, 153, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(110, 231, 183, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  destinationText: {
    flex: 1,
    alignItems: 'flex-end',
  },
  destinationEyebrow: {
    color: 'rgba(220, 234, 232, 0.6)',
    fontSize: 10,
    fontWeight: '600',
  },
  destinationName: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'right',
    marginTop: 2,
  },
  arrivalPill: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderRadius: 13,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    minWidth: 64,
  },
  arrivalPillLabel: {
    color: 'rgba(220, 234, 232, 0.58)',
    fontSize: 9,
    fontWeight: '600',
  },
  arrivalPillTime: {
    color: '#A7F3D0',
    fontSize: 13,
    fontWeight: '800',
    marginTop: 1,
  },
  progressMetaRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  progressLabel: {
    color: 'rgba(220, 234, 232, 0.68)',
    fontSize: 10,
    fontWeight: '600',
  },
  progressPercent: {
    color: '#D1FAE5',
    fontSize: 11,
    fontWeight: '700',
  },
  progressBarBg: {
    height: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 999,
    width: '100%',
    marginBottom: spacing.md,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#34D399',
    borderRadius: 999,
  },
  hudStatsRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  hudStatCol: {
    flex: 1,
    alignItems: 'center',
  },
  hudStatVal: {
    color: colors.white,
    fontSize: 19,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  hudStatLbl: {
    color: 'rgba(220, 234, 232, 0.56)',
    fontSize: 9,
    fontWeight: '600',
    marginTop: 2,
  },
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  endDriveButton: {
    width: '100%',
    minHeight: 46,
    borderRadius: 15,
    backgroundColor: '#B93838',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 190, 190, 0.22)',
    gap: 6,
  },
  endDriveButtonDisabled: {
    opacity: 0.7,
  },
  endDriveText: {
    color: colors.white,
    ...typography.bodyMedium,
    fontWeight: 'bold',
    fontSize: 14,
  },
  pressed: {
    opacity: 0.78,
  },
});
