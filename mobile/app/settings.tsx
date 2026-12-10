import { useRouter } from 'expo-router';
import {
  Activity,
  ArrowLeft,
  Bell,
  Cpu,
  HardDrive,
  LogOut,
  Monitor,
  Moon,
  RefreshCw,
  Server,
  ShieldCheck,
  Sun,
} from 'lucide-react-native';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackdrop } from '../src/components/glassy/GlassBackdrop';
import { GlassCard } from '../src/components/glassy/GlassCard';
import { StatusPill } from '../src/components/glassy/StatusPill';
import { useHub } from '../src/context/HubContext';
import { sendTestNotification } from '../src/services/notificationService';
import { SmartHomeHubClient } from '../src/services/smarthome/SmartHomeHubClient';
import { fmtDuration, fmtTime, normalizeBaseUrl } from '../src/services/smarthome/parsers';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../src/theme/theme';
import type { HealthResponse } from '../src/types/hub';

/**
 * System & Settings screen accessed from the TopBar.
 * Displays real Raspberry Pi host/Go diagnostics from `/api/state -> system`,
 * server URL configuration (LAN / WireGuard VPN), SecureStore session status,
 * theme switching, and local notifications check.
 */
export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    serverUrl,
    phase,
    transport,
    state,
    lastSyncedAt,
    lastError,
    isDark,
    actions,
    updateServerUrl,
    reconnect,
    logout,
    toggleTheme,
  } = useHub();

  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const [draftUrl, setDraftUrl] = useState(serverUrl);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [healthResult, setHealthResult] = useState<HealthResponse | null>(null);
  const sys = state?.system;

  const goBackSafely = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  };

  const applyServerUrl = async () => {
    try {
      await updateServerUrl(draftUrl);
      actions.toast('Server URL updated');
      reconnect();
    } catch (e) {
      actions.toast(e instanceof Error ? e.message : 'Invalid URL', true);
    }
  };

  const runHealthProbe = async () => {
    setCheckingHealth(true);
    setHealthResult(null);
    try {
      const normalized = normalizeBaseUrl(draftUrl);
      setDraftUrl(normalized);
      const probe = new SmartHomeHubClient({ baseUrl: normalized, token: '' });
      const res = await probe.checkHealth();
      setHealthResult(res);
      actions.toast(`Hub ${res.status} · Arduino ${res.serial_online ? 'online' : 'offline'}`);
    } catch (e) {
      actions.toast(e instanceof Error ? e.message : 'Health check failed', true);
    } finally {
      setCheckingHealth(false);
    }
  };

  const triggerTestNotif = async () => {
    const ok = await sendTestNotification();
    actions.toast(
      ok
        ? 'Local test notification scheduled'
        : 'Local notification permission denied or unsupported',
      !ok
    );
  };

  return (
    <GlassBackdrop isDark={isDark}>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          {
            paddingTop: Math.max(12, insets.top + 8),
            paddingBottom: Math.max(24, insets.bottom + 16),
          },
        ]}
      >
        <View style={styles.header}>
          <Pressable
            onPress={goBackSafely}
            style={[
              styles.backBtn,
              { backgroundColor: glass.card, borderColor: glass.rim },
            ]}
          >
            <ArrowLeft size={18} color={glass.ink} />
          </Pressable>
          <View style={styles.headerText}>
            <Text style={[styles.headerTitle, { color: glass.ink }]}>
              System & Settings
            </Text>
            <Text style={[styles.headerSub, { color: glass.muted }]}>
              Hub connection, Raspberry Pi diagnostics & security
            </Text>
          </View>
        </View>

        <GlassCard
          isDark={isDark}
          tone={phase === 'online' ? 'teal' : phase === 'connecting' ? 'ochre' : 'coral'}
          title="Connection & Session"
          subtitle={`Transport: ${transport}${
            lastSyncedAt ? ` · Last sync ${fmtTime(lastSyncedAt)}` : ''
          }`}
          rightSlot={
            <StatusPill
              isDark={isDark}
              tone={phase === 'online' ? 'teal' : phase === 'connecting' ? 'ochre' : 'coral'}
              label={phase.toUpperCase()}
              compact
            />
          }
        >
          {lastError ? (
            <Text style={[styles.errText, { color: glass.coral }]}>
              Last error: {lastError}
            </Text>
          ) : null}

          <View style={styles.field}>
            <View style={styles.labelRow}>
              <Server size={14} color={glass.muted} />
              <Text style={[styles.label, { color: glass.muted }]}>
                SmartHome Hub URL (LAN / WireGuard VPN)
              </Text>
            </View>
            <TextInput
              value={draftUrl}
              onChangeText={setDraftUrl}
              placeholder="http://192.168.0.103:8080"
              placeholderTextColor={glass.muted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={[
                styles.input,
                {
                  backgroundColor: glass.inner,
                  borderColor: glass.line,
                  color: glass.ink,
                },
              ]}
            />
          </View>

          <View style={styles.storageNote}>
            <ShieldCheck size={15} color={glass.teal} />
            <Text style={[styles.storageText, { color: glass.muted }]}>
              {Platform.OS === 'web'
                ? 'Bearer token held in process RAM only (never web storage or URL).'
                : 'Bearer token stored encrypted in hardware SecureStore (never AsyncStorage or URL).'}
            </Text>
          </View>

          <View style={styles.btnRow}>
            <Pressable
              onPress={() => void applyServerUrl()}
              style={[styles.primaryBtn, { backgroundColor: glass.primary }]}
            >
              <Text style={[styles.primaryBtnText, { color: glass.onPrimary }]}>
                Save & Reconnect
              </Text>
            </Pressable>

            <Pressable
              disabled={checkingHealth}
              onPress={() => void runHealthProbe()}
              style={[
                styles.secondaryBtn,
                { backgroundColor: glass.inner, borderColor: glass.line },
              ]}
            >
              {checkingHealth ? (
                <ActivityIndicator size="small" color={glass.ink} />
              ) : (
                <Activity size={15} color={glass.teal} />
              )}
              <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                Check Health
              </Text>
            </Pressable>

            <Pressable
              onPress={reconnect}
              style={[
                styles.secondaryBtn,
                { backgroundColor: glass.inner, borderColor: glass.line },
              ]}
            >
              <RefreshCw size={15} color={glass.ink} />
              <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                Reconnect
              </Text>
            </Pressable>
          </View>

          {healthResult ? (
            <StatusPill
              isDark={isDark}
              tone={healthResult.serial_online ? 'teal' : 'ochre'}
              label={`/api/health: ${healthResult.status} · Arduino ${
                healthResult.serial_online ? 'online' : healthResult.serial_connected ? 'connected' : 'offline'
              }`}
              compact
            />
          ) : null}

          <Text style={[styles.notifHint, { color: glass.muted }]}>
            LAN: http://192.168.x.x:8080 · WireGuard VPN: https://10.8.x.x · Emulator SSH tunnel: http://10.0.2.2:8080
          </Text>

          <Pressable
            onPress={() => void logout('Disconnected by user')}
            style={[
              styles.logoutBtn,
              { backgroundColor: glass.coralBg, borderColor: glass.coralBorder },
            ]}
          >
            <LogOut size={16} color={glass.coral} />
            <Text style={[styles.logoutText, { color: glass.coral }]}>
              Disconnect & Clear Token
            </Text>
          </Pressable>
        </GlassCard>

        <GlassCard
          isDark={isDark}
          title="Raspberry Pi & Go Diagnostics"
          subtitle={
            sys
              ? `Env: ${sys.env} · Status: ${sys.backend_status}${sys.sim ? ' · Simulator active' : ''}`
              : 'Waiting for `/api/state -> system` diagnostics payload'
          }
          rightSlot={<Cpu size={19} color={glass.teal} />}
        >
          {sys ? (
            <View style={styles.diagList}>
              <DiagRow
                label="Backend Uptime"
                value={fmtDuration(sys.uptime_seconds)}
                isDark={isDark}
              />
              <DiagRow
                label="Host Uptime"
                value={
                  sys.host_uptime_available
                    ? fmtDuration(sys.host_uptime_seconds)
                    : 'Unavailable on host'
                }
                isDark={isDark}
              />
              <DiagRow
                label="CPU / Load (1m)"
                value={`${sys.cpu_cores} cores · ${
                  sys.load_available && sys.load_1m != null
                    ? sys.load_1m.toFixed(2)
                    : 'N/A'
                }`}
                isDark={isDark}
              />
              <DiagRow
                label="CPU Temperature"
                value={
                  sys.cpu_temp_available && sys.cpu_temp_c != null
                    ? `${sys.cpu_temp_c.toFixed(1)} °C`
                    : 'Unavailable on host'
                }
                isDark={isDark}
              />
              <DiagRow
                label="Memory"
                value={
                  sys.memory_available &&
                  sys.memory_used_mb != null &&
                  sys.memory_total_mb != null
                    ? `${Math.round(sys.memory_used_mb)} / ${Math.round(
                        sys.memory_total_mb
                      )} MB (${Math.round(sys.memory_used_pct ?? 0)}%)`
                    : 'Unavailable'
                }
                isDark={isDark}
              />
              <DiagRow
                label="Disk Storage"
                value={
                  sys.disk_available &&
                  sys.disk_used_gb != null &&
                  sys.disk_total_gb != null
                    ? `${sys.disk_used_gb.toFixed(1)} / ${sys.disk_total_gb.toFixed(
                        1
                      )} GB (${Math.round(sys.disk_used_pct ?? 0)}%)`
                    : 'Unavailable'
                }
                isDark={isDark}
              />
              <DiagRow
                label="Active Streams"
                value={`${sys.sse_clients} SSE · ${sys.camera_streams} MJPEG · ${sys.goroutines} goroutines`}
                isDark={isDark}
              />
              <DiagRow
                label="Serial Link"
                value={`${sys.serial.port || 'unconfigured'} · ${
                  sys.serial.online ? 'online' : sys.serial.connected ? 'stale' : 'offline'
                } · seq ${sys.serial.seq}`}
                isDark={isDark}
              />
            </View>
          ) : (
            <View
              style={[
                styles.emptyDiag,
                { backgroundColor: glass.inner, borderColor: glass.line },
              ]}
            >
              <HardDrive size={20} color={glass.muted} />
              <Text style={[styles.emptyDiagText, { color: glass.muted }]}>
                System metrics appear once connected to SmartHome `/api/state`.
              </Text>
            </View>
          )}
        </GlassCard>

        {state ? (
          <GlassCard
            isDark={isDark}
            title="Hardware Safety & Camera Summary"
            subtitle="Thresholds enforced directly on Arduino & Go hub"
          >
            <View style={styles.diagList}>
              <DiagRow
                label="Gas Alarm Rule"
                value={
                  state.sensors
                    ? `Alarm below ${state.sensors.gas_alarm_below} (current ${state.sensors.gas})`
                    : 'No sensor telemetry'
                }
                isDark={isDark}
              />
              <DiagRow
                label="Heat Alarm Rule"
                value={
                  state.sensors
                    ? `Alarm above ${state.sensors.temp_alarm_above}°C`
                    : 'No sensor telemetry'
                }
                isDark={isDark}
              />
              <DiagRow
                label="Camera"
                value={
                  !state.camera.enabled
                    ? 'Disabled'
                    : state.camera.ok
                    ? `Online (${state.camera.fps.toFixed(1)} fps)`
                    : state.camera.error || 'Offline'
                }
                isDark={isDark}
              />
              <DiagRow
                label="AI Model"
                value={
                  !state.ai?.enabled
                    ? 'Disabled'
                    : state.ai.ready
                    ? `${state.ai.model || 'Ready'} (${state.ai.infer_ms} ms)`
                    : state.ai.error || 'Loading'
                }
                isDark={isDark}
              />
            </View>
          </GlassCard>
        ) : null}

        <GlassCard
          isDark={isDark}
          title="Appearance, Notifications & Kiosk"
          subtitle="Glassy theme, local alert notifications, and tablet view"
        >
          <View style={styles.btnRow}>
            <Pressable
              onPress={toggleTheme}
              style={[
                styles.secondaryBtn,
                styles.growBtn,
                { backgroundColor: glass.inner, borderColor: glass.line },
              ]}
            >
              {isDark ? <Sun size={16} color={glass.ochre} /> : <Moon size={16} color={glass.ink} />}
              <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                {isDark ? 'Switch to Light Glass' : 'Switch to Dark Glass'}
              </Text>
            </Pressable>
          </View>

          <View style={styles.btnRow}>
            <Pressable
              onPress={() => void triggerTestNotif()}
              style={[
                styles.secondaryBtn,
                styles.growBtn,
                { backgroundColor: glass.inner, borderColor: glass.line },
              ]}
            >
              <Bell size={16} color={glass.teal} />
              <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                Test Local Notification
              </Text>
            </Pressable>

            <Pressable
              onPress={() => router.push('/kiosk')}
              style={[
                styles.secondaryBtn,
                { backgroundColor: glass.inner, borderColor: glass.line },
              ]}
            >
              <Monitor size={16} color={glass.ink} />
              <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                Kiosk
              </Text>
            </Pressable>
          </View>

          <Text style={[styles.notifHint, { color: glass.muted }]}>
            Local notifications trigger on incoming critical hub alerts while connected. Remote APNs/FCM push notifications require a development/production build and server push relay outside Expo Go.
          </Text>
        </GlassCard>
      </ScrollView>
    </GlassBackdrop>
  );
}

function DiagRow({
  label,
  value,
  isDark,
}: {
  label: string;
  value: string;
  isDark: boolean;
}) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  return (
    <View
      style={[
        styles.diagRow,
        { backgroundColor: glass.inner, borderColor: glass.line },
      ]}
    >
      <Text style={[styles.diagLabel, { color: glass.muted }]}>{label}</Text>
      <Text style={[styles.diagValue, { color: glass.ink }]} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: 14,
    gap: 14,
    maxWidth: 720,
    width: '100%',
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
    gap: 1,
  },
  headerTitle: {
    fontFamily: FONTS.extrabold,
    fontSize: 19,
  },
  headerSub: {
    fontFamily: FONTS.medium,
    fontSize: 12,
  },
  errText: {
    fontFamily: FONTS.semibold,
    fontSize: 12,
  },
  field: {
    gap: 6,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  label: {
    fontFamily: FONTS.semibold,
    fontSize: 12,
  },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontFamily: FONTS.medium,
    fontSize: 14,
  },
  storageNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  storageText: {
    fontFamily: FONTS.medium,
    fontSize: 12,
    flex: 1,
    lineHeight: 17,
  },
  btnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  primaryBtn: {
    flex: 1,
    minWidth: 140,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  primaryBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 14,
  },
  secondaryBtn: {
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 14,
  },
  growBtn: {
    flex: 1,
  },
  secondaryBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
  },
  logoutBtn: {
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  logoutText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
  },
  diagList: {
    gap: 7,
  },
  diagRow: {
    borderRadius: 13,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  diagLabel: {
    fontFamily: FONTS.semibold,
    fontSize: 12,
  },
  diagValue: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    textAlign: 'right',
    flex: 1,
  },
  emptyDiag: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    alignItems: 'center',
    gap: 6,
  },
  emptyDiagText: {
    fontFamily: FONTS.medium,
    fontSize: 12,
    textAlign: 'center',
  },
  notifHint: {
    fontFamily: FONTS.regular,
    fontSize: 11,
    lineHeight: 16,
  },
});
