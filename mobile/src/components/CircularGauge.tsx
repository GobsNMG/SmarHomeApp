import React, { useEffect, useId, useMemo, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSettings } from '../context/SettingsContext';
import { SensorStatus } from '../types/smarthome';

export interface CircularGaugeProps {
  size?: number;
  strokeWidth?: number;
  /** Normalized progress in [0, 1]. Pass null when offline or reading is unavailable. */
  progress: number | null;
  valueText: string;
  unitText?: string;
  label: string;
  sublabel?: string;
  gradientColors?: readonly [string, string] | readonly [string, string, string];
  icon?: keyof typeof MaterialCommunityIcons.glyphMap;
  online?: boolean;
  status?: SensorStatus;
}

const START_DEG = 150;
const SWEEP_DEG = 240;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number
): string {
  const clampedSweep = Math.max(0.5, endDeg - startDeg);
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, startDeg + clampedSweep);
  const largeArcFlag = clampedSweep > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(
    2
  )} 0 ${largeArcFlag} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export function CircularGauge({
  size = 138,
  strokeWidth = 10,
  progress,
  valueText,
  unitText,
  label,
  sublabel,
  gradientColors,
  icon,
  online = true,
  status = 'normal',
}: CircularGaugeProps) {
  const { theme } = useSettings();
  const { colors } = theme;
  const rawId = useId();
  const gradId = useMemo(() => `gauge-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`, [rawId]);

  const [fadeAnim] = useState(() => new Animated.Value(0.85));
  const [scaleAnim] = useState(() => new Animated.Value(0.97));

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 320,
        useNativeDriver: true,
      }),
      Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 8,
        tension: 90,
        useNativeDriver: true,
      }),
    ]).start();
  }, [fadeAnim, scaleAnim]);

  const palette = gradientColors ?? [colors.accentCyan, colors.accentTurquoise];
  const center = size / 2;
  const radius = Math.max(20, center - strokeWidth - 8);
  const trackPath = useMemo(
    () => describeArc(center, center, radius, START_DEG, START_DEG + SWEEP_DEG),
    [center, radius]
  );

  const clampedProgress =
    online && progress !== null && Number.isFinite(progress)
      ? Math.max(0, Math.min(1, progress))
      : null;

  const activeSweep = clampedProgress !== null ? Math.max(2, clampedProgress * SWEEP_DEG) : 0;
  const activePath = useMemo(() => {
    if (clampedProgress === null) return '';
    return describeArc(center, center, radius, START_DEG, START_DEG + activeSweep);
  }, [activeSweep, center, clampedProgress, radius]);

  const endpoint = useMemo(() => {
    if (clampedProgress === null) return null;
    return polarToCartesian(center, center, radius, START_DEG + activeSweep);
  }, [activeSweep, center, clampedProgress, radius]);

  const tickDots = useMemo(() => {
    const count = 9;
    const tickRadius = radius + strokeWidth * 0.72;
    return Array.from({ length: count }, (_, idx) => {
      const deg = START_DEG + (idx / (count - 1)) * SWEEP_DEG;
      return polarToCartesian(center, center, tickRadius, deg);
    });
  }, [center, radius, strokeWidth]);

  const endpointColor =
    status === 'critical'
      ? colors.critical
      : status === 'warning'
      ? colors.accentOrange
      : palette[palette.length - 1];

  return (
    <Animated.View
      style={[
        styles.wrapper,
        { opacity: fadeAnim, transform: [{ scale: scaleAnim }] },
      ]}
    >
      <View style={[styles.svgBox, { width: size, height: size }]}>
        <Svg width={size} height={size}>
          <Defs>
            <LinearGradient id={gradId} x1="0%" y1="100%" x2="100%" y2="0%">
              {palette.map((stopColor, idx) => (
                <Stop
                  key={idx}
                  offset={`${Math.round((idx / Math.max(1, palette.length - 1)) * 100)}%`}
                  stopColor={stopColor}
                />
              ))}
            </LinearGradient>
          </Defs>

          {/* Subtle outer tick markers */}
          {tickDots.map((pt, idx) => (
            <Circle
              key={idx}
              cx={pt.x}
              cy={pt.y}
              r={1.3}
              fill={colors.borderStrong}
            />
          ))}

          {/* Empty dark track */}
          <Path
            d={trackPath}
            fill="none"
            stroke={colors.gaugeTrack}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />

          {/* Active gradient arc */}
          {clampedProgress !== null && activePath ? (
            <>
              <Path
                d={activePath}
                fill="none"
                stroke={`url(#${gradId})`}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
              />
              {endpoint ? (
                <>
                  <Circle
                    cx={endpoint.x}
                    cy={endpoint.y}
                    r={strokeWidth * 0.7}
                    fill={endpointColor}
                    opacity={0.28}
                  />
                  <Circle
                    cx={endpoint.x}
                    cy={endpoint.y}
                    r={strokeWidth * 0.36}
                    fill="#FFFFFF"
                  />
                </>
              ) : null}
            </>
          ) : null}
        </Svg>

        <View style={styles.centerContent} pointerEvents="none">
          {icon ? (
            <MaterialCommunityIcons
              name={icon}
              size={16}
              color={online ? endpointColor : colors.offline}
              style={{ marginBottom: 2 }}
            />
          ) : null}
          <Text
            style={[
              styles.valueText,
              {
                color: online ? colors.textPrimary : colors.textMuted,
                fontSize: size < 130 ? 22 : 26,
              },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {valueText}
          </Text>
          {unitText ? (
            <Text style={[styles.unitText, { color: colors.textMuted }]}>{unitText}</Text>
          ) : null}
        </View>
      </View>

      <Text style={[styles.label, { color: colors.textPrimary }]} numberOfLines={1}>
        {label}
      </Text>
      {sublabel ? (
        <Text style={[styles.sublabel, { color: colors.textMuted }]} numberOfLines={1}>
          {sublabel}
        </Text>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
  },
  svgBox: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerContent: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  valueText: {
    fontWeight: '800',
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
  unitText: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 1,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: -6,
    letterSpacing: 0.2,
  },
  sublabel: {
    fontSize: 11,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
});
