import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { useHub } from '../../context/HubContext';
import {
  formatWhen,
  minutesUntil,
  sceneDraft,
  sceneSummary,
  TARGET_RANGE,
} from '../../services/smarthome/housePresets';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../theme/theme';
import type { Scene, Tone, VacationNow } from '../../types/hub';
import { GlassCard } from './GlassCard';
import { Btn, PresetIcon, Sheet, soon, TemperatureStepper, useCommand, WhenPicker } from './PresetControls';

export const VACATION_TONE: Record<VacationNow['doing'], Tone> = {
  heating: 'ochre',
  cooling: 'teal',
  ventilating: 'teal',
  holding: 'teal',
  paused: 'coral',
};

const ARRIVALS = [
  { label: '30 min', minutes: 30 },
  { label: '1 h', minutes: 60 },
  { label: '2 h', minutes: 120 },
  { label: '4 h', minutes: 240 },
];

/**
 * Starts a button now, or has the hub start it in time for an arrival. A
 * temperature changed here is saved in the button first.
 */
export function StartSceneSheet({ scene, onClose }: { scene: Scene; onClose: () => void }) {
  const { client, state, isDark, phase } = useHub();
  const [when, setWhen] = useState(() => soon(60));
  const [actions, setActions] = useState(scene.actions);
  const { busy, error, send } = useCommand(onClose);
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  if (!client || !state) return null;

  const onVacation = Boolean(state.vacation?.active);
  const disabled = busy || phase !== 'online';
  const changed = actions !== scene.actions;
  const saved = async (then?: () => Promise<unknown>) => {
    if (changed) await client.house.updateScene(scene.id, { ...sceneDraft(scene), actions });
    await then?.();
  };
  const warm = actions.filter((a) => a.on && a.target != null);
  const others = actions.filter((a) => !warm.includes(a));
  const startNow = () => {
    const go = () => void send(() => saved(() => client.house.startSceneNow(scene.id)));
    if (!onVacation) {
      go();
      return;
    }
    Alert.alert('End the vacation?', `"${scene.name}" ends the vacation and starts now.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Start', onPress: go },
    ]);
  };

  return (
    <Sheet
      isDark={isDark}
      title={scene.name}
      error={error}
      onClose={onClose}
      footer={
        <>
          {changed ? (
            <Btn isDark={isDark} label="Save" disabled={disabled} onPress={() => void send(() => saved())} />
          ) : null}
          <Btn isDark={isDark} label="Start now" disabled={disabled} onPress={startNow} />
          <Btn
            isDark={isDark}
            kind="primary"
            label="Plan it"
            disabled={disabled}
            onPress={() =>
              void send(() => saved(() => client.house.planScene(scene.id, minutesUntil(when))))
            }
          />
        </>
      }
    >
      {warm.map((a) => {
        const it = state.appliances.find((x) => x.id === a.id);
        return (
          <TemperatureStepper
            key={a.id}
            isDark={isDark}
            label={it?.name ?? a.id}
            value={a.target!}
            range={TARGET_RANGE[it?.kind === 'heater' ? 'heater' : 'ac']}
            onChange={(target) =>
              setActions((all) => all.map((b) => (b.id === a.id ? { ...b, target } : b)))
            }
          />
        );
      })}
      {others.length > 0 ? (
        <Text style={[styles.text, { color: glass.muted }]}>
          {sceneSummary({ actions: others }, state.appliances)}
        </Text>
      ) : null}
      <Text style={[styles.heading, { color: glass.ink }]}>I arrive at</Text>
      <WhenPicker isDark={isDark} value={when} quick={ARRIVALS} onChange={setWhen} />
      <Text style={[styles.text, { color: glass.muted }]}>
        {scene.lead_min > 0
          ? `Starts ${scene.lead_min} min before, or at once if that time has passed.`
          : 'Starts when you arrive.'}
        {onVacation ? ' This ends the vacation.' : ''}
      </Text>
    </Sheet>
  );
}

/** The vacation that runs and the pinned buttons, on the Home tab. */
export function HouseCards() {
  const router = useRouter();
  const { state, isDark, phase } = useHub();
  const [starting, setStarting] = useState<Scene | null>(null);
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  if (!state?.scenes || !state.vacation) return null; // an older hub

  const active = state.vacation.active;
  const pinned = state.scenes.filter((s) => s.pinned);
  return (
    <>
      {active ? (
        <GlassCard
          isDark={isDark}
          tone={VACATION_TONE[active.doing]}
          title={`Vacation · ${active.name}`}
          subtitle={active.msg}
        >
          <Btn isDark={isDark} label="Details" onPress={() => router.push('/vacation')} />
        </GlassCard>
      ) : null}
      <GlassCard isDark={isDark} title="Get the house ready" subtitle="Before you arrive">
        <View style={styles.grid}>
          {pinned.map((s) => (
            <Pressable
              key={s.id}
              accessibilityRole="button"
              disabled={phase !== 'online'}
              onPress={() => setStarting(s)}
              style={({ pressed }) => [
                styles.tile,
                {
                  backgroundColor: glass.inner,
                  borderColor: s.planned ? glass.tealBorder : glass.line,
                  opacity: phase !== 'online' ? 0.5 : pressed ? 0.78 : 1,
                },
              ]}
            >
              <PresetIcon name={s.icon} color={s.planned ? glass.teal : glass.ink} />
              <Text style={[styles.heading, { color: glass.ink }]} numberOfLines={1}>
                {s.name}
              </Text>
              <Text style={[styles.small, { color: glass.muted }]} numberOfLines={1}>
                {s.planned ? `Ready at ${formatWhen(s.planned.arrive_at)}` : 'Tap to start'}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.grid}>
          <Btn isDark={isDark} label="Edit buttons" onPress={() => router.push('/prepare')} />
          <Btn isDark={isDark} label="Vacation" onPress={() => router.push('/vacation')} />
        </View>
      </GlassCard>
      {starting ? <StartSceneSheet scene={starting} onClose={() => setStarting(null)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: {
    flexBasis: '48%',
    flexGrow: 1,
    minWidth: 140,
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 5,
  },
  heading: { fontFamily: FONTS.bold, fontSize: 14 },
  text: { fontFamily: FONTS.medium, fontSize: 13, lineHeight: 18 },
  small: { fontFamily: FONTS.medium, fontSize: 11 },
});
