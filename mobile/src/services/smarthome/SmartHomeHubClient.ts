import type {
  AppliancePatch,
  HealthResponse,
  HubEvent,
  HubState,
} from '../../types/hub';
import {
  normalizeBaseUrl,
  parseApiError,
  validateSnapshotName,
} from './parsers';

const DEFAULT_TIMEOUT_MS = 10_000;

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export interface EventQueryOptions {
  since?: number;
  limit?: number;
  kind?: string;
}

export interface MediaRequestSpec {
  uri: string;
  headers: Record<string, string>;
}

/**
 * HTTP client for SmartHome Go backend (`internal/api/server.go`).
 *
 * Security invariants:
 * - Sends `Authorization: Bearer <token>` exclusively in headers (never in URL query strings).
 * - Sends `X-Smarthome: 1` on every POST command (CSRF guard).
 * - Propagates 401 unauthorized events so callers can clear stored session credentials.
 */
export class SmartHomeHubClient {
  readonly baseUrl: string;
  private token: string;
  private onUnauthorized?: (reason: string) => void;
  private readonly timeoutMs: number;

  constructor(opts: {
    baseUrl: string;
    token: string;
    onUnauthorized?: (reason: string) => void;
    timeoutMs?: number;
  }) {
    this.baseUrl = normalizeBaseUrl(opts.baseUrl);
    this.token = opts.token.trim();
    this.onUnauthorized = opts.onUnauthorized;
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  setToken(token: string): void {
    this.token = token.trim();
  }

  getToken(): string {
    return this.token;
  }

  setUnauthorizedHandler(fn: ((reason: string) => void) | undefined): void {
    this.onUnauthorized = fn;
  }

  buildUrl(path: string): string {
    return `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  }

  authHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      ...extra,
    };
  }

  getCameraSnapshotRequest(cacheBuster?: number): MediaRequestSpec {
    const suffix = typeof cacheBuster === 'number' ? `?cb=${cacheBuster}` : '';
    return {
      uri: this.buildUrl(`/api/camera.jpg${suffix}`),
      headers: this.authHeaders({ Accept: 'image/jpeg' }),
    };
  }

  getSnapshotRequest(name: string): MediaRequestSpec {
    const safeName = validateSnapshotName(name);
    return {
      uri: this.buildUrl(`/api/snapshots/${encodeURIComponent(safeName)}`),
      headers: this.authHeaders({ Accept: 'image/jpeg' }),
    };
  }

  private async requestJSON<T>(
    method: 'GET' | 'POST',
    path: string,
    opts?: {
      body?: unknown;
      auth?: boolean;
      signal?: AbortSignal;
      timeoutMs?: number;
    }
  ): Promise<T> {
    const requireAuth = opts?.auth !== false;
    if (requireAuth && !this.token) {
      const msg = 'No Bearer token configured';
      this.onUnauthorized?.(msg);
      throw new ApiError(401, 'unauthorized', msg);
    }

    const ctrl = new AbortController();
    const timeoutMs = opts?.timeoutMs ?? this.timeoutMs;
    const timer = setTimeout(() => ctrl.abort(new Error('Request timed out')), timeoutMs);

    const onExternalAbort = () => ctrl.abort(opts?.signal?.reason);
    if (opts?.signal) {
      if (opts.signal.aborted) {
        clearTimeout(timer);
        ctrl.abort(opts.signal.reason);
      } else {
        opts.signal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (requireAuth) {
        headers.Authorization = `Bearer ${this.token}`;
      }
      let serializedBody: string | undefined;
      if (method === 'POST') {
        headers['X-Smarthome'] = '1';
        headers['Content-Type'] = 'application/json';
        serializedBody = JSON.stringify(opts?.body ?? {});
      }

      const res = await fetch(this.buildUrl(path), {
        method,
        headers,
        body: serializedBody,
        cache: 'no-store',
        signal: ctrl.signal,
      });

      const raw = await res.text().catch(() => '');
      if (!res.ok) {
        const parsed = parseApiError(res.status, res.statusText, raw);
        if (res.status === 401 && requireAuth) {
          this.onUnauthorized?.(parsed.message);
        }
        if (res.status === 403) {
          throw new ApiError(
            403,
            parsed.code || 'forbidden',
            parsed.message || 'Forbidden (missing permission or CSRF guard)'
          );
        }
        throw new ApiError(res.status, parsed.code, parsed.message);
      }

      if (!raw.trim()) {
        return {} as T;
      }
      return JSON.parse(raw) as T;
    } catch (err) {
      if (err instanceof ApiError) {
        throw err;
      }
      if (ctrl.signal.aborted && !(opts?.signal?.aborted)) {
        throw new ApiError(408, 'timeout', `Request timed out after ${timeoutMs}ms`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
      opts?.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  // ---- Public health & authenticated GET endpoints ----

  checkHealth(signal?: AbortSignal): Promise<HealthResponse> {
    return this.requestJSON<HealthResponse>('GET', '/api/health', { auth: false, signal });
  }

  getState(signal?: AbortSignal): Promise<HubState> {
    return this.requestJSON<HubState>('GET', '/api/state', { signal });
  }

  getEvents(opts?: EventQueryOptions, signal?: AbortSignal): Promise<HubEvent[]> {
    const query = buildEventQuery(opts);
    return this.requestJSON<HubEvent[]>('GET', `/api/events${query}`, { signal });
  }

  getAlerts(opts?: EventQueryOptions, signal?: AbortSignal): Promise<HubEvent[]> {
    const query = buildEventQuery(opts);
    return this.requestJSON<HubEvent[]>('GET', `/api/alerts${query}`, { signal });
  }

  // ---- Door & Security POST commands ----

  unlockDoor(ms?: number): Promise<{ ok: boolean }> {
    return this.requestJSON('POST', '/api/door/unlock', {
      body: typeof ms === 'number' ? { ms } : {},
    });
  }

  lockDoor(): Promise<{ ok: boolean }> {
    return this.requestJSON('POST', '/api/door/lock');
  }

  arm(): Promise<{ ok: boolean }> {
    return this.requestJSON('POST', '/api/security/arm');
  }

  disarm(pin: string): Promise<{ ok: boolean }> {
    return this.requestJSON('POST', '/api/security/disarm', { body: { pin } });
  }

  setLockdown(on: boolean, pin?: string): Promise<{ ok: boolean }> {
    return this.requestJSON('POST', '/api/security/lockdown', {
      body: pin ? { on, pin } : { on },
    });
  }

  acknowledge(): Promise<{ ok: boolean }> {
    return this.requestJSON('POST', '/api/security/ack');
  }

  securityTest(kind: 'replay' | 'spoof'): Promise<{ verdict: string }> {
    return this.requestJSON('POST', '/api/security/test', { body: { kind } });
  }

  // ---- Appliances POST command ----

  setAppliance(id: string, patch: AppliancePatch): Promise<{ ok: boolean }> {
    return this.requestJSON('POST', `/api/appliances/${encodeURIComponent(id)}`, {
      body: patch,
    });
  }

  // ---- Users (RFID residents) POST commands ----

  startEnroll(name: string, pin: string): Promise<{ ok: boolean }> {
    return this.requestJSON('POST', '/api/users/enroll', { body: { name, pin } });
  }

  cancelEnroll(): Promise<{ ok: boolean }> {
    return this.requestJSON('POST', '/api/users/enroll/cancel');
  }

  deleteUser(id: string, pin: string): Promise<{ ok: boolean }> {
    return this.requestJSON('POST', `/api/users/${encodeURIComponent(id)}/delete`, {
      body: { pin },
    });
  }

  setUserEnabled(id: string, on: boolean, pin: string): Promise<{ ok: boolean }> {
    return this.requestJSON('POST', `/api/users/${encodeURIComponent(id)}/enable`, {
      body: { on, pin },
    });
  }

  // ---- Paired phones POST commands ----

  removePhone(id: string, pin: string): Promise<{ ok: boolean }> {
    return this.requestJSON('POST', `/api/phones/${encodeURIComponent(id)}/remove`, {
      body: { pin },
    });
  }

  // ---- Simulator POST commands ----

  simRfid(tag: string): Promise<{ ok: boolean }> {
    return this.requestJSON('POST', '/api/sim/rfid', { body: { tag } });
  }

  simMotion(): Promise<{ ok: boolean }> {
    return this.requestJSON('POST', '/api/sim/motion');
  }

  simGas(on: boolean): Promise<{ ok: boolean }> {
    return this.requestJSON('POST', '/api/sim/gas', { body: { on } });
  }

  simInject(kind: string, body: { tag?: string; on?: boolean }): Promise<{ ok: boolean }> {
    return this.requestJSON('POST', `/api/sim/${encodeURIComponent(kind)}`, { body });
  }
}

function buildEventQuery(opts?: EventQueryOptions): string {
  if (!opts) return '';
  const parts: string[] = [];
  if (typeof opts.since === 'number' && opts.since > 0) {
    parts.push(`since=${encodeURIComponent(String(opts.since))}`);
  }
  if (typeof opts.limit === 'number' && opts.limit > 0) {
    parts.push(`limit=${encodeURIComponent(String(opts.limit))}`);
  }
  if (opts.kind && opts.kind.trim()) {
    parts.push(`kind=${encodeURIComponent(opts.kind.trim())}`);
  }
  return parts.length > 0 ? `?${parts.join('&')}` : '';
}
