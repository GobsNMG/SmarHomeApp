import {
  Fan,
  Flame,
  Lightbulb,
  Minus,
  Plus,
  ShieldAlert,
  Snowflake,
  Zap,
} from 'lucide-react-native';
import React from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { GlassCard } from '../../src/components/glassy/GlassCard';
import { ScreenShell } from '../../src/components/glassy/ScreenShell';
import { StatusPill } from '../../src/components/glassy/StatusPill';
import { useHub } from '../../src/context/HubContext';
import { TARGET_RANGE } from '../../src/services/smarthome/housePresets';
import { applianceState } from '../../src/services/smarthome/parsers';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../src/theme/theme';
import type { AcMode, Appliance } from '../../src/types/hub';

const AC_MODES: AcMode[] = ['cool', 'dry', 'fan'];
const LIGHT_PRESETS = [20, 50, 75, 100];
const FAN_SPEEDS = [1, 2, 3];

export default function DevicesScreen() {
  const { state, client, actions } = useHub();

  return (
    <ScreenShell>
      {({ isDark }) => {
        if (!state || !client) return null;
        const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
        const activeCount = state.appliances.filter((a) => a.on).length;
        const inhibitedCount = state.appliances.filter((a) => Boolean(a.inhibit)).length;

        const patch = (id: string, body: Parameters<typeof client.setAppliance>[1]) => {
          void actions.run(() => client.setAppliance(id, body));
        };

        return (
          <>
            <GlassCard
              isDark={isDark}
              tone={inhibitedCount > 0 ? 'coral' : activeCount > 0 ? 'teal' : 'ink'}
              title="Connected Appliances"
              subtitle={`${activeCount} of ${state.appliances.length} active · Safety interlocks enforced by Go hub`}
              rightSlot={
                <View style={[styles.wattBadge, { backgroundColor: glass.inner, borderColor: glass.line }]}>
                  <Zap size={15} color={glass.ochre} />
                  <Text style={[styles.wattText, { color: glass.ink }]}>
                    {Math.round(state.power_w)} W
                  </Text>
                </View>
              }
            >
              {inhibitedCount > 0 ? (
                <View
                  style={[
                    styles.inhibitNotice,
                    { backgroundColor: glass.coralBg, borderColor: glass.coralBorder },
                  ]}
                >
                  <ShieldAlert size={16} color={glass.coral} />
                  <Text style={[styles.inhibitNoticeText, { color: glass.coral }]}>
                    {inhibitedCount} appliance{inhibitedCount > 1 ? 's' : ''} locked by hardware safety rule (gas or heat alarm).
                  </Text>
                </View>
              ) : null}
            </GlassCard>

            {state.appliances.map((item) => {
              // The vacation mode keeps heating, cooling and ventilation; lights stay free.
              const kept = Boolean(state.vacation?.active) && item.kind !== 'light';
              const blocked = Boolean(item.inhibit) || kept;
              const tone = item.inhibit ? 'coral' : item.on ? 'teal' : undefined;
              return (
                <GlassCard
                  key={item.id}
                  isDark={isDark}
                  tone={tone}
                  title={item.name}
                  subtitle={`${item.room} · ${applianceState(item)}`}
                  rightSlot={
                    <View style={styles.cardHeaderRight}>
                      <ApplianceIcon kind={item.kind} active={item.on} isDark={isDark} />
                      <Switch
                        value={item.on}
                        disabled={blocked}
                        onValueChange={(next) => patch(item.id, { on: next })}
                        trackColor={{ false: glass.line, true: glass.teal }}
                        thumbColor="#fffaf5"
                      />
                    </View>
                  }
                >
                  {blocked ? (
                    <StatusPill
                      isDark={isDark}
                      tone={item.inhibit ? 'coral' : 'teal'}
                      label={item.inhibit ? `Inhibited: ${item.inhibit}` : 'Kept by the vacation mode'}
                    />
                  ) : null}

                  {item.kind === 'light' ? (
                    <View style={styles.controlsCol}>
                      <View style={styles.controlLabelRow}>
                        <Text style={[styles.controlLabel, { color: glass.muted }]}>
                          Brightness Dimmer
                        </Text>
                        <Text style={[styles.controlVal, { color: glass.ink }]}>
                          {item.on ? item.level : 0}%
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.dimmerTrack,
                          { backgroundColor: glass.inner, borderColor: glass.line },
                        ]}
                      >
                        <View
                          style={[
                            styles.dimmerFill,
                            {
                              width: `${item.on ? item.level : 0}%`,
                              backgroundColor: glass.ochre,
                            },
                          ]}
                        />
                      </View>
                      <View style={styles.rowControls}>
                        <Pressable
                          disabled={blocked}
                          onPress={() => {
                            const cur = item.on ? item.level : 0;
                            patch(item.id, { level: Math.max(0, cur - 10) });
                          }}
                          style={[
                            styles.stepBtn,
                            { backgroundColor: glass.inner, borderColor: glass.line },
                          ]}
                        >
                          <Minus size={16} color={glass.ink} />
                        </Pressable>

                        {LIGHT_PRESETS.map((pct) => {
                          const selected = item.on && item.level === pct;
                          return (
                            <Pressable
                              key={pct}
                              disabled={blocked}
                              onPress={() => patch(item.id, { on: true, level: pct })}
                              style={[
                                styles.presetChip,
                                {
                                  backgroundColor: selected ? glass.primary : glass.inner,
                                  borderColor: selected ? glass.rim : glass.line,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.presetText,
                                  { color: selected ? glass.onPrimary : glass.ink },
                                ]}
                              >
                                {pct}%
                              </Text>
                            </Pressable>
                          );
                        })}

                        <Pressable
                          disabled={blocked}
                          onPress={() => {
                            const cur = item.on ? item.level : 0;
                            patch(item.id, { level: Math.min(100, cur + 10) });
                          }}
                          style={[
                            styles.stepBtn,
                            { backgroundColor: glass.inner, borderColor: glass.line },
                          ]}
                        >
                          <Plus size={16} color={glass.ink} />
                        </Pressable>
                      </View>
                    </View>
                  ) : null}

                  {item.kind === 'fan' ? (
                    <View style={styles.controlsCol}>
                      <View style={styles.controlLabelRow}>
                        <Text style={[styles.controlLabel, { color: glass.muted }]}>
                          Fan Speed
                        </Text>
                        <Text style={[styles.controlVal, { color: glass.ink }]}>
                          Level {item.level}
                        </Text>
                      </View>
                      <View style={styles.rowControls}>
                        {FAN_SPEEDS.map((spd) => {
                          const selected = item.on && item.level === spd;
                          return (
                            <Pressable
                              key={spd}
                              disabled={blocked}
                              onPress={() => patch(item.id, { on: true, level: spd })}
                              style={[
                                styles.presetChip,
                                styles.growChip,
                                {
                                  backgroundColor: selected ? glass.primary : glass.inner,
                                  borderColor: selected ? glass.rim : glass.line,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.presetText,
                                  { color: selected ? glass.onPrimary : glass.ink },
                                ]}
                              >
                                Speed {spd}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ) : null}

                  {(item.kind === 'ac' || item.kind === 'heater') && (
                    <View style={styles.controlsCol}>
                      <View style={styles.controlLabelRow}>
                        <Text style={[styles.controlLabel, { color: glass.muted }]}>
                          Target Setpoint
                        </Text>
                        <Text style={[styles.controlVal, { color: glass.ink }]}>
                          {(item.target ?? 22).toFixed(1)}°C
                        </Text>
                      </View>
                      <View style={styles.rowControls}>
                        <Pressable
                          disabled={blocked}
                          onPress={() =>
                            patch(item.id, {
                              target: Math.max(TARGET_RANGE[item.kind === 'heater' ? 'heater' : 'ac'][0], Number(((item.target ?? 22) - 0.5).toFixed(1))),
                            })
                          }
                          style={[
                            styles.stepBtnWide,
                            { backgroundColor: glass.inner, borderColor: glass.line },
                          ]}
                        >
                          <Minus size={16} color={glass.ink} />
                          <Text style={[styles.presetText, { color: glass.ink }]}>0.5°C</Text>
                        </Pressable>

                        <View
                          style={[
                            styles.setpointBox,
                            { backgroundColor: glass.inner, borderColor: glass.line },
                          ]}
                        >
                          <Text style={[styles.setpointNum, { color: glass.ink }]}>
                            {(item.target ?? 22).toFixed(1)}°C
                          </Text>
                        </View>

                        <Pressable
                          disabled={blocked}
                          onPress={() =>
                            patch(item.id, {
                              target: Math.min(30, Number(((item.target ?? 22) + 0.5).toFixed(1))),
                            })
                          }
                          style={[
                            styles.stepBtnWide,
                            { backgroundColor: glass.inner, borderColor: glass.line },
                          ]}
                        >
                          <Plus size={16} color={glass.ink} />
                          <Text style={[styles.presetText, { color: glass.ink }]}>0.5°C</Text>
                        </Pressable>
                      </View>

                      {item.kind === 'ac' ? (
                        <View style={styles.modeRow}>
                          {AC_MODES.map((m) => {
                            const selected = (item.mode ?? 'cool') === m;
                            return (
                              <Pressable
                                key={m}
                                disabled={blocked}
                                onPress={() => patch(item.id, { mode: m })}
                                style={[
                                  styles.presetChip,
                                  styles.growChip,
                                  {
                                    backgroundColor: selected ? glass.primary : glass.inner,
                                    borderColor: selected ? glass.rim : glass.line,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.presetText,
                                    { color: selected ? glass.onPrimary : glass.ink },
                                  ]}
                                >
                                  {m.toUpperCase()}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      ) : null}
                    </View>
                  )}
                </GlassCard>
              );
            })}
          </>
        );
      }}
    </ScreenShell>
  );
}

function ApplianceIcon({
  kind,
  active,
  isDark,
}: {
  kind: Appliance['kind'];
  active: boolean;
  isDark: boolean;
}) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const color = active ? glass.teal : glass.muted;
  switch (kind) {
    case 'light':
      return <Lightbulb size={18} color={active ? glass.ochre : glass.muted} />;
    case 'ac':
      return <Snowflake size={18} color={color} />;
    case 'heater':
      return <Flame size={18} color={active ? glass.coral : glass.muted} />;
    case 'fan':
      return <Fan size={18} color={color} />;
  }
}

const styles = StyleSheet.create({
  wattBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  wattText: {
    fontFamily: FONTS.extrabold,
    fontSize: 13,
  },
  inhibitNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    padding: 11,
  },
  inhibitNoticeText: {
    fontFamily: FONTS.semibold,
    fontSize: 12,
    flex: 1,
    lineHeight: 17,
  },
  cardHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  controlsCol: {
    gap: 8,
  },
  dimmerTrack: {
    height: 8,
    borderRadius: 999,
    borderWidth: 1,
    overflow: 'hidden',
  },
  dimmerFill: {
    height: '100%',
    borderRadius: 999,
  },
  controlLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  controlLabel: {
    fontFamily: FONTS.semibold,
    fontSize: 12,
  },
  controlVal: {
    fontFamily: FONTS.bold,
    fontSize: 13,
  },
  rowControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 7,
  },
  stepBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnWide: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  setpointBox: {
    minWidth: 78,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setpointNum: {
    fontFamily: FONTS.extrabold,
    fontSize: 15,
  },
  presetChip: {
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  growChip: {
    flex: 1,
  },
  presetText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
  },
});
