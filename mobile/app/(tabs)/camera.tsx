import { useFocusEffect } from 'expo-router';
import {
  Activity,
  Camera,
  Image as ImageIcon,
  Pause,
  Play,
  RefreshCw,
  ScanLine,
} from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AuthImage, LiveCameraFeed } from '../../src/components/glassy/AuthImage';
import { GlassCard } from '../../src/components/glassy/GlassCard';
import { ScreenShell } from '../../src/components/glassy/ScreenShell';
import { StatusPill } from '../../src/components/glassy/StatusPill';
import { useHub } from '../../src/context/HubContext';
import { aiView, fmtTime } from '../../src/services/smarthome/parsers';
import {
  DARK_GLASSY,
  FONTS,
  getTonePalette,
  LIGHT_GLASSY,
} from '../../src/theme/theme';
import type { Tone } from '../../src/types/hub';

export default function CameraScreen() {
  const { state, events, client, token, serverUrl, activeHome, actions, reportUnauthorized } =
    useHub();
  const [isFocused, setIsFocused] = useState(true);
  const [paused, setPaused] = useState(false);
  const [manualTick, setManualTick] = useState(0);

  const activeHomeId = activeHome?.phoneId ?? null;
  const onCameraUnauthorized = useCallback(() => {
    if (activeHomeId) {
      reportUnauthorized(activeHomeId);
    }
  }, [activeHomeId, reportUnauthorized]);

  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      return () => setIsFocused(false);
    }, [])
  );

  return (
    <ScreenShell>
      {({ isDark }) => {
        if (!state || !client || !activeHome) return null;
        const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
        const c = state.camera;
        const { a, looking, persons } = aiView(state);
        const snaps = events.filter((e) => e.snapshot).slice(0, 12);

        let aiStateText = 'off';
        let aiSub = 'not configured on this hub';
        if (!a.enabled) {
          aiStateText = 'off';
          aiSub = 'not configured on this hub';
        } else if (!a.ready) {
          aiStateText = 'loading';
          aiSub = a.error || 'loading the model…';
        } else if (!a.active) {
          aiStateText = 'idle';
          aiSub = 'runs while armed or while Camera is active';
        } else if (!looking) {
          aiStateText = 'waiting';
          aiSub = a.error || 'waiting for camera frames';
        } else {
          aiStateText =
            persons.length === 0
              ? 'nobody'
              : persons.length === 1
              ? '1 person'
              : `${persons.length} people`;
          aiSub = `${a.model || 'AI'} · ${a.infer_ms} ms · on the Pi`;
        }

        const aiTone: Tone | undefined = persons.some((p) => p.moving)
          ? 'coral'
          : persons.length > 0
          ? 'ochre'
          : undefined;

        const statusText = !c.enabled
          ? 'camera disabled'
          : c.ok
          ? `live · ${c.fps.toFixed(1)} fps${c.motion ? ' · MOTION' : ''}`
          : `camera: ${c.error || 'offline'}`;
        const statusTone: Tone = !c.enabled
          ? 'ink'
          : !c.ok
          ? 'ochre'
          : c.motion
          ? 'coral'
          : 'teal';

        const score = c.score || 0;
        const meterPct = Math.min(100, Math.round(score * 400));

        return (
          <>
            <GlassCard
              isDark={isDark}
              tone={statusTone}
              title="Live Camera & AI"
              subtitle={
                client.encrypted
                  ? 'Encrypted frames with on-device Pi person detection'
                  : 'Bearer-authenticated stream with on-device Pi person detection'
              }
              rightSlot={
                <StatusPill isDark={isDark} tone={statusTone} label={statusText} compact />
              }
            >
              <LiveCameraFeed
                client={client}
                baseUrl={serverUrl}
                token={token}
                active={isFocused && !paused}
                ok={c.enabled && c.ok}
                statusText={paused ? 'Stream paused by user' : statusText}
                persons={persons}
                isDark={isDark}
                onUnauthorized={onCameraUnauthorized}
              />

              <View style={styles.controlsRow}>
                <Pressable
                  onPress={() => setPaused((p) => !p)}
                  style={[
                    styles.ctrlBtn,
                    { backgroundColor: glass.inner, borderColor: glass.line },
                  ]}
                >
                  {paused ? (
                    <Play size={15} color={glass.teal} />
                  ) : (
                    <Pause size={15} color={glass.ink} />
                  )}
                  <Text style={[styles.ctrlBtnText, { color: glass.ink }]}>
                    {paused ? 'Resume Feed' : 'Pause Feed'}
                  </Text>
                </Pressable>

                <Pressable
                  disabled={!c.enabled || !c.ok}
                  onPress={() => setManualTick((t) => t + 1)}
                  style={[
                    styles.ctrlBtn,
                    {
                      backgroundColor: glass.inner,
                      borderColor: glass.line,
                      opacity: c.enabled && c.ok ? 1 : 0.45,
                    },
                  ]}
                >
                  <RefreshCw size={15} color={glass.ink} />
                  <Text style={[styles.ctrlBtnText, { color: glass.ink }]}>
                    Capture Frame
                  </Text>
                </Pressable>
              </View>

              {manualTick > 0 && c.enabled && c.ok ? (
                <View style={styles.manualBox}>
                  <Text style={[styles.manualLabel, { color: glass.muted }]}>
                    Captured frame #{manualTick}
                  </Text>
                  <AuthImage
                    client={client}
                    cameraFrameTick={manualTick}
                    uri={
                      !client.encrypted
                        ? client.getCameraSnapshotRequest?.(manualTick).uri ?? null
                        : null
                    }
                    token={token}
                    isDark={isDark}
                    containerStyle={styles.manualImg}
                    resizeMode="contain"
                    onUnauthorized={onCameraUnauthorized}
                  />
                </View>
              ) : null}
            </GlassCard>

            <View style={styles.metricsRow}>
              <GlassCard
                isDark={isDark}
                tone={aiTone}
                title="AI Person Detection"
                subtitle={aiSub}
                style={styles.metricCard}
                rightSlot={
                  <ScanLine
                    size={18}
                    color={aiTone ? getTonePalette(aiTone, glass).fg : glass.muted}
                  />
                }
              >
                <Text
                  style={[
                    styles.bigMetric,
                    { color: aiTone ? getTonePalette(aiTone, glass).fg : glass.ink },
                  ]}
                >
                  {aiStateText}
                </Text>
              </GlassCard>

              <GlassCard
                isDark={isDark}
                tone={c.motion ? 'coral' : undefined}
                title="Motion Score"
                subtitle={`${(score * 100).toFixed(1)}% frame delta`}
                style={styles.metricCard}
                rightSlot={
                  <Activity size={18} color={c.motion ? glass.coral : glass.muted} />
                }
              >
                <View
                  style={[
                    styles.meterTrack,
                    { backgroundColor: glass.inner, borderColor: glass.line },
                  ]}
                >
                  <View
                    style={[
                      styles.meterFill,
                      {
                        width: `${meterPct}%`,
                        backgroundColor: c.motion ? glass.coral : glass.teal,
                      },
                    ]}
                  />
                </View>
                <Text style={[styles.meterSub, { color: glass.muted }]}>
                  {c.motion ? 'Camera motion triggered' : 'Calm frame'}
                </Text>
              </GlassCard>
            </View>

            <GlassCard
              isDark={isDark}
              title="Alarm Snapshots"
              subtitle="Captured automatically on security alarms"
              rightSlot={<ImageIcon size={18} color={glass.muted} />}
            >
              {snaps.length === 0 ? (
                <View
                  style={[
                    styles.emptySnaps,
                    { backgroundColor: glass.inner, borderColor: glass.line },
                  ]}
                >
                  <Camera size={22} color={glass.muted} />
                  <Text style={[styles.emptySnapsText, { color: glass.muted }]}>
                    No alarm snapshots recorded yet.
                  </Text>
                </View>
              ) : (
                <View style={styles.snapGrid}>
                  {snaps.map((ev) => {
                    const legacyUri = !client.encrypted
                      ? client.getSnapshotRequest?.(ev.snapshot!).uri ?? null
                      : null;
                    return (
                      <Pressable
                        key={ev.id}
                        onPress={() =>
                          actions.showSnapshot(
                            ev.snapshot!,
                            `${fmtTime(ev.time)} · ${ev.msg}`
                          )
                        }
                        style={[
                          styles.thumbCard,
                          { backgroundColor: glass.inner, borderColor: glass.line },
                        ]}
                      >
                        <AuthImage
                          client={client}
                          snapshotName={ev.snapshot!}
                          uri={legacyUri}
                          token={token}
                          isDark={isDark}
                          containerStyle={styles.thumbImg}
                          resizeMode="cover"
                          onUnauthorized={onCameraUnauthorized}
                        />
                        <Text style={[styles.thumbTime, { color: glass.ink }]} numberOfLines={1}>
                          {fmtTime(ev.time)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </GlassCard>
          </>
        );
      }}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  controlsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  ctrlBtn: {
    flex: 1,
    height: 42,
    borderRadius: 13,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  ctrlBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
  },
  manualBox: {
    gap: 6,
    marginTop: 4,
  },
  manualLabel: {
    fontFamily: FONTS.semibold,
    fontSize: 12,
  },
  manualImg: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#120d0b',
  },
  metricsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  metricCard: {
    flex: 1,
    minWidth: 200,
  },
  bigMetric: {
    fontFamily: FONTS.extrabold,
    fontSize: 22,
    letterSpacing: -0.4,
  },
  meterTrack: {
    height: 12,
    borderRadius: 999,
    borderWidth: 1,
    overflow: 'hidden',
  },
  meterFill: {
    height: '100%',
    borderRadius: 999,
  },
  meterSub: {
    fontFamily: FONTS.medium,
    fontSize: 12,
  },
  emptySnaps: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
    alignItems: 'center',
    gap: 6,
  },
  emptySnapsText: {
    fontFamily: FONTS.medium,
    fontSize: 13,
  },
  snapGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  thumbCard: {
    width: '48.6%',
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    padding: 6,
    gap: 6,
  },
  thumbImg: {
    width: '100%',
    aspectRatio: 16 / 10,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#120d0b',
  },
  thumbTime: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    textAlign: 'center',
  },
});
