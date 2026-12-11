import './_testEnv';

import assert from 'node:assert/strict';
import test from 'node:test';

import { SmartHomeHubClient } from '../src/services/smarthome/SmartHomeHubClient';
import {
  actionFrom,
  formatWhen,
  houseCommands,
  minutesUntil,
  modeError,
  modeSummary,
  planText,
  presetIcon,
  sceneDraft,
  sceneError,
  sceneSummary,
} from '../src/services/smarthome/housePresets';
import type { Appliance, Scene, SceneDraft, VacationModeDraft } from '../src/types/hub';

const appliance = (over: Partial<Appliance>): Appliance => ({
  id: 'x',
  name: 'X',
  kind: 'light',
  room: 'Room',
  on: false,
  level: 0,
  active: false,
  watts: 0,
  ...over,
});

const APPLIANCES: Appliance[] = [
  appliance({ id: 'light-living', name: 'Living room lights', level: 80 }),
  appliance({ id: 'ac-living', name: 'Air conditioning', kind: 'ac', target: 22, mode: 'cool' }),
  appliance({ id: 'heater-bedroom', name: 'Heating', kind: 'heater', target: 21 }),
  appliance({ id: 'fan-kitchen', name: 'Ventilation', kind: 'fan', level: 1 }),
];

const SCENE: Scene = {
  id: 'warm-home',
  name: 'Warm home',
  icon: 'flame',
  pinned: true,
  lead_min: 45,
  actions: [
    { id: 'heater-bedroom', on: true, target: 22 },
    { id: 'light-living', on: true, level: 60 },
    { id: 'fan-kitchen', on: false },
  ],
  planned: null,
};

const MODE: VacationModeDraft = { name: 'Winter', icon: 'snowflake', min_temp: 13, max_temp: null, arm: true };

test('every command posts to its own route with the body the hub expects', async () => {
  const sent: [string, unknown][] = [];
  const house = houseCommands(async <T>(path: string, body: unknown) => {
    sent.push([path, body]);
    return { ok: true, id: 'n1' } as T;
  });
  const draft = sceneDraft(SCENE);
  await house.createScene(draft);
  await house.updateScene('a/b', draft);
  await house.startSceneNow('warm-home');
  await house.planScene('warm-home', 90);
  await house.cancelPlan('warm-home');
  await house.deleteScene('warm-home');
  await house.createMode(MODE);
  await house.updateMode('winter', MODE);
  await house.deleteMode('winter');
  await house.startVacation('winter');
  await house.startVacation('winter', { sceneId: 'warm-home', minutesUntilReturn: 2880 });
  await house.endVacation();
  assert.deepEqual(sent, [
    ['/api/scenes', draft],
    ['/api/scenes/a%2Fb', draft],
    ['/api/scenes/warm-home/run', {}],
    ['/api/scenes/warm-home/run', { in_min: 90 }],
    ['/api/scenes/warm-home/cancel', {}],
    ['/api/scenes/warm-home/delete', {}],
    ['/api/vacation/modes', MODE],
    ['/api/vacation/modes/winter', MODE],
    ['/api/vacation/modes/winter/delete', {}],
    ['/api/vacation/start', { mode: 'winter' }],
    ['/api/vacation/start', { mode: 'winter', scene: 'warm-home', back_in_min: 2880 }],
    ['/api/vacation/end', {}],
  ]);
  assert.ok(!('id' in draft) && !('planned' in draft));
});

test('the hub clients carry the commands, and a refusal keeps the hub message', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response('{"error":{"code":"conflict","message":"not during the gas alarm"}}', { status: 409 })) as typeof fetch;
  try {
    const client = new SmartHomeHubClient({ baseUrl: 'http://192.168.0.103:8080', token: 't' });
    await assert.rejects(client.house.startSceneNow('warm-home'), /not during the gas alarm/);
  } finally {
    globalThis.fetch = real;
  }
});

test('the hub gets a duration of at least one minute', () => {
  const now = Date.UTC(2026, 11, 11, 10, 0, 0);
  assert.equal(minutesUntil(new Date(now + 90 * 60_000), now), 90);
  assert.equal(minutesUntil(new Date(now + 10_000), now), 1);
  assert.equal(minutesUntil(new Date(now - 60_000), now), 1);
});

test('times are short and say the day when it is not today', () => {
  const now = new Date(2026, 11, 11, 10, 0);
  assert.equal(formatWhen(new Date(2026, 11, 11, 18, 30).toISOString(), now), '18:30');
  assert.equal(formatWhen(new Date(2026, 11, 12, 8, 5).toISOString(), now), 'Tomorrow 08:05');
  assert.equal(formatWhen(new Date(2026, 11, 20, 18, 0).toISOString(), now), 'Sun 20 Dec 18:00');
  assert.equal(
    planText(
      { arrive_at: new Date(2026, 11, 11, 18, 30).toISOString(), start_at: new Date(2026, 11, 11, 17, 45).toISOString() },
      now
    ),
    'Ready at 18:30 · starts at 17:45'
  );
});

test('summaries read as a person would say them', () => {
  assert.equal(sceneSummary(SCENE, APPLIANCES), 'Heating 22 °C · Living room lights 60% · Ventilation off');
  assert.equal(modeSummary(MODE), 'Heats below 13 °C · No cooling · Arms the alarm');
  assert.equal(presetIcon('flame'), 'flame');
  assert.equal(presetIcon('something-newer'), 'home');
});

test('an appliance joins a scene switched on, with settings the hub accepts', () => {
  assert.deepEqual(APPLIANCES.map(actionFrom), [
    { id: 'light-living', on: true, level: 80 },
    { id: 'ac-living', on: true, target: 22, mode: 'cool' },
    { id: 'heater-bedroom', on: true, target: 21 },
    { id: 'fan-kitchen', on: true, level: 1 },
  ]);
  assert.equal(actionFrom(appliance({ level: 0 })).level, 80);
});

test('the editors say what the hub would refuse', () => {
  const draft: SceneDraft = sceneDraft(SCENE);
  assert.equal(sceneError(draft), null);
  assert.match(sceneError({ ...draft, name: '  ' }) ?? '', /1-24/);
  assert.match(sceneError({ ...draft, name: 'x'.repeat(25) }) ?? '', /1-24/);
  assert.match(sceneError({ ...draft, actions: [] }) ?? '', /at least one/);
  assert.equal(modeError(MODE), null);
  assert.match(modeError({ ...MODE, min_temp: 20, max_temp: 22 }) ?? '', /3 °C/);
});
