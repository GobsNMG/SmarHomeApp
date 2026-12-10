import './_testEnv';

import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import test from 'node:test';

import { ApiError, SmartHomeHubClient } from '../src/services/smarthome/SmartHomeHubClient';
import {
  ACTIVE_HOME_STORAGE_KEY,
  HOMES_STORAGE_KEY,
  HomesStore,
  LEGACY_SECURE_TOKEN_KEY,
  LEGACY_SERVER_URL_STORAGE_KEY,
  tokenKeyForHome,
  type KeyValueStorageAdapter,
  type SecretStorageAdapter,
} from '../src/services/smarthome/homesStore';
import {
  EXPIRED_CODE_MESSAGE,
  INVALID_QR_MESSAGE,
  PairingError,
  UNREACHABLE_HUB_MESSAGE,
  pairWithHub,
  parsePairingPayload,
  resolveDeviceName,
  verifyPairedHub,
} from '../src/services/smarthome/pairing';
import type { HubState, StoredHome } from '../src/types/hub';

function makeMockAdapters() {
  const asyncData = new Map<string, string>();
  const secureData = new Map<string, string>();

  const kv: KeyValueStorageAdapter = {
    async getItem(key) {
      return asyncData.has(key) ? asyncData.get(key)! : null;
    },
    async setItem(key, value) {
      asyncData.set(key, value);
    },
    async removeItem(key) {
      asyncData.delete(key);
    },
  };

  const secrets: SecretStorageAdapter = {
    async getSecret(key) {
      return secureData.has(key) ? secureData.get(key)! : null;
    },
    async setSecret(key, value) {
      secureData.set(key, value);
    },
    async deleteSecret(key) {
      secureData.delete(key);
    },
  };

  return { asyncData, secureData, kv, secrets };
}

function makeMinimalState(homeName: string): HubState {
  return {
    home: homeName,
    link: {
      connected: true,
      online: true,
      seq: 1,
      sig_mode: 'hmac',
      stats: { frames: 1, bad_sig: 0, replays: 0, malformed: 0, gaps: 0, reboots: 0 },
    },
    sensors: null,
    door: {
      known: true,
      relay: 0,
      trigger: 'boot',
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
    appliances: [],
    power_w: 0,
    users: [],
    phones: [
      {
        id: 'ph_test01',
        name: 'Pixel 8',
        paired: '2026-12-10T10:00:00Z',
        last_seen: '2026-12-10T10:05:00Z',
      },
    ],
    enroll: null,
    banner: null,
    camera: { enabled: false, ok: false, score: 0, motion: false, fps: 0 },
    sim: true,
  };
}

async function getUnusedPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address() as net.AddressInfo;
      const port = addr.port;
      srv.close(() => resolve(port));
    });
  });
}

test('parsePairingPayload accepts valid SmartHome QR payloads and rejects all invalid variants', () => {
  const validCode = 'AbCdEfGhIjKlMnOpQrStUv'; // 22 base64url chars
  const validJson = JSON.stringify({
    type: 'smarthome-pair',
    v: 1,
    home: 'Apartament 12',
    hubs: ['http://192.168.0.103:8080', 'https://pi-home.local:8443'],
    code: validCode,
  });

  const parsed = parsePairingPayload(validJson);
  assert.deepEqual(parsed, {
    type: 'smarthome-pair',
    v: 1,
    home: 'Apartament 12',
    hubs: ['http://192.168.0.103:8080', 'https://pi-home.local:8443'],
    code: validCode,
  });

  // Base64url characters '-' and '_', 16 and 64 char bounds, IPv6 host
  const edgeValid = parsePairingPayload(
    JSON.stringify({
      type: 'smarthome-pair',
      v: 1,
      home: 'A'.repeat(40),
      hubs: ['http://[::1]:8080'],
      code: 'aB0-_1234567890Z',
    })
  );
  assert.equal(edgeValid.home.length, 40);
  assert.deepEqual(edgeValid.hubs, ['http://[::1]:8080']);

  const invalidSamples: string[] = [
    // Wrong type or version
    JSON.stringify({ type: 'other', v: 1, home: 'Apt 1', hubs: ['http://192.168.0.10:8080'], code: validCode }),
    JSON.stringify({ type: 'smarthome-pair', v: 2, home: 'Apt 1', hubs: ['http://192.168.0.10:8080'], code: validCode }),
    JSON.stringify({ type: 'smarthome-pair', v: '1', home: 'Apt 1', hubs: ['http://192.168.0.10:8080'], code: validCode }),
    // Invalid home length
    JSON.stringify({ type: 'smarthome-pair', v: 1, home: '', hubs: ['http://192.168.0.10:8080'], code: validCode }),
    JSON.stringify({ type: 'smarthome-pair', v: 1, home: '   ', hubs: ['http://192.168.0.10:8080'], code: validCode }),
    JSON.stringify({ type: 'smarthome-pair', v: 1, home: 'x'.repeat(41), hubs: ['http://192.168.0.10:8080'], code: validCode }),
    // Empty hubs or invalid hub URLs (path, trailing slash, query, fragment, user/pass, bad scheme)
    JSON.stringify({ type: 'smarthome-pair', v: 1, home: 'Apt 1', hubs: [], code: validCode }),
    JSON.stringify({ type: 'smarthome-pair', v: 1, home: 'Apt 1', hubs: ['http://192.168.0.10:8080/api'], code: validCode }),
    JSON.stringify({ type: 'smarthome-pair', v: 1, home: 'Apt 1', hubs: ['http://192.168.0.10:8080/'], code: validCode }),
    JSON.stringify({ type: 'smarthome-pair', v: 1, home: 'Apt 1', hubs: ['http://192.168.0.10:8080?x=1'], code: validCode }),
    JSON.stringify({ type: 'smarthome-pair', v: 1, home: 'Apt 1', hubs: ['http://192.168.0.10:8080?'], code: validCode }),
    JSON.stringify({ type: 'smarthome-pair', v: 1, home: 'Apt 1', hubs: ['http://192.168.0.10:8080#frag'], code: validCode }),
    JSON.stringify({ type: 'smarthome-pair', v: 1, home: 'Apt 1', hubs: ['http://user:pass@192.168.0.10:8080'], code: validCode }),
    JSON.stringify({ type: 'smarthome-pair', v: 1, home: 'Apt 1', hubs: ['http://admin@192.168.0.10:8080'], code: validCode }),
    JSON.stringify({ type: 'smarthome-pair', v: 1, home: 'Apt 1', hubs: ['ftp://192.168.0.10:8080'], code: validCode }),
    JSON.stringify({ type: 'smarthome-pair', v: 1, home: 'Apt 1', hubs: ['192.168.0.10:8080'], code: validCode }),
    // Invalid code (too short, too long, non-base64url chars)
    JSON.stringify({ type: 'smarthome-pair', v: 1, home: 'Apt 1', hubs: ['http://192.168.0.10:8080'], code: 'short1234567890' }),
    JSON.stringify({ type: 'smarthome-pair', v: 1, home: 'Apt 1', hubs: ['http://192.168.0.10:8080'], code: 'a'.repeat(65) }),
    JSON.stringify({ type: 'smarthome-pair', v: 1, home: 'Apt 1', hubs: ['http://192.168.0.10:8080'], code: 'invalid+chars/here==' }),
    JSON.stringify({ type: 'smarthome-pair', v: 1, home: 'Apt 1', hubs: ['http://192.168.0.10:8080'], code: 'has spaces inside 1234' }),
    // Broken JSON & non-JSON text
    '{"type":"smarthome-pair","v":1,',
    'not json at all',
    'https://example.com/qr',
    '[]',
    'null',
    '',
  ];

  for (const sample of invalidSamples) {
    assert.throws(
      () => parsePairingPayload(sample),
      (err: unknown) =>
        err instanceof PairingError &&
        err.code === 'invalid_qr' &&
        err.message === INVALID_QR_MESSAGE &&
        !err.message.includes(validCode)
    );
  }
});

test('resolveDeviceName prioritizes deviceName, then modelName, then Phone, trimmed to 40 chars', () => {
  assert.equal(resolveDeviceName('  Pixel 8  ', 'Pixel'), 'Pixel 8');
  assert.equal(resolveDeviceName('   ', '  iPhone 15 Pro  '), 'iPhone 15 Pro');
  assert.equal(resolveDeviceName(null, undefined), 'Phone');
  assert.equal(resolveDeviceName('A'.repeat(55), null).length, 40);
});

test('pairWithHub sends exact body and headers without Authorization, verifies GET /api/state, and falls back to second hub', async () => {
  const recorded: {
    method: string;
    url: string;
    headers: http.IncomingHttpHeaders;
    body: string;
  }[] = [];

  const issuedToken = 'phone-secret-token-abcdef1234567890';
  const qrCode = 'PairCode_0123456789abc';

  const goodServer = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      recorded.push({
        method: req.method ?? '',
        url: req.url ?? '',
        headers: req.headers,
        body,
      });

      if (req.method === 'POST' && req.url === '/api/pair') {
        assert.equal(req.headers.authorization, undefined);
        assert.equal(req.headers['x-smarthome'], '1');
        assert.equal(req.headers['content-type'], 'application/json');
        assert.equal(req.headers.accept, 'application/json');
        const parsed = JSON.parse(body) as { code: string; name: string };
        assert.deepEqual(parsed, { code: qrCode, name: 'Pixel 8' });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            token: issuedToken,
            id: 'ph_test01',
            name: 'Pixel 8',
            home: 'Apartament 12',
          })
        );
        return;
      }

      if (req.method === 'GET' && req.url === '/api/state') {
        assert.equal(req.headers.authorization, `Bearer ${issuedToken}`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(makeMinimalState('Apartament 12')));
        return;
      }

      res.writeHead(404);
      res.end();
    });
  });

  // Unreachable first hub (closed port) + reachable second hub
  const deadPort = await getUnusedPort();
  await new Promise<void>((resolve) => goodServer.listen(0, '127.0.0.1', resolve));
  const goodPort = (goodServer.address() as net.AddressInfo).port;

  try {
    const payload = parsePairingPayload(
      JSON.stringify({
        type: 'smarthome-pair',
        v: 1,
        home: 'Apartament 12',
        hubs: [`http://127.0.0.1:${deadPort}`, `http://127.0.0.1:${goodPort}`],
        code: qrCode,
      })
    );

    const pairResult = await pairWithHub(payload, {
      phoneName: '  Pixel 8  ',
      timeoutMs: 1000,
    });

    assert.equal(pairResult.token, issuedToken);
    assert.equal(pairResult.phoneId, 'ph_test01');
    assert.equal(pairResult.phoneName, 'Pixel 8');
    assert.equal(pairResult.home, 'Apartament 12');
    assert.equal(pairResult.activeHub, `http://127.0.0.1:${goodPort}`);

    const verifiedState = await verifyPairedHub(pairResult);
    assert.equal(verifiedState.home, 'Apartament 12');
    assert.equal(verifiedState.phones?.[0]?.id, 'ph_test01');

    assert.equal(recorded.length, 2);
    assert.equal(recorded[0].url, '/api/pair');
    assert.equal(recorded[1].url, '/api/state');
  } finally {
    await new Promise<void>((resolve) => goodServer.close(() => resolve()));
  }
});

test('pairWithHub stops immediately on 401 or 409 without trying remaining hubs and reports unreachable hubs', async () => {
  let secondHubHitCount = 0;

  const secondHub = http.createServer((_req, res) => {
    secondHubHitCount++;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ token: 'should-never-reach', id: 'ph_never', name: 'Phone', home: 'X' }));
  });

  let statusToReturn = 401;
  let bodyToReturn = JSON.stringify({ error: { code: 'unauthorized', message: 'code expired' } });

  const firstHub = http.createServer((_req, res) => {
    res.writeHead(statusToReturn, { 'Content-Type': 'application/json' });
    res.end(bodyToReturn);
  });

  await new Promise<void>((resolve) => firstHub.listen(0, '127.0.0.1', resolve));
  await new Promise<void>((resolve) => secondHub.listen(0, '127.0.0.1', resolve));
  const firstPort = (firstHub.address() as net.AddressInfo).port;
  const secondPort = (secondHub.address() as net.AddressInfo).port;
  const deadPort = await getUnusedPort();

  try {
    const payload = parsePairingPayload(
      JSON.stringify({
        type: 'smarthome-pair',
        v: 1,
        home: 'Apartament 12',
        hubs: [`http://127.0.0.1:${firstPort}`, `http://127.0.0.1:${secondPort}`],
        code: 'ValidBase64UrlCode1234',
      })
    );

    // 401 -> stops immediately with friendly expired/used message
    await assert.rejects(
      () => pairWithHub(payload, { phoneName: 'Pixel 8', timeoutMs: 1000 }),
      (err: unknown) =>
        err instanceof PairingError &&
        err.code === 'expired_or_used' &&
        err.status === 401 &&
        err.message === EXPIRED_CODE_MESSAGE
    );
    assert.equal(secondHubHitCount, 0);

    // 409 -> stops immediately with server's exact error message
    statusToReturn = 409;
    bodyToReturn = JSON.stringify({
      error: { code: 'conflict', message: 'maximum of 20 paired phones reached' },
    });
    await assert.rejects(
      () => pairWithHub(payload, { phoneName: 'Pixel 8', timeoutMs: 1000 }),
      (err: unknown) =>
        err instanceof PairingError &&
        err.code === 'conflict' &&
        err.status === 409 &&
        err.message === 'maximum of 20 paired phones reached'
    );
    assert.equal(secondHubHitCount, 0);

    // All unreachable -> friendly Wi-Fi/VPN message
    const unreachablePayload = parsePairingPayload(
      JSON.stringify({
        type: 'smarthome-pair',
        v: 1,
        home: 'Apartament 12',
        hubs: [`http://127.0.0.1:${deadPort}`],
        code: 'ValidBase64UrlCode1234',
      })
    );
    await assert.rejects(
      () => pairWithHub(unreachablePayload, { phoneName: 'Pixel 8', timeoutMs: 300 }),
      (err: unknown) =>
        err instanceof PairingError &&
        err.code === 'unreachable' &&
        err.message === UNREACHABLE_HUB_MESSAGE
    );
  } finally {
    await new Promise<void>((resolve) => firstHub.close(() => resolve()));
    await new Promise<void>((resolve) => secondHub.close(() => resolve()));
  }
});

test('SmartHomeHubClient.removePhone sends PIN with Bearer token and X-Smarthome header', async () => {
  const TOKEN = 'remove-phone-token-123456';
  let capturedUrl = '';
  let capturedBody = '';
  let capturedAuth = '';
  let capturedCsrf = '';

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      capturedUrl = req.url ?? '';
      capturedBody = Buffer.concat(chunks).toString('utf8');
      capturedAuth = String(req.headers.authorization ?? '');
      capturedCsrf = String(req.headers['x-smarthome'] ?? '');

      if (capturedBody.includes('0000')) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'conflict', message: 'wrong PIN' } }));
        return;
      }
      if (capturedUrl.includes('ph_missing')) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'not_found', message: 'phone not found' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as net.AddressInfo).port;

  try {
    const client = new SmartHomeHubClient({
      baseUrl: `http://127.0.0.1:${port}`,
      token: TOKEN,
    });

    const okRes = await client.removePhone('ph_abc123', '849201');
    assert.equal(okRes.ok, true);
    assert.equal(capturedUrl, '/api/phones/ph_abc123/remove');
    assert.equal(capturedBody, JSON.stringify({ pin: '849201' }));
    assert.equal(capturedAuth, `Bearer ${TOKEN}`);
    assert.equal(capturedCsrf, '1');

    await assert.rejects(
      () => client.removePhone('ph_abc123', '0000'),
      (e: unknown) => e instanceof ApiError && e.status === 409 && e.message === 'wrong PIN'
    );

    await assert.rejects(
      () => client.removePhone('ph_missing', '849201'),
      (e: unknown) => e instanceof ApiError && e.status === 404
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('HomesStore never writes tokens to AsyncStorage, migrates legacy sessions, and isolates 401 removal to one home', async () => {
  const { asyncData, secureData, kv, secrets } = makeMockAdapters();
  const store = new HomesStore({ kv, secrets });

  const tokenA = 'SECRET_TOKEN_HOME_A_999999';
  const tokenB = 'SECRET_TOKEN_HOME_B_888888';

  // Even if a caller smuggled an extra `token` property at runtime, it must be stripped before AsyncStorage.
  const dirtyHomeA = {
    phoneId: 'ph_homeA',
    home: 'Apartament 12',
    hubs: ['http://192.168.0.103:8080'],
    activeHub: 'http://192.168.0.103:8080',
    pairedAt: '2026-12-10T10:00:00Z',
    authKind: 'paired' as const,
    phoneName: 'Pixel 8',
    token: tokenA,
  } as StoredHome;

  const homeB: StoredHome = {
    phoneId: 'ph_homeB',
    home: 'Apartament 2',
    hubs: ['http://192.168.0.120:8099'],
    activeHub: 'http://192.168.0.120:8099',
    pairedAt: '2026-12-10T11:00:00Z',
    authKind: 'paired',
    phoneName: 'Pixel 8',
  };

  await store.addOrUpdateHome(dirtyHomeA, tokenA, true);
  await store.addOrUpdateHome(homeB, tokenB, false);

  // Verify secrets live ONLY in SecureStore under smarthome_token_<phoneId>
  assert.equal(secureData.get(tokenKeyForHome('ph_homeA')), tokenA);
  assert.equal(secureData.get(tokenKeyForHome('ph_homeB')), tokenB);

  // Verify NO token ever appears anywhere in AsyncStorage
  for (const [k, v] of asyncData.entries()) {
    assert.equal(k.includes(tokenA), false);
    assert.equal(k.includes(tokenB), false);
    assert.equal(v.includes(tokenA), false);
    assert.equal(v.includes(tokenB), false);
  }
  assert.equal(asyncData.get(ACTIVE_HOME_STORAGE_KEY), 'ph_homeA');
  const storedHomes = JSON.parse(asyncData.get(HOMES_STORAGE_KEY) ?? '[]') as StoredHome[];
  assert.equal(storedHomes.length, 2);

  // Verify switching loads strictly that home's own token
  const switchedB = await store.selectActiveHome('ph_homeB');
  assert.equal(switchedB?.home.home, 'Apartament 2');
  assert.equal(switchedB?.token, tokenB);
  const switchedA = await store.selectActiveHome('ph_homeA');
  assert.equal(switchedA?.token, tokenA);

  // Simulate 401 on Home A: must delete ONLY Home A's token and metadata, preserving Home B intact
  const unauthA = await store.handleHomeUnauthorized('ph_homeA');
  assert.equal(unauthA.notice, 'This phone was removed from Apartament 12. Scan a new code.');
  assert.equal(secureData.has(tokenKeyForHome('ph_homeA')), false);
  assert.equal(secureData.get(tokenKeyForHome('ph_homeB')), tokenB);
  assert.equal(unauthA.homes.length, 1);
  assert.equal(unauthA.homes[0].phoneId, 'ph_homeB');
  assert.equal(unauthA.nextActiveHome?.phoneId, 'ph_homeB');
  assert.equal(unauthA.nextActiveToken, tokenB);
  assert.equal(asyncData.get(ACTIVE_HOME_STORAGE_KEY), 'ph_homeB');

  // Simulate 401 on the last remaining home (Home B): returns null active home so UI returns to ConnectScreen
  const unauthB = await store.handleHomeUnauthorized('ph_homeB');
  assert.equal(unauthB.notice, 'This phone was removed from Apartament 2. Scan a new code.');
  assert.equal(secureData.has(tokenKeyForHome('ph_homeB')), false);
  assert.equal(unauthB.homes.length, 0);
  assert.equal(unauthB.nextActiveHome, null);
  assert.equal(unauthB.nextActiveToken, null);
  assert.equal(asyncData.has(ACTIVE_HOME_STORAGE_KEY), false);
});

test('HomesStore migrates legacy smarthome_api_bearer_token_v1 + server URL cleanly without leaking token to AsyncStorage', async () => {
  const { asyncData, secureData, kv, secrets } = makeMockAdapters();
  const legacyToken = 'LEGACY_SHARED_API_TOKEN_1234567890';
  asyncData.set(LEGACY_SERVER_URL_STORAGE_KEY, 'http://192.168.0.103:8080');
  secureData.set(LEGACY_SECURE_TOKEN_KEY, legacyToken);

  const store = new HomesStore({ kv, secrets });
  const boot = await store.bootstrap();

  assert.equal(boot.homes.length, 1);
  assert.equal(boot.activeHome?.authKind, 'token');
  assert.equal(boot.activeHome?.activeHub, 'http://192.168.0.103:8080');
  assert.equal(boot.activeHome?.home, '192.168.0.103:8080');
  assert.equal(boot.activeToken, legacyToken);

  // Legacy key deleted after durable migration, new key holds the token
  assert.equal(secureData.has(LEGACY_SECURE_TOKEN_KEY), false);
  assert.equal(secureData.get(tokenKeyForHome(boot.activeHome!.phoneId)), legacyToken);

  // Confirm zero token leakage into AsyncStorage
  for (const [, v] of asyncData.entries()) {
    assert.equal(v.includes(legacyToken), false);
  }

  // Updating home name once GET /api/state returns `home` persists metadata cleanly
  const updated = await store.updateHomeMetadata(boot.activeHome!.phoneId, {
    home: 'Smart Home',
  });
  assert.equal(updated[0].home, 'Smart Home');
  assert.equal(await store.loadHomeToken(boot.activeHome!.phoneId), legacyToken);
});
