import { PiHubEvent, PiHubState, RaspberryPiConnectionConfig } from '../../types/RaspberryPi';
import {
  AlertThresholdSettings,
  NormalizedTelemetryBatch,
  PiTelemetrySummary,
} from '../../types/Sensor';
import {
  AlertCategory,
  AlertRecord,
  AlertSeverity,
  CameraStatusResponse,
  HistoryPoint,
  HistoryResponse,
  SensorName,
  SensorSnapshot,
  SystemEventRecord,
  SystemStatusResponse,
  TimeRange,
} from '../../types/smarthome';
import { RaspberryPiConnection } from './RaspberryPiConnection';
import {
  mapPiCameraStatus,
  mapPiHubEventToAlert,
  mapPiStateToSnapshots,
  mapPiStateToSystemStatus,
  mapPiStateToTelemetrySummary,
  RollingStatSummary,
  SensorStatsMap,
} from './SensorDataParser';
import { SSHConnectionManager } from './SSHConnectionManager';

const MAX_HISTORY_POINTS = 500;
const MAX_EVENTS = 200;

const RANGE_MS: Record<TimeRange, number> = {
  '1h': 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
};

const EMPTY_SNAPSHOTS: Record<SensorName, SensorSnapshot> = {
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
 * Coordinates Raspberry Pi data retrieval, validation, rolling history,
 * motion event tracking, and deduplicated alert generation.
 * Isolated from UI and replaceable by a dedicated backend later.
 */
export class RaspberryPiService {
  private readonly connection: RaspberryPiConnection;
  private readonly sshManager: SSHConnectionManager;
  private thresholds: AlertThresholdSettings;

  private startedAtMs = Date.now();
  private lastSeq: number | null = null;
  private lastHubTimestamp: string | null = null;
  private lastHubAlertId = 0;
  private lastHubEventId = 0;
  private prevMotionDetected = false;
  private prevArduinoOnline: boolean | null = null;
  private prevDhtMissing = false;

  private sensors: Record<SensorName, SensorSnapshot> = { ...EMPTY_SNAPSHOTS };
  private piTelemetry: PiTelemetrySummary | null = null;
  private cameraStatus: CameraStatusResponse = {
    configured: false,
    status: 'not_connected',
    protocol: 'unconfigured',
    stream_url: null,
    snapshot_url: null,
    last_updated: null,
    message: 'Waiting for Raspberry Pi camera status...',
  };
  private systemStatus: SystemStatusResponse | null = null;

  private tempHistory: HistoryPoint[] = [];
  private humHistory: HistoryPoint[] = [];
  private gasHistory: HistoryPoint[] = [];
  private motionEvents: HistoryPoint[] = [];
  private systemEvents: SystemEventRecord[] = [];
  private alerts: AlertRecord[] = [];
  private alertFingerprints = new Map<string, string>();
  private lastAlertCooldownAt = new Map<string, number>();
  private alertSeqCounter = 0;
  private sysEventSeqCounter = 0;

  constructor(
    config: RaspberryPiConnectionConfig,
    thresholds: AlertThresholdSettings,
    connection?: RaspberryPiConnection,
    sshManager?: SSHConnectionManager
  ) {
    this.thresholds = { ...thresholds };
    this.connection = connection ?? new RaspberryPiConnection(config);
    this.sshManager = sshManager ?? new SSHConnectionManager(config);
  }

  public getConnection(): RaspberryPiConnection {
    return this.connection;
  }

  public getSSHManager(): SSHConnectionManager {
    return this.sshManager;
  }

  public updateConfig(config: RaspberryPiConnectionConfig): void {
    this.connection.updateConfig(config);
    this.sshManager.updateConfig(config);
  }

  public updateThresholds(thresholds: AlertThresholdSettings): void {
    this.thresholds = { ...thresholds };
  }

  public getThresholds(): AlertThresholdSettings {
    return { ...this.thresholds };
  }

  public getAlerts(): AlertRecord[] {
    return [...this.alerts];
  }

  public getCameraStatusSnapshot(): CameraStatusResponse {
    return { ...this.cameraStatus };
  }

  public getLatestSensors(): Record<SensorName, SensorSnapshot> {
    return { ...this.sensors };
  }

  public getLatestSystemStatus(): SystemStatusResponse | null {
    return this.systemStatus ? { ...this.systemStatus } : null;
  }

  public getLatestPiTelemetry(): PiTelemetrySummary | null {
    return this.piTelemetry;
  }

  public markAlertRead(id: string): AlertRecord | null {
    let updated: AlertRecord | null = null;
    this.alerts = this.alerts.map((a) => {
      if (a.id === id) {
        updated = { ...a, is_read: true };
        return updated;
      }
      return a;
    });
    return updated;
  }

  public markAlertResolved(id: string): AlertRecord | null {
    const resolvedAt = new Date().toISOString();
    let updated: AlertRecord | null = null;
    this.alerts = this.alerts.map((a) => {
      if (a.id === id) {
        updated = { ...a, is_resolved: true, resolved_at: resolvedAt };
        return updated;
      }
      return a;
    });
    return updated;
  }

  public markAllAlertsRead(): number {
    let count = 0;
    this.alerts = this.alerts.map((a) => {
      if (!a.is_read) {
        count += 1;
        return { ...a, is_read: true };
      }
      return a;
    });
    return count;
  }

  public async pollOnce(signal?: AbortSignal): Promise<NormalizedTelemetryBatch> {
    const { state, latencyMs } = await this.connection.fetchState(signal);
    const syncIso = state.now || new Date().toISOString();
    const { recovered } = this.sshManager.recordSuccess(latencyMs, syncIso);

    if (recovered) {
      this.recordSystemEvent(
        'pi_connection',
        'raspberry_pi',
        'online',
        'Restored connection to Raspberry Pi hub',
        syncIso
      );
      this.resolveByFingerprint('system:pi_connection_lost', syncIso);
    }

    const seqChanged =
      this.lastSeq === null ||
      (typeof state.link?.seq === 'number' && state.link.seq !== this.lastSeq) ||
      this.lastHubTimestamp !== state.now;

    if (typeof state.link?.seq === 'number') {
      this.lastSeq = state.link.seq;
    }
    this.lastHubTimestamp = state.now;

    const tempStats = this.computeStats(this.tempHistory);
    const humStats = this.computeStats(this.humHistory);
    const gasStats = this.computeStats(this.gasHistory);
    const statsMap: SensorStatsMap = {
      temperature: tempStats,
      humidity: humStats,
      gas: gasStats,
    };

    const snapshots = mapPiStateToSnapshots(state, this.thresholds, statsMap);
    const baseUrl = this.connection.getBaseUrl();
    const apiToken = this.connection.getConfig().apiToken;
    const telemetrySummary = mapPiStateToTelemetrySummary(state, baseUrl, apiToken);
    this.piTelemetry = telemetrySummary;

    if (seqChanged) {
      this.appendSensorHistory(snapshots, syncIso);
      // Recompute min/max/avg after appending fresh point
      snapshots.temperature = {
        ...snapshots.temperature,
        ...this.relabelStats(this.computeStats(this.tempHistory)),
      };
      snapshots.humidity = {
        ...snapshots.humidity,
        ...this.relabelStats(this.computeStats(this.humHistory)),
      };
      snapshots.gas = {
        ...snapshots.gas,
        ...this.relabelStats(this.computeStats(this.gasHistory)),
      };
    }

    this.sensors = snapshots;
    this.cameraStatus = mapPiCameraStatus(state, baseUrl, apiToken);

    const motionNow = Boolean(snapshots.motion.detected);
    const motionDetectedEdge = motionNow && !this.prevMotionDetected;
    this.prevMotionDetected = motionNow;

    if (motionDetectedEdge) {
      this.motionEvents = [
        {
          timestamp: syncIso,
          value: 1,
          raw_value: state.sensors?.pir ?? null,
          detected: true,
          status: snapshots.motion.status,
        },
        ...this.motionEvents,
      ].slice(0, MAX_HISTORY_POINTS);
    }

    const newAlerts: AlertRecord[] = [];
    this.evaluateSensorAlerts(
      state,
      snapshots,
      telemetrySummary,
      motionDetectedEdge,
      syncIso,
      newAlerts
    );

    // Fetch new alerts and persistent audit events from the Pi hub (best-effort)
    try {
      const [hubAlerts, hubEvents] = await Promise.all([
        this.connection.fetchAlerts(this.lastHubAlertId, signal),
        this.connection.fetchEvents(this.lastHubEventId, 100, signal).catch(() => [] as PiHubEvent[]),
      ]);
      this.mergeHubAlerts(hubAlerts, newAlerts);
      this.mergeHubSystemEvents(hubEvents);
    } catch {
      // Hub /api/alerts failure must not invalidate valid /api/state telemetry
    }

    const counts = this.getAlertCounts();
    const uptimeSeconds = Math.max(0, Math.floor((Date.now() - this.startedAtMs) / 1000));
    this.systemStatus = mapPiStateToSystemStatus(state, counts, uptimeSeconds);

    return {
      sensors: this.sensors,
      systemStatus: this.systemStatus,
      camera: this.cameraStatus,
      newAlerts,
      motionDetectedEdge,
      timestamp: syncIso,
      seq: this.lastSeq,
      piTelemetry: telemetrySummary,
    };
  }

  public handleConnectionFailure(errorMessage: string): {
    connectionAlert: AlertRecord | null;
    sensors: Record<SensorName, SensorSnapshot>;
    systemStatus: SystemStatusResponse;
  } {
    const { justLostConnection } = this.sshManager.recordFailure(errorMessage);
    const nowIso = new Date().toISOString();

    if (justLostConnection) {
      this.recordSystemEvent(
        'pi_connection',
        'raspberry_pi',
        'offline',
        `Raspberry Pi connection lost: ${errorMessage}`,
        nowIso
      );
    }

    this.piTelemetry = null;
    this.sensors = {
      temperature: { ...this.sensors.temperature, online: false, status: 'offline' },
      humidity: { ...this.sensors.humidity, online: false, status: 'offline' },
      gas: { ...this.sensors.gas, online: false, status: 'offline' },
      motion: { ...this.sensors.motion, online: false, status: 'offline' },
    };

    const connectionAlert = this.createDeduplicatedAlert({
      alertType: 'raspberry_pi_connection_lost',
      category: 'SYSTEM',
      severity: 'critical',
      title: 'Raspberry Pi Connection Lost',
      description: `Unable to reach Raspberry Pi hub (${this.connection.getBaseUrl()}): ${errorMessage}`,
      sourceSensor: 'raspberry_pi',
      fingerprint: 'system:pi_connection_lost',
      timestamp: nowIso,
      allowWhenUnresolved: false,
    });

    const counts = this.getAlertCounts();
    const uptimeSeconds = Math.max(0, Math.floor((Date.now() - this.startedAtMs) / 1000));
    this.systemStatus = {
      overall_status: 'offline',
      raspberry_pi_online: false,
      arduino_connected: false,
      mode: 'hardware',
      transport: 'serial',
      protocol: 'json+fnv16',
      last_arduino_message: this.systemStatus?.last_arduino_message ?? null,
      active_alerts_count: counts.active,
      critical_alerts_count: counts.critical,
      unread_alerts_count: counts.unread,
      uptime_seconds: uptimeSeconds,
      websocket_clients: 0,
      timestamp: nowIso,
    };

    return {
      connectionAlert,
      sensors: this.sensors,
      systemStatus: this.systemStatus,
    };
  }

  public buildHistoryResponse(range: TimeRange, sensor?: SensorName): HistoryResponse {
    const cutoffMs = Date.now() - RANGE_MS[range];
    const filterRange = <T extends { timestamp: string }>(items: T[]): T[] =>
      items.filter((item) => {
        const t = Date.parse(item.timestamp);
        return Number.isNaN(t) ? true : t >= cutoffMs;
      });

    return {
      range,
      mode: 'hardware',
      temperature:
        !sensor || sensor === 'temperature' ? filterRange(this.tempHistory) : [],
      humidity: !sensor || sensor === 'humidity' ? filterRange(this.humHistory) : [],
      gas: !sensor || sensor === 'gas' ? filterRange(this.gasHistory) : [],
      motion_events:
        !sensor || sensor === 'motion' ? filterRange(this.motionEvents) : [],
      system_events: filterRange(this.systemEvents),
      alerts: filterRange(
        sensor ? this.alerts.filter((a) => a.source_sensor === sensor) : this.alerts
      ),
    };
  }

  private relabelStats(summary: RollingStatSummary): {
    min_value: number | null;
    max_value: number | null;
    avg_value: number | null;
  } {
    return {
      min_value: summary.min,
      max_value: summary.max,
      avg_value: summary.avg,
    };
  }

  private computeStats(points: HistoryPoint[]): RollingStatSummary {
    const nums = points
      .map((p) => p.value)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (nums.length === 0) {
      return { min: null, max: null, avg: null };
    }
    let min = nums[0];
    let max = nums[0];
    let sum = 0;
    for (const v of nums) {
      if (v < min) min = v;
      if (v > max) max = v;
      sum += v;
    }
    return {
      min: Math.round(min * 10) / 10,
      max: Math.round(max * 10) / 10,
      avg: Math.round((sum / nums.length) * 10) / 10,
    };
  }

  private appendSensorHistory(
    snapshots: Record<SensorName, SensorSnapshot>,
    ts: string
  ): void {
    if (snapshots.temperature.online && typeof snapshots.temperature.value === 'number') {
      this.tempHistory = [
        ...this.tempHistory,
        {
          timestamp: ts,
          value: snapshots.temperature.value,
          raw_value: snapshots.temperature.value,
          detected: null,
          status: snapshots.temperature.status,
        },
      ].slice(-MAX_HISTORY_POINTS);
    }

    if (snapshots.humidity.online && typeof snapshots.humidity.value === 'number') {
      this.humHistory = [
        ...this.humHistory,
        {
          timestamp: ts,
          value: snapshots.humidity.value,
          raw_value: snapshots.humidity.value,
          detected: null,
          status: snapshots.humidity.status,
        },
      ].slice(-MAX_HISTORY_POINTS);
    }

    if (snapshots.gas.online && typeof snapshots.gas.raw_value === 'number') {
      this.gasHistory = [
        ...this.gasHistory,
        {
          timestamp: ts,
          value: snapshots.gas.raw_value,
          raw_value: snapshots.gas.raw_value,
          detected: snapshots.gas.detected,
          status: snapshots.gas.status,
        },
      ].slice(-MAX_HISTORY_POINTS);
    }
  }

  private evaluateSensorAlerts(
    state: PiHubState,
    snapshots: Record<SensorName, SensorSnapshot>,
    telemetry: PiTelemetrySummary,
    motionDetectedEdge: boolean,
    ts: string,
    outNewAlerts: AlertRecord[]
  ): void {
    const arduinoOnline = Boolean(state.link?.online);
    if (this.prevArduinoOnline !== arduinoOnline) {
      this.recordSystemEvent(
        'arduino_link',
        'arduino',
        arduinoOnline ? 'online' : 'offline',
        arduinoOnline
          ? 'Arduino serial telemetry online'
          : `Arduino serial link offline${state.link?.error ? `: ${state.link.error}` : ''}`,
        ts
      );
      this.prevArduinoOnline = arduinoOnline;
    }

    if (!arduinoOnline) {
      const alert = this.createDeduplicatedAlert({
        alertType: 'arduino_disconnected',
        category: 'SYSTEM',
        severity: 'warning',
        title: 'Arduino Sensors Disconnected',
        description: state.link?.error
          ? `Arduino serial telemetry unavailable: ${state.link.error}`
          : 'Raspberry Pi hub reports no valid serial frames from Arduino.',
        sourceSensor: 'arduino',
        fingerprint: 'system:arduino_disconnected',
        timestamp: ts,
        allowWhenUnresolved: false,
      });
      if (alert) outNewAlerts.push(alert);
      return;
    }

    this.resolveByFingerprint('system:arduino_disconnected', ts);

    // DHT11 disconnected / returning null
    const dhtMissing =
      snapshots.temperature.value === null || snapshots.humidity.value === null;
    if (dhtMissing && !this.prevDhtMissing) {
      this.recordSystemEvent(
        'sensor_disconnected',
        'dht11',
        'offline',
        'DHT11 temperature/humidity reading unavailable (null)',
        ts
      );
      const alert = this.createDeduplicatedAlert({
        alertType: 'dht_sensor_disconnected',
        category: 'SYSTEM',
        severity: 'warning',
        title: 'Climate Sensor Disconnected',
        description: 'Arduino is online but DHT11 temperature/humidity reading is null.',
        sourceSensor: 'temperature',
        fingerprint: 'system:dht_disconnected',
        timestamp: ts,
        allowWhenUnresolved: false,
      });
      if (alert) outNewAlerts.push(alert);
    } else if (!dhtMissing && this.prevDhtMissing) {
      this.resolveByFingerprint('system:dht_disconnected', ts);
    }
    this.prevDhtMissing = dhtMissing;

    // Gas detection (inverted MQ sensor: lower raw ADC = higher gas concentration)
    const gasSnap = snapshots.gas;
    if (gasSnap.online) {
      if (gasSnap.status === 'critical') {
        const rawText =
          typeof gasSnap.raw_value === 'number'
            ? `Raw ADC reading dropped to ${gasSnap.raw_value.toFixed(0)} (alarm threshold < ${
                state.sensors?.gas_alarm_below ?? this.thresholds.gas_alarm_below
              }).`
            : 'Raspberry Pi hub reported gas emergency.';
        const alert = this.createDeduplicatedAlert({
          alertType: 'gas_detected',
          category: 'CRITICAL',
          severity: 'critical',
          title: 'Gas Detection Alert',
          description: rawText,
          sourceSensor: 'gas',
          fingerprint: 'gas:critical',
          timestamp: ts,
          allowWhenUnresolved: false,
        });
        if (alert) outNewAlerts.push(alert);
      } else if (gasSnap.status === 'warning') {
        const alert = this.createDeduplicatedAlert({
          alertType: 'gas_warning',
          category: 'WARNING',
          severity: 'warning',
          title: 'Elevated Gas Sensor Reading',
          description: `Raw ADC reading (${gasSnap.raw_value?.toFixed(0) ?? '--'}) entered provisional warning zone (< ${this.thresholds.gas_warning_below}).`,
          sourceSensor: 'gas',
          fingerprint: 'gas:warning',
          timestamp: ts,
          allowWhenUnresolved: false,
        });
        if (alert) outNewAlerts.push(alert);
        this.resolveByFingerprint('gas:critical', ts);
      } else {
        this.resolveByFingerprint('gas:critical', ts);
        this.resolveByFingerprint('gas:warning', ts);
      }
    }

    // Temperature (including PR #4 fire/heat alarm >= temp_alarm_above)
    const tempVal = snapshots.temperature.value;
    if (snapshots.temperature.online && typeof tempVal === 'number') {
      if (snapshots.temperature.status === 'critical') {
        const limitText = telemetry.tempAlarmAbove
          ? ` (fire threshold ≥ ${telemetry.tempAlarmAbove.toFixed(0)}°C)`
          : '';
        const alert = this.createDeduplicatedAlert({
          alertType: 'temperature_fire_alarm',
          category: 'CRITICAL',
          severity: 'critical',
          title: 'High Temperature / Fire Alarm',
          description: `Temperature reached ${tempVal.toFixed(1)}°C${limitText}. Heating cut on hub.`,
          sourceSensor: 'temperature',
          fingerprint: 'temperature:fire',
          timestamp: ts,
          allowWhenUnresolved: false,
        });
        if (alert) outNewAlerts.push(alert);
        this.resolveByFingerprint('temperature:high', ts);
      } else if (tempVal > this.thresholds.temp_max) {
        this.resolveByFingerprint('temperature:fire', ts);
        const alert = this.createDeduplicatedAlert({
          alertType: 'temperature_high',
          category: 'WARNING',
          severity: 'warning',
          title: 'High Temperature Warning',
          description: `Temperature reached ${tempVal.toFixed(1)}°C (provisional max ${this.thresholds.temp_max.toFixed(1)}°C).`,
          sourceSensor: 'temperature',
          fingerprint: 'temperature:high',
          timestamp: ts,
          allowWhenUnresolved: false,
        });
        if (alert) outNewAlerts.push(alert);
      } else if (tempVal < this.thresholds.temp_min) {
        this.resolveByFingerprint('temperature:fire', ts);
        const alert = this.createDeduplicatedAlert({
          alertType: 'temperature_low',
          category: 'WARNING',
          severity: 'warning',
          title: 'Low Temperature Warning',
          description: `Temperature dropped to ${tempVal.toFixed(1)}°C (provisional min ${this.thresholds.temp_min.toFixed(1)}°C).`,
          sourceSensor: 'temperature',
          fingerprint: 'temperature:low',
          timestamp: ts,
          allowWhenUnresolved: false,
        });
        if (alert) outNewAlerts.push(alert);
      } else {
        this.resolveByFingerprint('temperature:fire', ts);
        this.resolveByFingerprint('temperature:high', ts);
        this.resolveByFingerprint('temperature:low', ts);
      }
    }

    // Intruder detection from Pi hub (PIR or AI person detection while armed)
    if (telemetry.intruder) {
      const alert = this.createDeduplicatedAlert({
        alertType: 'intruder_detected',
        category: 'CRITICAL',
        severity: 'critical',
        title: 'Intruder Detected',
        description: `Security alert while armed: ${telemetry.intruder.reason}.`,
        sourceSensor: 'security',
        fingerprint: 'security:intruder',
        timestamp: telemetry.intruder.at || ts,
        allowWhenUnresolved: false,
      });
      if (alert) outNewAlerts.push(alert);
    } else {
      this.resolveByFingerprint('security:intruder', ts);
    }

    // Humidity
    const humVal = snapshots.humidity.value;
    if (snapshots.humidity.online && typeof humVal === 'number') {
      if (humVal > this.thresholds.humidity_max) {
        const alert = this.createDeduplicatedAlert({
          alertType: 'humidity_high',
          category: 'WARNING',
          severity: 'warning',
          title: 'High Humidity Warning',
          description: `Humidity reached ${humVal.toFixed(1)}% (provisional max ${this.thresholds.humidity_max.toFixed(1)}%).`,
          sourceSensor: 'humidity',
          fingerprint: 'humidity:high',
          timestamp: ts,
          allowWhenUnresolved: false,
        });
        if (alert) outNewAlerts.push(alert);
      } else if (humVal < this.thresholds.humidity_min) {
        const alert = this.createDeduplicatedAlert({
          alertType: 'humidity_low',
          category: 'WARNING',
          severity: 'warning',
          title: 'Low Humidity Warning',
          description: `Humidity dropped to ${humVal.toFixed(1)}% (provisional min ${this.thresholds.humidity_min.toFixed(1)}%).`,
          sourceSensor: 'humidity',
          fingerprint: 'humidity:low',
          timestamp: ts,
          allowWhenUnresolved: false,
        });
        if (alert) outNewAlerts.push(alert);
      } else {
        this.resolveByFingerprint('humidity:high', ts);
        this.resolveByFingerprint('humidity:low', ts);
      }
    }

    // Motion edge
    if (motionDetectedEdge && this.thresholds.motion_alerts_enabled) {
      const viaPir = telemetry.pirActive;
      const viaCam = telemetry.cameraMotion;
      const viaAi = telemetry.ai.personCount > 0;
      const sources: string[] = [];
      if (viaPir) sources.push('PIR sensor');
      if (viaCam) sources.push('Raspberry Pi camera');
      if (viaAi) sources.push(`AI person detection (${telemetry.ai.personCount})`);
      const sourceText = sources.length > 0 ? sources.join(' + ') : 'Arduino PIR sensor';

      const alert = this.createDeduplicatedAlert({
        alertType: 'motion_detected',
        category: 'MOTION',
        severity: 'info',
        title: viaAi ? 'Person / Motion Detected' : 'Motion Detected',
        description: `Movement detected via ${sourceText}.`,
        sourceSensor: 'motion',
        fingerprint: 'motion:detected',
        timestamp: ts,
        allowWhenUnresolved: true,
      });
      if (alert) outNewAlerts.push(alert);
    }
  }

  private mergeHubSystemEvents(hubEvents: PiHubEvent[]): void {
    const newRecords: SystemEventRecord[] = [];
    for (const ev of hubEvents) {
      if (ev.id > this.lastHubEventId) {
        this.lastHubEventId = ev.id;
      }
      const id = `pi-sys-${ev.id}`;
      if (this.systemEvents.some((existing) => existing.id === id)) {
        continue;
      }
      const lower = ev.msg.toLowerCase();
      const status =
        ev.level === 'alert' || lower.includes('offline') || lower.includes('lost') || lower.includes('unavailable')
          ? 'offline'
          : 'online';
      newRecords.push({
        id,
        event_type: `pi_${ev.kind}`,
        source: ev.kind,
        status,
        message: ev.msg,
        source_mode: 'hardware',
        timestamp: ev.time,
      });
    }
    if (newRecords.length > 0) {
      this.systemEvents = [...newRecords, ...this.systemEvents].slice(0, MAX_EVENTS);
    }
  }

  private mergeHubAlerts(hubEvents: PiHubEvent[], outNewAlerts: AlertRecord[]): void {
    for (const ev of hubEvents) {
      if (ev.id > this.lastHubAlertId) {
        this.lastHubAlertId = ev.id;
      }
      const mapped = mapPiHubEventToAlert(ev);
      if (!mapped) continue;
      if (this.alerts.some((existing) => existing.id === mapped.id)) {
        continue;
      }
      this.alerts = [mapped, ...this.alerts].slice(0, MAX_EVENTS);
      outNewAlerts.push(mapped);
    }
  }

  private createDeduplicatedAlert(params: {
    alertType: string;
    category: AlertCategory;
    severity: AlertSeverity;
    title: string;
    description: string;
    sourceSensor: string;
    fingerprint: string;
    timestamp: string;
    allowWhenUnresolved: boolean;
  }): AlertRecord | null {
    if (!params.allowWhenUnresolved) {
      const existingId = this.alertFingerprints.get(params.fingerprint);
      if (existingId) {
        const active = this.alerts.find((a) => a.id === existingId && !a.is_resolved);
        if (active) return null;
      }
    }

    const nowMs = Date.now();
    const lastFiredMs = this.lastAlertCooldownAt.get(params.fingerprint) ?? 0;
    const cooldownMs = Math.max(5, this.thresholds.cooldown_seconds) * 1000;
    if (nowMs - lastFiredMs < cooldownMs) {
      return null;
    }

    this.alertSeqCounter += 1;
    const alert: AlertRecord = {
      id: `local-${this.alertSeqCounter}-${nowMs}`,
      type: params.alertType,
      category: params.category,
      severity: params.severity,
      title: params.title,
      description: params.description,
      timestamp: params.timestamp,
      source_sensor: params.sourceSensor,
      is_read: false,
      is_resolved: false,
      resolved_at: null,
      source_mode: 'hardware',
    };

    this.alerts = [alert, ...this.alerts].slice(0, MAX_EVENTS);
    this.alertFingerprints.set(params.fingerprint, alert.id);
    this.lastAlertCooldownAt.set(params.fingerprint, nowMs);
    return alert;
  }

  private resolveByFingerprint(fingerprint: string, resolvedAt: string): void {
    const id = this.alertFingerprints.get(fingerprint);
    if (!id) return;
    this.alerts = this.alerts.map((a) =>
      a.id === id && !a.is_resolved ? { ...a, is_resolved: true, resolved_at: resolvedAt } : a
    );
  }

  private recordSystemEvent(
    eventType: string,
    source: string,
    status: string,
    message: string,
    timestamp: string
  ): void {
    this.sysEventSeqCounter += 1;
    const rec: SystemEventRecord = {
      id: `sys-${this.sysEventSeqCounter}-${Date.now()}`,
      event_type: eventType,
      source,
      status,
      message,
      source_mode: 'hardware',
      timestamp,
    };
    this.systemEvents = [rec, ...this.systemEvents].slice(0, MAX_EVENTS);
  }

  private getAlertCounts(): { active: number; critical: number; unread: number } {
    let active = 0;
    let critical = 0;
    let unread = 0;
    for (const a of this.alerts) {
      if (!a.is_resolved) {
        active += 1;
        if (a.severity === 'critical') critical += 1;
      }
      if (!a.is_read) unread += 1;
    }
    return { active, critical, unread };
  }
}
