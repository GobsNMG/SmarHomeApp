import { BlurView } from 'expo-blur';
import { Tabs } from 'expo-router';
import { Activity, Camera, Home, Shield, SlidersHorizontal } from 'lucide-react-native';
import React from 'react';
import { Platform, StyleSheet } from 'react-native';

import { useHub } from '../../src/context/HubContext';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../src/theme/theme';

/**
 * 5-Tab Glassy Navigation approved for Phase 7:
 * Home · Security (includes Users segment) · Devices · Camera · Activity
 * System / Settings is accessed from the TopBar.
 */
export default function TabLayout() {
  const { isDark, state, events } = useHub();
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;

  const alertCount = events.filter((e) => e.level === 'alert').length;
  const activeSecurityAlert = Boolean(
    state?.security.intruder || state?.security.gas_emergency || state?.security.heat_alarm
  );

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: glass.primary,
        tabBarInactiveTintColor: glass.muted,
        tabBarLabelStyle: {
          fontFamily: FONTS.bold,
          fontSize: 11,
          marginBottom: Platform.OS === 'android' ? 4 : 0,
        },
        tabBarItemStyle: {
          paddingVertical: 2,
        },
        tabBarStyle: {
          borderTopWidth: 1,
          borderTopColor: glass.rim,
          backgroundColor: Platform.OS === 'web' ? glass.raised : 'transparent',
          elevation: 0,
          height: Platform.OS === 'ios' ? 84 : 68,
          paddingTop: 6,
        },
        tabBarBackground: () => (
          <BlurView
            intensity={Platform.OS === 'android' ? 32 : 48}
            tint={isDark ? 'dark' : 'light'}
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: glass.raised },
            ]}
          />
        ),
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => <Home size={size - 1} color={color} />,
        }}
      />
      <Tabs.Screen
        name="security"
        options={{
          title: 'Security',
          tabBarBadge: activeSecurityAlert ? '!' : undefined,
          tabBarBadgeStyle: {
            backgroundColor: glass.coral,
            color: '#fffaf5',
            fontFamily: FONTS.extrabold,
            fontSize: 10,
          },
          tabBarIcon: ({ color, size }) => <Shield size={size - 1} color={color} />,
        }}
      />
      <Tabs.Screen
        name="devices"
        options={{
          title: 'Devices',
          tabBarIcon: ({ color, size }) => (
            <SlidersHorizontal size={size - 1} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="camera"
        options={{
          title: 'Camera',
          tabBarIcon: ({ color, size }) => <Camera size={size - 1} color={color} />,
        }}
      />
      <Tabs.Screen
        name="activity"
        options={{
          title: 'Activity',
          tabBarBadge: alertCount > 0 ? Math.min(99, alertCount) : undefined,
          tabBarBadgeStyle: {
            backgroundColor: glass.coral,
            color: '#fffaf5',
            fontFamily: FONTS.bold,
            fontSize: 10,
          },
          tabBarIcon: ({ color, size }) => <Activity size={size - 1} color={color} />,
        }}
      />
    </Tabs>
  );
}
