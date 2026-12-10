import { CameraOff } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  StyleSheet,
  Text,
  View,
  type ImageStyle,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { ApiError } from '../../services/smarthome/SmartHomeHubClient';
import type { HubClient } from '../../services/smarthome/hubClient';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../theme/theme';
import type { PersonBox } from '../../types/hub';

type ImageOnLoadEvent = Parameters<NonNullable<React.ComponentProps<typeof Image>['onLoad']>>[0];

interface AuthImageProps {
  client?: HubClient | null;
  snapshotName?: string | null;
  cameraFrameTick?: number;
  uri?: string | null;
  token?: string | null;
  onUnauthorized?: (reason: string) => void;
  style?: StyleProp<ImageStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  isDark: boolean;
  resizeMode?: 'contain' | 'cover';
  emptyLabel?: string;
}

/**
 * Renders an authenticated JPEG from `/api/snapshots/{name}` or `/api/camera.jpg`.
 * - For encrypted homes (`client.encrypted === true`): fetches sealed bytes through
 *   `SecureHubClient.request()` and renders `<Image source={{ uri: imageDataURI(r) }} />`
 *   with zero plain-HTTP requests and zero `Authorization` headers.
 * - For legacy/token homes: sends `Authorization: Bearer <token>` in headers only.
 */
export function AuthImage({
  client,
  snapshotName,
  cameraFrameTick,
  uri,
  token,
  onUnauthorized,
  style,
  containerStyle,
  isDark,
  resizeMode = 'contain',
  emptyLabel = 'Image unavailable',
}: AuthImageProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const isEncrypted = Boolean(client?.encrypted);
  const sourceKey = isEncrypted
    ? `enc|${client?.baseUrl ?? ''}|${snapshotName ?? ''}|${cameraFrameTick ?? ''}`
    : `tok|${uri ?? ''}|${token ?? ''}`;

  const [imgState, setImgState] = useState<{
    key: string;
    dataUri: string | null;
    loading: boolean;
    failed: boolean;
    failMessage: string | null;
  }>({
    key: sourceKey,
    dataUri: null,
    loading: true,
    failed: false,
    failMessage: null,
  });

  const activeState =
    imgState.key === sourceKey
      ? imgState
      : { key: sourceKey, dataUri: null, loading: true, failed: false, failMessage: null };

  useEffect(() => {
    if (isEncrypted) {
      if (!client) return;
      let cancelled = false;

      const load = async () => {
        try {
          const res = snapshotName
            ? await client.fetchSnapshotDataUri?.(snapshotName)
            : cameraFrameTick !== undefined
            ? await client.fetchCameraFrameDataUri?.()
            : undefined;
          if (cancelled) return;
          if (!res || res.status === 503 || !res.dataUri) {
            setImgState({
              key: sourceKey,
              dataUri: null,
              loading: false,
              failed: true,
              failMessage: res?.status === 503 ? 'Camera is off' : null,
            });
            return;
          }
          setImgState({
            key: sourceKey,
            dataUri: res.dataUri,
            loading: false,
            failed: false,
            failMessage: null,
          });
        } catch {
          if (!cancelled) {
            setImgState({
              key: sourceKey,
              dataUri: null,
              loading: false,
              failed: true,
              failMessage: null,
            });
          }
        }
      };

      void load();
      return () => {
        cancelled = true;
      };
    }

    if (Platform.OS !== 'web' || !uri || !token) {
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    const ctrl = new AbortController();

    fetch(uri, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: ctrl.signal,
    })
      .then(async (res) => {
        if (res.status === 401) {
          onUnauthorized?.('Session unauthorized while loading media');
          throw new Error('Unauthorized');
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setImgState({
          key: sourceKey,
          dataUri: objectUrl,
          loading: false,
          failed: false,
          failMessage: null,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setImgState({
            key: sourceKey,
            dataUri: null,
            loading: false,
            failed: true,
            failMessage: null,
          });
        }
      });

    return () => {
      cancelled = true;
      ctrl.abort();
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [isEncrypted, client, snapshotName, cameraFrameTick, uri, token, sourceKey, onUnauthorized]);

  if (activeState.failed) {
    return (
      <View
        style={[
          styles.fallback,
          { backgroundColor: glass.inner, borderColor: glass.line },
          containerStyle,
        ]}
      >
        <CameraOff size={22} color={glass.muted} />
        <Text style={[styles.fallbackText, { color: glass.muted }]}>
          {activeState.failMessage || emptyLabel}
        </Text>
      </View>
    );
  }

  const imageSource = isEncrypted
    ? activeState.dataUri
      ? { uri: activeState.dataUri }
      : undefined
    : Platform.OS === 'web'
    ? activeState.dataUri
      ? { uri: activeState.dataUri }
      : undefined
    : uri && token
    ? {
        uri,
        headers: { Authorization: `Bearer ${token}` },
      }
    : undefined;

  return (
    <View style={[styles.wrap, containerStyle]}>
      {imageSource ? (
        <Image
          source={imageSource}
          style={[styles.image, style]}
          resizeMode={resizeMode}
          onLoad={() =>
            setImgState((prev) => ({
              key: sourceKey,
              dataUri: prev.key === sourceKey ? prev.dataUri : null,
              loading: false,
              failed: false,
              failMessage: null,
            }))
          }
          onError={() =>
            setImgState({
              key: sourceKey,
              dataUri: null,
              loading: false,
              failed: true,
              failMessage: null,
            })
          }
        />
      ) : null}
      {activeState.loading ? (
        <View style={styles.loaderOverlay} pointerEvents="none">
          <ActivityIndicator color={glass.primary} />
        </View>
      ) : null}
    </View>
  );
}

interface LiveCameraFeedProps {
  client?: HubClient | null;
  baseUrl: string;
  token?: string | null;
  active: boolean;
  ok: boolean;
  statusText: string;
  persons: PersonBox[];
  onUnauthorized?: (reason: string) => void;
  isDark: boolean;
  frameIntervalMs?: number;
}

type NaturalDims = { width: number; height: number };

/**
 * Computes the letterboxed image rectangle inside a container (`resizeMode="contain"`),
 * so AI bounding boxes sit accurately over detected persons regardless of aspect ratio.
 */
function computeContainFit(
  container: { width: number; height: number },
  natural: NaturalDims | null
): { left: number; top: number; width: number; height: number } | null {
  if (container.width <= 0 || container.height <= 0) return null;
  if (!natural || natural.width <= 0 || natural.height <= 0) {
    return { left: 0, top: 0, width: container.width, height: container.height };
  }
  const scale = Math.min(container.width / natural.width, container.height / natural.height);
  const w = natural.width * scale;
  const h = natural.height * scale;
  return {
    left: (container.width - w) / 2,
    top: (container.height - h) / 2,
    width: w,
    height: h,
  };
}

/**
 * Live authenticated `/api/camera.jpg` viewer compatible with iOS, Android, and Web.
 * - For encrypted homes (`client.encrypted === true`): polls `client.fetchCameraFrameDataUri()`
 *   (`SecureHubClient.request('GET', '/api/camera.jpg')`) 2-4 times/sec while active and renders
 *   `<Image source={{ uri: imageDataURI(r) }} />` (never `<Image source={{ uri, headers }}>` or MJPEG).
 * - For legacy/token homes: uses 2-slot double-buffered authenticated `<Image>` on native and
 *   fetch+ObjectURL on web.
 */
export function LiveCameraFeed({
  client,
  baseUrl,
  token,
  active,
  ok,
  statusText,
  persons,
  onUnauthorized,
  isDark,
  frameIntervalMs = 350,
}: LiveCameraFeedProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const isEncrypted = Boolean(client?.encrypted);
  const [frameTick, setFrameTick] = useState(1);

  // Encrypted frame data URI
  const [encryptedSrc, setEncryptedSrc] = useState<string | null>(null);

  // Legacy web state
  const [webSrc, setWebSrc] = useState<string | null>(null);
  const activeUrlRef = useRef<string | null>(null);

  // Legacy native 2-slot double-buffer state
  const [slots, setSlots] = useState<[string | null, string | null]>([null, null]);
  const [visibleSlot, setVisibleSlot] = useState<0 | 1>(0);
  const visibleSlotRef = useRef<0 | 1>(0);

  const [naturalDims, setNaturalDims] = useState<NaturalDims | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [layout, setLayout] = useState({ width: 0, height: 0 });
  const pendingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const consecutiveErrors = useRef(0);

  const canStream =
    active &&
    ok &&
    (isEncrypted ? Boolean(client?.fetchCameraFrameDataUri) : Boolean(token));

  useEffect(() => {
    visibleSlotRef.current = visibleSlot;
  }, [visibleSlot]);

  // Encrypted frame polling loop (~2.85 fps while screen is focused & unpaused)
  useEffect(() => {
    if (!isEncrypted) return;
    if (!canStream || !client?.fetchCameraFrameDataUri) {
      const clearHandle = setTimeout(() => {
        setEncryptedSrc(null);
        setStreamError(null);
      }, 0);
      return () => clearTimeout(clearHandle);
    }

    let cancelled = false;
    let loopTimer: ReturnType<typeof setTimeout> | null = null;
    const fetchFrame = client.fetchCameraFrameDataUri.bind(client);

    const step = async () => {
      if (cancelled) return;
      try {
        const res = await fetchFrame();
        if (cancelled) return;
        if (res.status === 503) {
          setEncryptedSrc(null);
          setStreamError('Camera is off');
          loopTimer = setTimeout(() => void step(), 2000);
          return;
        }
        if (res.dataUri) {
          setEncryptedSrc(res.dataUri);
          setStreamError(null);
        }
        loopTimer = setTimeout(() => void step(), frameIntervalMs);
      } catch (err) {
        if (cancelled) return;
        if (
          err instanceof ApiError &&
          (err.status === 401 ||
            err.code === 'phone_removed' ||
            err.code === 'bad_reply' ||
            err.code === 'invalid_key')
        ) {
          setStreamError(err.message);
          return;
        }
        setStreamError(err instanceof Error ? err.message : 'Camera frame unavailable');
        loopTimer = setTimeout(() => void step(), Math.max(1200, frameIntervalMs * 3));
      }
    };

    void step();

    return () => {
      cancelled = true;
      if (loopTimer) clearTimeout(loopTimer);
    };
  }, [isEncrypted, canStream, client, frameIntervalMs]);

  // Legacy Bearer-token frame loop
  useEffect(() => {
    if (isEncrypted) return;
    if (!canStream || !token) {
      if (pendingTimer.current) {
        clearTimeout(pendingTimer.current);
        pendingTimer.current = null;
      }
      consecutiveErrors.current = 0;
      const clearHandle = setTimeout(() => {
        setSlots([null, null]);
        setStreamError(null);
      }, 0);
      return () => clearTimeout(clearHandle);
    }

    let cancelled = false;

    const queueNext = (delayMs = frameIntervalMs) => {
      if (cancelled) return;
      if (pendingTimer.current) clearTimeout(pendingTimer.current);
      pendingTimer.current = setTimeout(() => {
        if (!cancelled) {
          setFrameTick((t) => t + 1);
        }
      }, delayMs);
    };

    if (Platform.OS === 'web') {
      const ctrl = new AbortController();
      const url = `${baseUrl}/api/camera.jpg?cb=${frameTick}`;
      fetch(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: ctrl.signal,
      })
        .then(async (res) => {
          if (res.status === 401) {
            onUnauthorized?.('Camera stream unauthorized');
            throw new Error('Unauthorized');
          }
          if (!res.ok) throw new Error(`Camera HTTP ${res.status}`);
          return res.blob();
        })
        .then((blob) => {
          if (cancelled) return;
          const nextObjUrl = URL.createObjectURL(blob);
          if (activeUrlRef.current) {
            URL.revokeObjectURL(activeUrlRef.current);
          }
          activeUrlRef.current = nextObjUrl;
          setWebSrc(nextObjUrl);
          setStreamError(null);
          consecutiveErrors.current = 0;
          queueNext();
        })
        .catch((err) => {
          if (cancelled) return;
          if ((err as Error)?.name === 'AbortError') return;
          setStreamError(err instanceof Error ? err.message : 'Camera offline');
          queueNext(Math.max(1200, frameIntervalMs * 3));
        });

      return () => {
        cancelled = true;
        ctrl.abort();
        if (pendingTimer.current) clearTimeout(pendingTimer.current);
      };
    }

    // Native (Android & iOS): write next frame URL into the hidden buffer slot.
    const nextUri = `${baseUrl}/api/camera.jpg?cb=${frameTick}`;
    const slotTimer = setTimeout(() => {
      if (cancelled) return;
      const nextSlot: 0 | 1 = visibleSlotRef.current === 0 ? 1 : 0;
      setSlots((prev) => {
        const copy: [string | null, string | null] = [prev[0], prev[1]];
        copy[nextSlot] = nextUri;
        return copy;
      });
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(slotTimer);
      if (pendingTimer.current) clearTimeout(pendingTimer.current);
    };
  }, [isEncrypted, canStream, frameTick, baseUrl, token, frameIntervalMs, onUnauthorized]);

  useEffect(() => {
    return () => {
      if (activeUrlRef.current) {
        URL.revokeObjectURL(activeUrlRef.current);
        activeUrlRef.current = null;
      }
      if (pendingTimer.current) {
        clearTimeout(pendingTimer.current);
      }
    };
  }, []);

  const handleNativeLoad = useCallback(
    (slotIndex: 0 | 1, e: ImageOnLoadEvent) => {
      const src = e.nativeEvent?.source;
      if (src?.width && src?.height) {
        setNaturalDims((prev) =>
          prev && prev.width === src.width && prev.height === src.height
            ? prev
            : { width: src.width, height: src.height }
        );
      }
      consecutiveErrors.current = 0;
      setStreamError(null);
      setVisibleSlot(slotIndex);

      if (pendingTimer.current) clearTimeout(pendingTimer.current);
      pendingTimer.current = setTimeout(() => {
        setFrameTick((t) => t + 1);
      }, frameIntervalMs);
    },
    [frameIntervalMs]
  );

  const handleNativeError = useCallback(
    (slotIndex: 0 | 1) => {
      if (slotIndex === visibleSlotRef.current && slots[0] && slots[1]) {
        return;
      }
      consecutiveErrors.current += 1;
      setStreamError('Frame unavailable');

      if (consecutiveErrors.current >= 3 && token) {
        void fetch(`${baseUrl}/api/camera.jpg`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        })
          .then((res) => {
            if (res.status === 401) {
              onUnauthorized?.('Camera stream unauthorized');
            }
          })
          .catch(() => {});
      }

      if (pendingTimer.current) clearTimeout(pendingTimer.current);
      pendingTimer.current = setTimeout(() => {
        setFrameTick((t) => t + 1);
      }, Math.max(1200, frameIntervalMs * 3));
    },
    [baseUrl, frameIntervalMs, onUnauthorized, slots, token]
  );

  const fit = useMemo(() => computeContainFit(layout, naturalDims), [layout, naturalDims]);
  const hasVisibleFrame = isEncrypted
    ? Boolean(encryptedSrc)
    : Platform.OS === 'web'
    ? Boolean(webSrc)
    : Boolean(slots[visibleSlot]);

  if (!canStream) {
    return (
      <View
        style={[
          styles.liveBox,
          { backgroundColor: isDark ? '#1a1412' : '#2a221e', borderColor: glass.line },
        ]}
      >
        <CameraOff size={28} color="rgba(255,246,233,0.68)" />
        <Text style={styles.liveOfflineText}>{statusText}</Text>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.liveBox,
        { backgroundColor: '#110d0b', borderColor: glass.rim },
      ]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setLayout({ width, height });
      }}
    >
      {isEncrypted ? (
        encryptedSrc ? (
          <Image
            source={{ uri: encryptedSrc }}
            style={StyleSheet.absoluteFill}
            resizeMode="contain"
            fadeDuration={0}
            onLoad={(e) => {
              const src = e.nativeEvent?.source;
              if (src?.width && src?.height) {
                setNaturalDims((prev) =>
                  prev && prev.width === src.width && prev.height === src.height
                    ? prev
                    : { width: src.width, height: src.height }
                );
              }
            }}
          />
        ) : null
      ) : Platform.OS === 'web' ? (
        webSrc ? (
          <Image
            source={{ uri: webSrc }}
            style={StyleSheet.absoluteFill}
            resizeMode="contain"
            onLoad={(e) => {
              const src = e.nativeEvent?.source;
              if (src?.width && src?.height) {
                setNaturalDims({ width: src.width, height: src.height });
              }
            }}
          />
        ) : null
      ) : (
        <>
          {slots[0] && token ? (
            <Image
              key={`0-${slots[0]}`}
              source={{
                uri: slots[0],
                headers: { Authorization: `Bearer ${token}` },
              }}
              style={[
                StyleSheet.absoluteFill,
                { opacity: visibleSlot === 0 ? 1 : 0.01, zIndex: visibleSlot === 0 ? 2 : 1 },
              ]}
              resizeMode="contain"
              onLoad={(e) => handleNativeLoad(0, e)}
              onError={() => handleNativeError(0)}
            />
          ) : null}
          {slots[1] && token ? (
            <Image
              key={`1-${slots[1]}`}
              source={{
                uri: slots[1],
                headers: { Authorization: `Bearer ${token}` },
              }}
              style={[
                StyleSheet.absoluteFill,
                { opacity: visibleSlot === 1 ? 1 : 0.01, zIndex: visibleSlot === 1 ? 2 : 1 },
              ]}
              resizeMode="contain"
              onLoad={(e) => handleNativeLoad(1, e)}
              onError={() => handleNativeError(1)}
            />
          ) : null}
        </>
      )}

      {!hasVisibleFrame && !streamError ? (
        <View style={styles.loaderOverlay}>
          <ActivityIndicator color="#f3ddca" />
          <Text style={styles.liveOfflineText}>Connecting live camera…</Text>
        </View>
      ) : null}

      {streamError ? (
        <View style={styles.errorChip}>
          <Text style={styles.errorChipText}>{streamError}</Text>
        </View>
      ) : null}

      {/* AI person bounding boxes aligned to the letterboxed image rect */}
      {fit && persons.length > 0 ? (
        <View
          pointerEvents="none"
          style={[
            styles.fitOverlay,
            { left: fit.left, top: fit.top, width: fit.width, height: fit.height },
          ]}
        >
          {persons.map((p, idx) => {
            const boxColor = p.moving ? '#ff5b45' : '#f6c445';
            const tagTextColor = p.moving ? '#ffffff' : '#231a0c';
            const lowBox = p.y < 0.06;
            return (
              <View
                key={`${idx}-${Math.round(p.x * 100)}-${Math.round(p.y * 100)}`}
                style={[
                  styles.aiBox,
                  {
                    left: Math.max(0, p.x) * fit.width,
                    top: Math.max(0, p.y) * fit.height,
                    width: Math.max(14, Math.min(1, p.w) * fit.width),
                    height: Math.max(14, Math.min(1, p.h) * fit.height),
                    borderColor: boxColor,
                  },
                ]}
              >
                <View
                  style={[
                    styles.aiTag,
                    lowBox ? styles.aiTagInside : styles.aiTagAbove,
                    { backgroundColor: boxColor },
                  ]}
                >
                  <Text style={[styles.aiTagText, { color: tagTextColor }]}>
                    person {Math.round(p.score * 100)}%{p.moving ? ' · moving' : ''}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  loaderOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    zIndex: 4,
  },
  fallback: {
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    gap: 6,
  },
  fallbackText: {
    fontFamily: FONTS.medium,
    fontSize: 12,
    textAlign: 'center',
  },
  liveBox: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    position: 'relative',
  },
  liveOfflineText: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    color: 'rgba(255,246,233,0.78)',
    textAlign: 'center',
    paddingHorizontal: 16,
  },
  errorChip: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    zIndex: 5,
    backgroundColor: 'rgba(164, 60, 39, 0.88)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  errorChipText: {
    fontFamily: FONTS.semibold,
    fontSize: 11,
    color: '#fffaf5',
  },
  fitOverlay: {
    position: 'absolute',
    zIndex: 5,
  },
  aiBox: {
    position: 'absolute',
    borderWidth: 2,
    borderRadius: 4,
  },
  aiTag: {
    position: 'absolute',
    left: -1,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  aiTagAbove: {
    bottom: '100%',
    marginBottom: 2,
  },
  aiTagInside: {
    top: 2,
    left: 2,
  },
  aiTagText: {
    fontFamily: FONTS.extrabold,
    fontSize: 10,
  },
});
