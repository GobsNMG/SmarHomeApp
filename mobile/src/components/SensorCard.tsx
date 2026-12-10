import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSettings } from '../context/SettingsContext';
import { CameraConnectionStatus, SensorStatus } from '../types/smarthome';
import { formatRelativeTime, formatTimestamp, getStatusVisuals } from '../utils/formatters';
import { AnimatedCard } from './AnimatedCard';
import { GradientAccentBar } from './GradientAccentBar';
import { StatusBadge } from './StatusBadge';

interface SensorCardProps {
  title: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  valueText: string;
  subtitle?: string;
  status: SensorStatus | CameraConnectionStatus;
  online: boolean;
  lastUpdated: string | null;
  onPress?: () => void;
  compact?: boolean;
  progress?: number | null;
  gradientColors?: readonly [string, string] | readonly [string, string, string];
}

export function SensorCard({
  title,
  icon,
  valueText,
  subtitle,
  status,
  online,
  lastUpdated,
  onPress,
  compact = false,
  progress,
  gradientColors,
}: SensorCardProps) {
  const { theme } = useSettings();
  const { colors } = theme;
  const effectiveStatus = online ? status : status === 'not_connected' ? 'not_connected' : 'offline';
  const visuals = getStatusVisuals(effectiveStatus, colors);

  const borderTint =
    effectiveStatus === 'critical'
      ? colors.critical
      : effectiveStatus === 'warning'
      ? colors.warning
      : colors.border;

  return (
    <AnimatedCard
      onPress={onPress}
      borderColor={borderTint}
      style={compact ? styles.cardCompact : styles.cardPad}
    >
      <View style={styles.headerRow}>
        <View
          style={[
            styles.iconBox,
            { backgroundColor: visuals.bg, borderColor: colors.border },
          ]}
        >
          <MaterialCommunityIcons name={icon} size={20} color={visuals.color} />
        </View>
        <View style={styles.badgesCol}>
          <StatusBadge status={effectiveStatus} compact />
        </View>
      </View>

      <Text style={[styles.title, { color: colors.textSecondary }]} numberOfLines={1}>
        {title}
      </Text>
      <Text
        style={[
          styles.value,
          compact && styles.valueCompact,
          { color: online ? colors.textPrimary : colors.textMuted },
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {valueText}
      </Text>

      {progress !== undefined ? (
        <View style={styles.barWrap}>
          <GradientAccentBar
            progress={online ? progress : null}
            colors={gradientColors ?? [colors.accentCyan, colors.accentTurquoise]}
            height={5}
          />
        </View>
      ) : null}

      {subtitle ? (
        <Text style={[styles.subtitle, { color: colors.textMuted }]} numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}

      <View style={[styles.footer, { borderTopColor: colors.border }]}>
        <View style={styles.onlineRow}>
          <View
            style={[
              styles.onlineDot,
              { backgroundColor: online ? colors.normal : colors.offline },
            ]}
          />
          <Text style={[styles.footerText, { color: colors.textMuted }]}>
            {online ? 'Live' : status === 'not_connected' ? 'Standby' : 'Offline'}
          </Text>
        </View>
        <Text style={[styles.footerText, styles.footerTime, { color: colors.textMuted }]} numberOfLines={1}>
          {lastUpdated ? `${formatTimestamp(lastUpdated)} · ${formatRelativeTime(lastUpdated)}` : 'No data'}
        </Text>
      </View>
    </AnimatedCard>
  );
}

const styles = StyleSheet.create({
  cardPad: {
    padding: 16,
  },
  cardCompact: {
    padding: 14,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgesCol: {
    alignItems: 'flex-end',
  },
  title: {
    fontSize: 12.5,
    fontWeight: '600',
    letterSpacing: 0.2,
    marginBottom: 4,
  },
  value: {
    fontSize: 27,
    fontWeight: '800',
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
    marginBottom: 6,
  },
  valueCompact: {
    fontSize: 22,
  },
  barWrap: {
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 11.5,
    marginBottom: 10,
  },
  footer: {
    marginTop: 4,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  onlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  onlineDot: {
    width: 6,
    height: 6,
    borderRadius: 999,
  },
  footerText: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  footerTime: {
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
    textAlign: 'right',
  },
});
