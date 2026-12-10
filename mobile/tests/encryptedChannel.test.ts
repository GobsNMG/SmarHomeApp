import './_testEnv';

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import test from 'node:test';

import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';

import { EncryptedHubClient } from '../src/services/smarthome/EncryptedHubClient';
import { LiveHubSync, type LiveSyncSnapshot } from '../src/services/smarthome/LiveHubSync';
import { ApiError } from '../src/services/smarthome/SmartHomeHubClient';
import {
  HOMES_STORAGE_KEY,
  HomesStore,
  phoneKeyForHome,
  type KeyValueStorageAdapter,
  type SecretStorageAdapter,
} from '../src/services/smarthome/homesStore';
import {
  BAD_HUB_REPLY_MESSAGE,
  BAD_PAIR_REPLY_MESSAGE,
  EXPIRED_CODE_MESSAGE,
  INVALID_QR_MESSAGE,
  PairingError,
  UNREACHABLE_HUB_MESSAGE,
  pairEncryptedWithHub,
  parsePairingPayload,
} from '../src/services/smarthome/pairing';
import {
  b64decode,
  b64encode,
  fromUtf8,
  newPhoneKeys,
  secretOf,
  utf8,
  type FetchLike,
} from '../src/services/smarthome/secureChannel';
import type { HubEvent, HubState, StoredHome } from '../src/types/hub';

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function u64(v: number): Uint8Array {
  const out = new Uint8Array(8);
  const hi = Math.floor(v / 2 ** 32);
  const lo = v >>> 0;
  out[0] = hi >>> 24;
  out[1] = (hi >>> 16) & 255;
  out[2] = (hi >>> 8) & 255;
  out[3] = hi & 255;
  out[4] = lo >>> 24;
  out[5] = (lo >>> 16) & 255;
  out[6] = (lo >>> 8) & 255;
  out[7] = lo & 255;
  return out;
}

function sealBox(key: Uint8Array, plaintext: Uint8Array, ...aad: Uint8Array[]): Uint8Array {
  const nonce = new Uint8Array(crypto.randomBytes(24));
  return concat(nonce, xchacha20poly1305(key, nonce, concat(...aad)).encrypt(plaintext));
}

function openBox(key: Uint8Array, box: Uint8Array, ...aad: Uint8Array[]): Uint8Array {
  return xchacha20poly1305(key, box.subarray(0, 24), concat(...aad)).decrypt(box.subarray(24));
}

function makeFixtureState(homeName: string): HubState {
  return {
    home: homeName,
    link: {
      connected: true,
      online: true,
      seq: 7,
      sig_mode: 'hmac',
      stats: { frames: 10, bad_sig: 0, replays: 0, malformed: 0, gaps: 0, reboots: 0 },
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
    power_w: 18,
    users: [],
    phones: [
      {
        id: 'ph_enc01',
        name: 'Pixel 8',
        paired: '2026-12-10T10:00:00Z',
        last_seen: '2026-12-10T10:05:00Z',
        encrypted: true,
      },
    ],
    enroll: null,
    banner: null,
    camera: { enabled: true, ok: true, score: 0.02, motion: false, fps: 10 },
    sim: true,
  };
}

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

/**
 * In-memory simulated Go hub implementing docs/API_CONTRACT.md §2.3 so tests can
 * verify full cryptographic interoperability and wire-level secrecy without a real Pi.
 */
class SimulatedEncryptedHub {
  readonly hubSecret: Uint8Array;
  readonly hubPublic: Uint8Array;
  readonly hubKeyB64: string;
  readonly homeName: string;
  readonly validCode: string;
  readonly phones = new Map<string, { pub: Uint8Array; staticKey: Uint8Array; name: string }>();
  readonly sessions = new Map<string, { phoneId: string; key: Uint8Array }>();
  readonly wireLog: { url: string; headers: Record<string, string>; body: string }[] = [];

  readonly idPrefix: string;
  nextPhoneCounter = 1;
  cameraEnabled = true;
  forceSessionExpiredOnce = false;
  tamperNextReply = false;
  tamperPairReply = false;
  pairStatusOverride: number | null = null;
  pairErrorMsg = 'maximum 20 phones reached';
  helloCount = 0;

  constructor(
    homeName = 'Apartament 12',
    validCode = 'EncryptedCode_01234567',
    idPrefix = 'ph_enc'
  ) {
    this.hubSecret = x25519.utils.randomSecretKey();
    this.hubPublic = x25519.getPublicKey(this.hubSecret);
    this.hubKeyB64 = b64encode(this.hubPublic);
    this.homeName = homeName;
    this.validCode = validCode;
    this.idPrefix = idPrefix;
  }

  private deriveStatic(phonePub: Uint8Array): Uint8Array {
    const dh = x25519.getSharedSecret(this.hubSecret, phonePub);
    return hkdf(
      sha256,
      dh,
      undefined,
      concat(utf8('smarthome/v1/static'), this.hubPublic, phonePub),
      32
    );
  }

  private packReply(
    sessionKey: Uint8Array,
    sid: Uint8Array,
    seqBytes: Uint8Array,
    status: number,
    contentType: string,
    bodyBytes: Uint8Array
  ): string {
    const head = utf8(JSON.stringify({ s: status, t: contentType }));
    const len = new Uint8Array(4);
    len[0] = (head.length >>> 24) & 255;
    len[1] = (head.length >>> 16) & 255;
    len[2] = (head.length >>> 8) & 255;
    len[3] = head.length & 255;
    const pt = concat(len, head, bodyBytes);
    const sealed = sealBox(sessionKey, pt, utf8('smarthome/v1/res'), sid, seqBytes);
    if (this.tamperNextReply) {
      this.tamperNextReply = false;
      sealed[sealed.length - 1] ^= 0xff;
    }
    return b64encode(sealed);
  }

  readonly fetchImpl: FetchLike = async (url, init) => {
    this.wireLog.push({ url, headers: { ...init.headers }, body: init.body });

    // Protocol invariant: encrypted requests NEVER send Authorization headers
    assert.equal(init.headers.Authorization, undefined);
    assert.equal(init.headers.authorization, undefined);
    assert.equal(init.headers['X-Smarthome'], '1');

    if (url.endsWith('/api/pair')) {
      if (this.pairStatusOverride) {
        const status = this.pairStatusOverride;
        return {
          status,
          text: async () =>
            JSON.stringify({ error: { code: status === 409 ? 'conflict' : 'unauthorized', message: this.pairErrorMsg } }),
        };
      }
      const req = JSON.parse(init.body) as { pub: string; box: string };
      const phonePub = b64decode(req.pub);
      const staticKey = this.deriveStatic(phonePub);
      const inner = JSON.parse(
        fromUtf8(openBox(staticKey, b64decode(req.box), utf8('smarthome/v1/pair'), phonePub))
      ) as { code: string; name: string };

      if (inner.code !== this.validCode) {
        return {
          status: 401,
          text: async () =>
            JSON.stringify({ error: { code: 'unauthorized', message: 'invalid pairing code' } }),
        };
      }

      const id = `${this.idPrefix}0${this.nextPhoneCounter++}`;
      this.phones.set(id, { pub: phonePub, staticKey, name: inner.name });

      const replyPlain = utf8(JSON.stringify({ id, name: inner.name, home: this.homeName }));
      const replyBox = sealBox(staticKey, replyPlain, utf8('smarthome/v1/paired'), phonePub);
      if (this.tamperPairReply) {
        replyBox[replyBox.length - 1] ^= 0xaa;
      }

      return {
        status: 200,
        text: async () => JSON.stringify({ id, box: b64encode(replyBox) }),
      };
    }

    if (url.endsWith('/api/s/hello')) {
      this.helloCount++;
      const req = JSON.parse(init.body) as { id: string; n: string; e: string; box: string };
      const phone = this.phones.get(req.id);
      if (!phone) {
        return {
          status: 401,
          text: async () =>
            JSON.stringify({ error: { code: 'phone_removed', message: 'phone removed' } }),
        };
      }
      const np = b64decode(req.n);
      const pe = b64decode(req.e);
      const msg = fromUtf8(
        openBox(phone.staticKey, b64decode(req.box), utf8('smarthome/v1/hello'), utf8(req.id), np, pe)
      );
      assert.equal(msg, 'hello');

      const sid = new Uint8Array(crypto.randomBytes(16));
      const nh = new Uint8Array(crypto.randomBytes(32));
      const ephSec = x25519.utils.randomSecretKey();
      const ephPub = x25519.getPublicKey(ephSec);
      const dh = x25519.getSharedSecret(ephSec, pe);
      const sk = hkdf(
        sha256,
        concat(phone.staticKey, dh),
        concat(np, nh),
        concat(utf8('smarthome/v1/session'), sid, pe, ephPub),
        32
      );
      this.sessions.set(b64encode(sid), { phoneId: req.id, key: sk });

      const okBox = sealBox(
        phone.staticKey,
        utf8('ok'),
        utf8('smarthome/v1/hello-ok'),
        utf8(req.id),
        np,
        pe,
        sid,
        nh,
        ephPub
      );
      if (this.tamperNextReply) {
        this.tamperNextReply = false;
        okBox[okBox.length - 1] ^= 0xff;
      }

      return {
        status: 200,
        text: async () =>
          JSON.stringify({
            sid: b64encode(sid),
            n: b64encode(nh),
            e: b64encode(ephPub),
            box: b64encode(okBox),
          }),
      };
    }

    if (url.endsWith('/api/s')) {
      const raw = b64decode(init.body.trim());
      const sid = raw.subarray(0, 16);
      const seqBytes = raw.subarray(16, 24);
      const box = raw.subarray(24);
      const sess = this.sessions.get(b64encode(sid));

      if (!sess || this.forceSessionExpiredOnce) {
        this.forceSessionExpiredOnce = false;
        return {
          status: 401,
          text: async () =>
            JSON.stringify({ error: { code: 'session_expired', message: 'session expired' } }),
        };
      }

      if (!this.phones.has(sess.phoneId)) {
        return {
          status: 401,
          text: async () =>
            JSON.stringify({ error: { code: 'phone_removed', message: 'phone removed' } }),
        };
      }

      const inner = JSON.parse(
        fromUtf8(openBox(sess.key, box, utf8('smarthome/v1/req'), sid, seqBytes))
      ) as { m: string; p: string; b?: Record<string, unknown> };

      if (inner.m === 'GET' && inner.p === '/api/state') {
        return {
          status: 200,
          text: async () =>
            this.packReply(
              sess.key,
              sid,
              seqBytes,
              200,
              'application/json',
              utf8(JSON.stringify(makeFixtureState(this.homeName)))
            ),
        };
      }

      if (inner.m === 'GET' && inner.p.startsWith('/api/events')) {
        return {
          status: 200,
          text: async () =>
            this.packReply(sess.key, sid, seqBytes, 200, 'application/json', utf8('[]')),
        };
      }

      if (inner.m === 'POST' && inner.p === '/api/security/disarm') {
        if (inner.b?.pin === '0000') {
          return {
            status: 200,
            text: async () =>
              this.packReply(
                sess.key,
                sid,
                seqBytes,
                409,
                'application/json',
                utf8(JSON.stringify({ error: { code: 'conflict', message: 'wrong PIN' } }))
              ),
          };
        }
        return {
          status: 200,
          text: async () =>
            this.packReply(
              sess.key,
              sid,
              seqBytes,
              200,
              'application/json',
              utf8(JSON.stringify({ ok: true }))
            ),
        };
      }

      if (inner.m === 'GET' && inner.p === '/api/camera.jpg') {
        if (!this.cameraEnabled) {
          return {
            status: 200,
            text: async () =>
              this.packReply(
                sess.key,
                sid,
                seqBytes,
                503,
                'application/json',
                utf8(JSON.stringify({ error: { code: 'service_unavailable', message: 'camera off' } }))
              ),
          };
        }
        const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
        return {
          status: 200,
          text: async () =>
            this.packReply(sess.key, sid, seqBytes, 200, 'image/jpeg', fakeJpeg),
        };
      }

      if (inner.m === 'GET' && inner.p.startsWith('/api/snapshots/')) {
        const fakeSnap = new Uint8Array([0xff, 0xd8, 0xaa, 0xbb, 0xff, 0xd9]);
        return {
          status: 200,
          text: async () =>
            this.packReply(sess.key, sid, seqBytes, 200, 'image/jpeg', fakeSnap),
        };
      }

      return {
        status: 200,
        text: async () =>
          this.packReply(
            sess.key,
            sid,
            seqBytes,
            200,
            'application/json',
            utf8(JSON.stringify({ ok: true }))
          ),
      };
    }

    return { status: 404, text: async () => '' };
  };
}

test('parsePairingPayload handles QR codes with valid key, without key, and rejects invalid keys', () => {
  const validCode = 'AbCdEfGhIjKlMnOpQrStUv';
  const validKey = b64encode(x25519.getPublicKey(x25519.utils.randomSecretKey()));
  assert.equal(validKey.length, 43);

  // Without key (legacy token QR)
  const withoutKey = parsePairingPayload(
    JSON.stringify({
      type: 'smarthome-pair',
      v: 1,
      home: 'Apartament 12',
      hubs: ['http://192.168.0.103:8080'],
      code: validCode,
    })
  );
  assert.equal(withoutKey.key, undefined);

  // With valid 43-char base64url key (encrypted QR)
  const withKey = parsePairingPayload(
    JSON.stringify({
      type: 'smarthome-pair',
      v: 1,
      home: 'Apartament 12',
      hubs: ['http://192.168.0.103:8080'],
      code: validCode,
      key: validKey,
    })
  );
  assert.equal(withKey.key, validKey);

  // Invalid keys: wrong lengths, non-base64url chars, non-string values
  const badKeys: unknown[] = [
    '',
    'too-short',
    validKey.slice(0, 42),
    `${validKey}A`,
    `${validKey.slice(0, 42)}=`,
    `${validKey.slice(0, 42)}+`,
    `${validKey.slice(0, 42)}/`,
    null,
    12345,
  ];

  for (const key of badKeys) {
    assert.throws(
      () =>
        parsePairingPayload(
          JSON.stringify({
            type: 'smarthome-pair',
            v: 1,
            home: 'Apartament 12',
            hubs: ['http://192.168.0.103:8080'],
            code: validCode,
            key,
          })
        ),
      (err: unknown) =>
        err instanceof PairingError &&
        err.code === 'invalid_qr' &&
        err.message === INVALID_QR_MESSAGE
    );
  }
});

test('pairEncryptedWithHub seals pairing code, handles errors, and stores phone key only in SecureStore', async () => {
  const hub = new SimulatedEncryptedHub('Apartament 12', 'SecretPairCode_1234567');
  const qr = parsePairingPayload(
    JSON.stringify({
      type: 'smarthome-pair',
      v: 1,
      home: 'Apartament 12',
      hubs: ['http://192.168.0.103:8080'],
      code: 'SecretPairCode_1234567',
      key: hub.hubKeyB64,
    })
  );

  const paired = await pairEncryptedWithHub(qr, {
    phoneName: 'Pixel 8',
    fetch: hub.fetchImpl,
  });

  assert.equal(paired.phoneId, 'ph_enc01');
  assert.equal(paired.home, 'Apartament 12');
  assert.equal(paired.activeHub, 'http://192.168.0.103:8080');
  assert.equal(paired.hubKey, hub.hubKeyB64);

  // Wire secrecy check: code and phone name must NOT appear in plaintext on the wire
  assert.equal(hub.wireLog.length, 1);
  assert.equal(hub.wireLog[0].body.includes('SecretPairCode_1234567'), false);
  assert.equal(hub.wireLog[0].body.includes('Pixel 8'), false);

  // Storage check: secret key lives ONLY in SecureStore under smarthome_phonekey_<id>, NEVER in AsyncStorage
  const { asyncData, secureData, kv, secrets } = makeMockAdapters();
  const store = new HomesStore({ kv, secrets });
  const dirtyEntry = {
    phoneId: paired.phoneId,
    home: paired.home,
    hubs: paired.hubs,
    activeHub: paired.activeHub,
    hubKey: paired.hubKey,
    pairedAt: paired.pairedAt,
    authKind: 'encrypted' as const,
    phoneName: paired.phoneName,
    secretKey: paired.secretKey, // smuggled field must be stripped
  } as StoredHome;

  await store.addOrUpdateEncryptedHome(dirtyEntry, paired.secretKey, true);
  assert.equal(secureData.get(phoneKeyForHome(paired.phoneId)), paired.secretKey);
  for (const [k, v] of asyncData.entries()) {
    assert.equal(k.includes(paired.secretKey), false);
    assert.equal(v.includes(paired.secretKey), false);
  }
  const savedList = JSON.parse(asyncData.get(HOMES_STORAGE_KEY) ?? '[]') as StoredHome[];
  assert.equal(savedList[0].authKind, 'encrypted');
  assert.equal(savedList[0].hubKey, hub.hubKeyB64);

  // Error mappings: pair_refused (401 & 409), bad_reply, network
  const badCodeQr = parsePairingPayload(
    JSON.stringify({
      type: 'smarthome-pair',
      v: 1,
      home: 'Apartament 12',
      hubs: ['http://192.168.0.103:8080'],
      code: 'WrongPairCode_99999999',
      key: hub.hubKeyB64,
    })
  );
  await assert.rejects(
    () => pairEncryptedWithHub(badCodeQr, { phoneName: 'Pixel 8', fetch: hub.fetchImpl }),
    (err: unknown) =>
      err instanceof PairingError &&
      err.code === 'expired_or_used' &&
      err.message === EXPIRED_CODE_MESSAGE
  );

  hub.pairStatusOverride = 409;
  await assert.rejects(
    () => pairEncryptedWithHub(qr, { phoneName: 'Pixel 8', fetch: hub.fetchImpl }),
    (err: unknown) =>
      err instanceof PairingError &&
      err.code === 'conflict' &&
      err.message === 'maximum 20 phones reached'
  );
  hub.pairStatusOverride = null;

  hub.tamperPairReply = true;
  await assert.rejects(
    () => pairEncryptedWithHub(qr, { phoneName: 'Pixel 8', fetch: hub.fetchImpl }),
    (err: unknown) =>
      err instanceof PairingError &&
      err.code === 'bad_reply' &&
      err.message === BAD_PAIR_REPLY_MESSAGE
  );
  hub.tamperPairReply = false;

  const failingFetch: FetchLike = async () => {
    throw new Error('ECONNREFUSED');
  };
  await assert.rejects(
    () => pairEncryptedWithHub(qr, { phoneName: 'Pixel 8', fetch: failingFetch }),
    (err: unknown) =>
      err instanceof PairingError &&
      err.code === 'unreachable' &&
      err.message === UNREACHABLE_HUB_MESSAGE
  );
});

test('EncryptedHubClient seals API calls/PIN/camera, renews expired sessions, and isolates phone_removed to one home', async () => {
  const hubA = new SimulatedEncryptedHub('Apartament 12', 'EncryptedCode_01234567', 'ph_apt12_');
  const hubB = new SimulatedEncryptedHub('Apartament 2', 'EncryptedCode_01234567', 'ph_apt2_');

  const pairedA = await pairEncryptedWithHub(
    parsePairingPayload(
      JSON.stringify({
        type: 'smarthome-pair',
        v: 1,
        home: 'Apartament 12',
        hubs: ['http://192.168.0.103:8080'],
        code: hubA.validCode,
        key: hubA.hubKeyB64,
      })
    ),
    { phoneName: 'Pixel 8', fetch: hubA.fetchImpl }
  );

  const pairedB = await pairEncryptedWithHub(
    parsePairingPayload(
      JSON.stringify({
        type: 'smarthome-pair',
        v: 1,
        home: 'Apartament 2',
        hubs: ['http://192.168.0.120:8099'],
        code: hubB.validCode,
        key: hubB.hubKeyB64,
      })
    ),
    { phoneName: 'Pixel 8', fetch: hubB.fetchImpl }
  );

  const { secureData, kv, secrets } = makeMockAdapters();
  const store = new HomesStore({ kv, secrets });
  await store.addOrUpdateEncryptedHome(
    {
      phoneId: pairedA.phoneId,
      home: pairedA.home,
      hubs: pairedA.hubs,
      activeHub: pairedA.activeHub,
      hubKey: pairedA.hubKey,
      pairedAt: pairedA.pairedAt,
      authKind: 'encrypted',
      phoneName: pairedA.phoneName,
    },
    pairedA.secretKey,
    true
  );
  await store.addOrUpdateEncryptedHome(
    {
      phoneId: pairedB.phoneId,
      home: pairedB.home,
      hubs: pairedB.hubs,
      activeHub: pairedB.activeHub,
      hubKey: pairedB.hubKey,
      pairedAt: pairedB.pairedAt,
      authKind: 'encrypted',
      phoneName: pairedB.phoneName,
    },
    pairedB.secretKey,
    false
  );

  let removedNotice = '';
  let badReplyReason = '';
  const clientA = new EncryptedHubClient({
    hub: pairedA.activeHub,
    hubKey: pairedA.hubKey,
    phoneId: pairedA.phoneId,
    secretKey: pairedA.secretKey,
    fetch: hubA.fetchImpl,
    onUnauthorized: () => {
      void store.handleHomeUnauthorized(pairedA.phoneId).then((res) => {
        removedNotice = res.notice;
      });
    },
    onBadReply: (reason) => {
      badReplyReason = reason;
    },
  });

  // Sealed state + disarm with PIN (PIN and path must NEVER appear in wireLog)
  const st = await clientA.getState();
  assert.equal(st.home, 'Apartament 12');
  await clientA.disarm('849201');
  for (const w of hubA.wireLog) {
    assert.equal(w.body.includes('849201'), false);
    assert.equal(w.body.includes('/api/security/disarm'), false);
  }

  // 409 wrong PIN inside sealed reply surfaces as ApiError(409, 'conflict', 'wrong PIN')
  await assert.rejects(
    () => clientA.disarm('0000'),
    (err: unknown) => err instanceof ApiError && err.status === 409 && err.message === 'wrong PIN'
  );

  // Expired session is transparently renewed by a fresh /api/s/hello
  const hellosBefore = hubA.helloCount;
  hubA.forceSessionExpiredOnce = true;
  const stAfterRenewal = await clientA.getState();
  assert.equal(stAfterRenewal.home, 'Apartament 12');
  assert.equal(hubA.helloCount, hellosBefore + 1);

  // Encrypted camera frame (200 data URI, 503 camera off) and snapshot
  const camOk = await clientA.fetchCameraFrameDataUri();
  assert.equal(camOk.status, 200);
  assert.ok(camOk.dataUri?.startsWith('data:image/jpeg;base64,'));

  hubA.cameraEnabled = false;
  const camOff = await clientA.fetchCameraFrameDataUri();
  assert.equal(camOff.status, 503);
  assert.equal(camOff.dataUri, null);

  const snap = await clientA.fetchSnapshotDataUri('20261210-120000.123-intruder.jpg');
  assert.equal(snap.status, 200);
  assert.ok(snap.dataUri?.startsWith('data:image/jpeg;base64,'));

  // Tampered reply triggers bad_reply without dropping the home
  hubA.tamperNextReply = true;
  await assert.rejects(
    () => clientA.getState(),
    (err: unknown) =>
      err instanceof ApiError &&
      err.code === 'bad_reply' &&
      err.message === BAD_HUB_REPLY_MESSAGE
  );
  assert.equal(badReplyReason, BAD_HUB_REPLY_MESSAGE);
  assert.equal(secureData.has(phoneKeyForHome(pairedA.phoneId)), true);

  // Removing phone on Hub A triggers phone_removed -> deletes ONLY Home A & its key, keeps Home B!
  hubA.phones.delete(pairedA.phoneId);
  await assert.rejects(
    () => clientA.getState(),
    (err: unknown) => err instanceof ApiError && err.status === 401 && err.code === 'phone_removed'
  );

  // Wait for async unauthorized handler to complete
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(removedNotice, 'This phone was removed from Apartament 12. Scan a new code.');
  assert.equal(secureData.has(phoneKeyForHome(pairedA.phoneId)), false);
  assert.equal(secureData.get(phoneKeyForHome(pairedB.phoneId)), pairedB.secretKey);
  const remainingHomes = await store.loadHomes();
  assert.equal(remainingHomes.length, 1);
  assert.equal(remainingHomes[0].home, 'Apartament 2');
});

test('LiveHubSync decodes encrypted /api/s/stream frames and halts without looping on bad_reply', async () => {
  const hubSecret = x25519.utils.randomSecretKey();
  const hubPublic = x25519.getPublicKey(hubSecret);
  const hubKey = b64encode(hubPublic);
  const phoneKeys = newPhoneKeys();
  const phoneId = 'ph_stream01';

  const dhStatic = x25519.getSharedSecret(hubSecret, phoneKeys.publicKey);
  const staticKey = hkdf(
    sha256,
    dhStatic,
    undefined,
    concat(utf8('smarthome/v1/static'), hubPublic, phoneKeys.publicKey),
    32
  );

  const serverRefs: {
    activeSession: { sid: Uint8Array; key: Uint8Array } | null;
    sseRes: http.ServerResponse | null;
  } = { activeSession: null, sseRes: null };
  let forceBadHello = false;
  let helloAttempts = 0;

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      assert.equal(req.headers.authorization, undefined);
      assert.equal(req.headers['x-smarthome'], '1');

      if (req.url === '/api/s/hello') {
        helloAttempts++;
        const body = JSON.parse(rawBody) as { id: string; n: string; e: string; box: string };
        const np = b64decode(body.n);
        const pe = b64decode(body.e);
        openBox(staticKey, b64decode(body.box), utf8('smarthome/v1/hello'), utf8(body.id), np, pe);

        const sid = new Uint8Array(crypto.randomBytes(16));
        const nh = new Uint8Array(crypto.randomBytes(32));
        const ephSec = x25519.utils.randomSecretKey();
        const ephPub = x25519.getPublicKey(ephSec);
        const dh = x25519.getSharedSecret(ephSec, pe);
        const sk = hkdf(
          sha256,
          concat(staticKey, dh),
          concat(np, nh),
          concat(utf8('smarthome/v1/session'), sid, pe, ephPub),
          32
        );
        serverRefs.activeSession = { sid, key: sk };

        const okBox = sealBox(
          staticKey,
          utf8('ok'),
          utf8('smarthome/v1/hello-ok'),
          utf8(body.id),
          np,
          pe,
          sid,
          nh,
          ephPub
        );
        if (forceBadHello) {
          okBox[okBox.length - 1] ^= 0xff;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            sid: b64encode(sid),
            n: b64encode(nh),
            e: b64encode(ephPub),
            box: b64encode(okBox),
          })
        );
        return;
      }

      if (req.url === '/api/s' && serverRefs.activeSession) {
        const sess = serverRefs.activeSession;
        const raw = b64decode(rawBody.trim());
        const sid = raw.subarray(0, 16);
        const seqBytes = raw.subarray(16, 24);
        const inner = JSON.parse(
          fromUtf8(openBox(sess.key, raw.subarray(24), utf8('smarthome/v1/req'), sid, seqBytes))
        ) as { m: string; p: string };

        const payload = inner.p.startsWith('/api/events')
          ? utf8('[]')
          : utf8(JSON.stringify(makeFixtureState('Apartament 12')));
        const head = utf8(JSON.stringify({ s: 200, t: 'application/json' }));
        const len = new Uint8Array(4);
        len[0] = (head.length >>> 24) & 255;
        len[1] = (head.length >>> 16) & 255;
        len[2] = (head.length >>> 8) & 255;
        len[3] = head.length & 255;
        const sealed = sealBox(
          sess.key,
          concat(len, head, payload),
          utf8('smarthome/v1/res'),
          sid,
          seqBytes
        );
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end(b64encode(sealed));
        return;
      }

      if (req.url === '/api/s/stream' && serverRefs.activeSession) {
        const sess = serverRefs.activeSession;
        const raw = b64decode(rawBody.trim());
        const sid = raw.subarray(0, 16);
        const seqBytes = raw.subarray(16, 24);
        const inner = JSON.parse(
          fromUtf8(openBox(sess.key, raw.subarray(24), utf8('smarthome/v1/req'), sid, seqBytes))
        ) as { m: string; p: string };
        assert.equal(inner.m, 'GET');
        assert.equal(inner.p, '/api/stream');

        serverRefs.sseRes = res;
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });

        const writeSealed = (n: number, plainSse: string) => {
          const box = sealBox(
            sess.key,
            utf8(plainSse),
            utf8('smarthome/v1/sse'),
            sid,
            seqBytes,
            u64(n)
          );
          res.write(`data: ${b64encode(box)}\n\n`);
        };

        const updatedState = { ...makeFixtureState('Apartament 12'), power_w: 99.5 };
        const alertEv: HubEvent = {
          id: 77,
          time: '2026-12-10T12:15:00Z',
          level: 'alert',
          kind: 'intruder',
          msg: 'Encrypted stream alert',
        };
        writeSealed(1, 'event: hello\ndata: {"encrypted":true}\n\n');
        writeSealed(2, `event: state\ndata: ${JSON.stringify(updatedState)}\n\n`);
        writeSealed(3, `event: event\ndata: ${JSON.stringify(alertEv)}\n\n`);
        return;
      }

      res.writeHead(404);
      res.end();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as net.AddressInfo).port;
  const hubUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Live encrypted SSE stream receives state + alert events
    const client = new EncryptedHubClient({
      hub: hubUrl,
      hubKey,
      phoneId,
      secretKey: secretOf(phoneKeys),
    });

    const syncRefs: { latest: LiveSyncSnapshot | null } = { latest: null };
    const alerts: HubEvent[] = [];
    const sync = new LiveHubSync(client, {
      onSnapshot: (snap) => {
        syncRefs.latest = snap;
      },
      onAlertEvent: (ev) => {
        alerts.push(ev);
      },
    });

    sync.start();
    const deadline = Date.now() + 3000;
    while (
      Date.now() < deadline &&
      (alerts.length === 0 || syncRefs.latest?.state?.power_w !== 99.5)
    ) {
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.equal(syncRefs.latest?.phase, 'online');
    assert.equal(syncRefs.latest?.transport, 'encrypted-sse-fetch');
    assert.equal(syncRefs.latest?.state?.power_w, 99.5);
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].id, 77);
    sync.stop();
    serverRefs.sseRes?.end();

    // 2. Forged hub hello -> bad_reply halts sync cleanly WITHOUT retrying in a loop
    forceBadHello = true;
    helloAttempts = 0;
    let badReplyNotice = '';
    const badClient = new EncryptedHubClient({
      hub: hubUrl,
      hubKey,
      phoneId,
      secretKey: secretOf(phoneKeys),
    });
    const badSync = new LiveHubSync(badClient, {
      onSnapshot: () => {},
      onBadReply: (reason) => {
        badReplyNotice = reason;
      },
    });
    badSync.start();
    await new Promise((r) => setTimeout(r, 250));
    const attemptsAfterHalt = helloAttempts;
    await new Promise((r) => setTimeout(r, 350));

    assert.equal(badReplyNotice, BAD_HUB_REPLY_MESSAGE);
    assert.equal(helloAttempts, attemptsAfterHalt);
    badSync.stop();
  } finally {
    serverRefs.sseRes?.end();
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
