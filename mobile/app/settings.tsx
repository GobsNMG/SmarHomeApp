import { useRouter } from 'expo-router';
import {
  Activity,
  ArrowLeft,
  Bell,
  Check,
  Cpu,
  HardDrive,
  LogOut,
  Monitor,
  Moon,
  QrCode,
  RefreshCw,
  Server,
  ShieldCheck,
  ShieldOff,
  Sun,
  Trash2,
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
import {
  fmtDateTime,
  fmtDuration,
  fmtTime,
  normalizeBaseUrl,
} from '../src/services/smarthome/parsers';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../src/theme/theme';
import type { HealthResponse } from '../src/types/hub';

/**
 * System & Settings screen accessed from the TopBar.
 * Displays active home pairing session info, multi-home switcher & removal controls,
 * real Raspberry Pi host/Go diagnostics from `/api/state -> system`,
 * server URL configuration (LAN / WireGuard VPN), theme switching, and notifications.
 */
export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    homes,
    activeHome,
    serverUrl,
    phase,
    transport,
    state,
    lastSyncedAt,
    lastError,
    isDark,
    actions,
    switchHome,
    removeHomeLocally,
    removePhoneFromHome,
    updateServerUrl,
    reconnect,
    logout,
    toggleTheme,
  } = useHub();

  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const [urlDraftState, setUrlDraftState] = useState<{ base: string; draft: string }>({
    base: serverUrl,
    draft: serverUrl,
  });
  const draftUrl = urlDraftState.base === serverUrl ? urlDraftState.draft : serverUrl;
  const setDraftUrl = (next: string) => setUrlDraftState({ base: serverUrl, draft: next });
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [healthState, setHealthState] = useState<{
    base: string;
    data: HealthResponse;
  } | null>(null);
  const healthResult = healthState?.base === serverUrl ? healthState.data : null;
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
      const normalized = normalizeBaseUrl(draftUrl);
      const changed = normalized !== serverUrl;
      await updateServerUrl(normalized);
      actions.toast('Server URL updated');
      if (!changed) {
        reconnect();
      }
    } catch (e) {
      actions.toast(e instanceof Error ? e.message : 'Invalid URL', true);
    }
  };

  const runHealthProbe = async () => {
    setCheckingHealth(true);
    setHealthState(null);
    try {
      const normalized = normalizeBaseUrl(draftUrl);
      setDraftUrl(normalized);
      const probe = new SmartHomeHubClient({ baseUrl: normalized, token: '' });
      const res = await probe.checkHealth();
      setHealthState({ base: serverUrl, data: res });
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
              Homes, hub connection, Raspberry Pi diagnostics & security
            </Text>
          </View>
        </View>

        <GlassCard
          isDark={isDark}
          title="Homes"
          subtitle={`${homes.length} configured ${homes.length === 1 ? 'home' : 'homes'} · Tap a home to switch`}
          rightSlot={
            <Pressable
              onPress={() => router.push('/pair')}
              style={[styles.addHomeBtn, { backgroundColor: glass.primary }]}
            >
              <QrCode size={14} color={glass.onPrimary} />
              <Text style={[styles.addHomeBtnText, { color: glass.onPrimary }]}>
                Add a home
              </Text>
            </Pressable>
          }
        >
          <View style={styles.homesList}>
            {homes.map((item) => {
              const isActive = item.phoneId === activeHome?.phoneId;
              return (
                <View
                  key={item.phoneId}
                  style={[
                    styles.homeRowCard,
                    {
                      backgroundColor: isActive ? glass.raised : glass.inner,
                      borderColor: isActive ? glass.tealBorder : glass.line,
                    },
                  ]}
                >
                  <Pressable
                    onPress={() => void switchHome(item.phoneId)}
                    style={({ pressed }) => [
                      styles.homeTapArea,
                      { opacity: pressed ? 0.76 : 1 },
                    ]}
                  >
                    <View style={styles.homeMetaCol}>
                      <View style={styles.homeTitleLine}>
                        <Text
                          style={[styles.homeItemTitle, { color: glass.ink }]}
                          numberOfLines={1}
                        >
                          {item.home}
                        </Text>
                        {isActive ? (
                          <StatusPill
                            isDark={isDark}
                            tone="teal"
                            label={item.authKind === 'encrypted' ? 'Active · Encrypted' : 'Active'}
                            compact
                          />
                        ) : (
                          <StatusPill
                            isDark={isDark}
                            tone={item.authKind === 'encrypted' ? 'teal' : 'ink'}
                            label={
                              item.authKind === 'encrypted'
                                ? 'Encrypted'
                                : item.authKind === 'paired'
                                ? 'Not encrypted'
                                : 'Token'
                            }
                            compact
                          />
                        )}
                      </View>
                      <Text
                        style={[styles.homeItemUrl, { color: glass.muted }]}
                        numberOfLines={1}
                      >
                        {item.activeHub}
                      </Text>
                    </View>
                    {isActive ? <Check size={17} color={glass.teal} /> : null}
                  </Pressable>

                  <View style={styles.homeActionRow}>
                    <Pressable
                      onPress={() => void removeHomeLocally(item.phoneId)}
                      style={[
                        styles.homeActionBtn,
                        { backgroundColor: glass.card, borderColor: glass.line },
                      ]}
                    >
                      <Trash2 size={13} color={glass.muted} />
                      <Text style={[styles.homeActionText, { color: glass.ink }]}>
                        Remove from this phone
                      </Text>
                    </Pressable>

                    {item.authKind === 'encrypted' || item.authKind === 'paired' ? (
                      <Pressable
                        onPress={() => void removePhoneFromHome(item.phoneId)}
                        style={[
                          styles.homeActionBtn,
                          { backgroundColor: glass.coralBg, borderColor: glass.coralBorder },
                        ]}
                      >
                        <ShieldOff size={13} color={glass.coral} />
                        <Text style={[styles.homeActionText, { color: glass.coral }]}>
                          Remove this phone from the home
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        </GlassCard>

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
          {activeHome ? (
            <View style={styles.diagList}>
              <DiagRow label="Home" value={activeHome.home} isDark={isDark} />
              <DiagRow
                label="Channel"
                value={
                  activeHome.authKind === 'encrypted'
                    ? 'Encrypted (X25519 + XChaCha20-Poly1305)'
                    : activeHome.authKind === 'paired'
                    ? 'Legacy token (not encrypted)'
                    : 'Manual API Token'
                }
                isDark={isDark}
              />
              <DiagRow
                label="Phone"
                value={
                  activeHome.authKind === 'encrypted' || activeHome.authKind === 'paired'
                    ? activeHome.phoneName || activeHome.phoneId
                    : 'Manual API Token'
                }
                isDark={isDark}
              />
              <DiagRow
                label={
                  activeHome.authKind === 'encrypted' || activeHome.authKind === 'paired'
                    ? 'Paired'
                    : 'Connected'
                }
                value={fmtDateTime(activeHome.pairedAt)}
                isDark={isDark}
              />
            </View>
          ) : null}

          {lastError ? (
            <Text style={[styles.errText, { color: glass.coral }]}>
              Last error: {lastError}
            </Text>
          ) : null}

          <View style={styles.field}>
            <View style={styles.labelRow}>
              <Server size={14} color={glass.muted} />
              <Text style={[styles.label, { color: glass.muted }]}>
                Active Hub URL (LAN / WireGuard VPN)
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
                ? activeHome?.authKind === 'encrypted'
                  ? 'Per-home X25519 private key held in process RAM only (never web storage).'
                  : 'Per-home Bearer tokens are held in process RAM only (never web storage or URL).'
                : activeHome?.authKind === 'encrypted'
                ? 'Per-home X25519 private key stored in hardware SecureStore (never leaves this phone or AsyncStorage).'
                : 'Each home token is stored separately in hardware SecureStore (never AsyncStorage or URL).'}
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
                healthResult.serial_online
                  ? 'online'
                  : healthResult.serial_connected
                  ? 'connected'
                  : 'offline'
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
              {activeHome?.authKind === 'encrypted'
                ? 'Disconnect & Clear Key'
                : 'Disconnect & Clear Token'}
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
  addHomeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  addHomeBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
  },
  homesList: {
    gap: 9,
  },
  homeRowCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  homeTapArea: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  homeMetaCol: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  homeTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  homeItemTitle: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    flexShrink: 1,
  },
  homeItemUrl: {
    fontFamily: FONTS.medium,
    fontSize: 12,
  },
  homeActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  homeActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  homeActionText: {
    fontFamily: FONTS.semibold,
    fontSize: 11,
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
