import {
  PiHubEvent,
  PiHubState,
  RaspberryPiConnectionConfig,
} from '../../types/RaspberryPi';
import {
  buildPiSnapshotUrl,
  parsePiEventsPayload,
  parsePiStatePayload,
} from './SensorDataParser';

export class RaspberryPiConnectionError extends Error {
  public readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'RaspberryPiConnectionError';
    this.status = status;
  }
}

/**
 * Low-level HTTP transport talking to the HackAtlonACIEE Go hub on the
 * Raspberry Pi (via local SSH port-forward tunnel during development, or
 * direct LAN when authorized). Never stores or handles SSH passwords.
 */
export class RaspberryPiConnection {
  private config: RaspberryPiConnectionConfig;
  private activeControllers = new Set<AbortController>();

  constructor(config: RaspberryPiConnectionConfig) {
    this.config = { ...config };
  }

  public updateConfig(config: RaspberryPiConnectionConfig): void {
    this.config = { ...config };
  }

  public getConfig(): RaspberryPiConnectionConfig {
    return { ...this.config };
  }

  public getTargetHost(): string {
    return this.config.useSshTunnel
      ? this.config.tunnelHost.trim()
      : this.config.piSshHost.trim();
  }

  public getBaseUrl(): string {
    return `http://${this.getTargetHost()}:${this.config.tunnelPort}`;
  }

  public getCameraSnapshotUrl(cacheBust?: number): string {
    const params = new URLSearchParams();
    if (this.config.apiToken.trim()) {
      params.set('token', this.config.apiToken.trim());
    }
    if (cacheBust !== undefined) {
      params.set('t', String(cacheBust));
    }
    const qs = params.toString();
    return `${this.getBaseUrl()}/api/camera.jpg${qs ? `?${qs}` : ''}`;
  }

  public getCameraStreamUrl(): string {
    const token = this.config.apiToken.trim();
    return token
      ? `${this.getBaseUrl()}/api/camera.mjpg?token=${encodeURIComponent(token)}`
      : `${this.getBaseUrl()}/api/camera.mjpg`;
  }

  public getSnapshotUrl(snapshotName: string | undefined | null): string | null {
    return buildPiSnapshotUrl(this.getBaseUrl(), snapshotName, this.config.apiToken);
  }

  public abortAll(): void {
    this.activeControllers.forEach((ctrl) => ctrl.abort());
    this.activeControllers.clear();
  }

  private async requestJson<T>(path: string, externalSignal?: AbortSignal): Promise<T> {
    const controller = new AbortController();
    this.activeControllers.add(controller);

    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const timeoutMs = Math.max(1000, this.config.requestTimeoutMs);
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      const token = this.config.apiToken.trim();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const response = await fetch(`${this.getBaseUrl()}${path}`, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new RaspberryPiConnectionError(
          response.status === 401
            ? 'Unauthorized (401): provide the Raspberry Pi API token from data/api_token in Settings.'
            : `Raspberry Pi hub returned HTTP ${response.status}`,
          response.status
        );
      }

      return (await response.json()) as T;
    } catch (err: unknown) {
      if (err instanceof RaspberryPiConnectionError) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new RaspberryPiConnectionError(
          `Raspberry Pi request timed out after ${timeoutMs}ms`
        );
      }
      throw new RaspberryPiConnectionError(
        err instanceof Error ? err.message : 'Unable to reach Raspberry Pi hub'
      );
    } finally {
      clearTimeout(timer);
      this.activeControllers.delete(controller);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  public async fetchState(
    signal?: AbortSignal
  ): Promise<{ state: PiHubState; latencyMs: number }> {
    const started = Date.now();
    const raw = await this.requestJson<unknown>('/api/state', signal);
    const state = parsePiStatePayload(raw);
    return { state, latencyMs: Date.now() - started };
  }

  public async fetchEvents(
    sinceId = 0,
    limit = 100,
    signal?: AbortSignal
  ): Promise<PiHubEvent[]> {
    const raw = await this.requestJson<unknown>(
      `/api/events?since=${encodeURIComponent(String(sinceId))}&limit=${encodeURIComponent(
        String(limit)
      )}`,
      signal
    );
    return parsePiEventsPayload(raw);
  }

  public async fetchAlerts(
    sinceId = 0,
    signal?: AbortSignal
  ): Promise<PiHubEvent[]> {
    const raw = await this.requestJson<unknown>(
      `/api/alerts?since=${encodeURIComponent(String(sinceId))}`,
      signal
    );
    return parsePiEventsPayload(raw);
  }

  public testConnection(): Promise<{ state: PiHubState; latencyMs: number }> {
    return this.fetchState();
  }
}
