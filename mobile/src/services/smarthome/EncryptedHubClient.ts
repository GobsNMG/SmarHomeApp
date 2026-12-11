import type {
  AppliancePatch,
  HealthResponse,
  HubEvent,
  HubState,
} from '../../types/hub';
import { ApiError } from './SmartHomeHubClient';
import {
  buildEventQuery,
  type EncryptedMediaResult,
  type EncryptedStreamSpec,
  type EventQueryOptions,
  type HubClient,
} from './hubClient';
import { houseCommands } from './housePresets';
import { BAD_HUB_REPLY_MESSAGE } from './pairing';
import { normalizeBaseUrl, parseApiError, validateSnapshotName } from './parsers';
import {
  SecureHubClient,
  SecureHubError,
  imageDataURI,
  keysFromSecret,
  type FetchLike,
  type PhoneKeys,
  type SecureReply,
} from './secureChannel';

export interface EncryptedHubClientOptions {
  hub: string;
  hubKey: string;
  phoneId: string;
  secretKey?: string;
  keys?: PhoneKeys;
  fetch?: FetchLike;
  timeoutMs?: number;
  onUnauthorized?: (reason: string) => void;
  onBadReply?: (reason: string) => void;
}

/**
 * Adapter around `SecureHubClient` exposing the exact same SmartHome API surface as
 * `SmartHomeHubClient` without ever using Bearer tokens, `Authorization` headers,
 * or falling back to plain unencrypted HTTP.
 */
export class EncryptedHubClient implements HubClient {
  readonly baseUrl: string;
  readonly encrypted = true;
  readonly house = houseCommands((path, body) => this.callJson('POST', path, body));
  private readonly secure: SecureHubClient;
  private onUnauthorized?: (reason: string) => void;
  private onBadReply?: (reason: string) => void;

  constructor(opts: EncryptedHubClientOptions) {
    this.baseUrl = normalizeBaseUrl(opts.hub);
    this.onUnauthorized = opts.onUnauthorized;
    this.onBadReply = opts.onBadReply;

    const resolvedKeys =
      opts.keys ?? (opts.secretKey ? keysFromSecret(opts.secretKey) : null);
    if (!resolvedKeys) {
      throw new SecureHubError('invalid_key', 'Missing phone key for encrypted home');
    }

    this.secure = new SecureHubClient({
      hub: this.baseUrl,
      hubKey: opts.hubKey,
      phoneId: opts.phoneId,
      keys: resolvedKeys,
      fetch: opts.fetch,
      timeoutMs: opts.timeoutMs,
    });
  }

  setUnauthorizedHandler(fn: ((reason: string) => void) | undefined): void {
    this.onUnauthorized = fn;
  }

  setBadReplyHandler(fn: ((reason: string) => void) | undefined): void {
    this.onBadReply = fn;
  }

  close(): void {
    this.secure.close();
  }

  private handleChannelError(err: unknown): never {
    if (err instanceof SecureHubError) {
      if (err.code === 'phone_removed') {
        this.onUnauthorized?.('phone_removed');
        throw new ApiError(401, 'phone_removed', err.message);
      }
      if (err.code === 'bad_reply' || err.code === 'invalid_key') {
        this.onBadReply?.(BAD_HUB_REPLY_MESSAGE);
        throw new ApiError(0, err.code, BAD_HUB_REPLY_MESSAGE);
      }
      if (err.code === 'network') {
        throw new ApiError(0, 'network', err.message);
      }
      if (err.code === 'http') {
        throw new ApiError(err.status, err.apiCode || 'http_error', err.message);
      }
      throw new ApiError(err.status || 401, err.apiCode || err.code, err.message);
    }
    throw err;
  }

  private async callJson<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    try {
      return await this.secure.json<T>(method, path, body);
    } catch (err) {
      this.handleChannelError(err);
    }
  }

  private async callRequest(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown
  ): Promise<SecureReply> {
    try {
      return await this.secure.request(method, path, body);
    } catch (err) {
      this.handleChannelError(err);
    }
  }

  // ---- Sealed stream & media helpers ----

  async openEncryptedStream(): Promise<EncryptedStreamSpec> {
    try {
      return await this.secure.openStream();
    } catch (err) {
      this.handleChannelError(err);
    }
  }

  async fetchCameraFrameDataUri(): Promise<EncryptedMediaResult> {
    const r = await this.callRequest('GET', '/api/camera.jpg');
    if (r.status === 503) {
      return { status: 503, dataUri: null };
    }
    if (r.status >= 400) {
      const parsed = parseApiError(r.status, '', r.text());
      throw new ApiError(r.status, parsed.code, parsed.message);
    }
    return { status: r.status, dataUri: imageDataURI(r) };
  }

  async fetchSnapshotDataUri(name: string): Promise<EncryptedMediaResult> {
    const safeName = validateSnapshotName(name);
    const r = await this.callRequest(
      'GET',
      `/api/snapshots/${encodeURIComponent(safeName)}`
    );
    if (r.status === 503) {
      return { status: 503, dataUri: null };
    }
    if (r.status >= 400) {
      const parsed = parseApiError(r.status, '', r.text());
      throw new ApiError(r.status, parsed.code, parsed.message);
    }
    return { status: r.status, dataUri: imageDataURI(r) };
  }

  // ---- GET endpoints ----

  checkHealth(): Promise<HealthResponse> {
    return this.callJson<HealthResponse>('GET', '/api/health');
  }

  getState(): Promise<HubState> {
    return this.callJson<HubState>('GET', '/api/state');
  }

  getEvents(opts?: EventQueryOptions): Promise<HubEvent[]> {
    return this.callJson<HubEvent[]>('GET', `/api/events${buildEventQuery(opts)}`);
  }

  getAlerts(opts?: EventQueryOptions): Promise<HubEvent[]> {
    return this.callJson<HubEvent[]>('GET', `/api/alerts${buildEventQuery(opts)}`);
  }

  // ---- Door & Security POST commands ----

  unlockDoor(ms?: number): Promise<{ ok: boolean }> {
    return this.callJson('POST', '/api/door/unlock', typeof ms === 'number' ? { ms } : {});
  }

  lockDoor(): Promise<{ ok: boolean }> {
    return this.callJson('POST', '/api/door/lock', {});
  }

  arm(): Promise<{ ok: boolean }> {
    return this.callJson('POST', '/api/security/arm', {});
  }

  disarm(pin: string): Promise<{ ok: boolean }> {
    return this.callJson('POST', '/api/security/disarm', { pin });
  }

  setLockdown(on: boolean, pin?: string): Promise<{ ok: boolean }> {
    return this.callJson('POST', '/api/security/lockdown', pin ? { on, pin } : { on });
  }

  acknowledge(): Promise<{ ok: boolean }> {
    return this.callJson('POST', '/api/security/ack', {});
  }

  securityTest(kind: 'replay' | 'spoof'): Promise<{ verdict: string }> {
    return this.callJson('POST', '/api/security/test', { kind });
  }

  // ---- Appliances POST command ----

  setAppliance(id: string, patch: AppliancePatch): Promise<{ ok: boolean }> {
    return this.callJson('POST', `/api/appliances/${encodeURIComponent(id)}`, patch);
  }

  // ---- Users (RFID residents) POST commands ----

  startEnroll(name: string, pin: string): Promise<{ ok: boolean }> {
    return this.callJson('POST', '/api/users/enroll', { name, pin });
  }

  cancelEnroll(): Promise<{ ok: boolean }> {
    return this.callJson('POST', '/api/users/enroll/cancel', {});
  }

  deleteUser(id: string, pin: string): Promise<{ ok: boolean }> {
    return this.callJson('POST', `/api/users/${encodeURIComponent(id)}/delete`, { pin });
  }

  setUserEnabled(id: string, on: boolean, pin: string): Promise<{ ok: boolean }> {
    return this.callJson('POST', `/api/users/${encodeURIComponent(id)}/enable`, { on, pin });
  }

  // ---- Paired phones POST command ----

  removePhone(id: string, pin: string): Promise<{ ok: boolean }> {
    return this.callJson('POST', `/api/phones/${encodeURIComponent(id)}/remove`, { pin });
  }

  // ---- Simulator POST commands ----

  simRfid(tag: string): Promise<{ ok: boolean }> {
    return this.callJson('POST', '/api/sim/rfid', { tag });
  }

  simMotion(): Promise<{ ok: boolean }> {
    return this.callJson('POST', '/api/sim/motion', {});
  }

  simGas(on: boolean): Promise<{ ok: boolean }> {
    return this.callJson('POST', '/api/sim/gas', { on });
  }

  simInject(kind: string, body: { tag?: string; on?: boolean }): Promise<{ ok: boolean }> {
    return this.callJson('POST', `/api/sim/${encodeURIComponent(kind)}`, body);
  }
}
