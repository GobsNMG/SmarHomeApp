import {
  AlertRecord,
  AlertsListResponse,
  CameraStatusResponse,
  HealthResponse,
  HistoryResponse,
  MockScenario,
  RuntimeSettings,
  SensorDetailResponse,
  SensorName,
  SensorsCollectionResponse,
  SystemStatusResponse,
  TimeRange,
} from '../types/smarthome';

export class ApiError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export class SmartHomeApiClient {
  private baseUrl: string;
  private timeoutMs: number;

  constructor(ip: string, port: number, timeoutMs = 6000) {
    this.baseUrl = `http://${ip}:${port}`;
    this.timeoutMs = timeoutMs;
  }

  public setServer(ip: string, port: number): void {
    this.baseUrl = `http://${ip}:${port}`;
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(init?.headers ?? {}),
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        let detail = `HTTP ${response.status}`;
        try {
          const errJson = await response.json();
          if (errJson?.detail) detail = String(errJson.detail);
        } catch {
          // ignore non-json error bodies
        }
        throw new ApiError(detail, response.status);
      }

      return (await response.json()) as T;
    } catch (err: unknown) {
      if (err instanceof ApiError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ApiError(`Request timed out after ${this.timeoutMs}ms`);
      }
      throw new ApiError(
        err instanceof Error ? err.message : 'Unable to reach Smart Home server'
      );
    } finally {
      clearTimeout(timer);
    }
  }

  public async getHealth(): Promise<{ health: HealthResponse; latencyMs: number }> {
    const start = Date.now();
    const health = await this.request<HealthResponse>('/api/health');
    return { health, latencyMs: Date.now() - start };
  }

  public getSensors(): Promise<SensorsCollectionResponse> {
    return this.request<SensorsCollectionResponse>('/api/sensors');
  }

  public getSensorDetail(sensor: SensorName): Promise<SensorDetailResponse> {
    return this.request<SensorDetailResponse>(`/api/sensors/${sensor}`);
  }

  public getAlerts(params?: {
    severity?: string;
    category?: string;
    sensor?: string;
    resolved?: boolean;
    unreadOnly?: boolean;
  }): Promise<AlertsListResponse> {
    const query = new URLSearchParams();
    if (params?.severity) query.set('severity', params.severity);
    if (params?.category) query.set('category', params.category);
    if (params?.sensor) query.set('sensor', params.sensor);
    if (params?.resolved !== undefined) query.set('resolved', String(params.resolved));
    if (params?.unreadOnly) query.set('unread_only', 'true');
    const qs = query.toString();
    return this.request<AlertsListResponse>(`/api/alerts${qs ? `?${qs}` : ''}`);
  }

  public markAlertRead(id: string): Promise<{ success: boolean; alert: AlertRecord }> {
    return this.request(`/api/alerts/${id}/read`, { method: 'POST' });
  }

  public markAlertResolved(id: string): Promise<{ success: boolean; alert: AlertRecord }> {
    return this.request(`/api/alerts/${id}/resolve`, { method: 'POST' });
  }

  public markAllAlertsRead(): Promise<{ success: boolean; updated: number }> {
    return this.request('/api/alerts/read-all', { method: 'POST' });
  }

  public getHistory(range: TimeRange, sensor?: SensorName): Promise<HistoryResponse> {
    const query = new URLSearchParams({ range });
    if (sensor) query.set('sensor', sensor);
    return this.request<HistoryResponse>(`/api/history?${query.toString()}`);
  }

  public getSystemStatus(): Promise<SystemStatusResponse> {
    return this.request<SystemStatusResponse>('/api/system/status');
  }

  public getCameraStatus(): Promise<CameraStatusResponse> {
    return this.request<CameraStatusResponse>('/api/camera/status');
  }

  public checkCamera(): Promise<CameraStatusResponse> {
    return this.request<CameraStatusResponse>('/api/camera/check', { method: 'POST' });
  }

  public getSettings(): Promise<RuntimeSettings> {
    return this.request<RuntimeSettings>('/api/settings');
  }

  public updateSettings(payload: Partial<RuntimeSettings>): Promise<RuntimeSettings> {
    return this.request<RuntimeSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  public registerPushToken(token: string, platform: string): Promise<{ success: boolean }> {
    return this.request('/api/notifications/register', {
      method: 'POST',
      body: JSON.stringify({ token, platform }),
    });
  }

  public triggerMockEvent(scenario: MockScenario): Promise<{ success: boolean; scenario: string }> {
    return this.request('/api/system/mock/trigger', {
      method: 'POST',
      body: JSON.stringify({ scenario }),
    });
  }
}
