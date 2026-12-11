import type {
  AppliancePatch,
  HealthResponse,
  HubEvent,
  HubState,
} from '../../types/hub';
import type { HouseCommands } from './housePresets';
import type { StreamDecoder } from './secureChannel';

export interface EventQueryOptions {
  since?: number;
  limit?: number;
  kind?: string;
}

export interface MediaRequestSpec {
  uri: string;
  headers: Record<string, string>;
}

export interface EncryptedMediaResult {
  status: number;
  dataUri: string | null;
}

export interface EncryptedStreamSpec {
  url: string;
  headers: Record<string, string>;
  body: string;
  decoder: StreamDecoder;
}

/**
 * Common SmartHome Hub API client interface shared by both the encrypted channel adapter
 * (`EncryptedHubClient`) and the legacy Bearer-token client (`SmartHomeHubClient`).
 */
export interface HubClient {
  readonly baseUrl: string;
  readonly encrypted: boolean;

  setUnauthorizedHandler(fn: ((reason: string) => void) | undefined): void;
  setBadReplyHandler?(fn: ((reason: string) => void) | undefined): void;
  close?(): void;

  // Public health & authenticated GET endpoints
  checkHealth(signal?: AbortSignal): Promise<HealthResponse>;
  getState(signal?: AbortSignal): Promise<HubState>;
  getEvents(opts?: EventQueryOptions, signal?: AbortSignal): Promise<HubEvent[]>;
  getAlerts(opts?: EventQueryOptions, signal?: AbortSignal): Promise<HubEvent[]>;

  // Door & Security POST commands
  unlockDoor(ms?: number): Promise<{ ok: boolean }>;
  lockDoor(): Promise<{ ok: boolean }>;
  arm(): Promise<{ ok: boolean }>;
  disarm(pin: string): Promise<{ ok: boolean }>;
  setLockdown(on: boolean, pin?: string): Promise<{ ok: boolean }>;
  acknowledge(): Promise<{ ok: boolean }>;
  securityTest(kind: 'replay' | 'spoof'): Promise<{ verdict: string }>;

  // Appliances POST command
  setAppliance(id: string, patch: AppliancePatch): Promise<{ ok: boolean }>;

  // Buttons that prepare the house, and vacation modes
  readonly house: HouseCommands;

  // Users (RFID residents) POST commands
  startEnroll(name: string, pin: string): Promise<{ ok: boolean }>;
  cancelEnroll(): Promise<{ ok: boolean }>;
  deleteUser(id: string, pin: string): Promise<{ ok: boolean }>;
  setUserEnabled(id: string, on: boolean, pin: string): Promise<{ ok: boolean }>;

  // Paired phones POST command
  removePhone(id: string, pin: string): Promise<{ ok: boolean }>;

  // Simulator POST commands
  simRfid(tag: string): Promise<{ ok: boolean }>;
  simMotion(): Promise<{ ok: boolean }>;
  simGas(on: boolean): Promise<{ ok: boolean }>;
  simInject(kind: string, body: { tag?: string; on?: boolean }): Promise<{ ok: boolean }>;

  // Legacy Bearer media / SSE helpers (present only when encrypted === false)
  buildUrl?(path: string): string;
  authHeaders?(extra?: Record<string, string>): Record<string, string>;
  getToken?(): string;
  getCameraSnapshotRequest?(cacheBuster?: number): MediaRequestSpec;
  getSnapshotRequest?(name: string): MediaRequestSpec;

  // Encrypted media / SSE helpers (present only when encrypted === true)
  fetchCameraFrameDataUri?(): Promise<EncryptedMediaResult>;
  fetchSnapshotDataUri?(name: string): Promise<EncryptedMediaResult>;
  openEncryptedStream?(): Promise<EncryptedStreamSpec>;
}

export function buildEventQuery(opts?: EventQueryOptions): string {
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
