import { useRouter } from 'expo-router';
import {
  CreditCard,
  Flame,
  FlaskConical,
  Footprints,
  KeyRound,
  Lock,
  Radio,
  Shield,
  ShieldAlert,
  Unlock,
  Users,
  VolumeX,
  Wind,
} from 'lucide-react-native';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { GlassCard } from '../../src/components/glassy/GlassCard';
import { ScreenShell } from '../../src/components/glassy/ScreenShell';
import { StatusPill } from '../../src/components/glassy/StatusPill';
import { UsersPanel } from '../../src/components/glassy/UsersPanel';
import { useHub } from '../../src/context/HubContext';
import { doorView, fmtTime, modeView } from '../../src/services/smarthome/parsers';
import {
  DARK_GLASSY,
  FONTS,
  getTonePalette,
  LIGHT_GLASSY,
} from '../../src/theme/theme';
import type { ResidentUser } from '../../src/types/hub';

type SecuritySection = 'protection' | 'users';

export default function SecurityScreen() {
  const router = useRouter();
  const { state, client, activeHome, actions, phase } = useHub();
  const [section, setSection] = useState<SecuritySection>('protection');
  const [testVerdict, setTestVerdict] = useState<string | null>(null);

  return (
    <ScreenShell>
      {({ isDark }) => {
        if (!state || !client) return null;
        const online = phase === 'online' && state.link.online;
        const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
        const d = doorView(state);
        const m = modeView(state);
        const l = state.link;
        const sec = state.security;

        const handleArmToggle = async () => {
          if (m.away) {
            const pin = await actions.askPIN('Enter Master PIN to disarm');
            if (!pin) return;
            await actions.run(() => client.disarm(pin), 'Security disarmed (HOME)');
          } else {
            await actions.run(() => client.arm(), 'Arming exit timer started');
          }
        };

        const handleLockdownToggle = async () => {
          if (d.lockdown) {
            const pin = await actions.askPIN('Enter PIN to release lockdown');
            if (!pin) return;
            await actions.run(() => client.setLockdown(false, pin), 'Lockdown released');
          } else {
            await actions.run(() => client.setLockdown(true), 'Lockdown active');
          }
        };

        const runSecurityTest = async (kind: 'replay' | 'spoof') => {
          try {
            const res = await client.securityTest(kind);
            setTestVerdict(res.verdict);
            actions.toast(`Test (${kind}): ${res.verdict}`);
          } catch (e) {
            actions.toast(e instanceof Error ? e.message : String(e), true);
          }
        };

        const handleEnroll = async () => {
          const name = await actions.askText('Resident Name', 'e.g. Stefan');
          if (!name) return;
          const pin = await actions.askPIN('Enter Master PIN to start enrollment');
          if (!pin) return;
          await actions.run(
            () => client.startEnroll(name, pin),
            `Enrollment started for ${name}`
          );
        };

        const handleToggleUser = async (u: ResidentUser) => {
          const pin = await actions.askPIN(
            `Enter PIN to ${u.enabled ? 'disable' : 'enable'} ${u.name}`
          );
          if (!pin) return;
          await actions.run(
            () => client.setUserEnabled(u.id, !u.enabled, pin),
            `${u.name} ${u.enabled ? 'disabled' : 'enabled'}`
          );
        };

        const handleDeleteUser = async (u: ResidentUser) => {
          const pin = await actions.askPIN(`Enter PIN to delete ${u.name}`);
          if (!pin) return;
          await actions.run(
            () => client.deleteUser(u.id, pin),
            `Removed ${u.name}`
          );
        };

        return (
          <>
            {/* Segmented Switcher: Protection | RFID Users */}
            <View
              style={[
                styles.segmentWrap,
                { backgroundColor: glass.card, borderColor: glass.rim },
              ]}
            >
              <Pressable
                onPress={() => setSection('protection')}
                style={[
                  styles.segmentBtn,
                  section === 'protection' && { backgroundColor: glass.primary },
                ]}
              >
                <Shield
                  size={16}
                  color={section === 'protection' ? glass.onPrimary : glass.muted}
                />
                <Text
                  style={[
                    styles.segmentText,
                    { color: section === 'protection' ? glass.onPrimary : glass.muted },
                  ]}
                >
                  Protection
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setSection('users')}
                style={[
                  styles.segmentBtn,
                  section === 'users' && { backgroundColor: glass.primary },
                ]}
              >
                <Users
                  size={16}
                  color={section === 'users' ? glass.onPrimary : glass.muted}
                />
                <Text
                  style={[
                    styles.segmentText,
                    { color: section === 'users' ? glass.onPrimary : glass.muted },
                  ]}
                >
                  RFID Users ({state.users.length})
                </Text>
              </Pressable>
            </View>

            {section === 'users' ? (
              <UsersPanel
                state={state}
                isDark={isDark}
                activePhoneId={activeHome?.phoneId}
                onEnroll={() => void handleEnroll()}
                onCancelEnroll={() =>
                  void actions.run(() => client.cancelEnroll(), 'Enrollment cancelled')
                }
                onToggleUser={(u) => void handleToggleUser(u)}
                onDeleteUser={(u) => void handleDeleteUser(u)}
                onSimRfid={(tag) =>
                  void actions.run(() => client.simRfid(tag), `Simulated RFID tap ${tag}`)
                }
              />
            ) : (
              <>
                <GlassCard
                  isDark={isDark}
                  tone={m.tone}
                  title="Intruder & Alarm Control"
                  subtitle={m.sub}
                  rightSlot={
                    sec.intruder ? (
                      <ShieldAlert size={20} color={glass.coral} />
                    ) : (
                      <Shield size={20} color={getTonePalette(m.tone, glass).fg} />
                    )
                  }
                >
                  <Text
                    style={[
                      styles.bigState,
                      { color: getTonePalette(m.tone, glass).fg },
                    ]}
                  >
                    {m.state}
                  </Text>

                  {sec.intruder ? (
                    <View
                      style={[
                        styles.intruderBox,
                        { backgroundColor: glass.coralBg, borderColor: glass.coralBorder },
                      ]}
                    >
                      <Text style={[styles.intruderTitle, { color: glass.coral }]}>
                        Intruder Detected · {fmtTime(sec.intruder.at)}
                      </Text>
                      <Text style={[styles.intruderReason, { color: glass.ink }]}>
                        {sec.intruder.reason}
                      </Text>
                      {sec.intruder.snapshot ? (
                        <Pressable
                          onPress={() =>
                            actions.showSnapshot(sec.intruder!.snapshot!, sec.intruder!.reason)
                          }
                          style={[
                            styles.inlineBtn,
                            { backgroundColor: glass.raised, borderColor: glass.coralBorder },
                          ]}
                        >
                          <Text style={[styles.inlineBtnText, { color: glass.coral }]}>
                            Inspect Intruder Snapshot
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}

                  <View style={styles.btnRow}>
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
                        {m.away ? 'Disarm (PIN)' : 'Arm AWAY Mode'}
                      </Text>
                    </Pressable>

                    {(sec.intruder || sec.gas_emergency || sec.heat_alarm || state.banner) && (
                      <Pressable
                        onPress={() =>
                          void actions.run(() => client.acknowledge(), 'Alarms acknowledged')
                        }
                        style={[
                          styles.secondaryBtn,
                          { backgroundColor: glass.inner, borderColor: glass.line },
                        ]}
                      >
                        <VolumeX size={15} color={glass.ink} />
                        <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                          Acknowledge
                        </Text>
                      </Pressable>
                    )}
                  </View>
                </GlassCard>

                <GlassCard
                  isDark={isDark}
                  tone={d.tone}
                  title="Door Relay & Lockdown"
                  subtitle={d.sub}
                  rightSlot={
                    <KeyRound size={19} color={getTonePalette(d.tone, glass).fg} />
                  }
                >
                  <Text
                    style={[
                      styles.bigState,
                      { color: getTonePalette(d.tone, glass).fg },
                    ]}
                  >
                    {d.state}
                  </Text>
                  <View style={styles.btnRow}>
                    <Pressable
                      disabled={d.lockdown || !online || state.door.relay === 1}
                      onPress={() =>
                        void actions.run(() => client.unlockDoor(), 'Door unlock sent')
                      }
                      style={[
                        styles.secondaryBtn,
                        {
                          backgroundColor: glass.inner,
                          borderColor: glass.line,
                          opacity:
                            d.lockdown || !online || state.door.relay === 1 ? 0.42 : 1,
                        },
                      ]}
                    >
                      <Unlock size={15} color={glass.ink} />
                      <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                        Unlock
                      </Text>
                    </Pressable>
                    <Pressable
                      disabled={!online || state.door.relay === 0}
                      onPress={() =>
                        void actions.run(() => client.lockDoor(), 'Door lock sent')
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
                        styles.primaryBtn,
                        { backgroundColor: d.lockdown ? glass.coral : glass.primary },
                      ]}
                    >
                      <Text
                        style={[
                          styles.primaryBtnText,
                          { color: d.lockdown ? '#fffaf5' : glass.onPrimary },
                        ]}
                      >
                        {d.lockdown ? 'Release (PIN)' : 'Lockdown'}
                      </Text>
                    </Pressable>
                  </View>
                </GlassCard>

                {/* Link Integrity & Telemetry Security */}
                <GlassCard
                  isDark={isDark}
                  tone={
                    l.stats.bad_sig + l.stats.replays > 0
                      ? 'ochre'
                      : l.online
                      ? 'teal'
                      : 'coral'
                  }
                  title="Serial Link Integrity"
                  subtitle={`Signature mode: ${l.sig_mode} · Sequence #${l.seq}${l.error ? ` · ${l.error}` : ''}`}
                  rightSlot={
                    <StatusPill
                      isDark={isDark}
                      tone={l.online ? 'teal' : 'coral'}
                      label={l.online ? 'VERIFIED' : l.connected ? 'STALE' : 'OFFLINE'}
                      compact
                    />
                  }
                >
                  <View style={styles.statGrid}>
                    <StatChip label="Frames" value={l.stats.frames} isDark={isDark} />
                    <StatChip label="Bad Sig" value={l.stats.bad_sig} isDark={isDark} warn />
                    <StatChip label="Replays" value={l.stats.replays} isDark={isDark} warn />
                    <StatChip label="Malformed" value={l.stats.malformed} isDark={isDark} />
                    <StatChip
                      label="Sensor Faults"
                      value={l.stats.sensor_faults ?? 0}
                      isDark={isDark}
                      warn
                    />
                    <StatChip label="Gaps" value={l.stats.gaps} isDark={isDark} />
                    <StatChip label="Reboots" value={l.stats.reboots} isDark={isDark} />
                  </View>

                  <View
                    style={[
                      styles.rawBox,
                      { backgroundColor: glass.inner, borderColor: glass.line },
                    ]}
                  >
                    <Text style={[styles.rawText, { color: glass.muted }]} selectable>
                      {l.last_raw || l.error || '—'}
                    </Text>
                  </View>

                  <View style={styles.testBlock}>
                    <View style={styles.testHead}>
                      <FlaskConical size={15} color={glass.muted} />
                      <Text style={[styles.testLabel, { color: glass.muted }]}>
                        Verify Signature Rejection on Hub
                      </Text>
                    </View>
                    <View style={styles.btnRow}>
                      <Pressable
                        onPress={() => void runSecurityTest('replay')}
                        style={[
                          styles.secondaryBtn,
                          { backgroundColor: glass.inner, borderColor: glass.line },
                        ]}
                      >
                        <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                          Replay Test
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => void runSecurityTest('spoof')}
                        style={[
                          styles.secondaryBtn,
                          { backgroundColor: glass.inner, borderColor: glass.line },
                        ]}
                      >
                        <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                          Spoof Test
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => router.push('/users')}
                        style={[
                          styles.secondaryBtn,
                          { backgroundColor: glass.inner, borderColor: glass.line },
                        ]}
                      >
                        <Users size={14} color={glass.ink} />
                        <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                          Users View
                        </Text>
                      </Pressable>
                    </View>
                    {testVerdict ? (
                      <Text style={[styles.verdictText, { color: glass.teal }]}>
                        Last Verdict: {testVerdict}
                      </Text>
                    ) : null}
                  </View>
                </GlassCard>

                {state.sim ? (
                  <GlassCard
                    isDark={isDark}
                    tone="ochre"
                    title="Simulator"
                    subtitle="Inject physical hardware events while hub runs with -sim"
                    rightSlot={<Radio size={18} color={glass.ochre} />}
                  >
                    <View style={styles.btnRow}>
                      <Pressable
                        onPress={() =>
                          void actions.run(
                            () => client.simRfid('A1B2C3D4'),
                            'Demo tag A scanned'
                          )
                        }
                        style={[
                          styles.secondaryBtn,
                          { backgroundColor: glass.inner, borderColor: glass.line },
                        ]}
                      >
                        <CreditCard size={14} color={glass.ink} />
                        <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                          Demo tag A
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() =>
                          void actions.run(
                            () => client.simRfid('B5B6B7B8'),
                            'Demo tag B scanned'
                          )
                        }
                        style={[
                          styles.secondaryBtn,
                          { backgroundColor: glass.inner, borderColor: glass.line },
                        ]}
                      >
                        <CreditCard size={14} color={glass.ink} />
                        <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                          Demo tag B
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => {
                          const randomTag =
                            'DEAD' + Math.floor(Math.random() * 9000 + 1000);
                          void actions.run(
                            () => client.simRfid(randomTag),
                            'Unknown tag scanned'
                          );
                        }}
                        style={[
                          styles.secondaryBtn,
                          { backgroundColor: glass.inner, borderColor: glass.line },
                        ]}
                      >
                        <CreditCard size={14} color={glass.ochre} />
                        <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                          Unknown tag
                        </Text>
                      </Pressable>
                    </View>

                    <View style={styles.btnRow}>
                      <Pressable
                        onPress={() =>
                          void actions.run(
                            () => client.simMotion(),
                            'PIR motion injected'
                          )
                        }
                        style={[
                          styles.secondaryBtn,
                          { backgroundColor: glass.inner, borderColor: glass.line },
                        ]}
                      >
                        <Footprints size={15} color={glass.ochre} />
                        <Text style={[styles.secondaryBtnText, { color: glass.ink }]}>
                          PIR Motion
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() =>
                          void actions.run(() => client.simGas(true), 'Gas leak simulated')
                        }
                        style={[
                          styles.secondaryBtn,
                          { backgroundColor: glass.coralBg, borderColor: glass.coralBorder },
                        ]}
                      >
                        <Flame size={15} color={glass.coral} />
                        <Text style={[styles.secondaryBtnText, { color: glass.coral }]}>
                          Gas Leak
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() =>
                          void actions.run(() => client.simGas(false), 'Gas leak cleared')
                        }
                        style={[
                          styles.secondaryBtn,
                          { backgroundColor: glass.tealBg, borderColor: glass.tealBorder },
                        ]}
                      >
                        <Wind size={15} color={glass.teal} />
                        <Text style={[styles.secondaryBtnText, { color: glass.teal }]}>
                          Clear Gas
                        </Text>
                      </Pressable>
                    </View>
                  </GlassCard>
                ) : null}
              </>
            )}
          </>
        );
      }}
    </ScreenShell>
  );
}

function StatChip({
  label,
  value,
  isDark,
  warn = false,
}: {
  label: string;
  value: number;
  isDark: boolean;
  warn?: boolean;
}) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const highlight = warn && value > 0;
  return (
    <View
      style={[
        styles.statChip,
        {
          backgroundColor: highlight ? glass.coralBg : glass.inner,
          borderColor: highlight ? glass.coralBorder : glass.line,
        },
      ]}
    >
      <Text style={[styles.statVal, { color: highlight ? glass.coral : glass.ink }]}>
        {value}
      </Text>
      <Text style={[styles.statLabel, { color: glass.muted }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  segmentWrap: {
    flexDirection: 'row',
    borderRadius: 18,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    height: 40,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  segmentText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
  },
  bigState: {
    fontFamily: FONTS.extrabold,
    fontSize: 24,
    letterSpacing: -0.5,
  },
  intruderBox: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  intruderTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13,
  },
  intruderReason: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    lineHeight: 18,
  },
  inlineBtn: {
    alignSelf: 'flex-start',
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: 2,
  },
  inlineBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
  },
  btnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  primaryBtn: {
    flex: 1,
    minWidth: 130,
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
    gap: 6,
    paddingHorizontal: 13,
  },
  secondaryBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  statChip: {
    minWidth: 92,
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    alignItems: 'center',
    gap: 2,
  },
  statVal: {
    fontFamily: FONTS.extrabold,
    fontSize: 16,
  },
  statLabel: {
    fontFamily: FONTS.semibold,
    fontSize: 11,
  },
  testBlock: {
    gap: 8,
    paddingTop: 4,
  },
  testHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  testLabel: {
    fontFamily: FONTS.semibold,
    fontSize: 12,
  },
  verdictText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
  },
  rawBox: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  rawText: {
    fontFamily: 'monospace',
    fontSize: 11,
  },
});
