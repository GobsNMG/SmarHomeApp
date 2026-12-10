import './_testEnv';

import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import { LiveHubSync, type LiveSyncSnapshot } from '../src/services/smarthome/LiveHubSync';
import { ApiError, SmartHomeHubClient } from '../src/services/smarthome/SmartHomeHubClient';
import {
  SSEParser,
  normalizeBaseUrl,
  parseApiError,
  validateSnapshotName,
} from '../src/services/smarthome/parsers';
import type { HubEvent, HubState } from '../src/types/hub';

function makeFixtureState(): HubState {
  return {
    link: {
      connected: true,
      online: true,
      seq: 42,
      sig_mode: 'hmac',
      stats: {
        frames: 100,
        bad_sig: 0,
        replays: 0,
        malformed: 0,
        gaps: 0,
        reboots: 0,
      },
    },
    sensors: {
      t: 22.8,
      h: 47,
      gas: 512,
      gas_level: 'normal',
      gas_alarm_below: 100,
      pir: 0,
      temp_level: 'normal',
      temp_alarm_above: 40,
    },
    door: {
      known: true,
      relay: 0,
      trigger: 'rfid',
      lockdown: 0,
      want_lockdown: false,
      pending: null,
      last_scan: null,
    },
    security: {
      mode: 'HOME',
      armed: false,
      arm_in_s: 0,
      intruder: null,
      gas_emergency: false,
      heat_alarm: false,
    },
    appliances: [
      {
        id: 'light-living',
        name: 'Living Light',
        kind: 'light',
        room: 'Living Room',
        on: true,
        level: 80,
        active: true,
        watts: 12.5,
      },
      {
        id: 'ac-living',
        name: 'Living AC',
        kind: 'ac',
        room: 'Living Room',
        on: false,
        level: 0,
        target: 22,
        mode: 'cool',
        active: false,
        watts: 0,
      },
    ],
    power_w: 12.5,
    users: [{ id: 'u1', name: 'Stefan', tag: 'AA ** CC DD', enabled: true, last_seen: null }],
    enroll: null,
    banner: null,
    camera: { enabled: true, ok: true, score: 0.01, motion: false, fps: 12.0 },
    ai: {
      enabled: true,
      ready: true,
      active: false,
      ok: true,
      model: 'yolov8n',
      infer_ms: 42,
      persons: [],
      age_ms: 100,
    },
    sim: true,
    system: {
      backend_status: 'ok',
      env: 'dev',
      sim: true,
      uptime_seconds: 320,
      host_uptime_seconds: 1200,
      host_uptime_available: true,
      cpu_cores: 4,
      goroutines: 18,
      load_1m: 0.35,
      load_available: true,
      cpu_temp_c: 48.5,
      cpu_temp_available: true,
      memory_total_mb: 4096,
      memory_used_mb: 1024,
      memory_used_pct: 25,
      memory_available: true,
      disk_total_gb: 32,
      disk_used_gb: 8,
      disk_used_pct: 25,
      disk_available: true,
      sse_clients: 1,
      camera_streams: 0,
      serial: { connected: true, online: true, port: 'sim', sig_mode: 'hmac', seq: 42 },
    },
  };
}

test('normalizeBaseUrl & validateSnapshotName enforce security invariants', () => {
  assert.equal(normalizeBaseUrl('192.168.0.103:8080/'), 'http://192.168.0.103:8080');
  assert.equal(normalizeBaseUrl('https://10.8.0.2:8443///'), 'https://10.8.0.2:8443');
  assert.throws(() => normalizeBaseUrl('http://admin:pass@192.168.0.103:8080'));
  assert.throws(() => normalizeBaseUrl('http://192.168.0.103:8080?token=secret'));

  assert.equal(
    validateSnapshotName('20261210-120000.123-intruder-cam.jpg'),
    '20261210-120000.123-intruder-cam.jpg'
  );
  assert.throws(() => validateSnapshotName('../etc/passwd'));
  assert.throws(() => validateSnapshotName('bad name.png'));
});

test('parseApiError and SSEParser handle chunked SmartHome protocol frames', () => {
  const err = parseApiError(409, 'Conflict', '{"error":{"code":"conflict","message":"wrong PIN"}}');
  assert.deepEqual(err, { code: 'conflict', message: 'wrong PIN' });

  const parser = new SSEParser();
  assert.deepEqual(parser.feed(': keepalive\nevent: state\ndata: {"seq":'), []);
  const msgs = parser.feed('42}\n\nevent: heartbeat\ndata: {}\n\n');
  assert.deepEqual(msgs, [
    { event: 'state', data: '{"seq":42}' },
    { event: 'heartbeat', data: '{}' },
  ]);
});

test('SmartHomeHubClient authenticates via headers only and dispatches all Go commands', async () => {
  const recorded: { method: string; url: string; headers: http.IncomingHttpHeaders; body: string }[] = [];
  const TOKEN = 'test-bearer-token-value-1234567890abcdef';
  const fixtureState = makeFixtureState();
  const fixtureEvents: HubEvent[] = [
    { id: 10, time: '2026-12-10T12:00:00Z', level: 'info', kind: 'door', msg: 'Door locked' },
  ];

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      recorded.push({
        method: req.method ?? '',
        url: req.url ?? '',
        headers: req.headers,
        body: rawBody,
      });

      if (req.url === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            status: 'ok',
            backend_ok: true,
            serial_connected: true,
            serial_online: true,
            timestamp: '2026-12-10T12:00:00Z',
          })
        );
        return;
      }

      if (req.headers.authorization !== `Bearer ${TOKEN}`) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'bad token' } }));
        return;
      }

      if (req.method === 'POST' && req.headers['x-smarthome'] !== '1') {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'forbidden', message: 'missing CSRF header' } }));
        return;
      }

      if (req.url === '/api/state') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(fixtureState));
        return;
      }

      if (req.url?.startsWith('/api/events') || req.url?.startsWith('/api/alerts')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(fixtureEvents));
        return;
      }

      if (req.url === '/api/security/test') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ verdict: 'rejected replay frame' }));
        return;
      }

      if (req.url === '/api/security/disarm' && rawBody.includes('0000')) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'conflict', message: 'incorrect PIN' } }));
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    let unauthorizedCalled = 0;
    const client = new SmartHomeHubClient({
      baseUrl,
      token: TOKEN,
      onUnauthorized: () => {
        unauthorizedCalled++;
      },
    });

    const health = await client.checkHealth();
    assert.equal(health.backend_ok, true);

    const st = await client.getState();
    assert.equal(st.power_w, 12.5);
    assert.equal(st.system?.cpu_temp_c, 48.5);

    await client.getEvents({ limit: 50 });
    await client.getAlerts({ since: 1 });
    await client.unlockDoor(3000);
    await client.lockDoor();
    await client.arm();
    await client.disarm('1234');
    await client.setLockdown(true);
    await client.acknowledge();
    const verdict = await client.securityTest('replay');
    assert.equal(verdict.verdict, 'rejected replay frame');
    await client.setAppliance('light-living', { on: true, level: 75 });
    await client.startEnroll('Alice', '1234');
    await client.cancelEnroll();
    await client.setUserEnabled('u1', false, '1234');
    await client.deleteUser('u1', '1234');
    await client.simRfid('AA BB CC DD');
    await client.simMotion();
    await client.simGas(true);

    // Media request specs must not put token in URI
    const camReq = client.getCameraSnapshotRequest(99);
    assert.equal(camReq.uri, `${baseUrl}/api/camera.jpg?cb=99`);
    assert.equal(camReq.headers.Authorization, `Bearer ${TOKEN}`);
    const snapReq = client.getSnapshotRequest('20261210-120000.123-intruder.jpg');
    assert.equal(snapReq.uri, `${baseUrl}/api/snapshots/20261210-120000.123-intruder.jpg`);
    assert.equal(snapReq.headers.Authorization, `Bearer ${TOKEN}`);

    // Verify 409 conflict handling
    await assert.rejects(
      () => client.disarm('0000'),
      (e: unknown) => e instanceof ApiError && e.status === 409 && e.message === 'incorrect PIN'
    );

    // Verify every POST carried X-Smarthome: 1 and Bearer header, and NO URL ever contained the token
    const posts = recorded.filter((r) => r.method === 'POST');
    assert.equal(posts.length, 16);
    for (const p of posts) {
      assert.equal(p.headers['x-smarthome'], '1');
      assert.equal(p.headers.authorization, `Bearer ${TOKEN}`);
      assert.equal(p.url.includes(TOKEN), false);
    }

    // Verify 401 invokes unauthorized handler
    client.setToken('wrong-token');
    await assert.rejects(
      () => client.getState(),
      (e: unknown) => e instanceof ApiError && e.status === 401
    );
    assert.equal(unauthorizedCalled, 1);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('LiveHubSync receives SSE state updates and alert events cleanly', async () => {
  const TOKEN = 'live-sync-token-12345';
  const fixture = makeFixtureState();
  const stateRef: {
    sseRes: http.ServerResponse | null;
    latest: LiveSyncSnapshot | null;
  } = { sseRes: null, latest: null };

  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== `Bearer ${TOKEN}`) {
      res.writeHead(401);
      res.end();
      return;
    }
    if (req.url === '/api/state') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(fixture));
      return;
    }
    if (req.url?.startsWith('/api/events')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([]));
      return;
    }
    if (req.url === '/api/stream') {
      stateRef.sseRes = res;
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        Connection: 'keep-alive',
        'Cache-Control': 'no-cache',
      });
      res.write('event: hello\ndata: {"web":"test"}\n\n');
      const nextState = { ...fixture, power_w: 55.2 };
      res.write(`event: state\ndata: ${JSON.stringify(nextState)}\n\n`);
      const alertEv: HubEvent = {
        id: 50,
        time: '2026-12-10T12:01:00Z',
        level: 'alert',
        kind: 'gas',
        msg: 'Gas emergency triggered',
      };
      res.write(`event: event\ndata: ${JSON.stringify(alertEv)}\n\n`);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const client = new SmartHomeHubClient({
    baseUrl: `http://127.0.0.1:${addr.port}`,
    token: TOKEN,
  });

  const alerts: HubEvent[] = [];

  const sync = new LiveHubSync(client, {
    onSnapshot: (snap) => {
      stateRef.latest = snap;
    },
    onAlertEvent: (ev) => {
      alerts.push(ev);
    },
  });

  try {
    sync.start();
    const deadline = Date.now() + 3000;
    while (
      Date.now() < deadline &&
      (alerts.length === 0 || stateRef.latest?.state?.power_w !== 55.2)
    ) {
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.equal(stateRef.latest?.phase, 'online');
    assert.equal(stateRef.latest?.state?.power_w, 55.2);
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].id, 50);
  } finally {
    sync.stop();
    stateRef.sseRes?.end();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('SmartHomeHubClient handles 403 Forbidden without clearing session and normalizes timeouts', async () => {
  const TOKEN = 'valid-token-403-timeout-test';
  let unauthorizedCount = 0;

  const server = http.createServer((req, res) => {
    if (req.url === '/api/slow') {
      setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        }
      }, 300);
      return;
    }
    if (req.url === '/api/door/lock') {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'forbidden', message: 'missing X-Smarthome header' } }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const client = new SmartHomeHubClient({
    baseUrl: `http://127.0.0.1:${addr.port}`,
    token: TOKEN,
    timeoutMs: 80,
    onUnauthorized: () => {
      unauthorizedCount++;
    },
  });

  try {
    await assert.rejects(
      () => client.lockDoor(),
      (e: unknown) =>
        e instanceof ApiError &&
        e.status === 403 &&
        e.code === 'forbidden' &&
        e.message.includes('X-Smarthome')
    );
    assert.equal(unauthorizedCount, 0);

    await assert.rejects(
      () => client.checkHealth(),
      () => false // unused
    ).catch(() => {});

    // Trigger explicit timeout on slow endpoint
    await assert.rejects(
      () =>
        (client as unknown as { requestJSON: (m: 'GET', p: string) => Promise<unknown> }).requestJSON(
          'GET',
          '/api/slow'
        ),
      (e: unknown) => e instanceof ApiError && e.status === 408 && e.code === 'timeout'
    );
    assert.equal(unauthorizedCount, 0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('LiveHubSync transitions to offline on stream drop and halts cleanly on 401', async () => {
  const TOKEN = 'reconnect-token-1234';
  const fixture = makeFixtureState();
  let streamCalls = 0;
  let unauthorizedReason = '';
  const phases: string[] = [];

  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== `Bearer ${TOKEN}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'token revoked' } }));
      return;
    }
    if (req.url === '/api/state') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(fixture));
      return;
    }
    if (req.url?.startsWith('/api/events')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([]));
      return;
    }
    if (req.url === '/api/stream') {
      streamCalls++;
      if (streamCalls === 1) {
        // Immediate clean drop -> should enter offline & schedule reconnect
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.end('event: hello\ndata: {"web":"v1"}\n\n');
        return;
      }
      // Subsequent stream fails with 401 -> must halt and notify onUnauthorized
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'token revoked' } }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const client = new SmartHomeHubClient({
    baseUrl: `http://127.0.0.1:${addr.port}`,
    token: TOKEN,
  });

  const sync = new LiveHubSync(client, {
    onSnapshot: (snap) => {
      phases.push(snap.phase);
    },
    onUnauthorized: (reason) => {
      unauthorizedReason = reason;
    },
  });

  try {
    sync.start();
    const deadline = Date.now() + 3500;
    while (Date.now() < deadline && !unauthorizedReason) {
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.equal(phases.includes('offline'), true);
    assert.equal(streamCalls >= 2, true);
    assert.equal(unauthorizedReason, 'token revoked');
  } finally {
    sync.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
