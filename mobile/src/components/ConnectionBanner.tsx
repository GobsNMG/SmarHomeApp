import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSettings } from '../context/SettingsContext';
import { useSmartHome } from '../context/SmartHomeContext';
import { formatTimestamp } from '../utils/formatters';

export function ConnectionBanner() {
  const { theme, clientConfig } = useSettings();
  const { providerMode, connectionStatus, lastSyncTimestamp, wsState, error, reconnect } =
    useSmartHome();
  const router = useRouter();
  const { colors } = theme;

  if (wsState === 'connected' && !error) {
    return null;
  }

  const isReconnecting = wsState === 'reconnecting' || wsState === 'connecting';
  const accent = isReconnecting ? colors.accentOrange : colors.critical;
  const bg = isReconnecting ? colors.warningBg : colors.criticalBg;

  const targetEndpoint =
    providerMode === 'raspberry_pi_ssh'
      ? `${connectionStatus.host}:${connectionStatus.port}`
      : `${clientConfig.serverIp}:${clientConfig.serverPort}`;

  const titleText =
    providerMode === 'raspberry_pi_ssh'
      ? isReconnecting
        ? `Connecting to Pi (${clientConfig.raspberryPi.useSshTunnel ? 'SSH ' : ''}${targetEndpoint})`
        : 'Raspberry Pi Disconnected'
      : isReconnecting
      ? `Connecting to ${targetEndpoint}`
      : 'Disconnected from Server';

  const subtitleParts: string[] = [];
  if (error) subtitleParts.push(error);
  if (lastSyncTimestamp) subtitleParts.push(`Last sync ${formatTimestamp(lastSyncTimestamp)}`);

  return (
    <View
      style={[
        styles.banner,
        { backgroundColor: colors.surface, borderColor: accent },
      ]}
    >
      <View style={[styles.accentBar, { backgroundColor: accent }]} />
      <View style={[styles.iconPill, { backgroundColor: bg }]}>
        <MaterialCommunityIcons
          name={isReconnecting ? 'wifi-sync' : 'wifi-off'}
          size={18}
          color={accent}
        />
      </View>
      <View style={styles.textCol}>
        <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>
          {titleText}
        </Text>
        {subtitleParts.length > 0 ? (
          <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={2}>
            {subtitleParts.join(' • ')}
          </Text>
        ) : null}
      </View>
      <View style={styles.actions}>
        <Button compact mode="text" textColor={accent} onPress={reconnect}>
          Retry
        </Button>
        <Button
          compact
          mode="text"
          textColor={colors.accentCyan}
          onPress={() => router.navigate('/(tabs)/settings')}
        >
          Setup
        </Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderRadius: 18,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    overflow: 'hidden',
  },
  accentBar: {
    width: 3,
    alignSelf: 'stretch',
    borderRadius: 99,
  },
  iconPill: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
  },
  title: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 11,
    marginTop: 2,
    lineHeight: 15,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
