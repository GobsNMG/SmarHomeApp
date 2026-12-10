import {
  AlertRecord,
  CameraStatusResponse,
  HistoryResponse,
  SensorName,
  SensorSnapshot,
  SystemStatusResponse,
  TimeRange,
  WebSocketIncomingMessage,
  WebSocketState,
} from '../../types/smarthome';
import {
  DataProviderMode,
  NormalizedTelemetryBatch,
  ProviderConnectionStatus,
} from '../../types/Sensor';
import { SmartHomeApiClient } from '../api';
import { SmartHomeWebSocket } from '../websocket';
import {
  SensorDataProvider,
  SensorDataProviderListeners,
} from './SensorDataProvider';

const EMPTY_SENSORS: Record<SensorName, SensorSnapshot> = {
  temperature: {
    sensor: 'temperature',
    online: false,
    status: 'offline',
    value: null,
    raw_value: null,
    detected: null,
    unit: 'C',
    last_updated: null,
    min_value: null,
    max_value: null,
    avg_value: null,
    source_mode: 'hardware',
  },
  humidity: {
    sensor: 'humidity',
    online: false,
    status: 'offline',
    value: null,
    raw_value: null,
    detected: null,
    unit: '%',
    last_updated: null,
    min_value: null,
    max_value: null,
    avg_value: null,
    source_mode: 'hardware',
  },
  gas: {
    sensor: 'gas',
    online: false,
    status: 'offline',
    value: null,
    raw_value: null,
    detected: null,
    unit: 'raw',
    last_updated: null,
    min_value: null,
    max_value: null,
    avg_value: null,
    source_mode: 'hardware',
  },
  motion: {
    sensor: 'motion',
    online: false,
    status: 'offline',
    value: null,
    raw_value: null,
    detected: null,
    unit: 'state',
    last_updated: null,
    min_value: null,
    max_value: null,
    avg_value: null,
    source_mode: 'hardware',
  },
};

/**
 * Production data provider backed by the dedicated SmartHomeApp FastAPI REST
 * and WebSocket backend.
 */
export class BackendApiProvider implements SensorDataProvider {
  public readonly mode: DataProviderMode = 'backend_api';

  private readonly apiClient: SmartHomeApiClient;
  private readonly host: string;
  private readonly port: number;
  private ws: SmartHomeWebSocket | null = null;
  private wsState: WebSocketState = 'disconnected';
  private arduinoConnected = false;
  private lastSyncAt: string | null = null;
  private lastError: string | null = null;
  private sensors: Record<SensorName, SensorSnapshot> = { ...EMPTY_SENSORS };
  private listeners = new Set<SensorDataProviderListeners>();

  constructor(host: string, port: number, apiClient?: SmartHomeApiClient) {
    this.host = host;
    this.port = port;
    this.apiClient = apiClient ?? new SmartHomeApiClient(host, port);
  }

  public getApiClient(): SmartHomeApiClient {
    return this.apiClient;
  }

  public async getCurrentReadings(): Promise<NormalizedTelemetryBatch> {
    const [sensorsRes, sysRes, alertsRes, camRes] = await Promise.all([
      this.apiClient.getSensors(),
      this.apiClient.getSystemStatus(),
      this.apiClient.getAlerts(),
      this.apiClient.getCameraStatus(),
    ]);
    this.sensors = sensorsRes.sensors;
    this.arduinoConnected = sysRes.arduino_connected;
    this.lastSyncAt = sensorsRes.timestamp;
    this.lastError = null;
    return {
      sensors: sensorsRes.sensors,
      systemStatus: sysRes,
      camera: camRes,
      newAlerts: alertsRes.alerts,
      motionDetectedEdge: Boolean(sensorsRes.sensors.motion.detected),
      timestamp: sensorsRes.timestamp,
      seq: null,
    };
  }

  public subscribeToUpdates(listeners: SensorDataProviderListeners): () => void {
    this.listeners.add(listeners);
    if (!this.ws) {
      this.ws = new SmartHomeWebSocket(this.host, this.port, {
        onStateChange: (state) => {
          this.wsState = state;
          if (state === 'connected') this.lastError = null;
          this.emitConnection();
        },
        onMessage: (msg) => this.handleWsMessage(msg),
        onError: (reason) => {
          this.lastError = reason;
          this.listeners.forEach((l) => l.onError?.(reason));
        },
      });
      this.ws.connect();
    } else {
      listeners.onConnectionChange(this.getConnectionStatus());
    }

    return () => {
      this.listeners.delete(listeners);
      if (this.listeners.size === 0) {
        this.disconnect();
      }
    };
  }

  public getConnectionStatus(): ProviderConnectionStatus {
    return {
      state: this.wsState,
      sshTunnelActive: false,
      raspberryPiOnline: this.wsState === 'connected',
      arduinoConnected: this.arduinoConnected,
      dataSourceStatus:
        this.wsState === 'connected'
          ? 'connected'
          : this.wsState === 'reconnecting' || this.wsState === 'connecting'
          ? 'connecting'
          : 'disconnected',
      host: this.host,
      port: this.port,
      lastSyncAt: this.lastSyncAt,
      latencyMs: null,
      lastError: this.lastError,
      reconnectAttempt: 0,
      providerMode: this.mode,
    };
  }

  public getCameraStatus(): Promise<CameraStatusResponse> {
    return this.apiClient.getCameraStatus();
  }

  public getHistory(range: TimeRange, sensor?: SensorName): Promise<HistoryResponse> {
    return this.apiClient.getHistory(range, sensor);
  }

  public async getAlerts(): Promise<AlertRecord[]> {
    const res = await this.apiClient.getAlerts();
    return res.alerts;
  }

  public reconnect(): void {
    this.ws?.reconnectNow();
  }

  public disconnect(): void {
    this.ws?.disconnect();
    this.ws = null;
    this.wsState = 'disconnected';
    this.emitConnection();
  }

  private emitConnection(): void {
    const status = this.getConnectionStatus();
    this.listeners.forEach((l) => l.onConnectionChange(status));
  }

  private handleWsMessage(msg: WebSocketIncomingMessage): void {
    if (msg.type === 'initial_state') {
      this.sensors = msg.sensors;
      this.arduinoConnected = msg.arduino_connected;
      this.lastSyncAt = msg.timestamp;
      this.emitConnection();
      return;
    }
    if (msg.type === 'sensor_update') {
      const prev = this.sensors[msg.sensor];
      this.sensors = {
        ...this.sensors,
        [msg.sensor]: {
          ...prev,
          online: msg.online,
          status: msg.status,
          value: msg.value,
          raw_value: msg.raw_value,
          detected: msg.detected,
          unit: msg.unit,
          last_updated: msg.timestamp,
        },
      };
      this.lastSyncAt = msg.timestamp;
      return;
    }
    if (msg.type === 'alert_created' || msg.type === 'alert_updated') {
      this.listeners.forEach((l) => l.onAlert?.(msg.alert));
      return;
    }
    if (msg.type === 'camera_status') {
      this.listeners.forEach((l) => l.onCameraChange?.(msg.camera));
    }
  }
}
