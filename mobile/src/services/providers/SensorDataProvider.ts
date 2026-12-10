import {
  AlertRecord,
  CameraStatusResponse,
  DataProviderMode,
  HistoryResponse,
  NormalizedTelemetryBatch,
  ProviderConnectionStatus,
  SensorName,
  TimeRange,
} from '../../types/Sensor';

export interface SensorDataProviderListeners {
  onData: (batch: NormalizedTelemetryBatch) => void;
  onConnectionChange: (status: ProviderConnectionStatus) => void;
  onAlert?: (alert: AlertRecord) => void;
  onCameraChange?: (camera: CameraStatusResponse) => void;
  onError?: (message: string) => void;
}

/**
 * Abstract data provider interface decoupling mobile UI & state management
 * from the underlying transport (temporary Raspberry Pi SSH tunnel vs.
 * future dedicated FastAPI + WebSocket backend).
 */
export interface SensorDataProvider {
  readonly mode: DataProviderMode;
  getCurrentReadings(): Promise<NormalizedTelemetryBatch>;
  subscribeToUpdates(listeners: SensorDataProviderListeners): () => void;
  getConnectionStatus(): ProviderConnectionStatus;
  getCameraStatus(): Promise<CameraStatusResponse>;
  getHistory(range: TimeRange, sensor?: SensorName): Promise<HistoryResponse>;
  getAlerts(): Promise<AlertRecord[]>;
  reconnect(): void;
  disconnect(): void;
}
