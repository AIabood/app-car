/**
 * App Layout
 * Navigation layout for main app screens with bottom tabs and NavigationProvider context.
 */

import React from 'react';
import { Platform, View, StyleSheet, useWindowDimensions } from 'react-native';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { typography } from '@/constants/typography';
import { NavigationProvider } from '@/context/NavigationContext';

const TAB_BAR_BG = '#102627';
const TAB_BAR_BORDER = 'rgba(148, 190, 182, 0.16)';
const ACTIVE_TINT = '#6EE7B7';
const INACTIVE_TINT = 'rgba(210, 226, 222, 0.58)';

export default function AppLayout() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const isCompactScreen = width < 360 || height < 650;
  const iconSize = width < 340 ? 18 : isCompactScreen ? 20 : 22;
  const labelSize = width < 340 ? 9 : isCompactScreen ? 10 : 11;
  const bottomInset =
    Platform.OS === 'android' ? Math.max(insets.bottom, 12) : insets.bottom;
  const contentHeight = isCompactScreen ? 60 : 66;

  return (
    <NavigationProvider>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: ACTIVE_TINT,
          tabBarInactiveTintColor: INACTIVE_TINT,
          tabBarHideOnKeyboard: true,
          tabBarShowLabel: true,
          tabBarStyle: {
            backgroundColor: TAB_BAR_BG,
            borderTopColor: TAB_BAR_BORDER,
            borderTopWidth: 1,
            borderTopLeftRadius: 22,
            borderTopRightRadius: 22,
            height: contentHeight + bottomInset,
            paddingHorizontal: isCompactScreen ? 4 : 12,
            paddingTop: 7,
            paddingBottom: bottomInset,
            elevation: 8,
            shadowColor: '#000000',
            shadowOffset: { width: 0, height: -3 },
            shadowOpacity: 0.18,
            shadowRadius: 10,
          },
          tabBarItemStyle: {
            flex: 1,
            borderRadius: 18,
            marginHorizontal: isCompactScreen ? 1 : 4,
            marginTop: 1,
            marginBottom: 2,
            paddingVertical: 1,
          },
          tabBarLabelStyle: {
            ...typography.labelSmall,
            fontSize: labelSize,
            fontWeight: '700',
            marginTop: 2,
          },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: 'الرئيسية',
            tabBarIcon: ({ color, focused }) => (
              <View
                style={[
                  styles.tabIconContainer,
                  isCompactScreen && styles.tabIconContainerCompact,
                  focused && styles.tabIconContainerActive,
                ]}
              >
                <Ionicons
                  name={focused ? 'map' : 'map-outline'}
                  size={iconSize}
                  color={typeof color === 'string' ? color : ACTIVE_TINT}
                />
              </View>
            ),
          }}
        />
        <Tabs.Screen
          name="trips"
          options={{
            title: 'الرحلات',
            tabBarIcon: ({ color, focused }) => (
              <View
                style={[
                  styles.tabIconContainer,
                  isCompactScreen && styles.tabIconContainerCompact,
                  focused && styles.tabIconContainerActive,
                ]}
              >
                <Ionicons
                  name={focused ? 'navigate' : 'navigate-outline'}
                  size={iconSize}
                  color={typeof color === 'string' ? color : ACTIVE_TINT}
                />
              </View>
            ),
          }}
        />
        <Tabs.Screen
          name="reports"
          options={{
            title: 'البلاغات',
            tabBarIcon: ({ color, focused }) => (
              <View
                style={[
                  styles.tabIconContainer,
                  isCompactScreen && styles.tabIconContainerCompact,
                  focused && styles.tabIconContainerActive,
                ]}
              >
                <Ionicons
                  name={focused ? 'alert-circle' : 'alert-circle-outline'}
                  size={iconSize}
                  color={typeof color === 'string' ? color : ACTIVE_TINT}
                />
              </View>
            ),
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: 'حسابي',
            tabBarIcon: ({ color, focused }) => (
              <View
                style={[
                  styles.tabIconContainer,
                  isCompactScreen && styles.tabIconContainerCompact,
                  focused && styles.tabIconContainerActive,
                ]}
              >
                <Ionicons
                  name={focused ? 'person' : 'person-outline'}
                  size={iconSize}
                  color={typeof color === 'string' ? color : ACTIVE_TINT}
                />
              </View>
            ),
          }}
        />
        {/* Hidden screen - Driving Mode HUD */}
        <Tabs.Screen
          name="drive"
          options={{
            tabBarButton: () => null,
            tabBarItemStyle: { display: 'none' },
            title: 'Driving Mode',
            tabBarStyle: { display: 'none' },
          }}
        />
        {/* Hidden screen - Trip Details */}
        <Tabs.Screen
          name="trip-details"
          options={{
            tabBarButton: () => null,
            tabBarItemStyle: { display: 'none' },
            title: 'Trip Details',
            tabBarStyle: { display: 'none' },
          }}
        />
      </Tabs>
    </NavigationProvider>
  );
}

const styles = StyleSheet.create({
  tabIconContainer: {
    width: 42,
    height: 32,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabIconContainerCompact: {
    width: 36,
    height: 29,
    borderRadius: 11,
  },
  tabIconContainerActive: {
    backgroundColor: 'rgba(110, 231, 183, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(110, 231, 183, 0.22)',
  },
});