import {
  AlertRecord,
  CameraStatusResponse,
  HistoryResponse,
  SensorName,
  SensorSnapshot,
  SystemStatusResponse,
  TimeRange,
  WebSocketState,
} from './smarthome';

export type DataProviderMode = 'raspberry_pi_ssh' | 'backend_api';

export type DataSourceStatus = 'connected' | 'degraded' | 'disconnected' | 'connecting';

export interface AlertThresholdSettings {
  temp_min: number;
  temp_max: number;
  humidity_min: number;
  humidity_max: number;
  /**
   * Hardware MQ sensor threshold from HackAtlonACIEE (GAS_EMERGENCY_RAW = 100).
   * Clean air reads ~1017; values below this threshold indicate gas presence.
   */
  gas_alarm_below: number;
  /**
   * Provisional early-warning raw ADC level (clean air ~1017; warning when < gas_warning_below).
   * Configurable in app settings; not a calibrated ppm value.
   */
  gas_warning_below: number;
  cooldown_seconds: number;
  motion_alerts_enabled: boolean;
}

export interface ProviderConnectionStatus {
  state: WebSocketState;
  sshTunnelActive: boolean;
  raspberryPiOnline: boolean;
  arduinoConnected: boolean;
  dataSourceStatus: DataSourceStatus;
  host: string;
  port: number;
  lastSyncAt: string | null;
  latencyMs: number | null;
  lastError: string | null;
  reconnectAttempt: number;
  providerMode: DataProviderMode;
}

export interface PiPersonDetectionBox {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
  moving: boolean;
}

export interface PiAITelemetry {
  enabled: boolean;
  ready: boolean;
  active: boolean;
  looking: boolean;
  fresh: boolean;
  model: string | null;
  error: string | null;
  inferMs: number;
  ageMs: number;
  persons: PiPersonDetectionBox[];
  personCount: number;
  movingPersonCount: number;
}

export interface PiTelemetrySummary {
  securityMode: 'HOME' | 'AWAY' | string;
  armed: boolean;
  armInSeconds: number;
  gasEmergency: boolean;
  heatAlarm: boolean;
  tempAlarmAbove: number | null;
  pirActive: boolean;
  cameraMotion: boolean;
  cameraMotionScore: number;
  cameraFps: number;
  intruder: {
    at: string;
    reason: string;
    snapshotUrl: string | null;
  } | null;
  doorKnown: boolean;
  doorUnlocked: boolean;
  lockdown: boolean;
  wantLockdown: boolean;
  doorTrigger: string | null;
  banner: {
    level: string;
    kind: string;
    msg: string;
    at: string;
    snapshotUrl: string | null;
  } | null;
  ai: PiAITelemetry;
  link: {
    seq: number;
    ageMs: number;
    sigMode: string;
    frames: number;
    badSig: number;
    replays: number;
    malformed: number;
    sim: boolean;
  };
}

export interface NormalizedTelemetryBatch {
  sensors: Record<SensorName, SensorSnapshot>;
  systemStatus: SystemStatusResponse;
  camera: CameraStatusResponse;
  newAlerts: AlertRecord[];
  motionDetectedEdge: boolean;
  timestamp: string;
  seq: number | null;
  piTelemetry?: PiTelemetrySummary | null;
}

export type {
  AlertRecord,
  CameraStatusResponse,
  HistoryResponse,
  SensorName,
  SensorSnapshot,
  SystemStatusResponse,
  TimeRange,
};
