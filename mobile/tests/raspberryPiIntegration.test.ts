import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import {
  buildPiSnapshotUrl,
  evaluateGasStatus,
  evaluateTemperatureStatus,
  mapPiCameraStatus,
  mapPiHubEventToAlert,
  mapPiStateToSnapshots,
  mapPiStateToTelemetrySummary,
  parsePiAIStatus,
  parsePiStatePayload,
  PiPayloadParseError,
  validateGasRaw,
  validateHumidity,
  validateTemperature,
} from '../src/services/raspberry/SensorDataParser';
import { SSHConnectionManager } from '../src/services/raspberry/SSHConnectionManager';
import { RealtimeSensorService } from '../src/services/raspberry/RealtimeSensorService';
import type { PiHubEvent, PiHubState, RaspberryPiConnectionConfig } from '../src/types/RaspberryPi';
import type { AlertThresholdSettings, NormalizedTelemetryBatch, ProviderConnectionStatus } from '../src/types/Sensor';

const TEST_THRESHOLDS: AlertThresholdSettings = {
  temp_min: 15,
  temp_max: 30,
  humidity_min: 25,
  humidity_max: 70,
  gas_alarm_below: 100,
  gas_warning_below: 250,
  cooldown_seconds: 60,
  motion_alerts_enabled: true,
};

function makeState(overrides: Partial<PiHubState> = {}): PiHubState {
  return {
    now: new Date().toISOString(),
    link: {
      connected: true,
      online: true,
      age_ms: 120,
      seq: 101,
      sig_mode: 'fnv16',
      stats: {
        frames: 101,
        bad_sig: 0,
        replays: 0,
        malformed: 0,
        gaps: 0,
        reboots: 0,
      },
      last_raw: '{"seq":101,"pir":0,"t":23.5,"h":46.0,"gas":1015,"rfid":"NONE","relay":0,"trigger":"INIT","lockdown":0,"sig":"abcd"}',
    },
    sensors: {
      t: 23.5,
      h: 46.0,
      gas: 1015,
      gas_level: 'ok',
      gas_alarm_below: 100,
      pir: 0,
      rfid: 'NONE',
    },
    security: {
      mode: 'HOME',
      armed: false,
      arm_in_s: 0,
      intruder: null,
      pir_ago_ms: -1,
      cam_ago_ms: -1,
      gas_emergency: false,
    },
    camera: {
      enabled: true,
      ok: true,
      score: 0.01,
      motion: false,
      fps: 10,
    },
    ...overrides,
  };
}

test('SensorDataParser validates bounds and rejects malformed payloads', () => {
  assert.equal(validateTemperature(22.46), 22.5);
  assert.equal(validateTemperature(999), null);
  assert.equal(validateTemperature(null), null);

  assert.equal(validateHumidity(48.24), 48.2);
  assert.equal(validateHumidity(105), null);
  assert.equal(validateHumidity(-1), null);

  assert.equal(validateGasRaw(1017), 1017);
  assert.equal(validateGasRaw(5000), null);

  assert.throws(() => parsePiStatePayload('not-an-object'), PiPayloadParseError);
  assert.throws(() => parsePiStatePayload({ now: '2026-12-09T18:00:00Z' }), PiPayloadParseError);

  const parsed = parsePiStatePayload(makeState());
  assert.equal(parsed.link.seq, 101);
});

test('evaluateGasStatus respects HackAtlonACIEE inverted MQ sensor threshold (< 100)', () => {
  // Clean air (~1017) -> normal
  assert.deepEqual(evaluateGasStatus(1017, 'ok', false, 100, 250), {
    status: 'normal',
    detected: false,
  });

  // Provisional warning zone (between 100 and 250)
  assert.deepEqual(evaluateGasStatus(180, 'ok', false, 100, 250), {
    status: 'warning',
    detected: false,
  });

  // Gas leak (< 100) -> critical
  assert.deepEqual(evaluateGasStatus(82, 'emergency', true, 100, 250), {
    status: 'critical',
    detected: true,
  });
});

test('mapPiStateToSnapshots maps temperature, humidity, gas, motion, and null DHT11 safely', () => {
  const emptyStats = {
    temperature: { min: null, max: null, avg: null },
    humidity: { min: null, max: null, avg: null },
    gas: { min: null, max: null, avg: null },
  };

  const state = makeState({
    sensors: {
      t: 31.8,
      h: 76.2,
      gas: 75,
      gas_level: 'emergency',
      gas_alarm_below: 100,
      pir: 1,
      rfid: 'NONE',
    },
    security: {
      mode: 'HOME',
      armed: false,
      arm_in_s: 0,
      intruder: null,
      pir_ago_ms: 100,
      cam_ago_ms: -1,
      gas_emergency: true,
    },
  });

  const snaps = mapPiStateToSnapshots(state, TEST_THRESHOLDS, emptyStats);
  assert.equal(snaps.temperature.value, 31.8);
  assert.equal(snaps.temperature.status, 'warning');
  assert.equal(snaps.humidity.value, 76.2);
  assert.equal(snaps.humidity.status, 'warning');
  assert.equal(snaps.gas.raw_value, 75);
  assert.equal(snaps.gas.status, 'critical');
  assert.equal(snaps.gas.detected, true);
  assert.equal(snaps.motion.detected, true);

  // Null DHT11 readings mark temp/humidity offline without crashing gas/motion
  const nullDhtState = makeState({
    sensors: {
      t: null,
      h: null,
      gas: 1012,
      gas_level: 'ok',
      gas_alarm_below: 100,
      pir: 0,
      rfid: 'NONE',
    },
  });
  const nullSnaps = mapPiStateToSnapshots(nullDhtState, TEST_THRESHOLDS, emptyStats);
  assert.equal(nullSnaps.temperature.online, false);
  assert.equal(nullSnaps.temperature.status, 'offline');
  assert.equal(nullSnaps.humidity.online, false);
  assert.equal(nullSnaps.gas.online, true);
});

test('mapPiCameraStatus never fakes video when camera is disabled or failing', () => {
  const camOk = mapPiCameraStatus(makeState(), 'http://127.0.0.1:8080', '');
  assert.equal(camOk.status, 'online');
  assert.equal(camOk.snapshot_url, 'http://127.0.0.1:8080/api/camera.jpg');

  const camFail = mapPiCameraStatus(
    makeState({
      camera: { enabled: true, ok: false, error: 'rpicam-vid stopped', score: 0, motion: false, fps: 0 },
    }),
    'http://127.0.0.1:8080',
    'tok123'
  );
  assert.equal(camFail.status, 'error');
  assert.match(camFail.message, /rpicam-vid stopped/);

  const camOff = mapPiCameraStatus(
    makeState({
      camera: { enabled: false, ok: false, score: 0, motion: false, fps: 0 },
    }),
    'http://127.0.0.1:8080',
    ''
  );
  assert.equal(camOff.configured, false);
  assert.equal(camOff.status, 'not_connected');

  const mappedAlert = mapPiHubEventToAlert({
    id: 42,
    time: '2026-12-09T18:00:00Z',
    level: 'alert',
    kind: 'gas',
    msg: 'GAS EMERGENCY (sensor 72)',
  });
  assert.equal(mappedAlert?.id, 'pi-event-42');
  assert.equal(mappedAlert?.severity, 'critical');

  const fireAlert = mapPiHubEventToAlert({
    id: 43,
    time: '2026-12-10T00:10:00Z',
    level: 'alert',
    kind: 'fire',
    msg: 'HIGH TEMPERATURE 41.2°C (alarm at 40°C) — possible fire, heating cut',
  });
  assert.equal(fireAlert?.source_sensor, 'temperature');
  assert.equal(fireAlert?.severity, 'critical');
});

test('PR #4 Fire alarm, AI person detection freshness, snapshot validation, and null safety', () => {
  assert.equal(
    evaluateTemperatureStatus(41.5, 'alarm', true, 40, TEST_THRESHOLDS),
    'critical'
  );
  assert.equal(
    evaluateTemperatureStatus(32.0, 'ok', false, 40, TEST_THRESHOLDS),
    'warning'
  );
  assert.equal(
    evaluateTemperatureStatus(22.0, 'ok', false, 40, TEST_THRESHOLDS),
    'normal'
  );

  // Fresh AI detection (< 2500ms) keeps valid [0..1] person boxes
  const aiFresh = parsePiAIStatus({
    enabled: true,
    ready: true,
    active: true,
    ok: true,
    model: 'yolox_nano',
    infer_ms: 290,
    age_ms: 400,
    persons: [
      { x: 0.2, y: 0.1, w: 0.3, h: 0.7, score: 0.88, moving: true },
      { x: -0.5, y: 0.1, w: 0.2, h: 0.5, score: 0.9, moving: false }, // invalid coord filtered out
    ],
  });
  assert.equal(aiFresh.looking, true);
  assert.equal(aiFresh.fresh, true);
  assert.equal(aiFresh.personCount, 1);
  assert.equal(aiFresh.movingPersonCount, 1);

  // Stale AI detection (>= 2500ms) discards persons
  const aiStale = parsePiAIStatus({
    enabled: true,
    ready: true,
    active: true,
    ok: true,
    infer_ms: 290,
    age_ms: 3200,
    persons: [{ x: 0.2, y: 0.1, w: 0.3, h: 0.7, score: 0.88, moving: true }],
  });
  assert.equal(aiStale.fresh, false);
  assert.equal(aiStale.personCount, 0);

  // Snapshot filename validation (rejects traversal)
  assert.equal(
    buildPiSnapshotUrl('http://127.0.0.1:8080', '20261210-004501.123-intruder.jpg', ''),
    'http://127.0.0.1:8080/api/snapshots/20261210-004501.123-intruder.jpg'
  );
  assert.equal(
    buildPiSnapshotUrl('http://127.0.0.1:8080', '../secret', ''),
    null
  );

  // Missing optional fields (ai, door, banner, sensors) handled gracefully
  const summary = mapPiStateToTelemetrySummary(
    makeState({ sensors: null, door: undefined, banner: undefined, ai: undefined }),
    'http://127.0.0.1:8080',
    ''
  );
  assert.equal(summary.ai.enabled, false);
  assert.equal(summary.doorKnown, false);
  assert.equal(summary.banner, null);
});

test('SSHConnectionManager computes controlled exponential backoff and tracks transitions', () => {
  const mgr = new SSHConnectionManager({
    piSshHost: '192.168.0.103',
    piSshUser: 'admin',
    piSshPort: 22,
    tunnelHost: '127.0.0.1',
    tunnelPort: 8080,
    useSshTunnel: true,
    apiToken: '',
    pollIntervalMs: 1000,
    requestTimeoutMs: 2000,
    maxReconnectDelayMs: 8000,
  });

  mgr.markConnecting(false);
  assert.equal(mgr.getStatus().status, 'connecting');

  mgr.recordSuccess(14, '2026-12-09T18:00:00Z');
  assert.equal(mgr.getStatus().status, 'connected');
  assert.equal(mgr.getProviderStatus(true).sshTunnelActive, true);

  const fail1 = mgr.recordFailure('ECONNREFUSED');
  assert.equal(fail1.justLostConnection, true);
  assert.equal(mgr.computeNextRetryDelayMs(), 1000);

  mgr.recordFailure('ECONNREFUSED');
  assert.equal(mgr.computeNextRetryDelayMs(), 1500);

  const rec = mgr.recordSuccess(12, '2026-12-09T18:00:05Z');
  assert.equal(rec.recovered, true);
  assert.equal(mgr.getStatus().consecutiveFailures, 0);
});

test('RealtimeSensorService streams real updates, detects gas & motion, handles connection loss and auto-reconnects', async () => {
  let currentSeq = 1;
  let currentState = makeState({
    link: { ...makeState().link, seq: currentSeq },
  });
  let hubAlerts: PiHubEvent[] = [];
  let hubEvents: PiHubEvent[] = [
    {
      id: 1,
      time: new Date().toISOString(),
      level: 'info',
      kind: 'system',
      msg: 'Smart home hub started (signature mode fnv16)',
    },
  ];

  const server = http.createServer((req, res) => {
    if (req.url?.startsWith('/api/state')) {
      res.writeHead(200, { 'Content-Type': 'application/json', Connection: 'close' });
      res.end(JSON.stringify(currentState));
      return;
    }
    if (req.url?.startsWith('/api/alerts')) {
      res.writeHead(200, { 'Content-Type': 'application/json', Connection: 'close' });
      res.end(JSON.stringify(hubAlerts));
      return;
    }
    if (req.url?.startsWith('/api/events')) {
      res.writeHead(200, { 'Content-Type': 'application/json', Connection: 'close' });
      res.end(JSON.stringify(hubEvents));
      return;
    }
    res.writeHead(404, { Connection: 'close' });
    res.end();
  });

  const waitFor = async (pred: () => boolean, timeoutMs = 3000): Promise<void> => {
    const start = Date.now();
    while (!pred()) {
      if (Date.now() - start > timeoutMs) {
        throw new Error(`Condition not met within ${timeoutMs}ms`);
      }
      await new Promise((r) => setTimeout(r, 40));
    }
  };

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address === 'object');
  const port = address.port;

  const cfg: RaspberryPiConnectionConfig = {
    piSshHost: '192.168.0.103',
    piSshUser: 'admin',
    piSshPort: 22,
    tunnelHost: '127.0.0.1',
    tunnelPort: port,
    useSshTunnel: true,
    apiToken: '',
    pollIntervalMs: 120,
    requestTimeoutMs: 1000,
    maxReconnectDelayMs: 400,
  };

  const realtime = new RealtimeSensorService(cfg, TEST_THRESHOLDS);
  const batches: NormalizedTelemetryBatch[] = [];
  const connStates: ProviderConnectionStatus[] = [];

  const unsub = realtime.subscribeToUpdates({
    onData: (b) => batches.push(b),
    onConnectionChange: (s) => connStates.push(s),
  });

  try {
    // 1. Initial telemetry retrieval
    await waitFor(() => batches.length >= 1 && realtime.getConnectionStatus().state === 'connected');
    assert.equal(batches[batches.length - 1].sensors.temperature.value, 23.5);
    assert.equal(realtime.getConnectionStatus().state, 'connected');

    // 2. Gas emergency + PIR motion edge
    currentSeq = 2;
    currentState = makeState({
      now: new Date(Date.now() + 200).toISOString(),
      link: { ...makeState().link, seq: currentSeq },
      sensors: {
        t: 24.1,
        h: 47.0,
        gas: 70,
        gas_level: 'emergency',
        gas_alarm_below: 100,
        pir: 1,
        rfid: 'NONE',
      },
      security: {
        mode: 'HOME',
        armed: false,
        arm_in_s: 0,
        intruder: null,
        pir_ago_ms: 10,
        cam_ago_ms: -1,
        gas_emergency: true,
      },
    });
    await waitFor(() => realtime.getService().getAlerts().some((a) => a.type === 'gas_detected'));

    // Repeated frame with seq=3 & gas=70 must NOT create duplicate gas alert
    currentSeq = 3;
    currentState = {
      ...currentState,
      now: new Date(Date.now() + 400).toISOString(),
      link: { ...currentState.link, seq: currentSeq },
    };
    await new Promise((r) => setTimeout(r, 260));

    const alerts = await realtime.getAlerts();
    const gasAlerts = alerts.filter((a) => a.type === 'gas_detected');
    const motionAlerts = alerts.filter((a) => a.type === 'motion_detected');
    assert.equal(gasAlerts.length, 1);
    assert.equal(motionAlerts.length, 1);

    const history = await realtime.getHistory('1h');
    assert.ok(history.temperature.length >= 2);
    assert.equal(history.motion_events.length, 1);
    assert.ok(
      history.system_events.some((ev) => ev.id === 'pi-sys-1'),
      'Expected persistent /api/events entry to be ingested into system_events'
    );

    // 2b. Fire alarm (>= temp_alarm_above 40°C) triggers critical temperature alert once
    currentSeq = 4;
    currentState = makeState({
      now: new Date(Date.now() + 600).toISOString(),
      link: { ...makeState().link, seq: currentSeq },
      sensors: {
        t: 41.5,
        h: 45.0,
        gas: 1015,
        gas_level: 'ok',
        gas_alarm_below: 100,
        pir: 0,
        rfid: 'NONE',
        temp_level: 'alarm',
        temp_alarm_above: 40,
      },
      security: {
        mode: 'HOME',
        armed: false,
        arm_in_s: 0,
        intruder: null,
        pir_ago_ms: -1,
        cam_ago_ms: -1,
        gas_emergency: false,
        heat_alarm: true,
      },
    });
    await waitFor(() =>
      realtime.getService().getAlerts().some((a) => a.type === 'temperature_fire_alarm')
    );
    const fireAlerts = (await realtime.getAlerts()).filter(
      (a) => a.type === 'temperature_fire_alarm'
    );
    assert.equal(fireAlerts.length, 1);
    assert.equal(fireAlerts[0].severity, 'critical');

    // 3. Simulate Raspberry Pi / SSH tunnel connection loss
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await waitFor(() => realtime.getConnectionStatus().state === 'reconnecting');
    assert.equal(realtime.getConnectionStatus().state, 'reconnecting');
    const afterLossAlerts = await realtime.getAlerts();
    assert.ok(afterLossAlerts.some((a) => a.type === 'raspberry_pi_connection_lost'));

    // 4. Bring server back on the same port -> verify automatic reconnection
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
    currentSeq = 5;
    currentState = makeState({
      now: new Date(Date.now() + 800).toISOString(),
      link: { ...makeState().link, seq: currentSeq },
    });
    await waitFor(() => realtime.getConnectionStatus().state === 'connected');
    assert.equal(realtime.getConnectionStatus().state, 'connected');
  } finally {
    unsub();
    realtime.disconnect();
    await new Promise<void>((resolve) => {
      if (server.listening) server.close(() => resolve());
      else resolve();
    });
  }
});
