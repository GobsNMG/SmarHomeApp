import React, { useId, useMemo, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Path,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import { useSettings } from '../context/SettingsContext';
import { HistoryPoint } from '../types/smarthome';
import { formatDateTime } from '../utils/formatters';

interface SensorLineChartProps {
  title: string;
  unit: string;
  data: HistoryPoint[];
  accentColor: string;
  secondaryColor?: string;
  thresholdMax?: number;
  thresholdMin?: number;
  valueTransform?: (val: number) => number;
  height?: number;
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${points[1].x.toFixed(
      1
    )} ${points[1].y.toFixed(1)}`;
  }
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i === 0 ? i : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2 < points.length ? i + 2 : i + 1];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(
      1
    )}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function SensorLineChart({
  title,
  unit,
  data,
  accentColor,
  secondaryColor,
  thresholdMax,
  thresholdMin,
  valueTransform,
  height = 200,
}: SensorLineChartProps) {
  const { theme } = useSettings();
  const { colors } = theme;
  const rawId = useId();
  const sanitizedId = useMemo(() => rawId.replace(/[^a-zA-Z0-9_-]/g, ''), [rawId]);
  const [chartWidth, setChartWidth] = useState(320);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const numericPoints = useMemo(() => {
    return data
      .filter((d) => typeof d.value === 'number' && !Number.isNaN(d.value))
      .map((d) => ({
        timestamp: d.timestamp,
        value: valueTransform ? valueTransform(d.value as number) : (d.value as number),
      }));
  }, [data, valueTransform]);

  const padLeft = 40;
  const padRight = 14;
  const padTop = 18;
  const padBottom = 26;
  const plotWidth = Math.max(120, chartWidth - padLeft - padRight);
  const plotHeight = Math.max(80, height - padTop - padBottom);

  const stats = useMemo(() => {
    if (numericPoints.length === 0) return null;
    const vals = numericPoints.map((p) => p.value);
    const rawMin = Math.min(...vals);
    const rawMax = Math.max(...vals);
    const candidates = [rawMin, rawMax];
    if (thresholdMax !== undefined) candidates.push(thresholdMax);
    if (thresholdMin !== undefined) candidates.push(thresholdMin);
    const domainMin = Math.min(...candidates);
    const domainMax = Math.max(...candidates);
    const span = Math.max(1, domainMax - domainMin);
    return {
      rawMin,
      rawMax,
      yMin: domainMin - span * 0.14,
      yMax: domainMax + span * 0.14,
    };
  }, [numericPoints, thresholdMax, thresholdMin]);

  const coords = useMemo(() => {
    if (!stats || numericPoints.length === 0) return [];
    const span = Math.max(0.001, stats.yMax - stats.yMin);
    return numericPoints.map((pt, idx) => {
      const x =
        numericPoints.length === 1
          ? padLeft + plotWidth / 2
          : padLeft + (idx / (numericPoints.length - 1)) * plotWidth;
      const y = padTop + plotHeight - ((pt.value - stats.yMin) / span) * plotHeight;
      return { x, y, ...pt };
    });
  }, [numericPoints, plotHeight, plotWidth, stats]);

  const linePath = useMemo(() => buildSmoothPath(coords), [coords]);

  const areaPath = useMemo(() => {
    if (coords.length === 0) return '';
    const bottomY = padTop + plotHeight;
    return `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${bottomY.toFixed(
      1
    )} L ${coords[0].x.toFixed(1)} ${bottomY.toFixed(1)} Z`;
  }, [coords, linePath, plotHeight]);

  const handleLayout = (e: LayoutChangeEvent) => {
    const width = e.nativeEvent.layout.width;
    if (width > 0) setChartWidth(width);
  };

  const handleTouch = (locationX: number) => {
    if (coords.length === 0) return;
    let closestIdx = 0;
    let bestDist = Infinity;
    coords.forEach((pt, idx) => {
      const dist = Math.abs(pt.x - locationX);
      if (dist < bestDist) {
        bestDist = dist;
        closestIdx = idx;
      }
    });
    setSelectedIndex(closestIdx);
  };

  const selectedPoint =
    selectedIndex !== null && coords[selectedIndex] ? coords[selectedIndex] : null;

  const yToPixel = (val: number): number => {
    if (!stats) return padTop;
    const span = Math.max(0.001, stats.yMax - stats.yMin);
    return padTop + plotHeight - ((val - stats.yMin) / span) * plotHeight;
  };

  const areaGradId = `chart-area-${sanitizedId}`;
  const strokeGradId = `chart-stroke-${sanitizedId}`;
  const endStrokeColor = secondaryColor ?? colors.accentTurquoise;

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
      onLayout={handleLayout}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
        {stats ? (
          <View style={styles.statBadges}>
            <View style={[styles.statPill, { backgroundColor: colors.surfaceElevated }]}>
              <Text style={[styles.statText, { color: colors.textSecondary }]}>
                Min {stats.rawMin.toFixed(1)}
                {unit}
              </Text>
            </View>
            <View style={[styles.statPill, { backgroundColor: colors.surfaceElevated }]}>
              <Text style={[styles.statText, { color: colors.textSecondary }]}>
                Max {stats.rawMax.toFixed(1)}
                {unit}
              </Text>
            </View>
          </View>
        ) : null}
      </View>

      {selectedPoint ? (
        <View
          style={[
            styles.tooltip,
            { backgroundColor: colors.surfaceElevated, borderColor: colors.borderStrong },
          ]}
        >
          <Text style={[styles.tooltipValue, { color: accentColor }]}>
            {selectedPoint.value.toFixed(1)} {unit}
          </Text>
          <Text style={[styles.tooltipTime, { color: colors.textSecondary }]}>
            {formatDateTime(selectedPoint.timestamp)}
          </Text>
        </View>
      ) : null}

      {numericPoints.length === 0 || !stats ? (
        <View style={[styles.emptyBox, { height }]}>
          <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>
            No historical readings available for this range.
          </Text>
        </View>
      ) : (
        <Pressable
          onPress={(e) => handleTouch(e.nativeEvent.locationX)}
          style={{ width: '100%' }}
        >
          <Svg width={chartWidth} height={height}>
            <Defs>
              <LinearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={accentColor} stopOpacity="0.28" />
                <Stop offset="1" stopColor={endStrokeColor} stopOpacity="0.01" />
              </LinearGradient>
              <LinearGradient id={strokeGradId} x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor={accentColor} />
                <Stop offset="1" stopColor={endStrokeColor} />
              </LinearGradient>
            </Defs>

            {[0, 0.5, 1].map((ratio) => {
              const y = padTop + plotHeight * ratio;
              const labelVal = stats.yMax - (stats.yMax - stats.yMin) * ratio;
              return (
                <React.Fragment key={ratio}>
                  <Line
                    x1={padLeft}
                    y1={y}
                    x2={padLeft + plotWidth}
                    y2={y}
                    stroke={colors.border}
                    strokeDasharray="3,5"
                    strokeWidth={1}
                  />
                  <SvgText x={4} y={y + 4} fontSize={10} fill={colors.textMuted}>
                    {labelVal.toFixed(0)}
                  </SvgText>
                </React.Fragment>
              );
            })}

            {thresholdMax !== undefined ? (
              <Line
                x1={padLeft}
                y1={yToPixel(thresholdMax)}
                x2={padLeft + plotWidth}
                y2={yToPixel(thresholdMax)}
                stroke={colors.accentOrange}
                strokeDasharray="5,4"
                strokeWidth={1.2}
                opacity={0.75}
              />
            ) : null}

            {thresholdMin !== undefined ? (
              <Line
                x1={padLeft}
                y1={yToPixel(thresholdMin)}
                x2={padLeft + plotWidth}
                y2={yToPixel(thresholdMin)}
                stroke={colors.accentCyan}
                strokeDasharray="5,4"
                strokeWidth={1.2}
                opacity={0.75}
              />
            ) : null}

            <Path d={areaPath} fill={`url(#${areaGradId})`} />
            <Path
              d={linePath}
              fill="none"
              stroke={`url(#${strokeGradId})`}
              strokeWidth={2.5}
              strokeLinecap="round"
            />

            {selectedPoint ? (
              <>
                <Line
                  x1={selectedPoint.x}
                  y1={padTop}
                  x2={selectedPoint.x}
                  y2={padTop + plotHeight}
                  stroke={colors.borderStrong}
                  strokeDasharray="2,3"
                  strokeWidth={1}
                />
                <Circle
                  cx={selectedPoint.x}
                  cy={selectedPoint.y}
                  r={8}
                  fill={accentColor}
                  opacity={0.22}
                />
                <Circle
                  cx={selectedPoint.x}
                  cy={selectedPoint.y}
                  r={4.5}
                  fill={accentColor}
                  stroke={colors.surface}
                  strokeWidth={2}
                />
              </>
            ) : null}

            <SvgText x={padLeft} y={height - 6} fontSize={10} fill={colors.textMuted}>
              {new Date(numericPoints[0].timestamp).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </SvgText>
            <SvgText
              x={padLeft + plotWidth - 36}
              y={height - 6}
              fontSize={10}
              fill={colors.textMuted}
            >
              {new Date(numericPoints[numericPoints.length - 1].timestamp).toLocaleTimeString(
                [],
                { hour: '2-digit', minute: '2-digit' }
              )}
            </SvgText>
          </Svg>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 22,
    borderWidth: 1,
    paddingVertical: 16,
    paddingHorizontal: 12,
    marginBottom: 14,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 6,
    marginBottom: 10,
    gap: 8,
  },
  title: {
    fontSize: 14.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  statBadges: {
    flexDirection: 'row',
    gap: 6,
  },
  statPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statText: {
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  tooltip: {
    marginHorizontal: 6,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  tooltipValue: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  tooltipTime: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
