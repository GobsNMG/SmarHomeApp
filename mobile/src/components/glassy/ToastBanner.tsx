import { AlertTriangle, CheckCircle2 } from 'lucide-react-native';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../theme/theme';

interface ToastBannerProps {
  message: string;
  error: boolean;
  isDark: boolean;
}

export function ToastBanner({ message, error, isDark }: ToastBannerProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const accent = error ? glass.coral : glass.teal;

  return (
    <View
      pointerEvents="none"
      style={[
        styles.wrap,
        {
          backgroundColor: glass.raised,
          borderColor: error ? glass.coralBorder : glass.tealBorder,
          shadowColor: glass.shadow,
        },
      ]}
    >
      {error ? (
        <AlertTriangle size={18} color={accent} />
      ) : (
        <CheckCircle2 size={18} color={accent} />
      )}
      <Text style={[styles.text, { color: glass.ink }]} numberOfLines={3}>
        {message}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    bottom: 84,
    left: 16,
    right: 16,
    maxWidth: 480,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    elevation: 10,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    zIndex: 99,
  },
  text: {
    fontFamily: FONTS.semibold,
    fontSize: 13,
    flex: 1,
    lineHeight: 18,
  },
});
