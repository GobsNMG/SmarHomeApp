import type { RaspberryPiConnectionConfig } from './RaspberryPi';
import type { AlertThresholdSettings, DataProviderMode } from './Sensor';

export type SensorName = 'temperature' | 'humidity' | 'gas' | 'motion';
export type SensorStatus = 'normal' | 'warning' | 'critical' | 'offline';
export type OperationMode = 'mock' | 'hardware';
export type TimeRange = '1h' | '24h' | '7d' | '30d';
export type TemperatureUnit = 'C' | 'F';
export type ThemePreference = 'dark' | 'light';

export type AlertCategory = 'CRITICAL' | 'WARNING' | 'MOTION' | 'SYSTEM';
export type AlertSeverity = 'critical' | 'warning' | 'info';
export type OverallHomeStatus = 'normal' | 'warning' | 'critical' | 'offline';
export type CameraConnectionStatus = 'not_connected' | 'connecting' | 'online' | 'error';
export type WebSocketState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface SensorSnapshot {
  sensor: SensorName;
  online: boolean;
  status: SensorStatus;
  value: number | boolean | null;
  raw_value: number | null;
  detected: boolean | null;
  unit: string;
  last_updated: string | null;
  min_value: number | null;
  max_value: number | null;
  avg_value: number | null;
  source_mode: OperationMode;
}

export interface SensorsCollectionResponse {
  mode: OperationMode;
  arduino_connected: boolean;
  sensors: Record<SensorName, SensorSnapshot>;
  timestamp: string;
}

export interface HistoryPoint {
  timestamp: string;
  value: number | null;
  raw_value: number | null;
  detected: boolean | null;
  status: SensorStatus;
}

export interface SensorDetailResponse {
  snapshot: SensorSnapshot;
  stats: {
    min: number | null;
    max: number | null;
    avg: number | null;
    count: number;
  };
  recent_history: HistoryPoint[];
  motion_events: HistoryPoint[];
}

export interface AlertRecord {
  id: string;
  type: string;
  category: AlertCategory;
  severity: AlertSeverity;
  title: string;
  description: string;
  timestamp: string;
  source_sensor: string;
  is_read: boolean;
  is_resolved: boolean;
  resolved_at: string | null;
  source_mode: OperationMode;
}

export interface AlertsListResponse {
  alerts: AlertRecord[];
  total: number;
  unread_count: number;
  unresolved_count: number;
  active_critical_count: number;
}

export interface SystemEventRecord {
  id: string;
  event_type: string;
  source: string;
  status: string;
  message: string;
  source_mode: OperationMode;
  timestamp: string;
}

export interface HistoryResponse {
  range: TimeRange;
  mode: OperationMode;
  temperature: HistoryPoint[];
  humidity: HistoryPoint[];
  gas: HistoryPoint[];
  motion_events: HistoryPoint[];
  system_events: SystemEventRecord[];
  alerts: AlertRecord[];
}

export interface ThresholdConfig {
  temp_min: number;
  temp_max: number;
  humidity_min: number;
  humidity_max: number;
  gas_raw_threshold: number;
}

export interface NotificationPreferences {
  enabled: boolean;
  critical_enabled: boolean;
  warning_enabled: boolean;
  motion_enabled: boolean;
  system_enabled: boolean;
  cooldown_seconds: number;
}

export interface HardwareConfig {
  transport: 'serial' | 'mqtt';
  protocol: 'json' | 'kv';
  serial_port: string;
  serial_baudrate: number;
  mqtt_broker_host: string;
  mqtt_broker_port: number;
  mqtt_topic_prefix: string;
  heartbeat_timeout_seconds: number;
}

export interface CameraConfig {
  stream_url: string | null;
  snapshot_url: string | null;
  protocol: string;
}

export interface RuntimeSettings {
  operation_mode: OperationMode;
  thresholds: ThresholdConfig;
  notifications: NotificationPreferences;
  hardware: HardwareConfig;
  camera: CameraConfig;
}

export interface SystemStatusResponse {
  overall_status: OverallHomeStatus;
  raspberry_pi_online: boolean;
  arduino_connected: boolean;
  mode: OperationMode;
  transport: string;
  protocol: string;
  last_arduino_message: string | null;
  active_alerts_count: number;
  critical_alerts_count: number;
  unread_alerts_count: number;
  uptime_seconds: number;
  websocket_clients: number;
  timestamp: string;
}

export interface CameraStatusResponse {
  configured: boolean;
  status: CameraConnectionStatus;
  protocol: string;
  stream_url: string | null;
  snapshot_url: string | null;
  last_updated: string | null;
  message: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  mode: OperationMode;
  timestamp: string;
}

export type MockScenario =
  | 'gas_spike'
  | 'motion'
  | 'temp_high'
  | 'temp_low'
  | 'humidity_high'
  | 'arduino_disconnect'
  | 'arduino_reconnect'
  | 'reset_normal';

export interface ClientServerConfig {
  providerMode: DataProviderMode;
  serverIp: string;
  serverPort: number;
  temperatureUnit: TemperatureUnit;
  themePreference: ThemePreference;
  localNotificationsEnabled: boolean;
  kioskAutoRefreshSeconds: number;
  offlineFallbackEnabled: boolean;
  raspberryPi: RaspberryPiConnectionConfig;
  localThresholds: AlertThresholdSettings;
}

export type WebSocketIncomingMessage =
  | {
      type: 'initial_state';
      mode: OperationMode;
      arduino_connected: boolean;
      sensors: Record<SensorName, SensorSnapshot>;
      alerts: AlertRecord[];
      camera: CameraStatusResponse;
      timestamp: string;
    }
  | {
      type: 'sensor_update';
      sensor: SensorName;
      value: number | boolean | null;
      raw_value: number | null;
      detected: boolean | null;
      unit: string;
      status: SensorStatus;
      online: boolean;
      timestamp: string;
    }
  | {
      type: 'alert_created' | 'alert_updated';
      alert: AlertRecord;
    }
  | {
      type: 'alerts_cleared_unread';
      count: number;
    }
  | {
      type: 'system_status';
      mode: OperationMode;
      arduino_connected: boolean;
      timestamp: string;
    }
  | {
      type: 'camera_status';
      camera: CameraStatusResponse;
    }
  | {
      type: 'pong';
      timestamp: string;
    };
