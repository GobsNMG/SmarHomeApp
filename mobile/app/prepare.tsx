import React, { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { GlassCard } from '../src/components/glassy/GlassCard';
import { StartSceneSheet } from '../src/components/glassy/HouseCards';
import {
  Btn,
  Chip,
  NameAndIcon,
  PresetIcon,
  Sheet,
  Stepper,
  SubScreen,
  ToggleRow,
  useCommand,
} from '../src/components/glassy/PresetControls';
import { useHub } from '../src/context/HubContext';
import {
  actionFrom,
  LEAD_MAX_MIN,
  LEAD_STEP_MIN,
  planText,
  sceneDraft,
  sceneError,
  sceneSummary,
  TARGET_RANGE,
} from '../src/services/smarthome/housePresets';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../src/theme/theme';
import type { Appliance, Scene, SceneAction, SceneDraft } from '../src/types/hub';

/** The family's buttons that prepare the house before they arrive. */
export default function PrepareScreen() {
  const { state, client, isDark, phase, actions } = useHub();
  const [starting, setStarting] = useState<Scene | null>(null);
  const [editing, setEditing] = useState<Scene | 'new' | null>(null);
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const offline = phase !== 'online';

  const remove = (s: Scene) =>
    Alert.alert('Delete this button?', s.name, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void actions.run(() => client!.house.deleteScene(s.id), `${s.name} deleted`),
      },
    ]);

  return (
    <SubScreen
      title="Get the house ready"
      subtitle="Set the time before you leave. The hub runs it on its own, even while your phone is away."
    >
      {!state || !client || !state.scenes ? (
        <GlassCard
          isDark={isDark}
          title={state ? 'This hub needs an update for this.' : 'Waiting for the hub'}
        />
      ) : (
        <>
          {offline ? (
            <GlassCard
              isDark={isDark}
              tone="ochre"
              title="Not connected"
              subtitle="Connect to your home Wi-Fi to change this. What is already planned still runs on the hub."
            />
          ) : null}
          {state.scenes.map((s) => (
            <GlassCard
              key={s.id}
              isDark={isDark}
              tone={s.planned ? 'teal' : undefined}
              title={s.name}
              subtitle={sceneSummary(s, state.appliances)}
              rightSlot={<PresetIcon name={s.icon} color={glass.ink} />}
            >
              <Text style={[styles.text, { color: glass.muted }]}>
                {s.planned ? planText(s.planned) : `Starts ${s.lead_min} min before you arrive`}
              </Text>
              <View style={styles.row}>
                <Btn isDark={isDark} kind="primary" label="Start" disabled={offline} onPress={() => setStarting(s)} />
                {s.planned ? (
                  <Btn
                    isDark={isDark}
                    label="Cancel plan"
                    disabled={offline}
                    onPress={() => void actions.run(() => client.house.cancelPlan(s.id), 'Plan cancelled')}
                  />
                ) : null}
                <Btn isDark={isDark} label="Edit" disabled={offline} onPress={() => setEditing(s)} />
                <Btn isDark={isDark} kind="danger" label="Delete" disabled={offline} onPress={() => remove(s)} />
              </View>
            </GlassCard>
          ))}
          <Btn isDark={isDark} label="New button" disabled={offline} onPress={() => setEditing('new')} />
        </>
      )}
      {starting ? <StartSceneSheet scene={starting} onClose={() => setStarting(null)} /> : null}
      {editing ? (
        <SceneEditor scene={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      ) : null}
    </SubScreen>
  );
}

function SceneEditor({ scene, onClose }: { scene: Scene | null; onClose: () => void }) {
  const { state, client, isDark } = useHub();
  const [draft, setDraft] = useState<SceneDraft>(() =>
    scene ? sceneDraft(scene) : { name: '', icon: 'home', pinned: true, lead_min: 30, actions: [] }
  );
  const { busy, error, setError, send } = useCommand(onClose);
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  if (!state || !client) return null;

  const change = (patch: Partial<SceneDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setAction = (next: SceneAction) =>
    change({ actions: draft.actions.map((a) => (a.id === next.id ? next : a)) });
  const save = () => {
    const problem = sceneError(draft);
    if (problem) {
      setError(problem);
      return;
    }
    const body = { ...draft, name: draft.name.trim() };
    void send(() =>
      scene ? client.house.updateScene(scene.id, body) : client.house.createScene(body)
    );
  };
  const lead = draft.lead_min;

  return (
    <Sheet
      isDark={isDark}
      title={scene ? 'Edit button' : 'New button'}
      error={error}
      onClose={onClose}
      footer={
        <>
          <Btn isDark={isDark} label="Cancel" onPress={onClose} />
          <Btn isDark={isDark} kind="primary" label="Save" disabled={busy} onPress={save} />
        </>
      }
    >
      <NameAndIcon isDark={isDark} name={draft.name} icon={draft.icon} onChange={change} />
      <Stepper
        isDark={isDark}
        label="Start before arrival"
        value={`${lead} min`}
        onMinus={lead > 0 ? () => change({ lead_min: Math.max(0, lead - LEAD_STEP_MIN) }) : null}
        onPlus={
          lead < LEAD_MAX_MIN
            ? () => change({ lead_min: Math.min(LEAD_MAX_MIN, lead + LEAD_STEP_MIN) })
            : null
        }
      />
      <ToggleRow isDark={isDark} label="Show on Home" value={draft.pinned} onChange={(pinned) => change({ pinned })} />
      {state.appliances.map((x) => {
        const action = draft.actions.find((a) => a.id === x.id);
        return (
          <View key={x.id} style={[styles.box, { backgroundColor: glass.inner, borderColor: glass.line }]}>
            <ToggleRow
              isDark={isDark}
              label={x.name}
              value={Boolean(action)}
              onChange={(on) =>
                change({
                  actions: on
                    ? [...draft.actions, actionFrom(x)]
                    : draft.actions.filter((a) => a.id !== x.id),
                })
              }
            />
            {action ? <ActionSettings isDark={isDark} x={x} action={action} onChange={setAction} /> : null}
          </View>
        );
      })}
    </Sheet>
  );
}

interface ActionSettingsProps {
  isDark: boolean;
  x: Appliance;
  action: SceneAction;
  onChange: (next: SceneAction) => void;
}

function ActionSettings({ isDark, x, action, onChange }: ActionSettingsProps) {
  const level = action.level ?? 80;
  const target = action.target ?? 22;
  const [lo, hi] = TARGET_RANGE[x.kind === 'heater' ? 'heater' : 'ac'];
  return (
    <>
      <View style={styles.row}>
        <Chip
          isDark={isDark}
          label="On"
          active={action.on}
          onPress={() => onChange({ ...actionFrom(x), ...action, on: true })}
        />
        <Chip isDark={isDark} label="Off" active={!action.on} onPress={() => onChange({ id: x.id, on: false })} />
      </View>
      {action.on && x.kind === 'light' ? (
        <Stepper
          isDark={isDark}
          label="Brightness"
          value={`${level}%`}
          onMinus={level > 10 ? () => onChange({ ...action, level: Math.max(10, level - 10) }) : null}
          onPlus={level < 100 ? () => onChange({ ...action, level: Math.min(100, level + 10) }) : null}
        />
      ) : null}
      {action.on && x.kind === 'fan' ? (
        <View style={styles.row}>
          {[1, 2, 3].map((speed) => (
            <Chip
              key={speed}
              isDark={isDark}
              label={`Speed ${speed}`}
              active={action.level === speed}
              onPress={() => onChange({ ...action, level: speed })}
            />
          ))}
        </View>
      ) : null}
      {action.on && (x.kind === 'ac' || x.kind === 'heater') ? (
        <Stepper
          isDark={isDark}
          label="Temperature"
          value={`${target.toFixed(1)} °C`}
          onMinus={target > lo ? () => onChange({ ...action, target: Math.max(lo, target - 0.5) }) : null}
          onPlus={target < hi ? () => onChange({ ...action, target: Math.min(hi, target + 0.5) }) : null}
        />
      ) : null}
      {action.on && x.kind === 'ac' ? (
        <View style={styles.row}>
          {(['cool', 'dry', 'fan'] as const).map((mode) => (
            <Chip
              key={mode}
              isDark={isDark}
              label={mode}
              active={action.mode === mode}
              onPress={() => onChange({ ...action, mode })}
            />
          ))}
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  text: { fontFamily: FONTS.medium, fontSize: 13 },
  box: { borderRadius: 16, borderWidth: 1, padding: 12, gap: 10 },
});
