import {
  PiHubState,
  RaspberryPiConnectionConfig,
  SSHConnectionStatus,
} from '../../types/RaspberryPi';
import {
  AlertThresholdSettings,
  DataProviderMode,
  NormalizedTelemetryBatch,
  ProviderConnectionStatus,
} from '../../types/Sensor';
import {
  AlertRecord,
  CameraStatusResponse,
  HistoryResponse,
  SensorName,
  TimeRange,
} from '../../types/smarthome';
import {
  SensorDataProvider,
  SensorDataProviderListeners,
} from '../providers/SensorDataProvider';
import { RaspberryPiService } from './RaspberryPiService';

/**
 * Real-time polling orchestrator implementing SensorDataProvider for the
 * temporary Raspberry Pi SSH tunnel integration.
 *
 * Uses a non-overlapping asynchronous loop (schedules the next tick only after
 * the current HTTP fetch settles) with controlled exponential backoff on failure
 * and complete timer/AbortController cleanup on disconnect.
 */
export class RealtimeSensorService implements SensorDataProvider {
  public readonly mode: DataProviderMode = 'raspberry_pi_ssh';

  private readonly service: RaspberryPiService;
  private listeners = new Set<SensorDataProviderListeners>();
  private running = false;
  private loopTimer: ReturnType<typeof setTimeout> | null = null;
  private activeAbort: AbortController | null = null;
  private lastArduinoConnected = false;
  private lastCameraSignature = '';

  constructor(
    config: RaspberryPiConnectionConfig,
    thresholds: AlertThresholdSettings,
    service?: RaspberryPiService
  ) {
    this.service = service ?? new RaspberryPiService(config, thresholds);
  }

  public getService(): RaspberryPiService {
    return this.service;
  }

  public updateConfig(config: RaspberryPiConnectionConfig): void {
    this.service.updateConfig(config);
    this.emitConnection();
  }

  public updateThresholds(thresholds: AlertThresholdSettings): void {
    this.service.updateThresholds(thresholds);
  }

  public getSSHStatus(): SSHConnectionStatus {
    return this.service.getSSHManager().getStatus();
  }

  public testConnection(): Promise<{ state: PiHubState; latencyMs: number }> {
    return this.service.getConnection().testConnection();
  }

  public async getCurrentReadings(): Promise<NormalizedTelemetryBatch> {
    const batch = await this.service.pollOnce();
    this.lastArduinoConnected = batch.systemStatus.arduino_connected;
    this.emitConnection();
    return batch;
  }

  public subscribeToUpdates(listeners: SensorDataProviderListeners): () => void {
    this.listeners.add(listeners);
    listeners.onConnectionChange(this.getConnectionStatus());

    if (!this.running) {
      this.startLoop();
    }

    return () => {
      this.listeners.delete(listeners);
      if (this.listeners.size === 0) {
        this.disconnect();
      }
    };
  }

  public getConnectionStatus(): ProviderConnectionStatus {
    return this.service.getSSHManager().getProviderStatus(this.lastArduinoConnected);
  }

  public async getCameraStatus(): Promise<CameraStatusResponse> {
    try {
      const batch = await this.getCurrentReadings();
      return batch.camera;
    } catch {
      return this.service.getCameraStatusSnapshot();
    }
  }

  public async getHistory(range: TimeRange, sensor?: SensorName): Promise<HistoryResponse> {
    return this.service.buildHistoryResponse(range, sensor);
  }

  public async getAlerts(): Promise<AlertRecord[]> {
    return this.service.getAlerts();
  }

  public markAlertRead(id: string): AlertRecord | null {
    return this.service.markAlertRead(id);
  }

  public markAlertResolved(id: string): AlertRecord | null {
    return this.service.markAlertResolved(id);
  }

  public markAllAlertsRead(): number {
    return this.service.markAllAlertsRead();
  }

  public reconnect(): void {
    this.clearTimer();
    this.abortInFlight();
    this.service.getSSHManager().resetBackoff();
    if (this.listeners.size > 0) {
      this.running = true;
      void this.tick(false);
    }
  }

  public disconnect(): void {
    this.running = false;
    this.clearTimer();
    this.abortInFlight();
    this.service.getConnection().abortAll();
    this.service.getSSHManager().markDisconnected();
    this.emitConnection();
  }

  private startLoop(): void {
    this.running = true;
    void this.tick(false);
  }

  private clearTimer(): void {
    if (this.loopTimer) {
      clearTimeout(this.loopTimer);
      this.loopTimer = null;
    }
  }

  private abortInFlight(): void {
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
  }

  private async tick(isRetry: boolean): Promise<void> {
    if (!this.running) return;

    const sshManager = this.service.getSSHManager();
    if (sshManager.getStatus().status !== 'connected') {
      sshManager.markConnecting(isRetry);
      this.emitConnection();
    }

    const controller = new AbortController();
    this.activeAbort = controller;

    let nextDelayMs = sshManager.getConfig().pollIntervalMs;

    try {
      const batch = await this.service.pollOnce(controller.signal);
      if (!this.running) return;

      this.lastArduinoConnected = batch.systemStatus.arduino_connected;
      this.emitConnection();

      this.listeners.forEach((l) => l.onData(batch));

      for (const alert of batch.newAlerts) {
        this.listeners.forEach((l) => l.onAlert?.(alert));
      }

      const camSig = `${batch.camera.configured}:${batch.camera.status}:${batch.camera.message}`;
      if (camSig !== this.lastCameraSignature) {
        this.lastCameraSignature = camSig;
        this.listeners.forEach((l) => l.onCameraChange?.(batch.camera));
      }

      nextDelayMs = Math.max(500, sshManager.getConfig().pollIntervalMs);
    } catch (err: unknown) {
      if (!this.running || controller.signal.aborted) return;

      const msg = err instanceof Error ? err.message : 'Unable to reach Raspberry Pi hub';
      const failure = this.service.handleConnectionFailure(msg);
      this.lastArduinoConnected = false;

      this.emitConnection();
      this.listeners.forEach((l) => {
        l.onError?.(msg);
        if (failure.connectionAlert) {
          l.onAlert?.(failure.connectionAlert);
        }
        l.onData({
          sensors: failure.sensors,
          systemStatus: failure.systemStatus,
          camera: this.service.getCameraStatusSnapshot(),
          newAlerts: failure.connectionAlert ? [failure.connectionAlert] : [],
          motionDetectedEdge: false,
          timestamp: failure.systemStatus.timestamp,
          seq: null,
          piTelemetry: null,
        });
      });

      nextDelayMs = sshManager.computeNextRetryDelayMs();
    } finally {
      if (this.activeAbort === controller) {
        this.activeAbort = null;
      }
      if (this.running) {
        this.clearTimer();
        const nextIsRetry = sshManager.getStatus().status !== 'connected';
        this.loopTimer = setTimeout(() => {
          void this.tick(nextIsRetry);
        }, nextDelayMs);
      }
    }
  }

  private emitConnection(): void {
    const status = this.getConnectionStatus();
    this.listeners.forEach((l) => l.onConnectionChange(status));
  }
}
