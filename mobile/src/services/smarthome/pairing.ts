import type { HubState } from '../../types/hub';
import { SmartHomeHubClient } from './SmartHomeHubClient';
import { parseApiError } from './parsers';
import {
  SecureHubError,
  newPhoneKeys,
  pairSecurely,
  secretOf,
  type FetchLike,
  type PhoneKeys,
} from './secureChannel';

export const INVALID_QR_MESSAGE = 'This is not a SmartHome code';
export const EXPIRED_CODE_MESSAGE =
  "The code expired or was already used. Tap Add phone on the Pi's screen again.";
export const UNREACHABLE_HUB_MESSAGE =
  "Your phone can't reach the hub. Is it on the same Wi-Fi (or VPN) as the Pi?";
export const BAD_PAIR_REPLY_MESSAGE = 'The reply did not come from the hub in the QR code.';
export const BAD_HUB_REPLY_MESSAGE = 'The reply did not come from your hub.';

const DEFAULT_PAIR_TIMEOUT_MS = 5_000;
const BASE64URL_CODE_RE = /^[A-Za-z0-9_-]{16,64}$/;
export const BASE64URL_HUB_KEY_RE = /^[A-Za-z0-9_-]{43}$/;
const PHONE_ID_RE = /^[A-Za-z0-9._-]{1,80}$/;
const SCHEME_PREFIX_RE = /^https?:\/\//i;
const DISALLOWED_AUTHORITY_CHARS_RE = /[/?#@\\\s]/;

export type PairingErrorCode =
  | 'invalid_qr'
  | 'expired_or_used'
  | 'conflict'
  | 'bad_reply'
  | 'unreachable'
  | 'http_error'
  | 'invalid_response';

export class PairingError extends Error {
  readonly code: PairingErrorCode;
  readonly status?: number;

  constructor(code: PairingErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'PairingError';
    this.code = code;
    this.status = status;
  }
}

export interface PairingPayload {
  type: 'smarthome-pair';
  v: 1;
  home: string;
  hubs: string[];
  code: string;
  key?: string;
}

export interface PairingResponse {
  token: string;
  id: string;
  name: string;
  home: string;
}

export interface PairingResult {
  token: string;
  phoneId: string;
  phoneName: string;
  home: string;
  hubs: string[];
  activeHub: string;
  pairedAt: string;
}

export interface EncryptedPairingResult {
  secretKey: string;
  keys: PhoneKeys;
  phoneId: string;
  phoneName: string;
  home: string;
  hubs: string[];
  activeHub: string;
  hubKey: string;
  pairedAt: string;
}

/**
 * Resolves a human-readable phone name (<= 40 chars, trimmed) from expo-device fields.
 */
export function resolveDeviceName(
  deviceName?: string | null,
  modelName?: string | null
): string {
  const candidates = [deviceName, modelName, 'Phone'];
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      if (trimmed.length > 0) {
        const clipped = trimmed.slice(0, 40).trim();
        if (clipped.length > 0) {
          return clipped;
        }
      }
    }
  }
  return 'Phone';
}

function validatePairingHubUrl(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
  }
  if (!SCHEME_PREFIX_RE.test(raw)) {
    throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
  }
  const schemeEnd = raw.indexOf('://');
  const afterScheme = raw.slice(schemeEnd + 3);
  if (!afterScheme || DISALLOWED_AUTHORITY_CHARS_RE.test(afterScheme)) {
    throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
  }
  if (!parsed.hostname || parsed.username || parsed.password) {
    throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
  }
  if (parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
  }

  return parsed.origin;
}

/**
 * Strictly validates the JSON QR payload displayed on the Raspberry Pi screen.
 * Accepts an optional `key` (Pi's X25519 public key: exact 43-char base64url).
 * Throws PairingError('invalid_qr', 'This is not a SmartHome code') on any mismatch,
 * without ever echoing the raw QR payload, key, or pairing code in the error message.
 */
export function parsePairingPayload(raw: string): PairingPayload {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.type !== 'smarthome-pair' || obj.v !== 1) {
    throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
  }

  if (typeof obj.home !== 'string') {
    throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
  }
  const trimmedHome = obj.home.trim();
  if (trimmedHome.length < 1 || trimmedHome.length > 40 || obj.home.length > 40) {
    throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
  }

  if (!Array.isArray(obj.hubs) || obj.hubs.length === 0) {
    throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
  }
  const validatedHubs = obj.hubs.map((entry) => validatePairingHubUrl(entry));

  if (typeof obj.code !== 'string' || !BASE64URL_CODE_RE.test(obj.code)) {
    throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
  }

  let key: string | undefined;
  if (obj.key !== undefined) {
    if (typeof obj.key !== 'string' || !BASE64URL_HUB_KEY_RE.test(obj.key)) {
      throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
    }
    key = obj.key;
  }

  const payload: PairingPayload = {
    type: 'smarthome-pair',
    v: 1,
    home: trimmedHome,
    hubs: validatedHubs,
    code: obj.code,
  };
  if (key !== undefined) {
    payload.key = key;
  }
  return payload;
}

/**
 * Pairs this phone over the encrypted channel using a fresh per-home X25519 key pair.
 * Never logs or returns secrets in errors, and never falls back to unencrypted token pairing.
 */
export async function pairEncryptedWithHub(
  payload: PairingPayload,
  opts: {
    phoneName: string;
    fetch?: FetchLike;
    timeoutMs?: number;
  }
): Promise<EncryptedPairingResult> {
  if (!payload.key || !BASE64URL_HUB_KEY_RE.test(payload.key)) {
    throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
  }

  const cleanName = resolveDeviceName(opts.phoneName, null);
  const keys = newPhoneKeys();

  try {
    const paired = await pairSecurely({
      hubs: payload.hubs,
      hubKey: payload.key,
      code: payload.code,
      name: cleanName,
      keys,
      fetch: opts.fetch,
      timeoutMs: opts.timeoutMs ?? DEFAULT_PAIR_TIMEOUT_MS,
    });

    const phoneId = paired.id.trim();
    if (!phoneId || !PHONE_ID_RE.test(phoneId)) {
      throw new PairingError('bad_reply', BAD_PAIR_REPLY_MESSAGE);
    }

    const home = paired.home.trim().slice(0, 40) || payload.home;
    const phoneName = paired.name.trim().slice(0, 40) || cleanName;

    return {
      secretKey: secretOf(keys),
      keys,
      phoneId,
      phoneName,
      home,
      hubs: [...payload.hubs],
      activeHub: paired.hub,
      hubKey: payload.key,
      pairedAt: new Date().toISOString(),
    };
  } catch (err) {
    if (err instanceof PairingError) {
      throw err;
    }
    if (err instanceof SecureHubError) {
      switch (err.code) {
        case 'invalid_key':
          throw new PairingError('invalid_qr', INVALID_QR_MESSAGE);
        case 'pair_refused':
          if (err.status === 409) {
            throw new PairingError('conflict', err.message, 409);
          }
          throw new PairingError('expired_or_used', EXPIRED_CODE_MESSAGE, err.status || 401);
        case 'bad_reply':
          throw new PairingError('bad_reply', BAD_PAIR_REPLY_MESSAGE);
        case 'network':
          throw new PairingError('unreachable', UNREACHABLE_HUB_MESSAGE);
        case 'http':
        default:
          throw new PairingError('http_error', err.message, err.status);
      }
    }
    throw new PairingError('unreachable', UNREACHABLE_HUB_MESSAGE);
  }
}

/**
 * Legacy (non-key QR) token pairing: exchanges a one-time QR pairing code for a per-phone
 * Bearer token via `POST {hub}/api/pair`.
 *
 * Security & retry invariants:
 * - Never sends an Authorization header.
 * - Always sends `X-Smarthome: 1`, `Content-Type: application/json`, `Accept: application/json`.
 * - Tries `payload.hubs` in order with ~5s timeout each, advancing ONLY on network error/timeout.
 * - Stops immediately on ANY HTTP response (200, 401, 409, etc.).
 * - Never logs the QR code or returned token.
 */
export async function pairWithHub(
  payload: PairingPayload,
  opts: {
    phoneName: string;
    timeoutMs?: number;
    signal?: AbortSignal;
  }
): Promise<PairingResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_PAIR_TIMEOUT_MS;
  const cleanName = resolveDeviceName(opts.phoneName, null);

  for (const hub of payload.hubs) {
    if (opts.signal?.aborted) {
      throw new Error('Pairing cancelled');
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new Error('Pairing timed out')), timeoutMs);
    const onExternalAbort = () => ctrl.abort(opts.signal?.reason);
    opts.signal?.addEventListener('abort', onExternalAbort, { once: true });

    let res: Response;
    try {
      res = await fetch(`${hub}/api/pair`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Smarthome': '1',
        },
        body: JSON.stringify({
          code: payload.code,
          name: cleanName,
        }),
        cache: 'no-store',
        signal: ctrl.signal,
      });
    } catch (err) {
      if (opts.signal?.aborted) {
        throw err;
      }
      // Network error or timeout: try next hub address.
      continue;
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onExternalAbort);
    }

    // Any HTTP response stops iteration immediately.
    const raw = await res.text().catch(() => '');
    if (res.status === 401) {
      throw new PairingError('expired_or_used', EXPIRED_CODE_MESSAGE, 401);
    }
    if (res.status === 409) {
      const parsed = parseApiError(res.status, res.statusText, raw);
      throw new PairingError('conflict', parsed.message, 409);
    }
    if (!res.ok) {
      const parsed = parseApiError(res.status, res.statusText, raw);
      throw new PairingError('http_error', parsed.message, res.status);
    }

    let data: Partial<PairingResponse>;
    try {
      data = JSON.parse(raw) as Partial<PairingResponse>;
    } catch {
      throw new PairingError(
        'invalid_response',
        'Hub returned an invalid pairing response.',
        res.status
      );
    }

    const token = typeof data.token === 'string' ? data.token.trim() : '';
    const phoneId = typeof data.id === 'string' ? data.id.trim() : '';
    if (!token || !phoneId || !PHONE_ID_RE.test(phoneId)) {
      throw new PairingError(
        'invalid_response',
        'Hub response is missing valid pairing credentials.',
        res.status
      );
    }

    const home =
      typeof data.home === 'string' && data.home.trim()
        ? data.home.trim().slice(0, 40)
        : payload.home;
    const phoneName =
      typeof data.name === 'string' && data.name.trim()
        ? data.name.trim().slice(0, 40)
        : cleanName;

    return {
      token,
      phoneId,
      phoneName,
      home,
      hubs: [...payload.hubs],
      activeHub: hub,
      pairedAt: new Date().toISOString(),
    };
  }

  throw new PairingError('unreachable', UNREACHABLE_HUB_MESSAGE);
}

/**
 * Verifies a newly issued Bearer token immediately against `GET /api/state` on the responding hub
 * before persisting the home locally.
 */
export async function verifyPairedHub(
  result: PairingResult,
  opts?: { timeoutMs?: number; signal?: AbortSignal }
): Promise<HubState> {
  const probe = new SmartHomeHubClient({
    baseUrl: result.activeHub,
    token: result.token,
    timeoutMs: opts?.timeoutMs,
  });
  return probe.getState(opts?.signal);
}
