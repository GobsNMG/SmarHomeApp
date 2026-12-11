import type {
  Appliance,
  AppliancePatch,
  Scene,
  SceneAction,
  SceneDraft,
  ScenePlan,
  VacationMode,
  VacationModeDraft,
} from '../../types/hub';

// The hub's limits (internal/hub/presets.go). It refuses anything else.
export const NAME_MAX = 24;
export const LEAD_MAX_MIN = 180;
export const LEAD_STEP_MIN = 5;
export const MIN_TEMP = { lowest: 5, highest: 25, start: 13 };
export const MAX_TEMP = { lowest: 18, highest: 31, start: 28 };
export const TEMP_GAP = 3;
export const TARGET_RANGE = { ac: [16, 30], heater: [5, 30] } as const;

/** The icon names the app offers. The hub keeps any name; unknown ones show as `home`. */
export const PRESET_ICONS = [
  'home',
  'flame',
  'snowflake',
  'sun',
  'moon',
  'lightbulb',
  'fan',
  'leaf',
  'luggage',
  'plane',
] as const;
export type PresetIcon = (typeof PRESET_ICONS)[number];

export function presetIcon(name: string): PresetIcon {
  return (PRESET_ICONS as readonly string[]).includes(name) ? (name as PresetIcon) : 'home';
}

type Ok = { ok: boolean };
type Saved = { ok: boolean; id: string };

/** Every route of the buttons and the vacation modes, over either hub client. */
export function houseCommands(post: <T>(path: string, body: unknown) => Promise<T>) {
  const at = (root: string, id: string, verb?: string) =>
    `${root}/${encodeURIComponent(id)}${verb ? `/${verb}` : ''}`;
  const scenes = '/api/scenes';
  const modes = '/api/vacation/modes';
  return {
    createScene: (draft: SceneDraft) => post<Saved>(scenes, draft),
    updateScene: (id: string, draft: SceneDraft) => post<Saved>(at(scenes, id), draft),
    deleteScene: (id: string) => post<Ok>(at(scenes, id, 'delete'), {}),
    startSceneNow: (id: string) => post<Ok>(at(scenes, id, 'run'), {}),
    /** The hub starts the scene `lead_min` before the arrival, also with the phone away. */
    planScene: (id: string, minutesUntilArrival: number) =>
      post<Ok>(at(scenes, id, 'run'), { in_min: minutesUntilArrival }),
    cancelPlan: (id: string) => post<Ok>(at(scenes, id, 'cancel'), {}),

    createMode: (draft: VacationModeDraft) => post<Saved>(modes, draft),
    updateMode: (id: string, draft: VacationModeDraft) => post<Saved>(at(modes, id), draft),
    deleteMode: (id: string) => post<Ok>(at(modes, id, 'delete'), {}),
    /** `back`: the scene that gets the house ready for the return, and ends the vacation. */
    startVacation: (modeId: string, back?: { sceneId: string; minutesUntilReturn: number }) =>
      post<Ok>(
        '/api/vacation/start',
        back
          ? { mode: modeId, scene: back.sceneId, back_in_min: back.minutesUntilReturn }
          : { mode: modeId }
      ),
    endVacation: () => post<Ok>('/api/vacation/end', {}),
  };
}
export type HouseCommands = ReturnType<typeof houseCommands>;

/**
 * Minutes from now until `when`, at least 1. The hub gets a duration, not a date,
 * so a phone and a Pi whose clocks differ still agree.
 */
export function minutesUntil(when: Date, now = Date.now()): number {
  return Math.max(1, Math.round((when.getTime() - now) / 60_000));
}

/** "18:30" today, "Tomorrow 18:30", otherwise "Sat 20 Dec 18:30". */
export function formatWhen(iso: string, now = new Date()): string {
  const t = new Date(iso);
  const two = (n: number) => String(n).padStart(2, '0');
  const clock = `${two(t.getHours())}:${two(t.getMinutes())}`;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(t) - day(now)) / 86_400_000);
  if (days === 0) return clock;
  if (days === 1) return `Tomorrow ${clock}`;
  const week = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${week[t.getDay()]} ${t.getDate()} ${months[t.getMonth()]} ${clock}`;
}

/** "Ready at 18:30 · starts at 17:45". */
export function planText(plan: ScenePlan, now = new Date()): string {
  return `Ready at ${formatWhen(plan.arrive_at, now)} · starts at ${formatWhen(plan.start_at, now)}`;
}

/** "Heating 22 °C · Living room lights 60%". */
export function sceneSummary(scene: Pick<Scene, 'actions'>, appliances: Appliance[]): string {
  return scene.actions
    .map((a) => {
      const it = appliances.find((x) => x.id === a.id);
      const name = it?.name ?? a.id;
      if (!a.on) return `${name} off`;
      if (it?.kind === 'fan') return a.level ? `${name} speed ${a.level}` : `${name} on`;
      if (a.target != null) return `${name} ${a.target} °C`;
      return a.level != null ? `${name} ${a.level}%` : `${name} on`;
    })
    .join(' · ');
}

/** "Heats below 13 °C · Cools above 28 °C · Arms the alarm". */
export function modeSummary(mode: VacationModeDraft): string {
  return [
    mode.min_temp != null ? `Heats below ${mode.min_temp} °C` : 'No heating',
    mode.max_temp != null ? `Cools above ${mode.max_temp} °C` : 'No cooling',
    ...(mode.arm ? ['Arms the alarm'] : []),
  ].join(' · ');
}

/** What the editor puts in a scene when an appliance is added to it: its settings of now, switched on. */
export function actionFrom(x: Appliance): SceneAction {
  const patch: AppliancePatch =
    x.kind === 'light'
      ? { level: x.level > 0 ? x.level : 80 }
      : x.kind === 'fan'
      ? { level: Math.min(3, Math.max(1, x.level)) }
      : x.kind === 'ac'
      ? { target: x.target ?? 24, mode: (x.mode as AppliancePatch['mode']) ?? 'cool' }
      : { target: x.target ?? 21 };
  return { id: x.id, on: true, ...patch };
}

const nameError = (name: string) => {
  const n = [...name.trim()].length;
  return n < 1 || n > NAME_MAX ? `The name must have 1-${NAME_MAX} characters` : null;
};

/** The first thing the hub would refuse, or null. */
export function sceneError(d: SceneDraft): string | null {
  return nameError(d.name) ?? (d.actions.length === 0 ? 'Choose at least one appliance' : null);
}

export function modeError(d: VacationModeDraft): string | null {
  const tooClose = d.min_temp != null && d.max_temp != null && d.max_temp - d.min_temp < TEMP_GAP;
  return (
    nameError(d.name) ??
    (tooClose ? `Leave at least ${TEMP_GAP} °C between heating and cooling` : null)
  );
}

export const sceneDraft = ({ name, icon, pinned, lead_min, actions }: Scene): SceneDraft => ({
  name,
  icon,
  pinned,
  lead_min,
  actions,
});

export const modeDraft = ({ name, icon, min_temp, max_temp, arm }: VacationMode): VacationModeDraft => ({
  name,
  icon,
  min_temp,
  max_temp,
  arm,
});
