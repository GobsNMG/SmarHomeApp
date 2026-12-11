import React, { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { GlassCard } from '../src/components/glassy/GlassCard';
import { VACATION_TONE } from '../src/components/glassy/HouseCards';
import {
  Btn,
  Chip,
  NameAndIcon,
  PresetIcon,
  Sheet,
  soon,
  SubScreen,
  TemperatureStepper,
  ToggleRow,
  useCommand,
  WhenPicker,
} from '../src/components/glassy/PresetControls';
import { StatusPill } from '../src/components/glassy/StatusPill';
import { useHub } from '../src/context/HubContext';
import {
  MAX_TEMP,
  MIN_TEMP,
  minutesUntil,
  modeDraft,
  modeError,
  modeSummary,
  planText,
} from '../src/services/smarthome/housePresets';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../src/theme/theme';
import type { Scene, VacationMode, VacationModeDraft } from '../src/types/hub';

const DAY = 24 * 60;
const RETURNS = [
  { label: 'Tomorrow', minutes: DAY },
  { label: '3 days', minutes: 3 * DAY },
  { label: '1 week', minutes: 7 * DAY },
  { label: '2 weeks', minutes: 14 * DAY },
];

/** The button that gets the house ready for the return: the first that starts. */
const returnOf = (scenes: Scene[]) =>
  scenes
    .filter((s) => s.planned)
    .sort((a, b) => a.planned!.start_at.localeCompare(b.planned!.start_at))[0];

/** Modes that keep the house between two temperatures while the family is away. */
export default function VacationScreen() {
  const { state, client, isDark, phase, actions } = useHub();
  const [starting, setStarting] = useState<VacationMode | null>(null);
  const [editing, setEditing] = useState<VacationMode | 'new' | null>(null);
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const offline = phase !== 'online';
  const active = state?.vacation?.active;
  const back = returnOf(state?.scenes ?? []);

  const confirm = (title: string, text: string, label: string, run: () => void) =>
    Alert.alert(title, text, [
      { text: 'Cancel', style: 'cancel' },
      { text: label, style: 'destructive', onPress: run },
    ]);

  return (
    <SubScreen title="Vacation" subtitle="The hub keeps the house safe from frost and heat while you are away.">
      {!state || !client || !state.vacation ? (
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
              subtitle="Connect to your home Wi-Fi to change this. The vacation still runs on the hub."
            />
          ) : null}
          {active ? (
            <GlassCard
              isDark={isDark}
              tone={VACATION_TONE[active.doing]}
              title={`Vacation · ${active.name}`}
              subtitle={active.msg}
              rightSlot={<StatusPill isDark={isDark} tone={VACATION_TONE[active.doing]} label={active.doing} compact />}
            >
              {back?.planned ? (
                <Text style={[styles.text, { color: glass.ink }]}>
                  {`${back.name}: ${planText(back.planned)}`}
                </Text>
              ) : null}
              <Btn
                isDark={isDark}
                kind="primary"
                label="End vacation"
                disabled={offline}
                onPress={() =>
                  confirm(
                    'End the vacation?',
                    'Heating, cooling and ventilation go back as they were. The alarm stays as it is.',
                    'End vacation',
                    () => void actions.run(() => client.house.endVacation(), 'Vacation ended')
                  )
                }
              />
            </GlassCard>
          ) : null}
          {state.vacation.modes.map((m) => (
            <GlassCard
              key={m.id}
              isDark={isDark}
              title={m.name}
              subtitle={modeSummary(m)}
              rightSlot={<PresetIcon name={m.icon} color={glass.ink} />}
            >
              <View style={styles.row}>
                {active?.mode === m.id ? null : (
                  <Btn
                    isDark={isDark}
                    kind="primary"
                    label={active ? 'Switch to this' : 'Start'}
                    disabled={offline}
                    onPress={() => setStarting(m)}
                  />
                )}
                <Btn isDark={isDark} label="Edit" disabled={offline} onPress={() => setEditing(m)} />
                <Btn
                  isDark={isDark}
                  kind="danger"
                  label="Delete"
                  disabled={offline || active?.mode === m.id}
                  onPress={() =>
                    confirm('Delete this mode?', m.name, 'Delete', () =>
                      void actions.run(() => client.house.deleteMode(m.id), `${m.name} deleted`)
                    )
                  }
                />
              </View>
            </GlassCard>
          ))}
          <Btn isDark={isDark} label="New mode" disabled={offline} onPress={() => setEditing('new')} />
        </>
      )}
      {starting ? <StartVacation mode={starting} onClose={() => setStarting(null)} /> : null}
      {editing ? (
        <ModeEditor mode={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      ) : null}
    </SubScreen>
  );
}

/** Temperatures changed here are saved in the mode, then the vacation starts. */
function StartVacation({ mode, onClose }: { mode: VacationMode; onClose: () => void }) {
  const { state, client, isDark } = useHub();
  const scenes = state?.scenes ?? [];
  const [withReturn, setWithReturn] = useState(false);
  const [sceneId, setSceneId] = useState(scenes[0]?.id ?? '');
  const [when, setWhen] = useState(() => soon(7 * DAY));
  const [draft, setDraft] = useState<VacationModeDraft>(() => modeDraft(mode));
  const { busy, error, setError, send } = useCommand(onClose);
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  if (!client) return null;

  const start = () => {
    const problem = modeError(draft);
    if (problem) {
      setError(problem);
      return;
    }
    void send(async () => {
      if (draft.min_temp !== mode.min_temp || draft.max_temp !== mode.max_temp) {
        await client.house.updateMode(mode.id, draft);
      }
      await client.house.startVacation(
        mode.id,
        withReturn && sceneId ? { sceneId, minutesUntilReturn: minutesUntil(when) } : undefined
      );
    });
  };
  return (
    <Sheet
      isDark={isDark}
      title={mode.name}
      error={error}
      onClose={onClose}
      footer={
        <>
          <Btn isDark={isDark} label="Cancel" onPress={onClose} />
          <Btn isDark={isDark} kind="primary" label="Start vacation" disabled={busy} onPress={start} />
        </>
      }
    >
      <Limits isDark={isDark} draft={draft} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} />
      <Text style={[styles.text, { color: glass.muted }]}>
        {`The lights go off${mode.arm ? ' and the alarm is armed' : ''}.`}
      </Text>
      {scenes.length > 0 ? (
        <ToggleRow
          isDark={isDark}
          label="Get the house ready for our return"
          value={withReturn}
          onChange={setWithReturn}
        />
      ) : null}
      {withReturn ? (
        <>
          <View style={styles.row}>
            {scenes.map((s) => (
              <Chip
                key={s.id}
                isDark={isDark}
                label={s.name}
                active={s.id === sceneId}
                onPress={() => setSceneId(s.id)}
              />
            ))}
          </View>
          <WhenPicker isDark={isDark} value={when} quick={RETURNS} onChange={setWhen} />
        </>
      ) : null}
    </Sheet>
  );
}

function ModeEditor({ mode, onClose }: { mode: VacationMode | null; onClose: () => void }) {
  const { client, isDark } = useHub();
  const [draft, setDraft] = useState<VacationModeDraft>(() =>
    mode
      ? modeDraft(mode)
      : { name: '', icon: 'luggage', min_temp: MIN_TEMP.start, max_temp: null, arm: true }
  );
  const { busy, error, setError, send } = useCommand(onClose);
  if (!client) return null;

  const change = (patch: Partial<VacationModeDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const save = () => {
    const problem = modeError(draft);
    if (problem) {
      setError(problem);
      return;
    }
    const body = { ...draft, name: draft.name.trim() };
    void send(() => (mode ? client.house.updateMode(mode.id, body) : client.house.createMode(body)));
  };
  return (
    <Sheet
      isDark={isDark}
      title={mode ? 'Edit mode' : 'New mode'}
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
      <Limits isDark={isDark} draft={draft} onChange={change} />
      <ToggleRow isDark={isDark} label="Arm the alarm when it starts" value={draft.arm} onChange={(arm) => change({ arm })} />
    </Sheet>
  );
}

interface LimitsProps {
  isDark: boolean;
  draft: VacationModeDraft;
  onChange: (patch: Partial<VacationModeDraft>) => void;
}

function Limits({ isDark, draft, onChange }: LimitsProps) {
  return (
    <>
      <Limit
        isDark={isDark}
        label="Heat below"
        value={draft.min_temp}
        range={MIN_TEMP}
        onChange={(min_temp) => onChange({ min_temp })}
      />
      <Limit
        isDark={isDark}
        label="Cool above"
        value={draft.max_temp}
        range={MAX_TEMP}
        onChange={(max_temp) => onChange({ max_temp })}
      />
    </>
  );
}

interface LimitProps {
  isDark: boolean;
  label: string;
  value: number | null;
  range: { lowest: number; highest: number; start: number };
  onChange: (value: number | null) => void;
}

function Limit({ isDark, label, value, range, onChange }: LimitProps) {
  return (
    <>
      <ToggleRow isDark={isDark} label={label} value={value != null} onChange={(on) => onChange(on ? range.start : null)} />
      {value != null ? (
        <TemperatureStepper
          isDark={isDark}
          label="Temperature"
          value={value}
          range={[range.lowest, range.highest]}
          onChange={onChange}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  text: { fontFamily: FONTS.medium, fontSize: 13, lineHeight: 18 },
});
