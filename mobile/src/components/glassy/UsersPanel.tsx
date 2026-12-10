import {
  CreditCard,
  Radio,
  Smartphone,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { fmtDateTime, fmtTime } from '../../services/smarthome/parsers';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../theme/theme';
import type { HubState, ResidentUser } from '../../types/hub';
import { GlassCard } from './GlassCard';
import { StatusPill } from './StatusPill';

interface UsersPanelProps {
  state: HubState;
  isDark: boolean;
  activePhoneId?: string | null;
  onEnroll: () => void;
  onCancelEnroll: () => void;
  onToggleUser: (user: ResidentUser) => void;
  onDeleteUser: (user: ResidentUser) => void;
  onSimRfid: (tag: string) => void;
}

/**
 * Residents & RFID card access management matching SmartHome/web UsersView,
 * plus read-only list of paired phones from `state.phones`.
 */
export function UsersPanel({
  state,
  isDark,
  activePhoneId,
  onEnroll,
  onCancelEnroll,
  onToggleUser,
  onDeleteUser,
  onSimRfid,
}: UsersPanelProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!state.enroll) return;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [state.enroll]);

  const enrollSecondsLeft = state.enroll
    ? Math.max(0, Math.round((Date.parse(state.enroll.until) - nowMs) / 1000))
    : 0;

  return (
    <View style={styles.container}>
      <GlassCard
        isDark={isDark}
        title="RFID Residents"
        subtitle="Authorized cards that unlock the door and disarm the alarm"
        rightSlot={
          !state.enroll ? (
            <Pressable
              onPress={onEnroll}
              style={[
                styles.enrollBtn,
                { backgroundColor: glass.primary },
              ]}
            >
              <UserPlus size={15} color={glass.onPrimary} />
              <Text style={[styles.enrollBtnText, { color: glass.onPrimary }]}>
                Enroll
              </Text>
            </Pressable>
          ) : null
        }
      >
        {state.enroll ? (
          <View
            style={[
              styles.enrollBanner,
              { backgroundColor: glass.ochreBg, borderColor: glass.ochreBorder },
            ]}
          >
            <View style={styles.enrollTextCol}>
              <Text style={[styles.enrollTitle, { color: glass.ochre }]}>
                Waiting for card tap — {state.enroll.name}
              </Text>
              <Text style={[styles.enrollSub, { color: glass.ink }]}>
                Hold the new RFID card near the reader · {enrollSecondsLeft}s left (until {fmtTime(state.enroll.until)})
              </Text>
            </View>
            <Pressable
              onPress={onCancelEnroll}
              style={[
                styles.smallBtn,
                { backgroundColor: glass.raised, borderColor: glass.line },
              ]}
            >
              <X size={15} color={glass.ink} />
              <Text style={[styles.smallBtnText, { color: glass.ink }]}>Cancel</Text>
            </Pressable>
          </View>
        ) : null}

        {state.users.length === 0 ? (
          <View
            style={[
              styles.emptyBox,
              { backgroundColor: glass.inner, borderColor: glass.line },
            ]}
          >
            <CreditCard size={24} color={glass.muted} />
            <Text style={[styles.emptyTitle, { color: glass.ink }]}>
              No residents registered yet
            </Text>
            <Text style={[styles.emptySub, { color: glass.muted }]}>
              Tap Enroll, enter the resident name and master PIN, then present an RFID card.
            </Text>
          </View>
        ) : (
          <View style={styles.list}>
            {state.users.map((u) => (
              <View
                key={u.id}
                style={[
                  styles.userRow,
                  { backgroundColor: glass.inner, borderColor: glass.line },
                ]}
              >
                <View style={styles.userInfo}>
                  <View style={styles.userNameRow}>
                    <Text style={[styles.userName, { color: glass.ink }]}>{u.name}</Text>
                    <StatusPill
                      isDark={isDark}
                      tone={u.enabled ? 'teal' : 'ink'}
                      label={u.enabled ? 'Active' : 'Disabled'}
                      compact
                    />
                  </View>
                  <Text style={[styles.userMeta, { color: glass.muted }]}>
                    Tag {u.tag}
                    {u.last_seen ? ` · Last scan ${fmtTime(u.last_seen)}` : ' · Never scanned'}
                  </Text>
                </View>

                <View style={styles.userActions}>
                  <Pressable
                    onPress={() => onToggleUser(u)}
                    style={[
                      styles.smallBtn,
                      { backgroundColor: glass.card, borderColor: glass.line },
                    ]}
                  >
                    {u.enabled ? (
                      <UserX size={15} color={glass.ochre} />
                    ) : (
                      <UserCheck size={15} color={glass.teal} />
                    )}
                    <Text style={[styles.smallBtnText, { color: glass.ink }]}>
                      {u.enabled ? 'Disable' : 'Enable'}
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => onDeleteUser(u)}
                    accessibilityLabel={`Delete ${u.name}`}
                    style={[
                      styles.iconOnlyBtn,
                      { backgroundColor: glass.coralBg, borderColor: glass.coralBorder },
                    ]}
                  >
                    <Trash2 size={15} color={glass.coral} />
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        )}
      </GlassCard>

      {Array.isArray(state.phones) ? (
        <GlassCard
          isDark={isDark}
          title="Paired Phones"
          subtitle="Read-only list of phones paired with this hub (manage on the Pi screen)"
          rightSlot={<Smartphone size={18} color={glass.teal} />}
        >
          {state.phones.length === 0 ? (
            <View
              style={[
                styles.emptyBox,
                { backgroundColor: glass.inner, borderColor: glass.line },
              ]}
            >
              <Smartphone size={22} color={glass.muted} />
              <Text style={[styles.emptyTitle, { color: glass.ink }]}>
                No phones paired yet
              </Text>
              <Text style={[styles.emptySub, { color: glass.muted }]}>
                On the Pi&apos;s screen: Users → Phones → Add phone.
              </Text>
            </View>
          ) : (
            <View style={styles.list}>
              {state.phones.map((p) => {
                const isThisPhone = Boolean(activePhoneId && p.id === activePhoneId);
                return (
                  <View
                    key={p.id}
                    style={[
                      styles.userRow,
                      { backgroundColor: glass.inner, borderColor: glass.line },
                    ]}
                  >
                    <View style={styles.userInfo}>
                      <View style={styles.userNameRow}>
                        <Text style={[styles.userName, { color: glass.ink }]}>
                          {p.name}
                        </Text>
                        <View style={styles.pillGroup}>
                          {typeof p.encrypted === 'boolean' ? (
                            <StatusPill
                              isDark={isDark}
                              tone={p.encrypted ? 'teal' : 'ochre'}
                              label={p.encrypted ? 'Encrypted' : 'Not encrypted'}
                              compact
                            />
                          ) : null}
                          {isThisPhone ? (
                            <StatusPill
                              isDark={isDark}
                              tone="teal"
                              label="This phone"
                              compact
                            />
                          ) : null}
                        </View>
                      </View>
                      <Text style={[styles.userMeta, { color: glass.muted }]}>
                        {p.last_seen
                          ? `Last seen ${fmtDateTime(p.last_seen)}`
                          : 'Never seen'}
                        {p.paired ? ` · Paired ${fmtDateTime(p.paired)}` : ''}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </GlassCard>
      ) : null}

      {state.sim ? (
        <GlassCard
          isDark={isDark}
          tone="ochre"
          title="Simulator RFID Tap"
          subtitle="Active because SmartHome hub is running with -sim"
          rightSlot={<Radio size={18} color={glass.ochre} />}
        >
          <View style={styles.simRow}>
            <Pressable
              onPress={() => onSimRfid('A1B2C3D4')}
              style={[
                styles.smallBtn,
                { backgroundColor: glass.inner, borderColor: glass.line },
              ]}
            >
              <CreditCard size={14} color={glass.teal} />
              <Text style={[styles.smallBtnText, { color: glass.ink }]}>Demo Tag A</Text>
            </Pressable>

            <Pressable
              onPress={() => onSimRfid('B5B6B7B8')}
              style={[
                styles.smallBtn,
                { backgroundColor: glass.inner, borderColor: glass.line },
              ]}
            >
              <CreditCard size={14} color={glass.teal} />
              <Text style={[styles.smallBtnText, { color: glass.ink }]}>Demo Tag B</Text>
            </Pressable>

            <Pressable
              onPress={() =>
                onSimRfid('DEAD' + Math.floor(Math.random() * 9000 + 1000))
              }
              style={[
                styles.smallBtn,
                { backgroundColor: glass.coralBg, borderColor: glass.coralBorder },
              ]}
            >
              <CreditCard size={14} color={glass.coral} />
              <Text style={[styles.smallBtnText, { color: glass.coral }]}>
                Unknown Tag
              </Text>
            </Pressable>
          </View>
        </GlassCard>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 14,
  },
  enrollBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 12,
  },
  enrollBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 13,
  },
  enrollBanner: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  enrollTextCol: {
    flex: 1,
    gap: 3,
  },
  enrollTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13,
  },
  enrollSub: {
    fontFamily: FONTS.regular,
    fontSize: 12,
  },
  emptyBox: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontFamily: FONTS.bold,
    fontSize: 14,
  },
  emptySub: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  list: {
    gap: 10,
  },
  userRow: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  userInfo: {
    gap: 4,
  },
  userNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pillGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  userName: {
    fontFamily: FONTS.bold,
    fontSize: 15,
  },
  userMeta: {
    fontFamily: FONTS.medium,
    fontSize: 12,
  },
  userActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  smallBtnText: {
    fontFamily: FONTS.semibold,
    fontSize: 12,
  },
  iconOnlyBtn: {
    width: 34,
    height: 34,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  simRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});
