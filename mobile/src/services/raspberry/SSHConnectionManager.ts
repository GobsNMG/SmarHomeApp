import {
  RaspberryPiConnectionConfig,
  SSHConnectionStatus,
} from '../../types/RaspberryPi';
import { DataSourceStatus, ProviderConnectionStatus } from '../../types/Sensor';
import { WebSocketState } from '../../types/smarthome';

export type SSHStatusListener = (status: SSHConnectionStatus) => void;

/**
 * Centralized connection manager for the temporary Raspberry Pi SSH tunnel
 * data access layer. Tracks tunnel reachability, latency, automatic retry
 * backoff, connection loss/recovery, and exposes provider-agnostic status.
 */
export class SSHConnectionManager {
  private config: RaspberryPiConnectionConfig;
  private status: SSHConnectionStatus;
  private listeners = new Set<SSHStatusListener>();

  constructor(config: RaspberryPiConnectionConfig) {
    this.config = { ...config };
    this.status = {
      status: 'disconnected',
      tunnelEndpoint: this.formatTunnelEndpoint(config),
      piSshTarget: this.formatSshTarget(config),
      lastConnectedAt: null,
      lastSyncAt: null,
      latencyMs: null,
      reconnectAttempt: 0,
      consecutiveFailures: 0,
      lastError: null,
    };
  }

  private formatTunnelEndpoint(cfg: RaspberryPiConnectionConfig): string {
    const host = cfg.useSshTunnel ? cfg.tunnelHost.trim() : cfg.piSshHost.trim();
    return `http://${host}:${cfg.tunnelPort}`;
  }

  private formatSshTarget(cfg: RaspberryPiConnectionConfig): string {
    return `${cfg.piSshUser.trim()}@${cfg.piSshHost.trim()}:${cfg.piSshPort}`;
  }

  public updateConfig(config: RaspberryPiConnectionConfig): void {
    this.config = { ...config };
    this.status = {
      ...this.status,
      tunnelEndpoint: this.formatTunnelEndpoint(config),
      piSshTarget: this.formatSshTarget(config),
    };
    this.emit();
  }

  public getConfig(): RaspberryPiConnectionConfig {
    return { ...this.config };
  }

  public getStatus(): SSHConnectionStatus {
    return { ...this.status };
  }

  public markConnecting(isRetry: boolean): void {
    this.status = {
      ...this.status,
      status: isRetry ? 'reconnecting' : 'connecting',
    };
    this.emit();
  }

  public recordSuccess(latencyMs: number, syncIso: string): { recovered: boolean } {
    const wasDown =
      this.status.consecutiveFailures > 0 ||
      this.status.status === 'reconnecting' ||
      this.status.status === 'error';

    this.status = {
      ...this.status,
      status: 'connected',
      lastConnectedAt: this.status.lastConnectedAt ?? syncIso,
      lastSyncAt: syncIso,
      latencyMs,
      reconnectAttempt: 0,
      consecutiveFailures: 0,
      lastError: null,
    };
    this.emit();
    return { recovered: wasDown };
  }

  public recordFailure(errorMessage: string): {
    justLostConnection: boolean;
    consecutiveFailures: number;
  } {
    const prevWasConnected = this.status.status === 'connected';
    const consecutiveFailures = this.status.consecutiveFailures + 1;
    const reconnectAttempt = this.status.reconnectAttempt + 1;

    this.status = {
      ...this.status,
      status: 'reconnecting',
      reconnectAttempt,
      consecutiveFailures,
      lastError: errorMessage,
    };
    this.emit();

    return {
      justLostConnection: prevWasConnected || consecutiveFailures === 1,
      consecutiveFailures,
    };
  }

  public markDisconnected(): void {
    this.status = {
      ...this.status,
      status: 'disconnected',
      reconnectAttempt: 0,
    };
    this.emit();
  }

  public resetBackoff(): void {
    this.status = {
      ...this.status,
      reconnectAttempt: 0,
      consecutiveFailures: 0,
      lastError: null,
    };
    this.emit();
  }

  public computeNextRetryDelayMs(): number {
    const base = Math.max(1000, this.config.pollIntervalMs);
    const maxDelay = Math.max(base, this.config.maxReconnectDelayMs);
    const exponent = Math.min(6, Math.max(0, this.status.reconnectAttempt - 1));
    return Math.min(maxDelay, Math.round(base * Math.pow(1.5, exponent)));
  }

  public getProviderStatus(arduinoConnected: boolean): ProviderConnectionStatus {
    const targetHost = this.config.useSshTunnel
      ? this.config.tunnelHost.trim()
      : this.config.piSshHost.trim();

    let state: WebSocketState = 'disconnected';
    let dataSourceStatus: DataSourceStatus = 'disconnected';

    if (this.status.status === 'connected') {
      state = 'connected';
      dataSourceStatus = arduinoConnected ? 'connected' : 'degraded';
    } else if (this.status.status === 'connecting') {
      state = 'connecting';
      dataSourceStatus = 'connecting';
    } else if (this.status.status === 'reconnecting') {
      state = 'reconnecting';
      dataSourceStatus = 'disconnected';
    }

    return {
      state,
      sshTunnelActive: this.config.useSshTunnel && this.status.status === 'connected',
      raspberryPiOnline: this.status.status === 'connected',
      arduinoConnected,
      dataSourceStatus,
      host: targetHost,
      port: this.config.tunnelPort,
      lastSyncAt: this.status.lastSyncAt,
      latencyMs: this.status.latencyMs,
      lastError: this.status.lastError,
      reconnectAttempt: this.status.reconnectAttempt,
      providerMode: 'raspberry_pi_ssh',
    };
  }

  public subscribe(listener: SSHStatusListener): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snapshot = this.getStatus();
    this.listeners.forEach((listener) => listener(snapshot));
  }
}
