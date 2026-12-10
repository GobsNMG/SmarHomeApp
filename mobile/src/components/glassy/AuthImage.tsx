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

import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../theme/theme';
import type { PersonBox } from '../../types/hub';

type ImageOnLoadEvent = Parameters<NonNullable<React.ComponentProps<typeof Image>['onLoad']>>[0];

interface AuthImageProps {
  uri: string;
  token: string;
  onUnauthorized?: (reason: string) => void;
  style?: StyleProp<ImageStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  isDark: boolean;
  resizeMode?: 'contain' | 'cover';
  emptyLabel?: string;
}

/**
 * Renders a Bearer-authenticated JPEG from `/api/snapshots/{name}` or `/api/camera.jpg`.
 * - Never embeds credentials in URLs.
 * - On native (iOS/Android), passes `Authorization: Bearer <token>` in `<Image source={{ headers }} />`.
 * - On web, fetches with `Authorization` header and creates a temporary ObjectURL.
 */
export function AuthImage({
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
  const sourceKey = `${uri}|${token}`;
  const [imgState, setImgState] = useState<{
    key: string;
    webBlobUrl: string | null;
    loading: boolean;
    failed: boolean;
  }>({
    key: sourceKey,
    webBlobUrl: null,
    loading: true,
    failed: false,
  });

  const activeState =
    imgState.key === sourceKey
      ? imgState
      : { key: sourceKey, webBlobUrl: null, loading: true, failed: false };

  useEffect(() => {
    if (Platform.OS !== 'web') {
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
        setImgState({ key: sourceKey, webBlobUrl: objectUrl, loading: false, failed: false });
      })
      .catch(() => {
        if (!cancelled) {
          setImgState({ key: sourceKey, webBlobUrl: null, loading: false, failed: true });
        }
      });

    return () => {
      cancelled = true;
      ctrl.abort();
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [uri, token, sourceKey, onUnauthorized]);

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
        <Text style={[styles.fallbackText, { color: glass.muted }]}>{emptyLabel}</Text>
      </View>
    );
  }

  const imageSource =
    Platform.OS === 'web'
      ? activeState.webBlobUrl
        ? { uri: activeState.webBlobUrl }
        : undefined
      : {
          uri,
          headers: { Authorization: `Bearer ${token}` },
        };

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
              webBlobUrl: prev.key === sourceKey ? prev.webBlobUrl : null,
              loading: false,
              failed: false,
            }))
          }
          onError={() =>
            setImgState({
              key: sourceKey,
              webBlobUrl: null,
              loading: false,
              failed: true,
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
  baseUrl: string;
  token: string;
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
 * matching HackAtlonACIEE's `measure()` in `camera-view.tsx` so AI bounding boxes
 * sit accurately over detected persons regardless of phone screen aspect ratio.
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
 * Live authenticated `/api/camera.jpg` stream viewer compatible with iOS, Android, and Web.
 * - Uses true 2-slot double buffering on native so each JPEG frame is downloaded once and
 *   swapped instantaneously upon `onLoad` with zero flicker.
 * - Every `GET /api/camera.jpg` triggers `TouchViewer(5s)` & `PokeAI()` on Go,
 *   keeping AI inference active only while the Camera view is watched.
 * - Probes `401` responses after consecutive native image load failures.
 */
export function LiveCameraFeed({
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
  const [frameTick, setFrameTick] = useState(1);

  // Web state
  const [webSrc, setWebSrc] = useState<string | null>(null);
  const activeUrlRef = useRef<string | null>(null);

  // Native 2-slot double-buffer state
  const [slots, setSlots] = useState<[string | null, string | null]>([null, null]);
  const [visibleSlot, setVisibleSlot] = useState<0 | 1>(0);
  const visibleSlotRef = useRef<0 | 1>(0);

  const [naturalDims, setNaturalDims] = useState<NaturalDims | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [layout, setLayout] = useState({ width: 0, height: 0 });
  const pendingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const consecutiveErrors = useRef(0);

  const canStream = active && ok && Boolean(token);

  useEffect(() => {
    visibleSlotRef.current = visibleSlot;
  }, [visibleSlot]);

  useEffect(() => {
    if (!canStream) {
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
  }, [canStream, frameTick, baseUrl, token, frameIntervalMs, onUnauthorized]);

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

      if (consecutiveErrors.current >= 3) {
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
  const hasVisibleFrame = Platform.OS === 'web' ? Boolean(webSrc) : Boolean(slots[visibleSlot]);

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
      {Platform.OS === 'web' ? (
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
          {slots[0] ? (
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
          {slots[1] ? (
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
