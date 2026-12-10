import {
  CameraView,
  useCameraPermissions,
  type BarcodeScanningResult,
} from 'expo-camera';
import * as Device from 'expo-device';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  AlertTriangle,
  Camera,
  QrCode,
  RefreshCw,
  Settings,
  X,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackdrop } from '../src/components/glassy/GlassBackdrop';
import { GlassCard } from '../src/components/glassy/GlassCard';
import { useHub } from '../src/context/HubContext';
import {
  parsePairingPayload,
  resolveDeviceName,
} from '../src/services/smarthome/pairing';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../src/theme/theme';

type ScanState =
  | { status: 'scanning' }
  | { status: 'pairing'; home: string }
  | { status: 'error'; message: string }
  | { status: 'paired' };

/**
 * Modal QR scanner for pairing this phone with a SmartHome Raspberry Pi hub.
 *
 * Security invariants:
 * - Locks scanning synchronously on the first QR hit until the request finishes (or user taps Try again).
 * - Strictly validates the QR JSON before issuing any network request.
 * - Never logs the QR payload, pairing code, or returned token.
 */
export default function PairScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { authenticated, isDark, completePairing } = useHub();
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;

  const [permission, requestPermission] = useCameraPermissions();
  const [isFocused, setIsFocused] = useState(true);
  const [scanState, setScanState] = useState<ScanState>({ status: 'scanning' });
  const [cameraError, setCameraError] = useState<string | null>(null);

  const scanLockedRef = useRef(false);
  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);

  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      return () => {
        setIsFocused(false);
      };
    }, [])
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  // Wait for authenticated === true to commit in RootNavigator before dismissing to /(tabs),
  // avoiding any Stack.Protected guard race when pairing the very first home.
  useEffect(() => {
    if (scanState.status === 'paired' && authenticated) {
      router.dismissTo('/(tabs)');
    }
  }, [scanState.status, authenticated, router]);

  const closeModal = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(authenticated ? '/(tabs)' : '/connect');
    }
  }, [authenticated, router]);

  const resetScanner = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    scanLockedRef.current = false;
    setScanState({ status: 'scanning' });
  }, []);

  const handleBarcodeScanned = useCallback(
    async (result: BarcodeScanningResult) => {
      if (scanLockedRef.current) return;
      scanLockedRef.current = true;

      let payload;
      try {
        payload = parsePairingPayload(result.data ?? '');
      } catch (err) {
        setScanState({
          status: 'error',
          message: err instanceof Error ? err.message : 'This is not a SmartHome code',
        });
        return;
      }

      setScanState({ status: 'pairing', home: payload.home });
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      try {
        const phoneName = resolveDeviceName(Device.deviceName, Device.modelName);
        await completePairing(payload, phoneName, ctrl.signal);
        if (!mountedRef.current) return;
        setScanState({ status: 'paired' });
      } catch (err) {
        if (!mountedRef.current || ctrl.signal.aborted) return;
        setScanState({
          status: 'error',
          message: err instanceof Error ? err.message : 'Pairing failed.',
        });
      } finally {
        if (abortRef.current === ctrl) {
          abortRef.current = null;
        }
      }
    },
    [completePairing]
  );

  if (!permission) {
    return (
      <GlassBackdrop isDark={isDark}>
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={glass.primary} />
        </View>
      </GlassBackdrop>
    );
  }

  if (!permission.granted) {
    const canAsk = permission.canAskAgain !== false;
    return (
      <GlassBackdrop isDark={isDark}>
        <View
          style={[
            styles.permissionWrap,
            {
              paddingTop: Math.max(16, insets.top + 10),
              paddingBottom: Math.max(24, insets.bottom + 16),
            },
          ]}
        >
          <View style={styles.permissionHeader}>
            <Pressable
              onPress={closeModal}
              accessibilityLabel="Close QR scanner"
              style={[styles.closeBtn, { backgroundColor: glass.card, borderColor: glass.rim }]}
            >
              <X size={20} color={glass.ink} />
            </Pressable>
          </View>

          <View style={styles.permissionCenter}>
            <GlassCard
              isDark={isDark}
              raised
              title="Camera Permission Needed"
              subtitle="SmartHome needs camera access to scan the pairing QR code on your Raspberry Pi screen."
              rightSlot={<Camera size={20} color={glass.teal} />}
            >
              <Text style={[styles.hintBody, { color: glass.muted }]}>
                On the Pi&apos;s screen: Users → Phones → Add phone
              </Text>

              {!canAsk ? (
                <View
                  style={[
                    styles.warnBox,
                    { backgroundColor: glass.ochreBg, borderColor: glass.ochreBorder },
                  ]}
                >
                  <Text style={[styles.warnText, { color: glass.ochre }]}>
                    Camera access was denied. Enable Camera permission in your device settings to scan pairing codes.
                  </Text>
                </View>
              ) : null}

              <View style={styles.permBtnCol}>
                {canAsk ? (
                  <Pressable
                    onPress={() => void requestPermission()}
                    style={[styles.primaryBtn, { backgroundColor: glass.primary }]}
                  >
                    <Camera size={17} color={glass.onPrimary} />
                    <Text style={[styles.primaryBtnText, { color: glass.onPrimary }]}>
                      Allow Camera Access
                    </Text>
                  </Pressable>
                ) : null}

                <Pressable
                  onPress={() => void Linking.openSettings()}
                  style={[
                    canAsk ? styles.secondaryBtn : styles.primaryBtn,
                    canAsk
                      ? { backgroundColor: glass.inner, borderColor: glass.line }
                      : { backgroundColor: glass.primary },
                  ]}
                >
                  <Settings size={17} color={canAsk ? glass.ink : glass.onPrimary} />
                  <Text
                    style={[
                      canAsk ? styles.secondaryBtnText : styles.primaryBtnText,
                      { color: canAsk ? glass.ink : glass.onPrimary },
                    ]}
                  >
                    Open Settings
                  </Text>
                </Pressable>
              </View>
            </GlassCard>
          </View>
        </View>
      </GlassBackdrop>
    );
  }

  return (
    <View style={styles.cameraRoot}>
      {isFocused && !cameraError ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={
            scanState.status === 'scanning'
              ? (res) => {
                  void handleBarcodeScanned(res);
                }
              : undefined
          }
          onMountError={(event) => {
            setCameraError(event.message || 'Unable to start camera preview.');
          }}
        />
      ) : null}

      <View
        style={[
          styles.overlay,
          {
            paddingTop: Math.max(16, insets.top + 10),
            paddingBottom: Math.max(24, insets.bottom + 14),
          },
        ]}
      >
        <View style={styles.overlayTopBar}>
          <View style={styles.overlayTitleBadge}>
            <QrCode size={17} color="#fffaf5" />
            <Text style={styles.overlayTitle}>Scan QR code</Text>
          </View>

          <Pressable
            onPress={closeModal}
            accessibilityLabel="Close QR scanner"
            style={styles.overlayCloseBtn}
          >
            <X size={20} color="#fffaf5" />
          </Pressable>
        </View>

        <View style={styles.frameArea}>
          {cameraError ? (
            <View
              style={[
                styles.statusCard,
                { backgroundColor: glass.raised, borderColor: glass.coralBorder },
              ]}
            >
              <AlertTriangle size={24} color={glass.coral} />
              <Text style={[styles.statusTitle, { color: glass.ink }]}>Camera Unavailable</Text>
              <Text style={[styles.statusMessage, { color: glass.muted }]}>{cameraError}</Text>
            </View>
          ) : (
            <View style={styles.viewfinder}>
              <View style={[styles.corner, styles.cornerTL]} />
              <View style={[styles.corner, styles.cornerTR]} />
              <View style={[styles.corner, styles.cornerBL]} />
              <View style={[styles.corner, styles.cornerBR]} />
            </View>
          )}
        </View>

        <View
          style={[
            styles.bottomCard,
            {
              backgroundColor: glass.raised,
              borderColor: scanState.status === 'error' ? glass.coralBorder : glass.rim,
            },
          ]}
        >
          {scanState.status === 'scanning' ? (
            <>
              <Text style={[styles.bottomTitle, { color: glass.ink }]}>
                Point camera at the SmartHome QR code
              </Text>
              <Text style={[styles.bottomSub, { color: glass.muted }]}>
                On the Pi&apos;s screen: Users → Phones → Add phone
              </Text>
            </>
          ) : null}

          {scanState.status === 'pairing' ? (
            <View style={styles.pairingRow}>
              <ActivityIndicator size="small" color={glass.teal} />
              <View style={styles.pairingTextCol}>
                <Text style={[styles.bottomTitle, { color: glass.ink }]}>
                  Pairing with {scanState.home}…
                </Text>
                <Text style={[styles.bottomSub, { color: glass.muted }]}>
                  Exchanging credentials and verifying hub connection
                </Text>
              </View>
            </View>
          ) : null}

          {scanState.status === 'paired' ? (
            <View style={styles.pairingRow}>
              <ActivityIndicator size="small" color={glass.teal} />
              <Text style={[styles.bottomTitle, { color: glass.teal }]}>
                Paired! Opening home…
              </Text>
            </View>
          ) : null}

          {scanState.status === 'error' ? (
            <View style={styles.errorCol}>
              <View style={styles.errorHeader}>
                <AlertTriangle size={18} color={glass.coral} />
                <Text style={[styles.errorText, { color: glass.coral }]}>
                  {scanState.message}
                </Text>
              </View>
              <View style={styles.errorBtns}>
                <Pressable
                  onPress={resetScanner}
                  style={[styles.primaryBtn, styles.growBtn, { backgroundColor: glass.primary }]}
                >
                  <RefreshCw size={16} color={glass.onPrimary} />
                  <Text style={[styles.primaryBtnText, { color: glass.onPrimary }]}>
                    Try again
                  </Text>
                </Pressable>
                <Pressable
                  onPress={closeModal}
                  style={[
                    styles.secondaryBtn,
                    { backgroundColor: glass.inner, borderColor: glass.line },
                  ]}
                >
                  <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>Cancel</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionWrap: {
    flex: 1,
    paddingHorizontal: 18,
  },
  permissionHeader: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  permissionCenter: {
    flex: 1,
    justifyContent: 'center',
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
  },
  closeBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hintBody: {
    fontFamily: FONTS.semibold,
    fontSize: 13,
    lineHeight: 18,
  },
  warnBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  warnText: {
    fontFamily: FONTS.semibold,
    fontSize: 12,
    lineHeight: 18,
  },
  permBtnCol: {
    gap: 10,
    marginTop: 4,
  },
  primaryBtn: {
    height: 48,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  primaryBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 14,
  },
  secondaryBtn: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  secondaryBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 14,
  },
  growBtn: {
    flex: 1,
  },
  cameraRoot: {
    flex: 1,
    backgroundColor: '#120e0c',
  },
  overlay: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    backgroundColor: 'rgba(12, 9, 8, 0.28)',
  },
  overlayTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  overlayTitleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(20, 15, 13, 0.74)',
    borderWidth: 1,
    borderColor: 'rgba(255, 250, 245, 0.22)',
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  overlayTitle: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: '#fffaf5',
  },
  overlayCloseBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: 'rgba(20, 15, 13, 0.74)',
    borderWidth: 1,
    borderColor: 'rgba(255, 250, 245, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  frameArea: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewfinder: {
    width: 248,
    height: 248,
    position: 'relative',
  },
  corner: {
    position: 'absolute',
    width: 34,
    height: 34,
    borderColor: '#fffaf5',
  },
  cornerTL: {
    top: 0,
    left: 0,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopLeftRadius: 16,
  },
  cornerTR: {
    top: 0,
    right: 0,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderTopRightRadius: 16,
  },
  cornerBL: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: 16,
  },
  cornerBR: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 16,
  },
  statusCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    alignItems: 'center',
    gap: 8,
    maxWidth: 320,
  },
  statusTitle: {
    fontFamily: FONTS.bold,
    fontSize: 16,
  },
  statusMessage: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
  bottomCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    gap: 6,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  bottomTitle: {
    fontFamily: FONTS.bold,
    fontSize: 15,
  },
  bottomSub: {
    fontFamily: FONTS.medium,
    fontSize: 12,
    lineHeight: 17,
  },
  pairingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  pairingTextCol: {
    flex: 1,
    gap: 2,
  },
  errorCol: {
    gap: 12,
  },
  errorHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  errorText: {
    fontFamily: FONTS.semibold,
    fontSize: 13,
    lineHeight: 19,
    flex: 1,
  },
  errorBtns: {
    flexDirection: 'row',
    gap: 8,
  },
});
