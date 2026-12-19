/**
 * LocationSearchModal
 * Real place search sheet for selecting Start or Destination — Frosted Dark redesign
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  Modal,
  Pressable,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@/constants/colors';
import { spacing } from '@/constants/spacing';
import { typography } from '@/constants/typography';
import {
  AppLocation,
  LocationSelectionMode,
  getLocationAddress,
  getLocationLabel,
} from '@/types/navigation';
import { searchPlaces } from '@/services/places.service';

const SEARCH_DEBOUNCE_MS = 450;

const DEEP_TEAL = '#142627';
const FROST_CARD = 'rgba(228, 238, 236, 0.14)';
const FROST_PILL = 'rgba(235, 244, 242, 0.18)';
const FROST_BORDER = 'rgba(255, 255, 255, 0.16)';

interface LocationSearchModalProps {
  visible: boolean;
  selectionMode: LocationSelectionMode;
  currentGpsLocation: AppLocation;
  onClose: () => void;
  onSelect: (location: AppLocation) => void;
}

export function LocationSearchModal({
  visible,
  selectionMode,
  currentGpsLocation,
  onClose,
  onSelect,
}: LocationSearchModalProps) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AppLocation[]>([]);
  const [resolvedKey, setResolvedKey] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const isStart = selectionMode === 'START';
  const title = isStart ? 'حدد نقطة الانطلاق' : 'إلى أين تريد الذهاب؟';
  const placeholder = isStart ? 'ابحث عن نقطة الانطلاق...' : 'ابحث عن مكان حقيقي...';

  const trimmedQuery = query.trim();
  const searchKey = `${trimmedQuery}|${currentGpsLocation.latitude}|${currentGpsLocation.longitude}`;
  const isLoading = visible && trimmedQuery.length >= 2 && resolvedKey !== searchKey;

  useEffect(() => {
    if (!visible || trimmedQuery.length < 2) {
      requestIdRef.current += 1;
      return;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    const controller = new AbortController();

    const timer = setTimeout(() => {
      searchPlaces(trimmedQuery, {
        latitude: currentGpsLocation.latitude,
        longitude: currentGpsLocation.longitude,
        signal: controller.signal,
      })
        .then((places) => {
          if (requestId !== requestIdRef.current) return;
          setResults(places);
          setErrorMessage(null);
          setResolvedKey(searchKey);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          if (requestId !== requestIdRef.current) return;
          setResults([]);
          setErrorMessage('تعذر البحث عن الأماكن. حاول مرة أخرى.');
          setResolvedKey(searchKey);
          console.warn('Place search error', error);
        });
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    trimmedQuery,
    visible,
    searchKey,
    currentGpsLocation.latitude,
    currentGpsLocation.longitude,
  ]);

  const handleClose = () => {
    setQuery('');
    setResults([]);
    setResolvedKey('');
    setErrorMessage(null);
    requestIdRef.current += 1;
    onClose();
  };

  const handleSelectGps = () => {
    setQuery('');
    setResults([]);
    setResolvedKey('');
    setErrorMessage(null);
    onSelect(currentGpsLocation);
    onClose();
  };

  const handleSelectPlace = (loc: AppLocation) => {
    setQuery('');
    setResults([]);
    setResolvedKey('');
    setErrorMessage(null);
    onSelect(loc);
    onClose();
  };

  const showHint =
    trimmedQuery.length < 2 &&
    !isLoading &&
    !(isStart && !currentGpsLocation.isGps);
  const showEmpty =
    !isLoading &&
    trimmedQuery.length >= 2 &&
    results.length === 0 &&
    !errorMessage;

  const coordsLabel = `${currentGpsLocation.latitude.toFixed(4)}, ${currentGpsLocation.longitude.toFixed(4)}`;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={handleClose}
    >
      <View style={styles.modalOverlay}>
        <SafeAreaView style={styles.modalContainer} edges={['bottom']}>
          {/* Drag Handle */}
          <View style={styles.handleBar} />

          {/* Header */}
          <View style={styles.header}>
            <Pressable
              onPress={handleClose}
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
              accessibilityLabel="إغلاق البحث"
            >
              <Ionicons name="close" size={20} color={colors.white} />
            </Pressable>
            <Text style={styles.headerTitle}>{title}</Text>
            <View style={styles.headerSpacer} />
          </View>

          {/* Search Input */}
          <View style={styles.searchBar}>
            <Ionicons name="search" size={19} color="#DCEAE8" />
            <TextInput
              style={styles.searchInput}
              placeholder={placeholder}
              placeholderTextColor="rgba(220, 234, 232, 0.52)"
              value={query}
              onChangeText={setQuery}
              autoFocus
              returnKeyType="search"
            />
            {query.length > 0 && (
              <Pressable
                onPress={() => {
                  setQuery('');
                  setResults([]);
                  setErrorMessage(null);
                  setResolvedKey('');
                }}
                style={styles.clearBtn}
              >
                <Ionicons name="close-circle" size={18} color="#DCEAE8" />
              </Pressable>
            )}
          </View>

          <ScrollView
            style={styles.scrollList}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.listContent,
              { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.lg },
            ]}
          >
            {isStart && currentGpsLocation.isGps && (
              <Pressable
                onPress={handleSelectGps}
                style={({ pressed }) => [styles.gpsCard, pressed && styles.pressed]}
              >
                <View style={styles.gpsTopRow}>
                  <View style={styles.gpsPulseRing}>
                    <View style={styles.gpsIconCircle}>
                      <Ionicons name="locate" size={20} color="#34D399" />
                    </View>
                  </View>

                  <View style={styles.itemTextCol}>
                    <View style={styles.gpsTitleRow}>
                      <Text style={styles.gpsTitle}>موقعي الحالي</Text>
                      <View style={styles.badgeGps}>
                        <View style={styles.gpsLiveDot} />
                        <Text style={styles.badgeGpsText}>GPS</Text>
                      </View>
                    </View>
                    <Text style={styles.gpsSubtitle}>
                      استخدام إحداثيات الموقع المباشر كنقطة انطلاق
                    </Text>
                  </View>
                </View>

                <View style={styles.gpsFooterRow}>
                  <Text style={styles.gpsCoords}>{coordsLabel}</Text>
                  <View style={styles.gpsActionChip}>
                    <Text style={styles.gpsActionText}>تعيين الآن</Text>
                    <Ionicons name="arrow-back" size={13} color="#6EE7B7" />
                  </View>
                </View>
              </Pressable>
            )}

            {isStart && !currentGpsLocation.isGps && (
              <View style={styles.stateCard}>
                <Ionicons name="location-outline" size={28} color="#DCEAE8" />
                <Text style={styles.stateText}>
                  موقعك الحالي غير متاح. فعّل خدمات الموقع واضغط زر تحديد موقعي لإعادة المحاولة.
                </Text>
              </View>
            )}

            {isLoading && (
              <View style={styles.stateCard}>
                <ActivityIndicator color={colors.white} />
                <Text style={styles.stateText}>جاري البحث عن الأماكن...</Text>
              </View>
            )}

            {errorMessage && !isLoading && (
              <View style={styles.stateCard}>
                <Ionicons name="cloud-offline-outline" size={28} color="#FCA5A5" />
                <Text style={[styles.stateText, { color: '#FCA5A5' }]}>
                  {errorMessage}
                </Text>
              </View>
            )}

            {showHint && (
              <View style={styles.stateCard}>
                <Ionicons name="location-outline" size={28} color="#DCEAE8" />
                <Text style={styles.stateText}>
                  اكتب اسم مكان حقيقي لتحديد موقعه على الخريطة
                </Text>
              </View>
            )}

            {showEmpty && (
              <View style={styles.stateCard}>
                <Ionicons name="search-outline" size={28} color="#DCEAE8" />
                <Text style={styles.stateText}>
                  لا توجد نتائج مطابقة لـ «{trimmedQuery}»
                </Text>
              </View>
            )}

            {!isLoading &&
              results.map((loc) => (
                <Pressable
                  key={loc.id}
                  onPress={() => handleSelectPlace(loc)}
                  style={({ pressed }) => [
                    styles.locationItem,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.locationIconCircle}>
                    <Ionicons name="location" size={18} color={colors.white} />
                  </View>
                  <View style={styles.itemTextCol}>
                    <Text style={styles.locationTitle} numberOfLines={1}>
                      {getLocationLabel(loc)}
                    </Text>
                    {getLocationAddress(loc) ? (
                      <Text style={styles.locationSubtitle} numberOfLines={2}>
                        {getLocationAddress(loc)}
                      </Text>
                    ) : null}
                  </View>
                  <Ionicons
                    name="chevron-back"
                    size={18}
                    color="rgba(220, 234, 232, 0.55)"
                  />
                </Pressable>
              ))}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(6, 14, 15, 0.72)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    height: '86%',
    backgroundColor: DEEP_TEAL,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    borderBottomWidth: 0,
  },
  handleBar: {
    width: 40,
    height: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    alignSelf: 'center',
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  header: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: FROST_PILL,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSpacer: {
    width: 36,
  },
  headerTitle: {
    ...typography.heading3,
    color: colors.white,
    fontWeight: '700',
  },
  searchBar: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    backgroundColor: FROST_CARD,
    borderRadius: 16,
    marginHorizontal: spacing.md,
    marginVertical: spacing.md,
    paddingHorizontal: spacing.md,
    height: 50,
    borderWidth: 1,
    borderColor: FROST_BORDER,
  },
  searchInput: {
    flex: 1,
    color: colors.white,
    textAlign: 'right',
    marginRight: spacing.sm,
    ...typography.body,
  },
  clearBtn: {
    padding: 4,
  },
  scrollList: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: spacing.md,
    gap: spacing.xs + 3,
  },
  gpsCard: {
    backgroundColor: 'rgba(16, 185, 129, 0.13)',
    padding: spacing.md,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.34)',
    marginBottom: spacing.xs,
    gap: spacing.sm + 2,
  },
  gpsTopRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: spacing.md,
  },
  gpsPulseRing: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gpsIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(16, 185, 129, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gpsTitleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  gpsTitle: {
    ...typography.bodyMedium,
    color: '#6EE7B7',
    fontWeight: '800',
    textAlign: 'right',
  },
  gpsSubtitle: {
    ...typography.caption,
    color: '#DCEAE8',
    marginTop: 2,
    textAlign: 'right',
  },
  badgeGps: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(16, 185, 129, 0.22)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.34)',
  },
  gpsLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#34D399',
  },
  badgeGpsText: {
    color: '#6EE7B7',
    fontSize: 10,
    fontWeight: '800',
  },
  gpsFooterRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.xs + 2,
    borderTopWidth: 1,
    borderTopColor: 'rgba(52, 211, 153, 0.18)',
  },
  gpsCoords: {
    ...typography.caption,
    color: 'rgba(220, 234, 232, 0.82)',
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  gpsActionChip: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(16, 185, 129, 0.22)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.36)',
  },
  gpsActionText: {
    color: '#6EE7B7',
    fontSize: 11,
    fontWeight: '800',
  },
  stateCard: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
    backgroundColor: FROST_CARD,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    marginTop: spacing.xs,
  },
  stateText: {
    ...typography.caption,
    color: '#DCEAE8',
    textAlign: 'center',
    lineHeight: 20,
  },
  locationItem: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    padding: spacing.md,
    backgroundColor: FROST_CARD,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: FROST_BORDER,
  },
  locationIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: FROST_PILL,
    borderWidth: 1,
    borderColor: FROST_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: spacing.md,
  },
  itemTextCol: {
    flex: 1,
    alignItems: 'flex-end',
  },
  locationTitle: {
    ...typography.bodyMedium,
    color: colors.white,
    fontWeight: '600',
    textAlign: 'right',
  },
  locationSubtitle: {
    ...typography.caption,
    color: 'rgba(220, 234, 232, 0.72)',
    marginTop: 2,
    textAlign: 'right',
  },
  pressed: {
    opacity: 0.78,
  },
});