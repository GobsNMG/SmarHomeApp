/**
 * Wire JSON types matching the Go Smart Home Hub in HackAtlonACIEE
 * (home.go, camera.go, events.go, server.go).
 */

export interface PiLinkStats {
  frames: number;
  bad_sig: number;
  replays: number;
  malformed: number;
  gaps: number;
  reboots: number;
}

export interface PiLinkView {
  connected: boolean;
  error?: string;
  online: boolean;
  age_ms: number;
  seq: number;
  sig_mode: string;
  stats: PiLinkStats;
  last_raw: string;
  boot?: string;
}

export interface PiSensorView {
  t: number | null;
  h: number | null;
  gas: number;
  gas_level: string;
  gas_alarm_below: number;
  pir: number;
  rfid: string;
  temp_level?: 'ok' | 'alarm' | string;
  temp_alarm_above?: number;
}

export interface PiDoorPending {
  cmd: string;
  source: string;
  user?: string;
  at: string;
  sent: boolean;
}

export interface PiScan {
  tag: string;
  name?: string;
  granted: boolean;
  at: string;
}

export interface PiDoorView {
  known: boolean;
  relay: number;
  trigger: string;
  lockdown: number;
  want_lockdown: boolean;
  pending: PiDoorPending | null;
  last_scan: PiScan | null;
}

export interface PiIntrusion {
  at: string;
  reason: string;
  snapshot?: string;
}

export interface PiSecurityView {
  mode: string;
  armed: boolean;
  arm_in_s: number;
  intruder: PiIntrusion | null;
  pir_ago_ms: number;
  cam_ago_ms: number;
  person_ago_ms?: number;
  gas_emergency: boolean;
  heat_alarm?: boolean;
}

export interface PiCameraStatus {
  enabled: boolean;
  ok: boolean;
  error?: string;
  score: number;
  motion: boolean;
  fps: number;
}

export interface PiPersonBox {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
  moving: boolean;
}

export interface PiAIStatus {
  enabled: boolean;
  ready: boolean;
  active: boolean;
  ok: boolean;
  model?: string;
  error?: string;
  infer_ms: number;
  persons: PiPersonBox[];
  age_ms: number;
}

export interface PiBanner {
  level: string;
  kind: string;
  msg: string;
  at: string;
  snapshot?: string;
}

export interface PiHubState {
  now: string;
  link: PiLinkView;
  sensors: PiSensorView | null;
  door?: PiDoorView;
  security: PiSecurityView;
  banner?: PiBanner | null;
  camera: PiCameraStatus;
  ai?: PiAIStatus;
  sim?: boolean;
}

export interface PiHubEvent {
  id: number;
  time: string;
  level: 'info' | 'warn' | 'alert' | string;
  kind: string;
  msg: string;
  data?: Record<string, unknown>;
  snapshot?: string;
}

export interface RaspberryPiConnectionConfig {
  piSshHost: string;
  piSshUser: string;
  piSshPort: number;
  tunnelHost: string;
  tunnelPort: number;
  useSshTunnel: boolean;
  apiToken: string;
  pollIntervalMs: number;
  requestTimeoutMs: number;
  maxReconnectDelayMs: number;
}

export interface SSHConnectionStatus {
  status: 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';
  tunnelEndpoint: string;
  piSshTarget: string;
  lastConnectedAt: string | null;
  lastSyncAt: string | null;
  latencyMs: number | null;
  reconnectAttempt: number;
  consecutiveFailures: number;
  lastError: string | null;
}
