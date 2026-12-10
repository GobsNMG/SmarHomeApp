import {
  AlertRecord,
  CameraStatusResponse,
  HistoryPoint,
  HistoryResponse,
  SensorName,
  SensorSnapshot,
  SystemStatusResponse,
  TimeRange,
} from '../types/smarthome';

/**
 * Centralized standalone local fallback service.
 * Only used if the user explicitly enables Offline Demo Mode when no Raspberry Pi backend is reachable.
 * Never mixed with real backend data.
 */
export class LocalMockDataService {
  private temp = 23.1;
  private humidity = 47.0;
  private gasRaw = 142;

  public nextTick(): Record<SensorName, SensorSnapshot> {
    const now = new Date().toISOString();
    this.temp = Number((this.temp + (Math.random() - 0.5) * 0.4).toFixed(1));
    this.humidity = Number((this.humidity + (Math.random() - 0.5) * 0.8).toFixed(1));
    this.gasRaw = Math.max(100, Math.round(this.gasRaw + (Math.random() - 0.5) * 10));
    const motion = Math.random() < 0.1;

    return {
      temperature: {
        sensor: 'temperature',
        online: true,
        status: 'normal',
        value: this.temp,
        raw_value: null,
        detected: null,
        unit: 'C',
        last_updated: now,
        min_value: 20.4,
        max_value: 25.6,
        avg_value: 22.9,
        source_mode: 'mock',
      },
      humidity: {
        sensor: 'humidity',
        online: true,
        status: 'normal',
        value: this.humidity,
        raw_value: null,
        detected: null,
        unit: '%',
        last_updated: now,
        min_value: 41.0,
        max_value: 54.0,
        avg_value: 46.8,
        source_mode: 'mock',
      },
      gas: {
        sensor: 'gas',
        online: true,
        status: 'normal',
        value: this.gasRaw,
        raw_value: this.gasRaw,
        detected: false,
        unit: 'raw',
        last_updated: now,
        min_value: 118,
        max_value: 185,
        avg_value: 145,
        source_mode: 'mock',
      },
      motion: {
        sensor: 'motion',
        online: true,
        status: 'normal',
        value: motion,
        raw_value: null,
        detected: motion,
        unit: 'state',
        last_updated: now,
        min_value: null,
        max_value: null,
        avg_value: null,
        source_mode: 'mock',
      },
    };
  }

  public getSystemStatus(): SystemStatusResponse {
    return {
      overall_status: 'normal',
      raspberry_pi_online: false,
      arduino_connected: true,
      mode: 'mock',
      transport: 'local_fallback',
      protocol: 'json',
      last_arduino_message: new Date().toISOString(),
      active_alerts_count: 0,
      critical_alerts_count: 0,
      unread_alerts_count: 0,
      uptime_seconds: 0,
      websocket_clients: 0,
      timestamp: new Date().toISOString(),
    };
  }

  public getCameraStatus(): CameraStatusResponse {
    return {
      configured: false,
      status: 'not_connected',
      protocol: 'unconfigured',
      stream_url: null,
      snapshot_url: null,
      last_updated: null,
      message: 'Camera is not connected.',
    };
  }

  public getHistory(range: TimeRange): HistoryResponse {
    const now = Date.now();
    const spanMs =
      range === '1h'
        ? 3600_000
        : range === '24h'
        ? 86400_000
        : range === '7d'
        ? 7 * 86400_000
        : 30 * 86400_000;
    const count = 30;
    const temp: HistoryPoint[] = [];
    const hum: HistoryPoint[] = [];
    const gas: HistoryPoint[] = [];
    for (let i = 0; i < count; i++) {
      const ts = new Date(now - spanMs + (spanMs * i) / (count - 1)).toISOString();
      temp.push({
        timestamp: ts,
        value: Number((22.5 + Math.sin(i * 0.4) * 1.8).toFixed(1)),
        raw_value: null,
        detected: null,
        status: 'normal',
      });
      hum.push({
        timestamp: ts,
        value: Number((47.0 - Math.sin(i * 0.4) * 4.5).toFixed(1)),
        raw_value: null,
        detected: null,
        status: 'normal',
      });
      const g = Math.round(145 + Math.cos(i * 0.5) * 18);
      gas.push({
        timestamp: ts,
        value: g,
        raw_value: g,
        detected: false,
        status: 'normal',
      });
    }
    return {
      range,
      mode: 'mock',
      temperature: temp,
      humidity: hum,
      gas,
      motion_events: [],
      system_events: [],
      alerts: [] as AlertRecord[],
    };
  }
}

export const localMockDataService = new LocalMockDataService();
