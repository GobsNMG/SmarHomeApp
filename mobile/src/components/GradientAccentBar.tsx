import React, { useId, useMemo, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useSettings } from '../context/SettingsContext';

interface GradientAccentBarProps {
  /** Normalized progress in [0, 1]; null renders an empty track. */
  progress: number | null;
  colors?: readonly [string, string] | readonly [string, string, string];
  height?: number;
}

export function GradientAccentBar({
  progress,
  colors: gradientColors,
  height = 6,
}: GradientAccentBarProps) {
  const { theme } = useSettings();
  const [width, setWidth] = useState(140);
  const rawId = useId();
  const gradId = useMemo(() => `bar-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`, [rawId]);

  const palette = gradientColors ?? [theme.colors.accentCyan, theme.colors.accentTurquoise];
  const clamped =
    progress !== null && Number.isFinite(progress)
      ? Math.max(0.04, Math.min(1, progress))
      : 0;
  const fillWidth = clamped > 0 ? Math.max(height, width * clamped) : 0;

  const onLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0) setWidth(w);
  };

  return (
    <View style={[styles.wrap, { height }]} onLayout={onLayout}>
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
            {palette.map((stopColor, idx) => (
              <Stop
                key={idx}
                offset={`${Math.round((idx / Math.max(1, palette.length - 1)) * 100)}%`}
                stopColor={stopColor}
              />
            ))}
          </LinearGradient>
        </Defs>
        <Rect
          x={0}
          y={0}
          width={width}
          height={height}
          rx={height / 2}
          fill={theme.colors.gaugeTrack}
        />
        {fillWidth > 0 ? (
          <Rect
            x={0}
            y={0}
            width={fillWidth}
            height={height}
            rx={height / 2}
            fill={`url(#${gradId})`}
          />
        ) : null}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    overflow: 'hidden',
  },
});
