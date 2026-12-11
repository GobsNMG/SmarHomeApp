export type Level = 'info' | 'warn' | 'alert';
export type Tone = 'teal' | 'coral' | 'ochre' | 'ink';
export type ConnectionPhase = 'offline' | 'connecting' | 'online';
export type ThemeMode = 'dark' | 'light';

export interface HealthResponse {
  status: string;
  backend_ok: boolean;
  serial_connected: boolean;
  serial_online: boolean;
  timestamp: string;
}

export interface HubEvent {
  id: number;
  time: string;
  level: Level;
  kind: string;
  msg: string;
  snapshot?: string;
}

export interface PersonBox {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
  moving: boolean;
}

export type ApplianceKind = 'light' | 'ac' | 'heater' | 'fan';
export type AcMode = 'cool' | 'dry' | 'fan';

export interface Appliance {
  id: string;
  name: string;
  kind: ApplianceKind;
  room: string;
  on: boolean;
  level: number;
  target?: number;
  mode?: string;
  active: boolean;
  watts: number;
  inhibit?: string;
}

export interface AppliancePatch {
  on?: boolean;
  level?: number;
  target?: number;
  mode?: AcMode;
}

export interface ResidentUser {
  id: string;
  name: string;
  tag: string;
  enabled: boolean;
  last_seen?: string | null;
}

export interface PairedPhone {
  id: string;
  name: string;
  paired: string;
  last_seen?: string | null;
  encrypted?: boolean;
}

export type HomeAuthKind = 'encrypted' | 'paired' | 'token';

/**
 * Non-secret metadata for a configured SmartHome hub (stored in AsyncStorage).
 * Secrets (Bearer tokens or X25519 phone private keys) are NEVER stored on this object —
 * they live exclusively in SecureStore (or process RAM on web) keyed by
 * `smarthome_phonekey_<phoneId>` (encrypted) or `smarthome_token_<phoneId>` (legacy/token).
 */
export interface StoredHome {
  phoneId: string;
  home: string;
  hubs: string[];
  activeHub: string;
  pairedAt: string;
  authKind: HomeAuthKind;
  hubKey?: string;
  phoneName?: string;
}

export interface LinkStats {
  frames: number;
  bad_sig: number;
  replays: number;
  malformed: number;
  sensor_faults?: number;
  gaps: number;
  reboots: number;
}

export interface HubLinkState {
  connected: boolean;
  online: boolean;
  seq: number;
  sig_mode: string;
  stats: LinkStats;
  last_raw?: string;
  error?: string;
}

export interface HubSensorsState {
  t: number | null;
  h: number | null;
  gas: number;
  gas_level: string;
  gas_alarm_below: number;
  pir: number;
  temp_level: string;
  temp_alarm_above: number;
}

export interface HubDoorState {
  known: boolean;
  relay: number;
  trigger: string;
  lockdown: number;
  want_lockdown: boolean;
  pending: { cmd: string; source: string; user?: string } | null;
  last_scan: { tag: string; name?: string; granted: boolean; at: string } | null;
}

export interface HubSecurityState {
  mode: 'HOME' | 'AWAY';
  armed: boolean;
  arm_in_s: number;
  intruder: { at: string; reason: string; snapshot?: string } | null;
  gas_emergency: boolean;
  heat_alarm: boolean;
}

export interface HubCameraState {
  enabled: boolean;
  ok: boolean;
  error?: string;
  score: number;
  motion: boolean;
  fps: number;
}

export interface HubAIState {
  enabled: boolean;
  ready: boolean;
  active: boolean;
  ok: boolean;
  model?: string;
  error?: string;
  infer_ms: number;
  persons: PersonBox[] | null;
  age_ms: number;
}

export interface HubBanner {
  level: Level;
  kind: string;
  msg: string;
  at: string;
  snapshot?: string;
}

export interface SerialDiagnostics {
  connected: boolean;
  online: boolean;
  port: string;
  sig_mode: string;
  seq: number;
}

export interface SystemDiagnostics {
  backend_status: string;
  env: string;
  sim: boolean;
  uptime_seconds: number;
  host_uptime_seconds: number | null;
  host_uptime_available: boolean;
  cpu_cores: number;
  goroutines: number;
  load_1m: number | null;
  load_available: boolean;
  cpu_temp_c: number | null;
  cpu_temp_available: boolean;
  memory_total_mb: number | null;
  memory_used_mb: number | null;
  memory_used_pct: number | null;
  memory_available: boolean;
  disk_total_gb: number | null;
  disk_used_gb: number | null;
  disk_used_pct: number | null;
  disk_available: boolean;
  sse_clients: number;
  camera_streams: number;
  serial: SerialDiagnostics;
}

/** A setting of one appliance inside a scene. `on` is always sent. */
export interface SceneAction extends AppliancePatch {
  id: string;
  on: boolean;
}

/** When a scene is planned: the hub starts it at `start_at`, ready for `arrive_at`. */
export interface ScenePlan {
  arrive_at: string;
  start_at: string;
}

/** A button that prepares the house. */
export interface Scene {
  id: string;
  name: string;
  icon: string;
  /** Shown on the Home tab too. */
  pinned: boolean;
  /** Starts this many minutes before the arrival (0-180). */
  lead_min: number;
  actions: SceneAction[];
  planned: ScenePlan | null;
}

export type SceneDraft = Omit<Scene, 'id' | 'planned'>;

export interface VacationMode {
  id: string;
  name: string;
  icon: string;
  /** Heat below this, 5-25 °C. null = the heating stays off. */
  min_temp: number | null;
  /** Cool above this, 18-31 °C. null = no cooling. */
  max_temp: number | null;
  /** Arm the alarm when the vacation starts. */
  arm: boolean;
}

export type VacationModeDraft = Omit<VacationMode, 'id'>;

export interface VacationNow {
  mode: string;
  name: string;
  since: string;
  doing: 'heating' | 'cooling' | 'ventilating' | 'holding' | 'paused';
  /** One sentence from the hub, ready to show. */
  msg: string;
  outside: number | null;
}

export interface VacationState {
  modes: VacationMode[];
  active: VacationNow | null;
}

export interface HubState {
  now?: string;
  home?: string;
  /** null or missing: this hub is older and has no buttons or vacation modes. */
  scenes?: Scene[] | null;
  vacation?: VacationState | null;
  link: HubLinkState;
  sensors: HubSensorsState | null;
  door: HubDoorState;
  security: HubSecurityState;
  appliances: Appliance[];
  power_w: number;
  users: ResidentUser[];
  phones?: PairedPhone[];
  enroll: { name: string; until: string } | null;
  banner: HubBanner | null;
  camera: HubCameraState;
  ai?: HubAIState;
  sim: boolean;
  system?: SystemDiagnostics;
}
