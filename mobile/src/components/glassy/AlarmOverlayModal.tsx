import { Flame, Lock, ShieldAlert, ThermometerSun, VolumeX } from 'lucide-react-native';
import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { HubClient } from '../../services/smarthome/hubClient';
import { fmtTime } from '../../services/smarthome/parsers';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../theme/theme';
import type { HubState } from '../../types/hub';
import { AuthImage } from './AuthImage';

interface AlarmOverlayModalProps {
  state: HubState | null;
  client: HubClient | null;
  token: string | null;
  snapshotUri: string | null;
  dismissedKey: string | null;
  isDark: boolean;
  onAck: () => void;
  onDisarm: () => void;
  onLockdown: () => void;
  onMinimize: () => void;
  onUnauthorized?: (reason: string) => void;
}

const ALARM_TITLES: Record<string, string> = {
  gas: 'GAS EMERGENCY',
  heat: 'HIGH TEMPERATURE',
};

/**
 * Full-attention emergency modal matching HackAtlonACIEE's `AlarmBanner`:
 * driven strictly by `state.banner` so pressing Acknowledge (`POST /api/security/ack`)
 * closes it reliably and ADC jitter never causes flicker.
 */
export function AlarmOverlayModal({
  state,
  client,
  token,
  snapshotUri,
  dismissedKey,
  isDark,
  onAck,
  onDisarm,
  onLockdown,
  onMinimize,
  onUnauthorized,
}: AlarmOverlayModalProps) {
  const banner = state?.banner;
  if (!state || !banner) return null;

  const alarmKey = `${banner.kind}-${banner.at}`;
  if (dismissedKey === alarmKey) return null;

  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const sec = state.security;
  const title = ALARM_TITLES[banner.kind] ?? 'SECURITY ALERT';
  const lockedDown = state.door.lockdown === 1 || state.door.want_lockdown;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onMinimize}>
      <View style={styles.backdrop}>
        <ScrollView contentContainerStyle={styles.scrollCenter}>
          <View
            style={[
              styles.card,
              {
                backgroundColor: isDark ? '#3a1d18' : '#fff3f0',
                borderColor: glass.coral,
              },
            ]}
          >
            <View style={[styles.badge, { backgroundColor: glass.coral }]}>
              {banner.kind === 'gas' ? (
                <Flame size={22} color="#fffaf5" />
              ) : banner.kind === 'heat' ? (
                <ThermometerSun size={22} color="#fffaf5" />
              ) : (
                <ShieldAlert size={22} color="#fffaf5" />
              )}
              <Text style={styles.badgeText}>CRITICAL EMERGENCY</Text>
            </View>

            <Text style={[styles.title, { color: isDark ? '#fff6e9' : '#2a130e' }]}>
              {title}
            </Text>
            <Text style={[styles.desc, { color: isDark ? '#f5d7cf' : '#53261d' }]}>
              {banner.msg}
              {banner.at ? ` · ${fmtTime(banner.at)}` : ''}
            </Text>

            {banner.snapshot && (client?.encrypted || (snapshotUri && token)) ? (
              <AuthImage
                client={client}
                snapshotName={banner.snapshot}
                uri={snapshotUri}
                token={token}
                onUnauthorized={onUnauthorized}
                isDark={isDark}
                containerStyle={styles.snapBox}
                resizeMode="contain"
              />
            ) : null}

            <View style={styles.actions}>
              <Pressable
                onPress={onAck}
                style={[styles.btn, { backgroundColor: glass.coral }]}
              >
                <VolumeX size={17} color="#fffaf5" />
                <Text style={styles.btnLightText}>Acknowledge</Text>
              </Pressable>

              {sec.intruder && sec.mode === 'AWAY' ? (
                <Pressable
                  onPress={onDisarm}
                  style={[styles.btn, { backgroundColor: glass.primary }]}
                >
                  <Text style={[styles.btnDarkText, { color: glass.onPrimary }]}>
                    Disarm (PIN)
                  </Text>
                </Pressable>
              ) : null}

              {sec.intruder && !lockedDown ? (
                <Pressable
                  onPress={onLockdown}
                  style={[
                    styles.btn,
                    {
                      backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : '#ffffff',
                      borderWidth: 1,
                      borderColor: glass.coralBorder,
                    },
                  ]}
                >
                  <Lock size={16} color={glass.coral} />
                  <Text style={[styles.btnOutlineText, { color: glass.coral }]}>
                    Enable Lockdown
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                onPress={onMinimize}
                style={[
                  styles.minimizeBtn,
                  {
                    borderColor: isDark ? 'rgba(255,255,255,0.18)' : 'rgba(164,60,39,0.25)',
                  },
                ]}
              >
                <Text
                  style={[
                    styles.minimizeText,
                    { color: isDark ? '#e5d5c7' : '#5e3931' },
                  ]}
                >
                  Dismiss Overlay (Banner Remains Active)
                </Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(24, 9, 7, 0.80)',
  },
  scrollCenter: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    borderRadius: 26,
    borderWidth: 2,
    padding: 22,
    gap: 14,
  },
  badge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  badgeText: {
    fontFamily: FONTS.extrabold,
    fontSize: 12,
    color: '#fffaf5',
    letterSpacing: 0.6,
  },
  title: {
    fontFamily: FONTS.extrabold,
    fontSize: 24,
    letterSpacing: -0.4,
  },
  desc: {
    fontFamily: FONTS.medium,
    fontSize: 14,
    lineHeight: 20,
  },
  snapBox: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#120d0b',
  },
  actions: {
    gap: 10,
    marginTop: 4,
  },
  btn: {
    height: 48,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnLightText: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: '#fffaf5',
  },
  btnDarkText: {
    fontFamily: FONTS.bold,
    fontSize: 15,
  },
  btnOutlineText: {
    fontFamily: FONTS.bold,
    fontSize: 15,
  },
  minimizeBtn: {
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  minimizeText: {
    fontFamily: FONTS.semibold,
    fontSize: 12,
  },
});
