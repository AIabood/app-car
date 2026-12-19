/**
 * RouteInfoSheet
 * Premium route preview bottom sheet featuring:
 * - Real road stats (OSRM distance & ETA)
 * - Real turn-by-turn maneuver list with directional icons & distances
 * - Real OSM traffic camera summary & detailed warning cards
 * - Arabic RTL layout & responsive glassmorphic cards
 */

import React, { useState } from 'react';
import { StyleSheet, View, Text, Pressable, ActivityIndicator, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@/constants/colors';
import { spacing } from '@/constants/spacing';
import { typography } from '@/constants/typography';
import { CameraDataStatus, RouteInfo, TrafficCamera } from '@/types/navigation';
import { RouteStep } from '@/services/route.service';
import {
  CAMERA_CLOSE_WARNING_DISTANCE_M,
  CAMERA_EARLY_WARNING_DISTANCE_M,
  formatCameraDistance,
} from '@/services/traffic-camera.service';

interface RouteInfoSheetProps {
  routeInfo: RouteInfo;
  /** True while the real route is being fetched from OSRM. */
  isLoadingRoute?: boolean;
  onStartDrive: () => void;
  onCancel: () => void;
  cameras?: TrafficCamera[];
  cameraDataStatus?: CameraDataStatus;
}

type DirectionIcon = React.ComponentProps<typeof Ionicons>['name'];

interface ManeuverVisual {
  icon: DirectionIcon;
  arrowGlyph: string;
}

function getManeuverVisual(step: RouteStep): ManeuverVisual {
  const type = step.maneuver?.type;
  const direction = step.maneuver?.direction;

  if (['roundabout', 'rotary', 'roundabout turn', 'exit roundabout'].includes(type)) {
    return { icon: 'sync-circle-outline', arrowGlyph: '🔄' };
  }
  if (direction === 'uturn') {
    return { icon: 'return-up-back', arrowGlyph: '↩' };
  }
  if (type === 'arrive') {
    return { icon: 'flag', arrowGlyph: '🏁' };
  }
  if (type === 'depart') {
    return { icon: 'navigate', arrowGlyph: '🚀' };
  }
  if (type === 'merge') {
    return { icon: 'git-merge-outline', arrowGlyph: 'merge' };
  }
  if (type === 'fork') {
    return { icon: 'git-branch-outline', arrowGlyph: '⌥' };
  }

  if (direction === 'sharp left') {
    return { icon: 'arrow-undo', arrowGlyph: '↰' };
  }
  if (direction === 'left' || direction === 'slight left') {
    return { icon: 'arrow-back', arrowGlyph: '←' };
  }
  if (direction === 'sharp right') {
    return { icon: 'arrow-redo', arrowGlyph: '↱' };
  }
  if (direction === 'right' || direction === 'slight right') {
    return { icon: 'arrow-forward', arrowGlyph: '→' };
  }

  return { icon: 'arrow-up', arrowGlyph: '↑' };
}

function formatStepDistance(distanceM: number): string {
  if (distanceM < 1000) {
    return `${Math.round(distanceM)} م`;
  }
  return `${(distanceM / 1000).toFixed(1)} كم`;
}

function formatArabicCameraCount(count: number): string {
  if (count === 1) return 'كاميرا واحدة على المسار';
  if (count === 2) return 'كاميرتان على المسار';
  if (count >= 3 && count <= 10) return `${count} كاميرات على المسار`;
  return `${count} كاميرا على المسار`;
}

interface CameraSummaryInfo {
  text: string;
  icon: DirectionIcon;
  badgeBg: string;
  textColor: string;
  borderColor: string;
  hasCameras: boolean;
}

function getCameraSummaryInfo(status: CameraDataStatus, cameras: TrafficCamera[]): CameraSummaryInfo {
  if (status === 'loading') {
    return {
      text: 'جاري البحث عن الكاميرات...',
      icon: 'camera-outline',
      badgeBg: 'rgba(56, 189, 248, 0.12)',
      textColor: '#38BDF8',
      borderColor: 'rgba(56, 189, 248, 0.25)',
      hasCameras: false,
    };
  }

  if (status === 'unavailable') {
    return {
      text: 'تعذر تحميل بيانات الكاميرات',
      icon: 'alert-circle-outline',
      badgeBg: 'rgba(156, 163, 175, 0.12)',
      textColor: '#9CA3AF',
      borderColor: 'rgba(156, 163, 175, 0.2)',
      hasCameras: false,
    };
  }

  if (cameras.length === 0) {
    return {
      text: 'لا توجد كاميرات معروفة على المسار',
      icon: 'shield-checkmark-outline',
      badgeBg: 'rgba(16, 185, 129, 0.12)',
      textColor: '#34D399',
      borderColor: 'rgba(16, 185, 129, 0.25)',
      hasCameras: false,
    };
  }

  const hasCloseWarning = cameras.some((c) => c.distanceMeters <= CAMERA_CLOSE_WARNING_DISTANCE_M);
  const hasEarlyWarning = cameras.some((c) => c.distanceMeters <= CAMERA_EARLY_WARNING_DISTANCE_M);

  if (hasCloseWarning) {
    return {
      text: `${formatArabicCameraCount(cameras.length)}`,
      icon: 'warning',
      badgeBg: 'rgba(239, 68, 68, 0.18)',
      textColor: '#F87171',
      borderColor: 'rgba(239, 68, 68, 0.4)',
      hasCameras: true,
    };
  }

  if (hasEarlyWarning) {
    return {
      text: `${formatArabicCameraCount(cameras.length)}`,
      icon: 'warning-outline',
      badgeBg: 'rgba(245, 158, 11, 0.18)',
      textColor: '#FBBF24',
      borderColor: 'rgba(245, 158, 11, 0.4)',
      hasCameras: true,
    };
  }

  return {
    text: `${formatArabicCameraCount(cameras.length)}`,
    icon: 'camera',
    badgeBg: 'rgba(56, 189, 248, 0.14)',
    textColor: '#38BDF8',
    borderColor: 'rgba(56, 189, 248, 0.35)',
    hasCameras: true,
  };
}

export function RouteInfoSheet({
  routeInfo,
  isLoadingRoute = false,
  onStartDrive,
  onCancel,
  cameras = [],
  cameraDataStatus = 'idle',
}: RouteInfoSheetProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [camerasExpanded, setCamerasExpanded] = useState(true);

  // Filter consecutive duplicate instructions while preserving OSRM order
  const directions = (routeInfo.routeSteps ?? []).filter(
    (step, index, steps) => index === 0 || step.instruction !== steps[index - 1].instruction
  );

  const cameraSummary = getCameraSummaryInfo(cameraDataStatus, cameras);

  return (
    <View style={[styles.container, isExpanded && styles.containerExpanded]}>
      <View style={styles.sheetCard}>
        {/* Expand / Collapse Drag Bar */}
        <Pressable
          onPress={() => setIsExpanded((prev) => !prev)}
          style={({ pressed }) => [styles.expandToggleBar, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={isExpanded ? 'طي تفاصيل المسار' : 'عرض تفاصيل المسار والاتجاهات'}
        >
          <View style={styles.dragHandle} />
          <View style={styles.toggleTextRow}>
            <Ionicons
              name={isExpanded ? 'chevron-down' : 'chevron-up'}
              size={14}
              color="#38BDF8"
            />
            <Text style={styles.toggleBarText}>
              {isExpanded ? 'إخفاء التفاصيل' : 'عرض الاتجاهات وتفاصيل المسار'}
            </Text>
          </View>
        </Pressable>

        {/* Header: Locations Path */}
        <View style={styles.routeHeader}>
          <View style={styles.pointRow}>
            <View style={styles.greenDot} />
            <Text style={styles.pointName} numberOfLines={1}>
              {routeInfo.start.nameAr || routeInfo.start.name || 'موقعي الحالي'}
            </Text>
          </View>

          <View style={styles.arrowContainer}>
            <Ionicons name="arrow-down" size={14} color="rgba(255, 255, 255, 0.4)" />
          </View>

          <View style={styles.pointRow}>
            <View style={styles.redDot} />
            <Text style={styles.pointName} numberOfLines={1}>
              {routeInfo.destination.nameAr || routeInfo.destination.name || 'الوجهة المحددة'}
            </Text>
          </View>
        </View>

        {/* Stats Grid: Distance & ETA */}
        {isLoadingRoute ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color="#38BDF8" />
            <Text style={styles.loadingText}>جاري حساب المسار الحقيقي...</Text>
          </View>
        ) : (
          <View style={styles.statsRow}>
            {/* Distance */}
            <View style={styles.statBox}>
              <View style={styles.statIconBadge}>
                <Ionicons name="analytics" size={18} color="#38BDF8" />
              </View>
              <View style={styles.statTexts}>
                <Text style={styles.statValue}>{routeInfo.formattedDistance}</Text>
                <Text style={styles.statLabel}>المسافة الإجمالية</Text>
              </View>
            </View>

            <View style={styles.statDivider} />

            {/* ETA */}
            <View style={styles.statBox}>
              <View style={[styles.statIconBadge, styles.etaIconBadge]}>
                <Ionicons name="time" size={18} color="#34D399" />
              </View>
              <View style={styles.statTexts}>
                <Text style={styles.statValue}>{routeInfo.formattedDuration}</Text>
                <Text style={styles.statLabel}>الوقت المقدر</Text>
              </View>
            </View>
          </View>
        )}

        {/* In Collapsed state: Compact Camera Badge */}
        {!isExpanded && !isLoadingRoute && (
          <View
            style={[
              styles.collapsedCameraBadge,
              { backgroundColor: cameraSummary.badgeBg, borderColor: cameraSummary.borderColor },
            ]}
          >
            <Ionicons name={cameraSummary.icon} size={15} color={cameraSummary.textColor} style={{ marginLeft: 6 }} />
            <Text style={[styles.collapsedCameraText, { color: cameraSummary.textColor }]}>
              {cameraSummary.text}
            </Text>
          </View>
        )}

        {/* In Expanded state: Full Scrollable Details */}
        {isExpanded && !isLoadingRoute && (
          <ScrollView
            style={styles.detailsScroll}
            contentContainerStyle={styles.detailsScrollContent}
            nestedScrollEnabled
            showsVerticalScrollIndicator={false}
          >
            {/* Turn-by-Turn Maneuvers Section */}
            <View style={styles.sectionContainer}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleBadge}>
                  <Ionicons name="navigate" size={16} color="#38BDF8" />
                </View>
                <Text style={styles.sectionTitle}>الاتجاهات القادمة</Text>
                {directions.length > 0 && (
                  <View style={styles.stepCountBadge}>
                    <Text style={styles.stepCountText}>{directions.length} خطوات</Text>
                  </View>
                )}
              </View>

              {directions.length > 0 ? (
                <View style={styles.maneuverList}>
                  {directions.map((step, idx) => {
                    const visual = getManeuverVisual(step);
                    const isLast = idx === directions.length - 1;
                    return (
                      <View
                        key={`${step.stepIndex}-${idx}-${step.instruction}`}
                        style={[styles.maneuverItem, isLast && styles.maneuverItemLast]}
                      >
                        <View style={styles.maneuverIconBox}>
                          <Ionicons name={visual.icon} size={18} color="#38BDF8" />
                        </View>

                        <View style={styles.maneuverContent}>
                          <View style={styles.maneuverTopLine}>
                            <View style={styles.distancePill}>
                              <Text style={styles.distanceGlyph}>{visual.arrowGlyph}</Text>
                              <Text style={styles.distanceNumber}>{formatStepDistance(step.distanceM)}</Text>
                            </View>
                            <Text style={styles.maneuverInstruction} numberOfLines={2}>
                              {step.instruction}
                            </Text>
                          </View>
                          {step.name ? (
                            <Text style={styles.maneuverRoad} numberOfLines={1}>
                              {step.name}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : (
                <View style={styles.emptyBox}>
                  <Text style={styles.fallbackText}>تفاصيل الاتجاهات غير متوفرة لهذا المسار</Text>
                </View>
              )}
            </View>

            {/* Traffic Cameras Section */}
            <View style={styles.sectionContainer}>
              <Pressable
                onPress={() => {
                  if (cameraSummary.hasCameras) {
                    setCamerasExpanded((prev) => !prev);
                  }
                }}
                style={({ pressed }) => [
                  styles.cameraSummaryBar,
                  { backgroundColor: cameraSummary.badgeBg, borderColor: cameraSummary.borderColor },
                  pressed && cameraSummary.hasCameras && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="معلومات كاميرات السرعة"
              >
                <View style={styles.cameraSummaryRight}>
                  {cameraDataStatus === 'loading' ? (
                    <ActivityIndicator size="small" color={cameraSummary.textColor} style={{ marginLeft: 6 }} />
                  ) : (
                    <Ionicons name={cameraSummary.icon} size={18} color={cameraSummary.textColor} style={{ marginLeft: 6 }} />
                  )}
                  <Text style={[styles.cameraSummaryText, { color: cameraSummary.textColor }]}>
                    {cameraSummary.text}
                  </Text>
                </View>

                {cameraSummary.hasCameras && (
                  <View style={styles.expandChevron}>
                    <Ionicons
                      name={camerasExpanded ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color={cameraSummary.textColor}
                    />
                  </View>
                )}
              </Pressable>

              {/* Detailed Camera List */}
              {cameraSummary.hasCameras && camerasExpanded && (
                <View style={styles.cameraCardsList}>
                  {cameras.map((camera, index) => {
                    const isClose = camera.distanceMeters <= CAMERA_CLOSE_WARNING_DISTANCE_M;
                    const isEarly = !isClose && camera.distanceMeters <= CAMERA_EARLY_WARNING_DISTANCE_M;
                    const speedLimitText = camera.maxspeedKmh
                      ? `حد السرعة ${camera.maxspeedKmh} كم/س`
                      : 'حد السرعة غير معروف';

                    const warningBadgeText = isClose
                      ? '⚠️ قريبة جداً'
                      : isEarly
                      ? '⚠️ أمامك'
                      : null;

                    return (
                      <View
                        key={camera.id || `cam-${index}`}
                        style={[
                          styles.cameraCard,
                          isClose && styles.cameraCardClose,
                          isEarly && styles.cameraCardEarly,
                        ]}
                      >
                        <View style={styles.cameraCardHeader}>
                          <View style={styles.cameraTitleRow}>
                            <Ionicons
                              name="videocam"
                              size={16}
                              color={isClose ? '#EF4444' : isEarly ? '#F59E0B' : '#38BDF8'}
                            />
                            <Text style={styles.cameraCardTitle}>كاميرا سرعة {index + 1}</Text>
                          </View>

                          <View
                            style={[
                              styles.cameraDistanceBadge,
                              isClose && styles.cameraDistanceBadgeClose,
                              isEarly && styles.cameraDistanceBadgeEarly,
                            ]}
                          >
                            <Text
                              style={[
                                styles.cameraDistanceText,
                                isClose && styles.cameraDistanceTextClose,
                                isEarly && styles.cameraDistanceTextEarly,
                              ]}
                            >
                              {formatCameraDistance(camera.distanceMeters)}
                            </Text>
                          </View>
                        </View>

                        <View style={styles.cameraCardDetails}>
                          <View style={styles.speedLimitRow}>
                            <Ionicons
                              name="speedometer-outline"
                              size={13}
                              color={camera.maxspeedKmh ? '#38BDF8' : colors.textSecondary}
                            />
                            <Text
                              style={[
                                styles.speedLimitText,
                                !camera.maxspeedKmh && styles.speedLimitUnknown,
                              ]}
                            >
                              {speedLimitText}
                            </Text>
                          </View>

                          {warningBadgeText && (
                            <View
                              style={[
                                styles.warningPill,
                                isClose ? styles.warningPillClose : styles.warningPillEarly,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.warningPillText,
                                  isClose ? styles.warningPillTextClose : styles.warningPillTextEarly,
                                ]}
                              >
                                {warningBadgeText}
                              </Text>
                            </View>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          </ScrollView>
        )}

        {/* Action Buttons */}
        <View style={styles.actionsRow}>
          <Pressable
            onPress={onStartDrive}
            disabled={isLoadingRoute}
            style={({ pressed }) => [
              styles.startDriveBtn,
              isLoadingRoute && styles.startDriveBtnDisabled,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="ابدأ القيادة"
          >
            {isLoadingRoute ? (
              <ActivityIndicator size="small" color={colors.white} style={{ marginLeft: 8 }} />
            ) : (
              <Ionicons name="car-sport" size={22} color={colors.white} style={{ marginLeft: 8 }} />
            )}
            <Text style={styles.startDriveText}>
              {isLoadingRoute ? 'جاري تجهيز القيادة...' : 'ابدأ القيادة'}
            </Text>
          </Pressable>

          <Pressable
            onPress={onCancel}
            style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="إلغاء المسار"
          >
            <Ionicons name="close" size={22} color={colors.textSecondary} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 20,
    left: spacing.md,
    right: spacing.md,
    zIndex: 95,
    maxHeight: '48%',
  },
  containerExpanded: {
    maxHeight: '74%',
  },
  expandToggleBar: {
    alignItems: 'center',
    paddingVertical: 4,
    marginBottom: spacing.xs,
  },
  dragHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    marginBottom: 4,
  },
  toggleTextRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 4,
  },
  toggleBarText: {
    fontSize: 11,
    color: '#38BDF8',
    fontWeight: '700',
  },
  collapsedCameraBadge: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: spacing.sm,
    marginTop: spacing.xs,
  },
  collapsedCameraText: {
    fontSize: 12,
    fontWeight: '700',
  },
  sheetCard: {
    backgroundColor: 'rgba(17, 24, 39, 0.96)',
    borderRadius: 24,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    shadowColor: '#000000',
    shadowOpacity: 0.5,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  routeHeader: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 16,
    padding: spacing.sm,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
  },
  pointRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
  },
  greenDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#10B981',
    marginLeft: spacing.sm,
    shadowColor: '#10B981',
    shadowOpacity: 0.6,
    shadowRadius: 4,
  },
  redDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#EF4444',
    marginLeft: spacing.sm,
    shadowColor: '#EF4444',
    shadowOpacity: 0.6,
    shadowRadius: 4,
  },
  arrowContainer: {
    marginRight: 4,
    marginVertical: 2,
    alignItems: 'flex-end',
  },
  pointName: {
    ...typography.bodyMedium,
    color: colors.white,
    fontWeight: 'bold',
    flex: 1,
    textAlign: 'right',
    fontSize: 13,
  },
  loadingRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 14,
    padding: spacing.md,
    marginBottom: spacing.sm,
    gap: spacing.sm,
  },
  loadingText: {
    ...typography.caption,
    color: '#38BDF8',
    fontWeight: '600',
  },
  statsRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 16,
    padding: spacing.sm + 2,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
  },
  statBox: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
  },
  statIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: spacing.sm,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
  },
  etaIconBadge: {
    backgroundColor: 'rgba(52, 211, 153, 0.12)',
    borderColor: 'rgba(52, 211, 153, 0.25)',
  },
  statTexts: {
    alignItems: 'flex-end',
    flex: 1,
  },
  statValue: {
    ...typography.heading3,
    color: colors.white,
    fontWeight: 'bold',
    fontSize: 15,
  },
  statLabel: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 10,
    marginTop: 1,
  },
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    marginHorizontal: spacing.sm,
  },
  detailsScroll: {
    maxHeight: 220,
    marginBottom: spacing.sm,
  },
  detailsScrollContent: {
    paddingBottom: 4,
    gap: spacing.sm,
  },
  sectionContainer: {
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderRadius: 16,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
  },
  sectionHeaderRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.xs,
    paddingHorizontal: 2,
  },
  sectionTitleBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    ...typography.bodyMedium,
    color: colors.white,
    fontWeight: 'bold',
    fontSize: 13,
    flex: 1,
    textAlign: 'right',
  },
  stepCountBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  stepCountText: {
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: '600',
  },
  maneuverList: {
    gap: 4,
  },
  maneuverItem: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.04)',
  },
  maneuverItemLast: {
    borderBottomWidth: 0,
  },
  maneuverIconBox: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(56, 189, 248, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: spacing.sm,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.18)',
  },
  maneuverContent: {
    flex: 1,
    alignItems: 'flex-end',
  },
  maneuverTopLine: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: spacing.xs,
  },
  distancePill: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    backgroundColor: 'rgba(56, 189, 248, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    gap: 2,
  },
  distanceGlyph: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: 'bold',
  },
  distanceNumber: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '700',
  },
  maneuverInstruction: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'right',
    flex: 1,
  },
  maneuverRoad: {
    color: colors.textSecondary,
    fontSize: 10,
    textAlign: 'right',
    marginTop: 2,
  },
  emptyBox: {
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  fallbackText: {
    color: colors.textSecondary,
    fontSize: 11,
    textAlign: 'center',
  },
  cameraSummaryBar: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs + 2,
    paddingHorizontal: spacing.sm,
    borderRadius: 12,
    borderWidth: 1,
  },
  cameraSummaryRight: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    flex: 1,
  },
  cameraSummaryText: {
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'right',
  },
  expandChevron: {
    paddingHorizontal: 4,
  },
  cameraCardsList: {
    marginTop: spacing.xs,
    gap: spacing.xs,
  },
  cameraCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderRadius: 12,
    padding: spacing.xs + 2,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
  },
  cameraCardClose: {
    backgroundColor: 'rgba(239, 68, 68, 0.08)',
    borderColor: 'rgba(239, 68, 68, 0.35)',
  },
  cameraCardEarly: {
    backgroundColor: 'rgba(245, 158, 11, 0.08)',
    borderColor: 'rgba(245, 158, 11, 0.35)',
  },
  cameraCardHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cameraTitleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 4,
  },
  cameraCardTitle: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  cameraDistanceBadge: {
    backgroundColor: 'rgba(56, 189, 248, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.3)',
  },
  cameraDistanceBadgeClose: {
    backgroundColor: 'rgba(239, 68, 68, 0.25)',
    borderColor: 'rgba(239, 68, 68, 0.5)',
  },
  cameraDistanceBadgeEarly: {
    backgroundColor: 'rgba(245, 158, 11, 0.25)',
    borderColor: 'rgba(245, 158, 11, 0.5)',
  },
  cameraDistanceText: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: 'bold',
  },
  cameraDistanceTextClose: {
    color: '#FCA5A5',
  },
  cameraDistanceTextEarly: {
    color: '#FDE68A',
  },
  cameraCardDetails: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.04)',
  },
  speedLimitRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 4,
  },
  speedLimitText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '500',
  },
  speedLimitUnknown: {
    color: 'rgba(255, 255, 255, 0.4)',
    fontStyle: 'italic',
  },
  warningPill: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
  },
  warningPillClose: {
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
  },
  warningPillEarly: {
    backgroundColor: 'rgba(245, 158, 11, 0.2)',
  },
  warningPillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  warningPillTextClose: {
    color: '#EF4444',
  },
  warningPillTextEarly: {
    color: '#F59E0B',
  },
  actionsRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: 2,
  },
  startDriveBtn: {
    flex: 1,
    height: 48,
    backgroundColor: '#0066FF',
    borderRadius: 16,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0066FF',
    shadowOpacity: 0.5,
    shadowRadius: 12,
    elevation: 6,
  },
  startDriveBtnDisabled: {
    opacity: 0.7,
  },
  startDriveText: {
    ...typography.bodyMedium,
    color: colors.white,
    fontWeight: 'bold',
    fontSize: 15,
  },
  cancelBtn: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  pressed: {
    opacity: 0.8,
  },
});
