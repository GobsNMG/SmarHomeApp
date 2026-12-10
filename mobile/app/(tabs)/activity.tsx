import { AlertTriangle, Bell, Camera, Info } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { GlassCard } from '../../src/components/glassy/GlassCard';
import { ScreenShell } from '../../src/components/glassy/ScreenShell';
import { StatusPill } from '../../src/components/glassy/StatusPill';
import { useHub } from '../../src/context/HubContext';
import { fmtTime, levelTone } from '../../src/services/smarthome/parsers';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../src/theme/theme';

type EventFilter = 'all' | 'alerts' | 'door' | 'access' | 'security' | 'hazards' | 'system';

const FILTERS: { key: EventFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'alerts', label: 'Alerts' },
  { key: 'door', label: 'Door' },
  { key: 'access', label: 'Access' },
  { key: 'security', label: 'Security' },
  { key: 'hazards', label: 'Gas & Fire' },
  { key: 'system', label: 'System' },
];

export default function ActivityScreen() {
  const { events, actions } = useHub();
  const [filter, setFilter] = useState<EventFilter>('all');

  const counts = useMemo(() => {
    let alerts = 0;
    let warnings = 0;
    for (const e of events) {
      if (e.level === 'alert') alerts++;
      else if (e.level === 'warn') warnings++;
    }
    return { total: events.length, alerts, warnings };
  }, [events]);

  const filtered = useMemo(() => {
    return events.filter((e) => {
      const k = e.kind.toLowerCase();
      switch (filter) {
        case 'alerts':
          return e.level === 'alert';
        case 'door':
          return k === 'door';
        case 'access':
          return k === 'access' || k === 'user';
        case 'security':
          return k === 'security';
        case 'hazards':
          return k === 'gas' || k === 'fire' || k === 'sensor';
        case 'system':
          return k === 'link' || k === 'system' || k === 'appliance' || k === 'camera';
        case 'all':
        default:
          return true;
      }
    });
  }, [events, filter]);

  return (
    <ScreenShell waitForState={false}>
      {({ isDark }) => {
        const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;

        return (
          <>
            <GlassCard
              isDark={isDark}
              tone={counts.alerts > 0 ? 'coral' : 'teal'}
              title="Activity & Alerts Log"
              subtitle={`${counts.total} events loaded · ${counts.alerts} critical · ${counts.warnings} warnings`}
              rightSlot={
                counts.alerts > 0 ? (
                  <AlertTriangle size={19} color={glass.coral} />
                ) : (
                  <Bell size={19} color={glass.teal} />
                )
              }
            >
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterRow}
              >
                {FILTERS.map((f) => {
                  const active = filter === f.key;
                  return (
                    <Pressable
                      key={f.key}
                      onPress={() => setFilter(f.key)}
                      style={[
                        styles.filterChip,
                        {
                          backgroundColor: active ? glass.primary : glass.inner,
                          borderColor: active ? glass.rim : glass.line,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.filterText,
                          { color: active ? glass.onPrimary : glass.ink },
                        ]}
                      >
                        {f.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <View
                style={[
                  styles.infoNote,
                  { backgroundColor: glass.inner, borderColor: glass.line },
                ]}
              >
                <Info size={14} color={glass.muted} />
                <Text style={[styles.infoNoteText, { color: glass.muted }]}>
                  Showing live events & alarms from Go `/api/events` and `/api/stream`. Long-term `/api/history` charts and per-alert read/resolve endpoints are scheduled for a later backend phase.
                </Text>
              </View>
            </GlassCard>

            {filtered.length === 0 ? (
              <GlassCard
                isDark={isDark}
                title="No matching events"
                subtitle="Try another filter or pull down to refresh from the Go hub."
              />
            ) : (
              <View style={styles.list}>
                {filtered.slice(0, 120).map((e) => {
                  const tone = levelTone(e.level);
                  return (
                    <GlassCard
                      key={e.id}
                      isDark={isDark}
                      tone={e.level === 'alert' ? 'coral' : e.level === 'warn' ? 'ochre' : undefined}
                      contentPadding={13}
                    >
                      <View style={styles.evHead}>
                        <View style={styles.evTags}>
                          <StatusPill
                            isDark={isDark}
                            tone={tone}
                            label={e.level.toUpperCase()}
                            compact
                          />
                          <StatusPill
                            isDark={isDark}
                            tone="ink"
                            label={e.kind}
                            compact
                          />
                        </View>
                        <Text style={[styles.evTime, { color: glass.muted }]}>
                          {fmtTime(e.time)}
                        </Text>
                      </View>

                      <Text style={[styles.evMsg, { color: glass.ink }]}>{e.msg}</Text>

                      {e.snapshot ? (
                        <Pressable
                          onPress={() =>
                            actions.showSnapshot(e.snapshot!, `${fmtTime(e.time)} · ${e.msg}`)
                          }
                          style={[
                            styles.snapBtn,
                            { backgroundColor: glass.inner, borderColor: glass.line },
                          ]}
                        >
                          <Camera size={14} color={glass.teal} />
                          <Text style={[styles.snapBtnText, { color: glass.teal }]}>
                            Open Snapshot ({e.snapshot})
                          </Text>
                        </Pressable>
                      ) : null}
                    </GlassCard>
                  );
                })}
              </View>
            )}
          </>
        );
      }}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  filterText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
  },
  infoNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    padding: 10,
  },
  infoNoteText: {
    fontFamily: FONTS.regular,
    fontSize: 11,
    lineHeight: 16,
    flex: 1,
  },
  list: {
    gap: 10,
  },
  evHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  evTags: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    flexWrap: 'wrap',
  },
  evTime: {
    fontFamily: FONTS.semibold,
    fontSize: 11,
  },
  evMsg: {
    fontFamily: FONTS.semibold,
    fontSize: 13,
    lineHeight: 19,
  },
  snapBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  snapBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
  },
});
