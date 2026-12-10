import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useSettings } from '../context/SettingsContext';
import {
  CameraConnectionStatus,
  OverallHomeStatus,
  SensorStatus,
} from '../types/smarthome';
import { getStatusVisuals } from '../utils/formatters';

interface StatusBadgeProps {
  status: SensorStatus | OverallHomeStatus | CameraConnectionStatus | 'online';
  labelOverride?: string;
  compact?: boolean;
}

export function StatusBadge({ status, labelOverride, compact = false }: StatusBadgeProps) {
  const { theme } = useSettings();
  const visuals = getStatusVisuals(status, theme.colors);
  const [pulse] = useState(() => new Animated.Value(1));
  const shouldPulse = status === 'critical' || status === 'connecting' || status === 'error';

  useEffect(() => {
    if (!shouldPulse) {
      pulse.setValue(1);
      return;
    }
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.35,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration: 700,
          useNativeDriver: true,
        }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [pulse, shouldPulse]);

  return (
    <View
      style={[
        styles.pill,
        compact && styles.pillCompact,
        {
          backgroundColor: visuals.bg,
          borderColor: theme.isDark ? 'rgba(255, 255, 255, 0.1)' : visuals.color,
        },
      ]}
    >
      <Animated.View
        style={[
          styles.dot,
          { backgroundColor: visuals.color, opacity: pulse },
        ]}
      />
      <Text
        style={[
          styles.label,
          compact && styles.labelCompact,
          { color: visuals.color },
        ]}
        numberOfLines={1}
      >
        {(labelOverride ?? visuals.label).toUpperCase()}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
    gap: 6,
  },
  pillCompact: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    gap: 5,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 999,
  },
  label: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  labelCompact: {
    fontSize: 9.5,
    letterSpacing: 0.6,
  },
});
