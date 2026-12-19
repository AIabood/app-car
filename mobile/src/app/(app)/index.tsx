/**
 * MapScreen — Place search and start/destination selection.
 * Frosted Dark redesign aligned with the rest of AppCar.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@/constants/colors';
import { spacing } from '@/constants/spacing';
import { typography } from '@/constants/typography';
import MapSurface from '@/components/map-surface';
import { RoutePlanningHeader } from '@/components/map/RoutePlanningHeader';
import { RouteInfoSheet } from '@/components/map/RouteInfoSheet';
import { LocationSearchModal } from '@/components/map/LocationSearchModal';
import { MapControls } from '@/components/map/MapControls';
import { useNavigation } from '@/context/NavigationContext';
import { AppLocation, LocationSelectionMode } from '@/types/navigation';
import {
  NEARBY_CATEGORY_LABELS,
  NearbyCategory,
  NearbyPlace,
  formatNearbyDistance,
  getNearbyPlaces,
  toAppLocation,
} from '@/services/nearby-places.service';
import { TripsService } from '@/services/trips.service';
import { useAuth } from '@/context/AuthContext';

const DEEP_TEAL = '#142627';
const FROST_PANEL = 'rgba(20, 38, 39, 0.92)';
const FROST_CARD = 'rgba(228, 238, 236, 0.14)';
const FROST_PILL = 'rgba(235, 244, 242, 0.22)';
const FROST_BORDER = 'rgba(255, 255, 255, 0.18)';

const NEARBY_CATEGORIES: { key: NearbyCategory; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'cafe', icon: 'cafe' },
  { key: 'restaurant', icon: 'restaurant' },
  { key: 'fuel', icon: 'car' },
  { key: 'parking', icon: 'car-sport' },
  { key: 'shopping', icon: 'bag' },
  { key: 'pharmacy', icon: 'medkit' },
];

export default function MapScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { token } = useAuth();
  const {
    currentGpsLocation,
    startLocation,
    destination,
    routeInfo,
    isLoadingRoute,
    nearbyCameras,
    cameraDataStatus,
    recenterTrigger,
    isNavigating,
    currentTripId,
    setStartLocation,
    setDestination,
    swapLocations,
    clearRoute,
    triggerRecenter,
    refreshGpsLocation,
    resetStartToGps,
    isLoadingLocation,
    startNavigation,
    startGpsTracking,
  } = useNavigation();

  // Guard: prevents double-tap or re-render from initiating a second trip
  const isStartingDriveRef = useRef(false);
  const [isStartingDrive, setIsStartingDrive] = useState(false);
  const [isWaitingForUpdatedRoute, setIsWaitingForUpdatedRoute] = useState(false);

  const [modalVisible, setModalVisible] = useState(false);
  const [selectionMode, setSelectionMode] = useState<LocationSelectionMode>('DESTINATION');
  const [focusNonce, setFocusNonce] = useState(0);
  const [zoomInNonce, setZoomInNonce] = useState(0);
  const [zoomOutNonce, setZoomOutNonce] = useState(0);
  const [nearbyCategory, setNearbyCategory] = useState<NearbyCategory>('cafe');
  const [nearbyPlaces, setNearbyPlaces] = useState<NearbyPlace[]>([]);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyError, setNearbyError] = useState<string | null>(null);
  const [nearbyExpanded, setNearbyExpanded] = useState(false);
  const lastNearbyFetchRef = useRef<{
    category: NearbyCategory;
    latitude: number;
    longitude: number;
  } | null>(null);

  const hasRealGpsLocation = Boolean(currentGpsLocation?.isGps);

  useEffect(() => {
    if (!hasRealGpsLocation) {
      return;
    }

    const latitude = currentGpsLocation.latitude;
    const longitude = currentGpsLocation.longitude;
    const previous = lastNearbyFetchRef.current;

    const shouldFetch =
      !previous ||
      previous.category !== nearbyCategory ||
      Math.abs(previous.latitude - latitude) > 0.003 ||
      Math.abs(previous.longitude - longitude) > 0.003;

    if (!shouldFetch) {
      return;
    }

    const controller = new AbortController();
    const fetchNearby = async () => {
      setNearbyLoading(true);
      setNearbyError(null);
      try {
        const results = await getNearbyPlaces(latitude, longitude, nearbyCategory, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) {
          return;
        }
        setNearbyPlaces(results);
        lastNearbyFetchRef.current = { category: nearbyCategory, latitude, longitude };
      } catch (err: unknown) {
        if (!controller.signal.aborted) {
          setNearbyError('تعذر جلب الأماكن القريبة');
          console.warn('[Nearby] Fetch error:', err);
        }
      } finally {
        if (!controller.signal.aborted) {
          setNearbyLoading(false);
        }
      }
    };

    void fetchNearby();
    return () => controller.abort();
  }, [currentGpsLocation, hasRealGpsLocation, nearbyCategory]);

  const handleLocateMe = async () => {
    const loc = await refreshGpsLocation();
    if (loc) {
      setStartLocation(loc);
    } else {
      resetStartToGps();
    }
    triggerRecenter();
  };

  const openLocationSearch = (mode: LocationSelectionMode) => {
    setSelectionMode(mode);
    setModalVisible(true);
  };

  const handleSelectLocationFromModal = (location: AppLocation) => {
    if (selectionMode === 'START') {
      setStartLocation(location);
    } else {
      setDestination(location);
    }
    setFocusNonce((prev) => prev + 1);
  };

  const handleNearbyPlacePress = (place: NearbyPlace) => {
    const location = toAppLocation(place);
    setDestination(location);
    setFocusNonce((prev) => prev + 1);
  };

  const startDriveSession = useCallback(async () => {
    try {
      if (!token) {
        Alert.alert('خطأ', 'يرجى تسجيل الدخول أولاً');
        return;
      }

      const trip = await TripsService.createTrip(
        { startedAt: new Date().toISOString() },
        token
      );
      startNavigation(trip.id);
      await startGpsTracking();
      router.navigate('/(app)/drive');
    } catch (err) {
      console.error('[Drive] Failed to start drive:', err);
      Alert.alert('خطأ', 'فشل إنشاء الرحلة. يرجى المحاولة مجدداً.');
    } finally {
      isStartingDriveRef.current = false;
      setIsStartingDrive(false);
      setIsWaitingForUpdatedRoute(false);
    }
  }, [token, startNavigation, startGpsTracking, router]);

  useEffect(() => {
    if (!isWaitingForUpdatedRoute || isLoadingRoute) return;

    if (routeInfo?.start.latitude === startLocation.latitude &&
      routeInfo.start.longitude === startLocation.longitude) {
      const startTimeout = setTimeout(() => {
        void startDriveSession();
      }, 0);
      return () => clearTimeout(startTimeout);
    }

    if (!routeInfo) {
      const failureTimeout = setTimeout(() => {
        isStartingDriveRef.current = false;
        setIsStartingDrive(false);
        setIsWaitingForUpdatedRoute(false);
        Alert.alert('تعذر تحديث المسار', 'لم نتمكن من تجهيز المسار من موقعك الحالي. حاول مرة أخرى.');
      }, 0);
      return () => clearTimeout(failureTimeout);
    }
  }, [
    isWaitingForUpdatedRoute,
    isLoadingRoute,
    routeInfo,
    startLocation.latitude,
    startLocation.longitude,
    startDriveSession,
  ]);

  const handleStartDrive = async () => {
    if (!startLocation || !destination) return;
    if (isLoadingRoute) {
      Alert.alert('انتظر قليلاً', 'يتم تحديث المسار، حاول بدء القيادة بعد اكتماله.');
      return;
    }
    if (isStartingDriveRef.current) {
      console.warn('[Drive] handleStartDrive called while previous start is still in progress – ignored.');
      return;
    }
    if (isNavigating && currentTripId) {
      console.warn('[Drive] handleStartDrive called but navigation already active – redirecting.');
      router.navigate('/(app)/drive');
      return;
    }
    if (!token) {
      Alert.alert('خطأ', 'يرجى تسجيل الدخول أولاً');
      return;
    }

    isStartingDriveRef.current = true;
    setIsStartingDrive(true);

    if (!currentGpsLocation.isGps) {
      const gpsLocation = await refreshGpsLocation();
      if (!gpsLocation) {
        isStartingDriveRef.current = false;
        setIsStartingDrive(false);
        return;
      }

      if (startLocation.id === 'gps_default') {
        setStartLocation(gpsLocation);
        setIsWaitingForUpdatedRoute(true);
        return;
      }
    }

    await startDriveSession();
  };

  const bottomPanelPadding = Math.max(insets.bottom, 12) + 8;

  return (
    <View style={styles.container}>
      <MapSurface
        startLocation={startLocation}
        destination={destination}
        routeGeometry={routeInfo?.routeGeometry}
        trafficCameras={nearbyCameras}
        recenterTrigger={recenterTrigger}
        focusNonce={focusNonce}
        zoomInNonce={zoomInNonce}
        zoomOutNonce={zoomOutNonce}
      />

      <RoutePlanningHeader
        startLocation={startLocation}
        destination={destination}
        onChangeStartPress={() => openLocationSearch('START')}
        onDestinationPress={() => openLocationSearch('DESTINATION')}
        onSwapPress={() => {
          swapLocations();
          setFocusNonce((prev) => prev + 1);
        }}
        onClearPress={() => {
          clearRoute();
          setFocusNonce((prev) => prev + 1);
        }}
      />

      <View
        style={[
          styles.floatingControls,
          routeInfo ? styles.floatingControlsWithRoute : styles.floatingControlsDefault,
        ]}
      >
        <MapControls
          onZoomIn={() => setZoomInNonce((n) => n + 1)}
          onZoomOut={() => setZoomOutNonce((n) => n + 1)}
          onLocateMe={handleLocateMe}
          isLoadingLocation={isLoadingLocation}
        />
      </View>

      {routeInfo ? (
        <RouteInfoSheet
          routeInfo={routeInfo}
          isLoadingRoute={isLoadingRoute || isStartingDrive}
          cameras={nearbyCameras}
          cameraDataStatus={cameraDataStatus}
          onStartDrive={handleStartDrive}
          onCancel={clearRoute}
        />
      ) : (
        <View
          style={[
            styles.welcomePanelContainer,
            { paddingBottom: bottomPanelPadding },
          ]}
        >
          <View style={styles.welcomeCard}>
            <Pressable
              onPress={() => openLocationSearch('DESTINATION')}
              style={({ pressed }) => [styles.searchButton, pressed && styles.pressed]}
            >
              <View style={styles.searchIconBadge}>
                <Ionicons name="search" size={17} color="#DCEAE8" />
              </View>
              <Text style={styles.searchButtonText}>ابحث عن مكان أو عنوان</Text>
              <Ionicons
                name="chevron-back"
                size={16}
                color="rgba(220, 234, 232, 0.65)"
              />
            </Pressable>

            {hasRealGpsLocation && (
              <View style={styles.minimalNearbyCard}>
                <Pressable
                  onPress={() => setNearbyExpanded((prev) => !prev)}
                  style={styles.nearbyHeader}
                >
                  <Ionicons
                    name="chevron-down"
                    size={18}
                    color="#DCEAE8"
                    style={nearbyExpanded && styles.chevronRotated}
                  />
                  <Text style={styles.nearbyHeaderText}>أماكن قريبة</Text>
                </Pressable>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.categoryScroll}
                  style={styles.categoryScrollContainer}
                >
                  {NEARBY_CATEGORIES.map((category) => {
                    const isActive = category.key === nearbyCategory;
                    return (
                      <Pressable
                        key={category.key}
                        onPress={() => setNearbyCategory(category.key)}
                        style={({ pressed }) => [
                          styles.categoryChip,
                          isActive && styles.categoryChipActive,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Ionicons
                          name={category.icon}
                          size={14}
                          color={isActive ? colors.white : '#DCEAE8'}
                        />
                        <Text
                          style={[
                            styles.categoryChipText,
                            isActive && styles.categoryChipTextActive,
                          ]}
                        >
                          {NEARBY_CATEGORY_LABELS[category.key]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {nearbyExpanded && (
                  <View style={styles.expandedContent}>
                    {nearbyLoading ? (
                      <View style={styles.miniStateBlock}>
                        <ActivityIndicator color={colors.white} size="small" />
                        <Text style={styles.miniStateText}>جاري البحث...</Text>
                      </View>
                    ) : nearbyError ? (
                      <View style={styles.miniStateBlock}>
                        <Text style={styles.miniStateText}>{nearbyError}</Text>
                      </View>
                    ) : nearbyPlaces.length === 0 ? (
                      <View style={styles.miniStateBlock}>
                        <Text style={styles.miniStateText}>لا توجد أماكن</Text>
                      </View>
                    ) : (
                      <ScrollView
                        style={styles.placeListScroll}
                        nestedScrollEnabled
                        showsVerticalScrollIndicator={false}
                        scrollEventThrottle={16}
                      >
                        {nearbyPlaces.map((place) => (
                          <Pressable
                            key={place.id}
                            onPress={() => handleNearbyPlacePress(place)}
                            style={({ pressed }) => [
                              styles.compactPlaceRow,
                              pressed && styles.pressed,
                            ]}
                          >
                            <View style={styles.compactPlaceContent}>
                              <Text style={styles.compactPlaceName} numberOfLines={1}>
                                {place.name}
                              </Text>
                              <Text style={styles.compactPlaceDistance}>
                                {formatNearbyDistance(place.distanceMeters)}
                              </Text>
                            </View>
                            <Ionicons
                              name="chevron-back"
                              size={16}
                              color="rgba(220, 234, 232, 0.55)"
                            />
                          </Pressable>
                        ))}
                      </ScrollView>
                    )}
                  </View>
                )}
              </View>
            )}
          </View>
        </View>
      )}

      <LocationSearchModal
        visible={modalVisible}
        selectionMode={selectionMode}
        currentGpsLocation={currentGpsLocation}
        onClose={() => setModalVisible(false)}
        onSelect={handleSelectLocationFromModal}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DEEP_TEAL,
  },
  floatingControls: {
    position: 'absolute',
    right: spacing.md,
    zIndex: 90,
  },
  floatingControlsDefault: {
    bottom: 228,
  },
  floatingControlsWithRoute: {
    top: 175,
  },
  welcomePanelContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: spacing.md,
    zIndex: 95,
    maxHeight: '44%',
  },
  welcomeCard: {
    backgroundColor: FROST_PANEL,
    borderRadius: 24,
    padding: spacing.sm + 4,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    gap: spacing.sm,
  },
  searchButton: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: FROST_CARD,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    borderRadius: 16,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
  },
  searchIconBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: FROST_PILL,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchButtonText: {
    flex: 1,
    textAlign: 'right',
    marginHorizontal: spacing.sm,
    ...typography.bodyMedium,
    fontWeight: '700',
    color: colors.white,
  },
  minimalNearbyCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm + 2,
  },
  nearbyHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  nearbyHeaderText: {
    ...typography.caption,
    color: '#DCEAE8',
    fontWeight: '700',
    marginRight: spacing.sm,
  },
  chevronRotated: {
    transform: [{ rotate: '180deg' }],
  },
  categoryScrollContainer: {
    maxHeight: 46,
  },
  categoryScroll: {
    paddingVertical: spacing.xs,
    gap: spacing.xs + 2,
  },
  categoryChip: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    backgroundColor: FROST_CARD,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs + 1,
  },
  categoryChipActive: {
    backgroundColor: FROST_PILL,
    borderColor: 'rgba(255, 255, 255, 0.34)',
  },
  categoryChipText: {
    fontSize: 11,
    color: '#DCEAE8',
    fontWeight: '700',
  },
  categoryChipTextActive: {
    color: colors.white,
  },
  expandedContent: {
    marginTop: spacing.xs + 2,
    maxHeight: 190,
  },
  placeListScroll: {
    maxHeight: 175,
  },
  compactPlaceRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: spacing.xs + 3,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  compactPlaceContent: {
    flex: 1,
    alignItems: 'flex-end',
  },
  compactPlaceName: {
    ...typography.caption,
    color: colors.white,
    fontWeight: '600',
    fontSize: 12,
  },
  compactPlaceDistance: {
    fontSize: 10,
    color: '#DCEAE8',
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  miniStateBlock: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  miniStateText: {
    ...typography.caption,
    color: '#DCEAE8',
    fontSize: 11,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.78,
  },
});