import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSettings } from '../context/SettingsContext';
import { AlertRecord } from '../types/smarthome';
import { formatDateTime, getAlertVisuals } from '../utils/formatters';

interface AlertCardProps {
  alert: AlertRecord;
  onMarkRead: (id: string) => void;
  onResolve: (id: string) => void;
}

export function AlertCard({ alert, onMarkRead, onResolve }: AlertCardProps) {
  const { theme } = useSettings();
  const { colors } = theme;
  const visuals = getAlertVisuals(alert.category, alert.severity, colors);

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: !alert.is_resolved && alert.severity === 'critical'
            ? colors.critical
            : colors.border,
          opacity: alert.is_resolved ? 0.68 : 1,
        },
      ]}
    >
      <View style={[styles.accentStrip, { backgroundColor: visuals.color }]} />

      <View style={styles.contentCol}>
        <View style={styles.topRow}>
          <View style={styles.categoryWrap}>
            <View style={[styles.catBadge, { backgroundColor: visuals.bg }]}>
              <MaterialCommunityIcons
                name={visuals.icon as keyof typeof MaterialCommunityIcons.glyphMap}
                size={13}
                color={visuals.color}
              />
              <Text style={[styles.catText, { color: visuals.color }]}>
                {alert.category}
              </Text>
            </View>
            <View style={[styles.sensorChip, { backgroundColor: colors.surfaceElevated }]}>
              <Text style={[styles.sensorText, { color: colors.textSecondary }]}>
                {alert.source_sensor.toUpperCase()}
              </Text>
            </View>
          </View>

          <View style={styles.statusIndicators}>
            {!alert.is_read ? (
              <View style={[styles.unreadDot, { backgroundColor: colors.accentCyan }]} />
            ) : null}
            {alert.is_resolved ? (
              <Text style={[styles.resolvedLabel, { color: colors.normal }]}>
                RESOLVED
              </Text>
            ) : null}
          </View>
        </View>

        <Text style={[styles.title, { color: colors.textPrimary }]}>{alert.title}</Text>
        <Text style={[styles.desc, { color: colors.textSecondary }]}>
          {alert.description}
        </Text>

        <View style={[styles.footerRow, { borderTopColor: colors.border }]}>
          <Text style={[styles.time, { color: colors.textMuted }]}>
            {formatDateTime(alert.timestamp)}
          </Text>
          <View style={styles.actions}>
            {!alert.is_read ? (
              <Button
                mode="text"
                compact
                onPress={() => onMarkRead(alert.id)}
                textColor={colors.accentCyan}
              >
                Mark Read
              </Button>
            ) : null}
            {!alert.is_resolved ? (
              <Button
                mode="contained-tonal"
                compact
                onPress={() => onResolve(alert.id)}
                buttonColor={colors.normalBg}
                textColor={colors.normal}
              >
                Resolve
              </Button>
            ) : null}
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    marginBottom: 12,
    flexDirection: 'row',
    gap: 12,
    overflow: 'hidden',
  },
  accentStrip: {
    width: 3.5,
    borderRadius: 99,
    alignSelf: 'stretch',
  },
  contentCol: {
    flex: 1,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  categoryWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  catBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  catText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  sensorChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  sensorText: {
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.4,
  },
  statusIndicators: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
  },
  resolvedLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
  },
  desc: {
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 12,
  },
  footerRow: {
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  time: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
