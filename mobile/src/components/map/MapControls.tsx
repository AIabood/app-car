/**
 * MapControls — Premium Advanced Floating Map Controls
 *
 * Professional floating control stack for:
 * - Zoom In (+)
 * - Zoom Out (−)
 * - Current Location / Recenter (◎)
 *
 * Styled with automotive dark glassmorphic aesthetics,
 * accessible 48px touch targets, and tactile press states.
 */

import React from 'react';
import { StyleSheet, View, Pressable, ActivityIndicator, StyleProp, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@/constants/colors';

export interface MapControlsProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onLocateMe: () => void;
  isLoadingLocation?: boolean;
  isDriving?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function MapControls({
  onZoomIn,
  onZoomOut,
  onLocateMe,
  isLoadingLocation = false,
  isDriving = false,
  style,
}: MapControlsProps) {
  return (
    <View style={[styles.container, style]}>
      {/* Zoom In Button */}
      <Pressable
        onPress={onZoomIn}
        accessibilityRole="button"
        accessibilityLabel="تكبير الخريطة"
        style={({ pressed }) => [styles.button, styles.topButton, pressed && styles.pressed]}
      >
        <Ionicons name="add" size={22} color={colors.white} />
      </Pressable>

      <View style={styles.divider} />

      {/* Zoom Out Button */}
      <Pressable
        onPress={onZoomOut}
        accessibilityRole="button"
        accessibilityLabel="تصغير الخريطة"
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      >
        <Ionicons name="remove" size={22} color={colors.white} />
      </Pressable>

      <View style={styles.divider} />

      {/* Current Location / Return to Vehicle */}
      <Pressable
        onPress={onLocateMe}
        disabled={isLoadingLocation}
        accessibilityRole="button"
        accessibilityLabel={isDriving ? 'العودة للمركبة' : 'تحديد موقعي'}
        style={({ pressed }) => [
          styles.button,
          styles.bottomButton,
          pressed && styles.pressed,
          isLoadingLocation && styles.locating,
        ]}
      >
        {isLoadingLocation ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : (
          <Ionicons
            name={isDriving ? 'navigate' : 'locate'}
            size={20}
            color={colors.primary}
          />
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: 'rgba(21, 27, 35, 0.94)',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    shadowColor: '#000000',
    shadowOpacity: 0.45,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
    alignItems: 'center',
    width: 46,
    overflow: 'hidden',
  },
  button: {
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topButton: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
  },
  bottomButton: {
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
  },
  divider: {
    width: 28,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  pressed: {
    backgroundColor: 'rgba(0, 102, 255, 0.2)',
  },
  locating: {
    opacity: 0.8,
  },
});
