import React, { useEffect, useState, type ReactNode } from 'react';
import { Animated, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import {
  DARK_GLASSY,
  FONTS,
  getTonePalette,
  LIGHT_GLASSY,
} from '../../theme/theme';
import type { Tone } from '../../types/hub';
import { GlassCard } from './GlassCard';

interface SensorTileProps {
  isDark: boolean;
  label: string;
  value: string;
  unit?: string;
  caption?: string;
  tone?: Tone;
  filled?: boolean;
  pulse?: boolean;
  icon: ReactNode;
  footer?: ReactNode;
  style?: StyleProp<ViewStyle>;
}

const FILLED_TONES: Record<
  'teal' | 'coral' | 'ochre',
  { bg: string; border: string; iconBg: string; caption: string }
> = {
  teal: {
    bg: '#135e4f',
    border: 'rgba(196, 248, 231, 0.56)',
    iconBg: 'rgba(235, 255, 247, 0.18)',
    caption: '#e4f5ef',
  },
  coral: {
    bg: '#9b3420',
    border: 'rgba(255, 226, 214, 0.58)',
    iconBg: 'rgba(255, 246, 240, 0.18)',
    caption: '#fff0e8',
  },
  ochre: {
    bg: '#8f6008',
    border: 'rgba(255, 238, 200, 0.56)',
    iconBg: 'rgba(255, 246, 232, 0.18)',
    caption: '#fff4df',
  },
};

/**
 * Compact glassy telemetry tile matching HackAtlonACIEE's `.gd-metric.sh-tile`:
 * supports neutral frosted glass or rich filled glass (`teal`, `coral`, `ochre`)
 * with an optional alarm pulse ring.
 */
export function SensorTile({
  isDark,
  label,
  value,
  unit,
  caption,
  tone,
  filled = false,
  pulse = false,
  icon,
  footer,
  style,
}: SensorTileProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const tp = tone ? getTonePalette(tone, glass) : null;
  const isFilled = filled && (tone === 'teal' || tone === 'coral' || tone === 'ochre');
  const filledSpec = isFilled ? FILLED_TONES[tone] : null;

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

  const innerContent = (
    <>
      <View style={styles.topRow}>
        <Text
          style={[
            styles.label,
            { color: filledSpec ? filledSpec.caption : glass.muted },
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
        <View
          style={[
            styles.iconCircle,
            {
              backgroundColor: filledSpec
                ? filledSpec.iconBg
                : tp
                ? tp.bg
                : glass.inner,
              borderColor: filledSpec
                ? 'rgba(255,255,255,0.22)'
                : tp
                ? tp.border
                : glass.line,
            },
          ]}
        >
          {icon}
        </View>
      </View>

      <View style={styles.valueRow}>
        <Text
          style={[
            styles.value,
            { color: filledSpec ? '#ffffff' : tp ? tp.fg : glass.ink },
          ]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {value}
        </Text>
        {unit ? (
          <Text
            style={[
              styles.unit,
              { color: filledSpec ? filledSpec.caption : glass.muted },
            ]}
          >
            {unit}
          </Text>
        ) : null}
      </View>

      {caption ? (
        <Text
          style={[
            styles.caption,
            { color: filledSpec ? filledSpec.caption : glass.muted },
          ]}
          numberOfLines={2}
        >
          {caption}
        </Text>
      ) : null}

      {footer}
    </>
  );

  if (filledSpec) {
    const pulseBorderColor = pulse
      ? pulseAnim.interpolate({
          inputRange: [0, 1],
          outputRange: [filledSpec.border, '#ff9d85'],
        })
      : filledSpec.border;

    return (
      <Animated.View
        style={[
          styles.card,
          styles.filledOuter,
          {
            backgroundColor: filledSpec.bg,
            borderColor: pulseBorderColor,
            shadowColor: glass.shadow,
          },
          style,
        ]}
      >
        <View style={styles.filledSpecular} pointerEvents="none" />
        <View style={styles.filledBody}>{innerContent}</View>
      </Animated.View>
    );
  }

  return (
    <GlassCard
      isDark={isDark}
      tone={tone}
      contentPadding={14}
      style={[styles.card, style]}
    >
      {innerContent}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    minWidth: 145,
  },
  filledOuter: {
    borderRadius: 22,
    borderWidth: 1.5,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 16,
    elevation: 5,
    position: 'relative',
  },
  filledSpecular: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
  },
  filledBody: {
    padding: 14,
    gap: 10,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  label: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    flex: 1,
  },
  iconCircle: {
    width: 30,
    height: 30,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
    marginTop: 2,
  },
  value: {
    fontFamily: FONTS.extrabold,
    fontSize: 28,
    letterSpacing: -0.8,
  },
  unit: {
    fontFamily: FONTS.semibold,
    fontSize: 14,
  },
  caption: {
    fontFamily: FONTS.medium,
    fontSize: 12,
    lineHeight: 16,
  },
});
