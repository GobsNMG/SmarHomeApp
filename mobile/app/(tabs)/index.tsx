import { useRouter } from 'expo-router';
import {
  Activity,
  AlertTriangle,
  DoorClosed,
  DoorOpen,
  Droplets,
  Flame,
  Lock,
  Power,
  Shield,
  ShieldAlert,
  Siren,
  Thermometer,
  ThermometerSun,
  Unlock,
  Users,
  Zap,
} from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { GlassCard } from '../../src/components/glassy/GlassCard';
import { HouseCards } from '../../src/components/glassy/HouseCards';
import { ScreenShell } from '../../src/components/glassy/ScreenShell';
import { SensorTile } from '../../src/components/glassy/SensorTile';
import { StatusPill } from '../../src/components/glassy/StatusPill';
import { useHub } from '../../src/context/HubContext';
import {
  aiView,
  applianceState,
  doorView,
  fmtTime,
  levelTone,
  modeView,
} from '../../src/services/smarthome/parsers';
import {
  DARK_GLASSY,
  FONTS,
  getTonePalette,
  LIGHT_GLASSY,
} from '../../src/theme/theme';
import type { Tone } from '../../src/types/hub';

export default function HomeScreen() {
  const router = useRouter();
  const { state, events, client, actions, phase } = useHub();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  return (
    <ScreenShell>
      {({ isDark }) => {
        if (!state || !client) return null;
        const online = phase === 'online' && state.link.online;
        const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
        const d = doorView(state, nowMs);
        const m = modeView(state);
        const sensors = state.sensors;

        const tempVal = sensors?.t != null ? sensors.t.toFixed(1) : '--';
        const tempAlarm =
          sensors?.temp_level === 'alarm' || state.security.heat_alarm;
        const tempTone: Tone = tempAlarm ? 'coral' : 'teal';

        const humVal = sensors?.h != null ? sensors.h.toFixed(0) : '--';
        const humCaption =
          sensors?.h == null
            ? 'No humidity reading'
            : sensors.h < 30
            ? 'Dry indoor air'
            : sensors.h > 70
            ? 'High humidity'
            : 'relative';

        const gasEmergency =
          sensors?.gas_level === 'emergency' || state.security.gas_emergency;
        const gasTone: Tone | undefined = gasEmergency ? 'coral' : undefined;

        const pirActive = sensors?.pir === 1;
        const camMotion = state.camera.motion;
        const ai = aiView(state);
        const personDetected = ai.persons.length > 0;
        const moving = pirActive || camMotion || personDetected;
        const motionTone: Tone | undefined = moving ? 'ochre' : undefined;

        const recentEvents = events.filter((e) => e.kind !== 'appliance').slice(0, 6);

        const handleLockdownToggle = async () => {
          if (d.lockdown) {
            const pin = await actions.askPIN('Enter PIN to release lockdown');
            if (!pin) return;
            await actions.run(() => client.setLockdown(false, pin), 'Lockdown released');
          } else {
            await actions.run(() => client.setLockdown(true), 'Lockdown enabled');
          }
        };

        const handleArmToggle = async () => {
          if (m.away) {
            const pin = await actions.askPIN('Enter PIN to disarm');
            if (!pin) return;
            await actions.run(() => client.disarm(pin), 'System disarmed (HOME)');
          } else {
            await actions.run(() => client.arm(), 'Away mode — leave the house');
          }
        };

        return (
          <>
            {state.banner ? (
              <GlassCard
                isDark={isDark}
                tone={levelTone(state.banner.level)}
                title={state.banner.kind.toUpperCase()}
                subtitle={`${fmtTime(state.banner.at)} · Live hub notice`}
                rightSlot={
                  <AlertTriangle
                    size={19}
                    color={getTonePalette(levelTone(state.banner.level), glass).fg}
                  />
                }
              >
                <Text style={[styles.bannerMsg, { color: glass.ink }]}>
                  {state.banner.msg}
                </Text>
                <View style={styles.rowBtns}>
                  <Pressable
                    onPress={() =>
                      void actions.run(() => client.acknowledge(), 'Alert acknowledged')
                    }
                    style={[
                      styles.secondaryBtn,
                      { backgroundColor: glass.inner, borderColor: glass.line },
                    ]}
                  >
                    <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                      Acknowledge
                    </Text>
                  </Pressable>
                  {state.banner.snapshot ? (
                    <Pressable
                      onPress={() =>
                        actions.showSnapshot(state.banner!.snapshot!, state.banner!.msg)
                      }
                      style={[
                        styles.secondaryBtn,
                        { backgroundColor: glass.inner, borderColor: glass.line },
                      ]}
                    >
                      <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                        View Snapshot
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </GlassCard>
            ) : null}

            {/* Primary Controls: Front Door + Security Mode */}
            <View style={styles.heroGrid}>
              <GlassCard
                isDark={isDark}
                tone={d.tone}
                pulse={d.pending}
                title="Front Door"
                subtitle={d.sub}
                style={styles.heroCard}
                rightSlot={
                  d.open ? (
                    <DoorOpen size={20} color={getTonePalette(d.tone, glass).fg} />
                  ) : (
                    <DoorClosed size={20} color={getTonePalette(d.tone, glass).fg} />
                  )
                }
              >
                <Text
                  style={[
                    styles.bigHeroValue,
                    { color: getTonePalette(d.tone, glass).fg },
                  ]}
                >
                  {d.state}
                </Text>
                <View style={styles.rowBtns}>
                  <Pressable
                    disabled={d.lockdown || !online || state.door.relay === 1}
                    onPress={() =>
                      void actions.run(
                        () => client.unlockDoor(),
                        'Unlock sent — waiting for the Arduino'
                      )
                    }
                    style={[
                      styles.primaryBtn,
                      {
                        backgroundColor: glass.primary,
                        opacity:
                          d.lockdown || !online || state.door.relay === 1 ? 0.42 : 1,
                      },
                    ]}
                  >
                    <Unlock size={15} color={glass.onPrimary} />
                    <Text style={[styles.primaryBtnText, { color: glass.onPrimary }]}>
                      Unlock
                    </Text>
                  </Pressable>

                  <Pressable
                    disabled={!online || state.door.relay === 0}
                    onPress={() =>
                      void actions.run(() => client.lockDoor(), 'Lock command sent')
                    }
                    style={[
                      styles.secondaryBtn,
                      {
                        backgroundColor: glass.inner,
                        borderColor: glass.line,
                        opacity: !online || state.door.relay === 0 ? 0.42 : 1,
                      },
                    ]}
                  >
                    <Lock size={15} color={glass.ink} />
                    <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                      Lock
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => void handleLockdownToggle()}
                    style={[
                      styles.secondaryBtn,
                      {
                        backgroundColor: d.lockdown ? glass.coralBg : glass.inner,
                        borderColor: d.lockdown ? glass.coralBorder : glass.line,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.secondaryBtnText,
                        { color: d.lockdown ? glass.coral : glass.ink },
                      ]}
                    >
                      {d.lockdown ? 'Release' : 'Lockdown'}
                    </Text>
                  </Pressable>
                </View>
              </GlassCard>

              <GlassCard
                isDark={isDark}
                tone={m.tone}
                title="Security Mode"
                subtitle={m.sub}
                style={styles.heroCard}
                rightSlot={
                  state.security.intruder ? (
                    <ShieldAlert size={20} color={glass.coral} />
                  ) : (
                    <Shield size={20} color={getTonePalette(m.tone, glass).fg} />
                  )
                }
              >
                <Text
                  style={[
                    styles.bigHeroValue,
                    { color: getTonePalette(m.tone, glass).fg },
                  ]}
                >
                  {m.state}
                </Text>
                <View style={styles.rowBtns}>
                  <Pressable
                    onPress={() => void handleArmToggle()}
                    style={[
                      styles.primaryBtn,
                      { backgroundColor: m.away ? glass.coral : glass.primary },
                    ]}
                  >
                    <Text
                      style={[
                        styles.primaryBtnText,
                        { color: m.away ? '#fffaf5' : glass.onPrimary },
                      ]}
                    >
                      {m.away ? 'Disarm (PIN)' : 'Arm (Away)'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => router.push('/users')}
                    style={[
                      styles.secondaryBtn,
                      { backgroundColor: glass.inner, borderColor: glass.line },
                    ]}
                  >
                    <Users size={15} color={glass.ink} />
                    <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                      Users ({state.users.length})
                    </Text>
                  </Pressable>
                </View>
              </GlassCard>
            </View>

            {/* Buttons that prepare the house, and the vacation */}
            <HouseCards />

            {/* Telemetry Sensors matching HackAtlonACIEE filled/frosted tiles */}
            <View style={styles.sensorGrid}>
              <SensorTile
                isDark={isDark}
                label="Temperature"
                value={tempVal}
                unit="°C"
                tone={tempTone}
                filled
                pulse={tempAlarm}
                caption={
                  sensors
                    ? `DHT11${sensors.temp_alarm_above ? ` · alarm ≥ ${sensors.temp_alarm_above}°C` : ''}`
                    : 'waiting for telemetry'
                }
                icon={
                  tempAlarm ? (
                    <ThermometerSun size={16} color="#ffffff" />
                  ) : (
                    <Thermometer size={16} color="#ffffff" />
                  )
                }
              />
              <SensorTile
                isDark={isDark}
                label="Humidity"
                value={humVal}
                unit="%"
                caption={humCaption}
                icon={<Droplets size={16} color={glass.ink} />}
              />
              <SensorTile
                isDark={isDark}
                label="Gas"
                value={sensors ? (gasEmergency ? 'GAS!' : 'OK') : '--'}
                unit={sensors ? `ADC ${sensors.gas}` : undefined}
                tone={gasTone}
                filled={gasEmergency}
                pulse={gasEmergency}
                caption={
                  sensors
                    ? `sensor ${sensors.gas}${sensors.gas_alarm_below ? ` · alarm < ${sensors.gas_alarm_below}` : ''}`
                    : 'waiting for telemetry'
                }
                icon={
                  gasEmergency ? (
                    <Siren size={16} color="#ffffff" />
                  ) : (
                    <Flame size={16} color={glass.ink} />
                  )
                }
              />
              <SensorTile
                isDark={isDark}
                label="Motion"
                value={
                  sensors
                    ? personDetected
                      ? 'PERSON'
                      : pirActive || camMotion
                      ? 'MOTION'
                      : 'clear'
                    : '--'
                }
                tone={motionTone}
                filled={moving}
                caption={
                  sensors
                    ? `PIR ${pirActive ? '●' : '○'} · cam ${
                        !state.camera.enabled
                          ? 'off'
                          : state.camera.ok
                          ? camMotion
                            ? '●'
                            : '○'
                          : 'n/a'
                      }${ai.looking ? ` · AI ${personDetected ? '●' : '○'}` : ''}`
                    : 'waiting for telemetry'
                }
                icon={
                  <Activity size={16} color={moving ? '#ffffff' : glass.ink} />
                }
              />
            </View>

            {/* Power & Appliances Overview */}
            <GlassCard
              isDark={isDark}
              title="Power & Appliances"
              subtitle={`${Math.round(state.power_w)} W total draw · ${
                state.appliances.filter((a) => a.on).length
              }/${state.appliances.length} switched on`}
              rightSlot={
                <Pressable
                  onPress={() => router.push('/(tabs)/devices')}
                  style={[
                    styles.linkPill,
                    { backgroundColor: glass.inner, borderColor: glass.line },
                  ]}
                >
                  <Zap size={13} color={glass.ochre} />
                  <Text style={[styles.linkPillText, { color: glass.ink }]}>
                    All Controls
                  </Text>
                </Pressable>
              }
            >
              <View style={styles.applianceGrid}>
                {state.appliances.map((a) => {
                  const inhibited = Boolean(a.inhibit);
                  return (
                    <Pressable
                      key={a.id}
                      disabled={inhibited}
                      onPress={() =>
                        void actions.run(() => client.setAppliance(a.id, { on: !a.on }))
                      }
                      style={({ pressed }) => [
                        styles.appTile,
                        {
                          backgroundColor: a.on ? glass.raised : glass.inner,
                          borderColor: inhibited
                            ? glass.coralBorder
                            : a.on
                            ? glass.tealBorder
                            : glass.line,
                          opacity: inhibited ? 0.72 : pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <View style={styles.appTileTop}>
                        <Text style={[styles.appName, { color: glass.ink }]} numberOfLines={1}>
                          {a.name}
                        </Text>
                        <Power
                          size={15}
                          color={
                            inhibited
                              ? glass.coral
                              : a.on
                              ? glass.teal
                              : glass.muted
                          }
                        />
                      </View>
                      <Text style={[styles.appRoom, { color: glass.muted }]} numberOfLines={1}>
                        {a.room} · {applianceState(a)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </GlassCard>

            {/* Recent Activity (door, access & security events) */}
            <GlassCard
              isDark={isDark}
              title="Recent Activity"
              subtitle="Door, access and security events"
              rightSlot={
                <Pressable
                  onPress={() => router.push('/(tabs)/activity')}
                  style={[
                    styles.linkPill,
                    { backgroundColor: glass.inner, borderColor: glass.line },
                  ]}
                >
                  <Text style={[styles.linkPillText, { color: glass.ink }]}>
                    Full Log
                  </Text>
                </Pressable>
              }
            >
              {recentEvents.length === 0 ? (
                <Text style={[styles.emptyText, { color: glass.muted }]}>
                  Nothing has happened yet.
                </Text>
              ) : (
                <View style={styles.eventList}>
                  {recentEvents.map((e) => (
                    <View
                      key={e.id}
                      style={[
                        styles.eventRow,
                        { backgroundColor: glass.inner, borderColor: glass.line },
                      ]}
                    >
                      <StatusPill
                        isDark={isDark}
                        tone={levelTone(e.level)}
                        label={e.kind}
                        compact
                      />
                      <Text style={[styles.eventMsg, { color: glass.ink }]} numberOfLines={2}>
                        {e.msg}
                      </Text>
                      <View style={styles.eventMetaRow}>
                        <Text style={[styles.eventTime, { color: glass.muted }]}>
                          {fmtTime(e.time)}
                        </Text>
                        {e.snapshot ? (
                          <Pressable
                            onPress={() =>
                              actions.showSnapshot(e.snapshot!, `${fmtTime(e.time)} · ${e.msg}`)
                            }
                          >
                            <Text style={[styles.snapLink, { color: glass.teal }]}>
                              Snapshot
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    </View>
                  ))}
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
  bannerMsg: {
    fontFamily: FONTS.semibold,
    fontSize: 14,
    lineHeight: 20,
  },
  heroGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  heroCard: {
    flex: 1,
    minWidth: 260,
  },
  bigHeroValue: {
    fontFamily: FONTS.extrabold,
    fontSize: 22,
    letterSpacing: -0.5,
  },
  rowBtns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  primaryBtn: {
    flex: 1,
    minWidth: 112,
    height: 44,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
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
    gap: 6,
    paddingHorizontal: 14,
  },
  secondaryBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
  },
  sensorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  linkPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  linkPillText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
  },
  applianceGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  appTile: {
    flexBasis: '48%',
    flexGrow: 1,
    minWidth: 145,
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
  appTileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  appName: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    flex: 1,
  },
  appRoom: {
    fontFamily: FONTS.medium,
    fontSize: 11,
  },
  emptyText: {
    fontFamily: FONTS.medium,
    fontSize: 13,
  },
  eventList: {
    gap: 8,
  },
  eventRow: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 10,
    gap: 5,
  },
  eventMsg: {
    fontFamily: FONTS.semibold,
    fontSize: 13,
    lineHeight: 18,
  },
  eventMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eventTime: {
    fontFamily: FONTS.medium,
    fontSize: 11,
  },
  snapLink: {
    fontFamily: FONTS.bold,
    fontSize: 12,
  },
});
