import {
  Activity,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Home,
  KeyRound,
  Moon,
  QrCode,
  Server,
  ShieldCheck,
  Sun,
} from 'lucide-react-native';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SmartHomeHubClient } from '../../services/smarthome/SmartHomeHubClient';
import { normalizeBaseUrl } from '../../services/smarthome/parsers';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../theme/theme';
import type { HealthResponse } from '../../types/hub';
import { GlassBackdrop } from './GlassBackdrop';
import { GlassCard } from './GlassCard';
import { StatusPill } from './StatusPill';

interface ConnectScreenProps {
  initialServerUrl: string;
  authNotice: string | null;
  isDark: boolean;
  onToggleTheme: () => void;
  onScanQr: () => void;
  onConnect: (serverUrl: string, token: string) => Promise<void>;
}

/**
 * Primary SmartHome hub onboarding screen:
 * - Primary flow: scan the pairing QR code displayed on the Raspberry Pi screen.
 * - Advanced fallback (collapsed by default): connect manually with Server URL + SMARTHOME_API_TOKEN.
 */
export function ConnectScreen({
  initialServerUrl,
  authNotice,
  isDark,
  onToggleTheme,
  onScanQr,
  onConnect,
}: ConnectScreenProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const insets = useSafeAreaInsets();

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [serverUrl, setServerUrl] = useState(initialServerUrl);
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runHealthCheck = async () => {
    setError(null);
    setHealth(null);
    setCheckingHealth(true);
    try {
      const normalized = normalizeBaseUrl(serverUrl);
      setServerUrl(normalized);
      const client = new SmartHomeHubClient({ baseUrl: normalized, token: '' });
      const res = await client.checkHealth();
      setHealth(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to reach SmartHome server');
    } finally {
      setCheckingHealth(false);
    }
  };

  const submitConnect = async () => {
    setError(null);
    const trimmedToken = token.trim();
    if (!trimmedToken) {
      setError('Enter the SMARTHOME_API_TOKEN to connect.');
      return;
    }
    setBusy(true);
    try {
      const normalized = normalizeBaseUrl(serverUrl);
      setServerUrl(normalized);
      await onConnect(normalized, trimmedToken);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Connection failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <GlassBackdrop isDark={isDark}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            {
              paddingTop: Math.max(20, insets.top + 14),
              paddingBottom: Math.max(24, insets.bottom + 16),
            },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.topActions}>
            <View style={styles.brandChip}>
              <View style={[styles.brandIcon, { backgroundColor: glass.primary }]}>
                <Home size={18} color={glass.onPrimary} />
              </View>
              <Text style={[styles.brandText, { color: glass.ink }]}>SmartHome</Text>
            </View>
            <Pressable
              onPress={onToggleTheme}
              accessibilityLabel="Switch Light or Dark theme"
              style={[
                styles.themeBtn,
                { backgroundColor: glass.card, borderColor: glass.rim },
              ]}
            >
              {isDark ? <Sun size={18} color={glass.ochre} /> : <Moon size={18} color={glass.ink} />}
            </Pressable>
          </View>

          <GlassCard
            isDark={isDark}
            raised
            title="Connect to SmartHome Hub"
            subtitle="Pair this phone with your Raspberry Pi hub over LAN or WireGuard VPN"
            rightSlot={<ShieldCheck size={20} color={glass.teal} />}
          >
            {authNotice ? (
              <View
                style={[
                  styles.noticeBox,
                  { backgroundColor: glass.ochreBg, borderColor: glass.ochreBorder },
                ]}
              >
                <Text style={[styles.noticeText, { color: glass.ochre }]}>{authNotice}</Text>
              </View>
            ) : null}

            <View style={styles.qrBlock}>
              <Pressable
                onPress={onScanQr}
                style={({ pressed }) => [
                  styles.qrPrimaryBtn,
                  {
                    backgroundColor: glass.primary,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <QrCode size={20} color={glass.onPrimary} />
                <Text style={[styles.qrPrimaryBtnText, { color: glass.onPrimary }]}>
                  Scan QR code
                </Text>
              </Pressable>

              <Text style={[styles.qrHint, { color: glass.muted }]}>
                On the Pi&apos;s screen: Users → Phones → Add phone
              </Text>
            </View>

            <View style={[styles.divider, { backgroundColor: glass.line }]} />

            <Pressable
              onPress={() => setShowAdvanced((v) => !v)}
              accessibilityRole="button"
              accessibilityState={{ expanded: showAdvanced }}
              style={({ pressed }) => [
                styles.advancedToggle,
                {
                  backgroundColor: glass.inner,
                  borderColor: glass.line,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <View style={styles.advancedLabelRow}>
                <KeyRound size={15} color={glass.muted} />
                <Text style={[styles.advancedToggleText, { color: glass.ink }]}>
                  Advanced: connect with a token
                </Text>
              </View>
              {showAdvanced ? (
                <ChevronUp size={17} color={glass.muted} />
              ) : (
                <ChevronDown size={17} color={glass.muted} />
              )}
            </Pressable>

            {showAdvanced ? (
              <View style={styles.advancedBody}>
                {error ? (
                  <View
                    style={[
                      styles.noticeBox,
                      { backgroundColor: glass.coralBg, borderColor: glass.coralBorder },
                    ]}
                  >
                    <Text style={[styles.noticeText, { color: glass.coral }]}>{error}</Text>
                  </View>
                ) : null}

                <View style={styles.field}>
                  <View style={styles.labelRow}>
                    <Server size={14} color={glass.muted} />
                    <Text style={[styles.label, { color: glass.muted }]}>
                      Server URL (LAN or WireGuard VPN)
                    </Text>
                  </View>
                  <TextInput
                    value={serverUrl}
                    onChangeText={setServerUrl}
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

                <View style={styles.field}>
                  <View style={styles.labelRow}>
                    <KeyRound size={14} color={glass.muted} />
                    <Text style={[styles.label, { color: glass.muted }]}>
                      API Bearer Token
                    </Text>
                  </View>
                  <View style={styles.tokenWrap}>
                    <TextInput
                      value={token}
                      onChangeText={setToken}
                      placeholder="SMARTHOME_API_TOKEN"
                      placeholderTextColor={glass.muted}
                      secureTextEntry={!showToken}
                      autoCapitalize="none"
                      autoCorrect={false}
                      onSubmitEditing={() => void submitConnect()}
                      returnKeyType="go"
                      style={[
                        styles.input,
                        styles.tokenInput,
                        {
                          backgroundColor: glass.inner,
                          borderColor: glass.line,
                          color: glass.ink,
                        },
                      ]}
                    />
                    <Pressable
                      onPress={() => setShowToken((v) => !v)}
                      accessibilityLabel={showToken ? 'Hide token' : 'Show token'}
                      style={[
                        styles.eyeBtn,
                        { backgroundColor: glass.inner, borderColor: glass.line },
                      ]}
                    >
                      {showToken ? (
                        <EyeOff size={18} color={glass.muted} />
                      ) : (
                        <Eye size={18} color={glass.muted} />
                      )}
                    </Pressable>
                  </View>
                </View>

                <View style={styles.btnRow}>
                  <Pressable
                    onPress={() => void runHealthCheck()}
                    disabled={checkingHealth || busy}
                    style={[
                      styles.secondaryBtn,
                      { backgroundColor: glass.inner, borderColor: glass.line },
                    ]}
                  >
                    {checkingHealth ? (
                      <ActivityIndicator size="small" color={glass.ink} />
                    ) : (
                      <Activity size={16} color={glass.ink} />
                    )}
                    <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                      Check Health
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => void submitConnect()}
                    disabled={busy}
                    style={[
                      styles.primaryBtn,
                      { backgroundColor: glass.primary, opacity: busy ? 0.7 : 1 },
                    ]}
                  >
                    {busy ? (
                      <ActivityIndicator size="small" color={glass.onPrimary} />
                    ) : (
                      <Text style={[styles.primaryBtnText, { color: glass.onPrimary }]}>
                        Connect
                      </Text>
                    )}
                  </Pressable>
                </View>

                {health ? (
                  <View
                    style={[
                      styles.healthBox,
                      { backgroundColor: glass.tealBg, borderColor: glass.tealBorder },
                    ]}
                  >
                    <StatusPill
                      isDark={isDark}
                      tone={health.serial_online ? 'teal' : 'ochre'}
                      label={`Backend ${health.status} · Arduino ${
                        health.serial_online
                          ? 'online'
                          : health.serial_connected
                          ? 'connected'
                          : 'offline'
                      }`}
                    />
                  </View>
                ) : null}
              </View>
            ) : null}

            <Text style={[styles.securityNote, { color: glass.muted }]}>
              Each paired home receives its own token stored in hardware-backed SecureStore on Android/iOS (memory-only on Web), sent exclusively in Authorization headers.
            </Text>
          </GlassCard>
        </ScrollView>
      </KeyboardAvoidingView>
    </GlassBackdrop>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 18,
    gap: 16,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: {
    fontFamily: FONTS.extrabold,
    fontSize: 20,
    letterSpacing: -0.4,
  },
  themeBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  noticeText: {
    fontFamily: FONTS.semibold,
    fontSize: 13,
    lineHeight: 18,
  },
  qrBlock: {
    gap: 10,
  },
  qrPrimaryBtn: {
    height: 54,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  qrPrimaryBtnText: {
    fontFamily: FONTS.extrabold,
    fontSize: 16,
  },
  qrHint: {
    fontFamily: FONTS.semibold,
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
  },
  divider: {
    height: 1,
    marginVertical: 2,
  },
  advancedToggle: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  advancedLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  advancedToggleText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
  },
  advancedBody: {
    gap: 12,
    paddingTop: 2,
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
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: FONTS.medium,
    fontSize: 14,
  },
  tokenWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tokenInput: {
    flex: 1,
  },
  eyeBtn: {
    width: 46,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 48,
  },
  secondaryBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 14,
  },
  primaryBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 15,
  },
  healthBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 10,
  },
  securityNote: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    lineHeight: 17,
  },
});
