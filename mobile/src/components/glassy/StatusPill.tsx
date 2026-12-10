import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { DARK_GLASSY, FONTS, getTonePalette, LIGHT_GLASSY } from '../../theme/theme';
import type { Tone } from '../../types/hub';

interface StatusPillProps {
  isDark: boolean;
  tone?: Tone;
  label: string;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function StatusPill({
  isDark,
  tone = 'ink',
  label,
  compact = false,
  style,
}: StatusPillProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const tp = getTonePalette(tone, glass);

  return (
    <View
      style={[
        styles.pill,
        compact ? styles.compact : styles.regular,
        { backgroundColor: tp.bg, borderColor: tp.border },
        style,
      ]}
    >
      <View style={[styles.dot, { backgroundColor: tp.fg }]} />
      <Text
        style={[styles.text, compact && styles.compactText, { color: tp.fg }]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    gap: 6,
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
  regular: {
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  compact: {
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 99,
  },
  text: {
    fontFamily: FONTS.semibold,
    fontSize: 12,
    flexShrink: 1,
  },
  compactText: {
    fontSize: 11,
  },
});
