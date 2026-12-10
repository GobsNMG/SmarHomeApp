import { BlurView } from 'expo-blur';
import React, { useEffect, useState, type ReactNode } from 'react';
import {
  Animated,
  Platform,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import {
  DARK_GLASSY,
  FONTS,
  getTonePalette,
  LIGHT_GLASSY,
} from '../../theme/theme';
import type { Tone } from '../../types/hub';

interface GlassCardProps {
  isDark: boolean;
  title?: string;
  subtitle?: string;
  tone?: Tone;
  pulse?: boolean;
  rightSlot?: ReactNode;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  contentPadding?: number;
  raised?: boolean;
}

/**
 * Translucent frosted-glass card matching HackAtlonACIEE's `.gd-panel`:
 * expo-blur backdrop + top specular edge highlight + tone rim accent.
 */
export function GlassCard({
  isDark,
  title,
  subtitle,
  tone,
  pulse = false,
  rightSlot,
  children,
  style,
  contentPadding = 16,
  raised = false,
}: GlassCardProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const toneColors = tone ? getTonePalette(tone, glass) : null;
  const surfaceColor = raised ? glass.raised : glass.card;

  const [pulseAnim] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!pulse) {
      pulseAnim.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1, duration: 550, useNativeDriver: false }),
        Animated.timing(pulseAnim, { toValue: 0, duration: 550, useNativeDriver: false }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, pulseAnim]);

  const baseBorder = toneColors ? toneColors.border : glass.rim;
  const animatedBorder = pulse
    ? pulseAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [baseBorder, glass.ochre],
      })
    : baseBorder;

  return (
    <Animated.View
      style={[
        styles.outer,
        {
          borderColor: animatedBorder,
          shadowColor: glass.shadow,
        },
        style,
      ]}
    >
      <BlurView
        intensity={Platform.OS === 'android' ? 28 : 40}
        tint={isDark ? 'dark' : 'light'}
        style={[
          styles.inner,
          {
            backgroundColor: surfaceColor,
            padding: contentPadding,
          },
        ]}
      >
        <View
          pointerEvents="none"
          style={[
            styles.topSpecular,
            {
              backgroundColor: isDark
                ? 'rgba(255, 242, 225, 0.22)'
                : 'rgba(255, 254, 247, 0.58)',
            },
          ]}
        />
        {(title || subtitle || rightSlot) && (
          <View style={styles.header}>
            <View style={styles.headerText}>
              {title ? (
                <Text style={[styles.title, { color: glass.ink }]} numberOfLines={2}>
                  {title}
                </Text>
              ) : null}
              {subtitle ? (
                <Text style={[styles.subtitle, { color: glass.muted }]} numberOfLines={3}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            {rightSlot ? <View style={styles.rightSlot}>{rightSlot}</View> : null}
          </View>
        )}
        {children}
      </BlurView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  outer: {
    borderRadius: 22,
    borderWidth: 1,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.16,
    shadowRadius: 20,
    elevation: 4,
  },
  inner: {
    gap: 12,
    position: 'relative',
  },
  topSpecular: {
    position: 'absolute',
    top: 0,
    left: 14,
    right: 14,
    height: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    letterSpacing: -0.2,
  },
  subtitle: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    lineHeight: 17,
  },
  rightSlot: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
});
