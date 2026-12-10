import { Bell, ChevronDown, Home, Moon, Settings2, Sun } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  fmtClock,
  greeting,
  homeSummary,
  statusChips,
} from '../../services/smarthome/parsers';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../theme/theme';
import type { ConnectionPhase, HubState } from '../../types/hub';
import { StatusPill } from './StatusPill';

interface TopBarProps {
  state: HubState | null;
  phase: ConnectionPhase;
  isDark: boolean;
  homeName?: string;
  homesCount?: number;
  unreadAlerts?: number;
  onToggleTheme: () => void;
  onOpenAlerts?: () => void;
  onOpenSettings: () => void;
  onOpenHomeSwitcher?: () => void;
}

/**
 * Mobile Glassy header bar preserving HackAtlonACIEE's top-bar identity:
 * - Active home switcher trigger, live ticking clock & greeting
 * - Status chips (Arduino link, signatures, security mode)
 * - Light/Dark theme switch, Alerts Bell with unread dot, and Settings shortcut
 */
export function TopBar({
  state,
  phase,
  isDark,
  homeName,
  homesCount = 1,
  unreadAlerts = 0,
  onToggleTheme,
  onOpenAlerts,
  onOpenSettings,
  onOpenHomeSwitcher,
}: TopBarProps) {
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const connected = phase === 'online';
  const chips = statusChips(state, connected);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const displayName = homeName?.trim() || state?.home?.trim() || 'SmartHome';
  const subtitle = state
    ? homeSummary(state)
    : phase === 'connecting'
    ? 'Connecting to hub…'
    : 'Hub offline';

  return (
    <View
      style={[
        styles.wrap,
        {
          backgroundColor: glass.card,
          borderColor: glass.rim,
          shadowColor: glass.shadow,
        },
      ]}
    >
      <View style={styles.topRow}>
        <Pressable
          onPress={onOpenHomeSwitcher}
          disabled={!onOpenHomeSwitcher}
          accessibilityLabel={`Switch home, active home ${displayName}`}
          style={({ pressed }) => [
            styles.brandGroup,
            { opacity: onOpenHomeSwitcher && pressed ? 0.72 : 1 },
          ]}
        >
          <View style={[styles.mark, { backgroundColor: glass.primary }]}>
            <Home size={18} color={glass.onPrimary} />
          </View>
          <View style={styles.titleCol}>
            <View style={styles.titleRow}>
              <Text style={[styles.brand, { color: glass.ink }]} numberOfLines={1}>
                {displayName}
              </Text>
              {onOpenHomeSwitcher ? (
                <View
                  style={[
                    styles.switcherPill,
                    { backgroundColor: glass.inner, borderColor: glass.line },
                  ]}
                >
                  {homesCount > 1 ? (
                    <Text style={[styles.switcherCount, { color: glass.muted }]}>
                      {homesCount}
                    </Text>
                  ) : null}
                  <ChevronDown size={13} color={glass.muted} />
                </View>
              ) : null}
              <Text style={[styles.clock, { color: glass.muted }]}>{fmtClock(now)}</Text>
            </View>
            <Text style={[styles.summary, { color: glass.muted }]} numberOfLines={1}>
              {greeting(now)} · {subtitle}
            </Text>
          </View>
        </Pressable>

        <View style={styles.iconActions}>
          <Pressable
            onPress={onToggleTheme}
            accessibilityLabel="Switch Light or Dark theme"
            style={({ pressed }) => [
              styles.iconBtn,
              {
                backgroundColor: glass.inner,
                borderColor: glass.line,
                opacity: pressed ? 0.72 : 1,
              },
            ]}
          >
            {isDark ? <Sun size={18} color={glass.ochre} /> : <Moon size={18} color={glass.ink} />}
          </Pressable>

          {onOpenAlerts ? (
            <Pressable
              onPress={onOpenAlerts}
              accessibilityLabel={
                unreadAlerts > 0 ? `Alerts, ${unreadAlerts} new` : 'Open Alerts'
              }
              style={({ pressed }) => [
                styles.iconBtn,
                {
                  backgroundColor: glass.raised,
                  borderColor: glass.line,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <Bell size={18} color={glass.ink} />
              {unreadAlerts > 0 ? (
                <View
                  style={[
                    styles.unreadDot,
                    { backgroundColor: glass.coral, borderColor: glass.surface },
                  ]}
                />
              ) : null}
            </Pressable>
          ) : null}

          <Pressable
            onPress={onOpenSettings}
            accessibilityLabel="Open System and Settings"
            style={({ pressed }) => [
              styles.iconBtn,
              {
                backgroundColor: glass.inner,
                borderColor: glass.line,
                opacity: pressed ? 0.72 : 1,
              },
            ]}
          >
            <Settings2 size={18} color={glass.ink} />
          </Pressable>
        </View>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsRow}
      >
        {chips.map((c) => (
          <StatusPill
            key={c.key}
            isDark={isDark}
            tone={c.tone}
            label={c.text}
            compact
          />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 4,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  brandGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  mark: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  brand: {
    fontFamily: FONTS.extrabold,
    fontSize: 16,
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  switcherPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  switcherCount: {
    fontFamily: FONTS.bold,
    fontSize: 10,
  },
  clock: {
    fontFamily: FONTS.semibold,
    fontSize: 12,
  },
  summary: {
    fontFamily: FONTS.medium,
    fontSize: 12,
  },
  iconActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconBtn: {
    position: 'relative',
    width: 38,
    height: 38,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDot: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 8,
    height: 8,
    borderRadius: 99,
    borderWidth: 1.5,
  },
  chipsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingRight: 6,
  },
});
