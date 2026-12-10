import { PiAIStatus, PiHubEvent, PiHubState } from '../../types/RaspberryPi';
import {
  AlertThresholdSettings,
  PiAITelemetry,
  PiPersonDetectionBox,
  PiTelemetrySummary,
} from '../../types/Sensor';
import {
  AlertCategory,
  AlertRecord,
  AlertSeverity,
  CameraStatusResponse,
  OverallHomeStatus,
  SensorName,
  SensorSnapshot,
  SensorStatus,
  SystemStatusResponse,
} from '../../types/smarthome';

export interface RollingStatSummary {
  min: number | null;
  max: number | null;
  avg: number | null;
}

export type SensorStatsMap = Record<'temperature' | 'humidity' | 'gas', RollingStatSummary>;

export class PiPayloadParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PiPayloadParseError';
  }
}

const SNAPSHOT_NAME_REGEX = /^[0-9]{8}-[0-9]{6}\.[0-9]{3}-[a-z-]+\.jpg$/;
const AI_FRESH_MAX_AGE_MS = 2500;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function buildPiSnapshotUrl(
  baseUrl: string,
  snapshotName: string | undefined | null,
  apiToken: string
): string | null {
  if (!snapshotName || typeof snapshotName !== 'string') return null;
  const trimmed = snapshotName.trim();
  if (!SNAPSHOT_NAME_REGEX.test(trimmed)) return null;
  const token = apiToken.trim();
  const suffix = token ? `?token=${encodeURIComponent(token)}` : '';
  return `${baseUrl}/api/snapshots/${trimmed}${suffix}`;
}

export function validateTemperature(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  // DHT11 / ambient sensor physical sanity bounds
  if (val < -40 || val > 85) return null;
  return Math.round(val * 10) / 10;
}

export function validateHumidity(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  if (val < 0 || val > 100) return null;
  return Math.round(val * 10) / 10;
}

export function validateGasRaw(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  if (val < 0 || val > 4095) return null;
  return Math.round(val);
}

export function parsePiStatePayload(raw: unknown): PiHubState {
  if (!isPlainObject(raw)) {
    throw new PiPayloadParseError('Raspberry Pi /api/state payload must be a JSON object.');
  }
  if (!isPlainObject(raw.link)) {
    throw new PiPayloadParseError('Missing "link" object in Raspberry Pi state payload.');
  }
  if (!isPlainObject(raw.security)) {
    throw new PiPayloadParseError('Missing "security" object in Raspberry Pi state payload.');
  }
  if (!isPlainObject(raw.camera)) {
    throw new PiPayloadParseError('Missing "camera" object in Raspberry Pi state payload.');
  }
  if (typeof raw.now !== 'string' || !raw.now) {
    throw new PiPayloadParseError('Missing "now" timestamp in Raspberry Pi state payload.');
  }

  return raw as unknown as PiHubState;
}

export function parsePiEventsPayload(raw: unknown): PiHubEvent[] {
  if (!Array.isArray(raw)) {
    throw new PiPayloadParseError('Raspberry Pi events payload must be an array.');
  }
  return raw.filter(
    (item): item is PiHubEvent =>
      isPlainObject(item) &&
      typeof item.id === 'number' &&
      typeof item.time === 'string' &&
      typeof item.level === 'string' &&
      typeof item.kind === 'string' &&
      typeof item.msg === 'string'
  );
}

export function parsePiAIStatus(rawAI: PiAIStatus | undefined | null): PiAITelemetry {
  if (!rawAI || !isPlainObject(rawAI)) {
    return {
      enabled: false,
      ready: false,
      active: false,
      looking: false,
      fresh: false,
      model: null,
      error: null,
      inferMs: 0,
      ageMs: -1,
      persons: [],
      personCount: 0,
      movingPersonCount: 0,
    };
  }

  const ok = Boolean(rawAI.ok);
  const ageMs = typeof rawAI.age_ms === 'number' && Number.isFinite(rawAI.age_ms) ? rawAI.age_ms : -1;
  const fresh = ok && ageMs >= 0 && ageMs < AI_FRESH_MAX_AGE_MS;
  const ready = Boolean(rawAI.ready);
  const active = Boolean(rawAI.active);
  const looking = ready && active && ok;

  const validPersons: PiPersonDetectionBox[] =
    fresh && Array.isArray(rawAI.persons)
      ? rawAI.persons.filter(
          (p): p is PiPersonDetectionBox =>
            isPlainObject(p) &&
            typeof p.x === 'number' &&
            Number.isFinite(p.x) &&
            p.x >= 0 &&
            p.x <= 1 &&
            typeof p.y === 'number' &&
            Number.isFinite(p.y) &&
            p.y >= 0 &&
            p.y <= 1 &&
            typeof p.w === 'number' &&
            Number.isFinite(p.w) &&
            p.w > 0 &&
            p.w <= 1 &&
            typeof p.h === 'number' &&
            Number.isFinite(p.h) &&
            p.h > 0 &&
            p.h <= 1 &&
            typeof p.score === 'number' &&
            Number.isFinite(p.score) &&
            p.score >= 0 &&
            p.score <= 1 &&
            typeof p.moving === 'boolean'
        )
      : [];

  return {
    enabled: Boolean(rawAI.enabled),
    ready,
    active,
    looking,
    fresh,
    model: typeof rawAI.model === 'string' && rawAI.model ? rawAI.model : null,
    error: typeof rawAI.error === 'string' && rawAI.error ? rawAI.error : null,
    inferMs:
      typeof rawAI.infer_ms === 'number' && Number.isFinite(rawAI.infer_ms)
        ? Math.max(0, Math.round(rawAI.infer_ms))
        : 0,
    ageMs,
    persons: validPersons,
    personCount: validPersons.length,
    movingPersonCount: validPersons.filter((p) => p.moving).length,
  };
}

export function evaluateTemperatureStatus(
  tempVal: number | null,
  tempLevel: string | undefined,
  heatAlarm: boolean,
  tempAlarmAbove: number | undefined,
  thresholds: AlertThresholdSettings
): SensorStatus {
  if (tempVal === null) return 'offline';
  const fireLimit =
    typeof tempAlarmAbove === 'number' && Number.isFinite(tempAlarmAbove) && tempAlarmAbove > 0
      ? tempAlarmAbove
      : 0;
  if (heatAlarm || tempLevel === 'alarm' || (fireLimit > 0 && tempVal >= fireLimit)) {
    return 'critical';
  }
  if (tempVal > thresholds.temp_max || tempVal < thresholds.temp_min) {
    return 'warning';
  }
  return 'normal';
}

/**
 * Evaluates MQ gas sensor status from HackAtlonACIEE hardware readings.
 * In sketch_dec9a.ino, clean air reads ~1017 and gas presence drops the raw
 * ADC reading below GAS_EMERGENCY_RAW (100). Never fabricates ppm values.
 */
export function evaluateGasStatus(
  gasRaw: number | null,
  gasLevel: string | undefined,
  gasEmergency: boolean,
  alarmBelow: number,
  warningBelow: number
): { status: SensorStatus; detected: boolean } {
  const emergency =
    gasEmergency ||
    gasLevel === 'emergency' ||
    (gasRaw !== null && alarmBelow > 0 && gasRaw < alarmBelow);

  if (emergency) {
    return { status: 'critical', detected: true };
  }

  if (gasRaw !== null && warningBelow > alarmBelow && gasRaw < warningBelow) {
    return { status: 'warning', detected: false };
  }

  return { status: 'normal', detected: false };
}

export function mapPiStateToSnapshots(
  state: PiHubState,
  thresholds: AlertThresholdSettings,
  stats: SensorStatsMap
): Record<SensorName, SensorSnapshot> {
  const ts = state.now || new Date().toISOString();
  const arduinoOnline = Boolean(state.link?.online);
  const rawSensors = state.sensors;

  const tempVal = rawSensors ? validateTemperature(rawSensors.t) : null;
  const humVal = rawSensors ? validateHumidity(rawSensors.h) : null;
  const gasRaw = rawSensors ? validateGasRaw(rawSensors.gas) : null;
  const pirDetected = rawSensors ? rawSensors.pir === 1 : null;
  const camMotion = Boolean(state.camera?.enabled && state.camera?.ok && state.camera?.motion);
  const aiTelemetry = parsePiAIStatus(state.ai);
  const aiPersonDetected = aiTelemetry.personCount > 0;

  const tempOnline = arduinoOnline && tempVal !== null;
  const humOnline = arduinoOnline && humVal !== null;
  const gasOnline = arduinoOnline && gasRaw !== null;
  const motionOnline =
    arduinoOnline || Boolean(state.camera?.enabled && state.camera?.ok) || aiTelemetry.looking;

  const tempStatus: SensorStatus = !tempOnline
    ? 'offline'
    : evaluateTemperatureStatus(
        tempVal,
        rawSensors?.temp_level,
        Boolean(state.security?.heat_alarm),
        rawSensors?.temp_alarm_above,
        thresholds
      );

  const humStatus: SensorStatus = !humOnline
    ? 'offline'
    : humVal > thresholds.humidity_max || humVal < thresholds.humidity_min
    ? 'warning'
    : 'normal';

  const effectiveGasAlarmBelow =
    rawSensors && typeof rawSensors.gas_alarm_below === 'number' && rawSensors.gas_alarm_below > 0
      ? rawSensors.gas_alarm_below
      : thresholds.gas_alarm_below;

  const gasEval = gasOnline
    ? evaluateGasStatus(
        gasRaw,
        rawSensors?.gas_level,
        Boolean(state.security?.gas_emergency),
        effectiveGasAlarmBelow,
        thresholds.gas_warning_below
      )
    : { status: 'offline' as SensorStatus, detected: false };

  const motionActive = Boolean(pirDetected) || camMotion || aiPersonDetected;
  const motionStatus: SensorStatus = !motionOnline
    ? 'offline'
    : state.security?.intruder
    ? 'critical'
    : motionActive
    ? 'warning'
    : 'normal';

  return {
    temperature: {
      sensor: 'temperature',
      online: tempOnline,
      status: tempStatus,
      value: tempVal,
      raw_value: tempVal,
      detected: null,
      unit: 'C',
      last_updated: tempOnline ? ts : null,
      min_value: stats.temperature.min,
      max_value: stats.temperature.max,
      avg_value: stats.temperature.avg,
      source_mode: 'hardware',
    },
    humidity: {
      sensor: 'humidity',
      online: humOnline,
      status: humStatus,
      value: humVal,
      raw_value: humVal,
      detected: null,
      unit: '%',
      last_updated: humOnline ? ts : null,
      min_value: stats.humidity.min,
      max_value: stats.humidity.max,
      avg_value: stats.humidity.avg,
      source_mode: 'hardware',
    },
    gas: {
      sensor: 'gas',
      online: gasOnline,
      status: gasEval.status,
      value: gasRaw,
      raw_value: gasRaw,
      detected: gasOnline ? gasEval.detected : null,
      unit: 'raw',
      last_updated: gasOnline ? ts : null,
      min_value: stats.gas.min,
      max_value: stats.gas.max,
      avg_value: stats.gas.avg,
      source_mode: 'hardware',
    },
    motion: {
      sensor: 'motion',
      online: motionOnline,
      status: motionStatus,
      value: motionOnline ? motionActive : null,
      raw_value: rawSensors ? rawSensors.pir : null,
      detected: motionOnline ? motionActive : null,
      unit: 'state',
      last_updated: motionOnline ? ts : null,
      min_value: null,
      max_value: null,
      avg_value: null,
      source_mode: 'hardware',
    },
  };
}

export function mapPiCameraStatus(
  state: PiHubState,
  baseUrl: string,
  apiToken: string
): CameraStatusResponse {
  const cam = state.camera;
  if (!cam || !cam.enabled) {
    return {
      configured: false,
      status: 'not_connected',
      protocol: 'unconfigured',
      stream_url: null,
      snapshot_url: null,
      last_updated: null,
      message: 'Raspberry Pi camera module is disabled on the hub.',
    };
  }

  const tokenSuffix = apiToken.trim()
    ? `?token=${encodeURIComponent(apiToken.trim())}`
    : '';
  const snapshotUrl = `${baseUrl}/api/camera.jpg${tokenSuffix}`;
  const streamUrl = `${baseUrl}/api/camera.mjpg${tokenSuffix}`;

  if (!cam.ok) {
    return {
      configured: true,
      status: 'error',
      protocol: 'mjpeg_snapshot',
      stream_url: streamUrl,
      snapshot_url: snapshotUrl,
      last_updated: null,
      message: cam.error
        ? `Camera unavailable: ${cam.error}`
        : 'Waiting for camera frames from Raspberry Pi.',
    };
  }

  const ai = parsePiAIStatus(state.ai);
  const aiSuffix =
    ai.looking && ai.personCount > 0
      ? ` • ${ai.personCount} ${ai.personCount === 1 ? 'person' : 'people'}`
      : '';

  return {
    configured: true,
    status: 'online',
    protocol: 'mjpeg_snapshot',
    stream_url: streamUrl,
    snapshot_url: snapshotUrl,
    last_updated: state.now || new Date().toISOString(),
    message: `Live Pi camera (${cam.fps.toFixed(1)} fps${cam.motion ? ' • MOTION' : ''}${aiSuffix})`,
  };
}

export function mapPiHubEventToAlert(ev: PiHubEvent): AlertRecord | null {
  if (ev.level !== 'alert' && ev.level !== 'warn') {
    return null;
  }

  let category: AlertCategory = 'SYSTEM';
  let severity: AlertSeverity = ev.level === 'alert' ? 'critical' : 'warning';
  let sourceSensor = 'raspberry_pi';
  let title = 'Raspberry Pi Event';

  if (ev.kind === 'gas') {
    category = ev.level === 'alert' ? 'CRITICAL' : 'WARNING';
    sourceSensor = 'gas';
    title = ev.level === 'alert' ? 'Gas Emergency (Pi Hub)' : 'Gas Notice (Pi Hub)';
  } else if (ev.kind === 'fire') {
    category = ev.level === 'alert' ? 'CRITICAL' : 'WARNING';
    sourceSensor = 'temperature';
    title =
      ev.level === 'alert'
        ? 'Fire / High Temperature Alarm (Pi Hub)'
        : 'High Temperature Notice (Pi Hub)';
  } else if (ev.kind === 'security') {
    category = ev.level === 'alert' ? 'CRITICAL' : 'WARNING';
    const lower = ev.msg.toLowerCase();
    sourceSensor = lower.includes('pir') || lower.includes('motion') ? 'motion' : 'security';
    title = ev.level === 'alert' ? 'Security Alert (Pi Hub)' : 'Security Warning';
  } else if (ev.kind === 'link') {
    category = 'SYSTEM';
    sourceSensor = 'arduino';
    title = 'Arduino Serial Link Event';
  } else if (ev.kind === 'door') {
    category = ev.level === 'alert' ? 'CRITICAL' : 'WARNING';
    sourceSensor = 'door';
    title = 'Door Relay Event';
  }

  return {
    id: `pi-event-${ev.id}`,
    type: `pi_${ev.kind}`,
    category,
    severity,
    title,
    description: ev.msg,
    timestamp: ev.time,
    source_sensor: sourceSensor,
    is_read: false,
    is_resolved: false,
    resolved_at: null,
    source_mode: 'hardware',
  };
}

export function mapPiStateToSystemStatus(
  state: PiHubState,
  counts: { active: number; critical: number; unread: number },
  uptimeSeconds: number
): SystemStatusResponse {
  const arduinoOnline = Boolean(state.link?.online);
  let overall: OverallHomeStatus = 'normal';
  if (!arduinoOnline) {
    overall = 'offline';
  } else if (
    counts.critical > 0 ||
    state.security?.gas_emergency ||
    state.security?.heat_alarm ||
    state.security?.intruder
  ) {
    overall = 'critical';
  } else if (counts.active > 0) {
    overall = 'warning';
  }

  return {
    overall_status: overall,
    raspberry_pi_online: true,
    arduino_connected: arduinoOnline,
    mode: 'hardware',
    transport: state.sim ? 'sim-serial' : 'serial',
    protocol: `json+${state.link?.sig_mode ?? 'fnv16'}`,
    last_arduino_message: state.link?.last_raw || null,
    active_alerts_count: counts.active,
    critical_alerts_count: counts.critical,
    unread_alerts_count: counts.unread,
    uptime_seconds: uptimeSeconds,
    websocket_clients: 0,
    timestamp: state.now || new Date().toISOString(),
  };
}

export function mapPiStateToTelemetrySummary(
  state: PiHubState,
  baseUrl: string,
  apiToken: string
): PiTelemetrySummary {
  const ai = parsePiAIStatus(state.ai);
  const intruder = state.security?.intruder
    ? {
        at: state.security.intruder.at,
        reason: state.security.intruder.reason,
        snapshotUrl: buildPiSnapshotUrl(baseUrl, state.security.intruder.snapshot, apiToken),
      }
    : null;

  const banner = state.banner
    ? {
        level: state.banner.level,
        kind: state.banner.kind,
        msg: state.banner.msg,
        at: state.banner.at,
        snapshotUrl: buildPiSnapshotUrl(baseUrl, state.banner.snapshot, apiToken),
      }
    : null;

  const tempAlarmAbove =
    state.sensors &&
    typeof state.sensors.temp_alarm_above === 'number' &&
    Number.isFinite(state.sensors.temp_alarm_above) &&
    state.sensors.temp_alarm_above > 0
      ? state.sensors.temp_alarm_above
      : null;

  return {
    securityMode: state.security?.mode || 'HOME',
    armed: Boolean(state.security?.armed),
    armInSeconds:
      typeof state.security?.arm_in_s === 'number' ? Math.max(0, state.security.arm_in_s) : 0,
    gasEmergency: Boolean(state.security?.gas_emergency),
    heatAlarm: Boolean(state.security?.heat_alarm) || state.sensors?.temp_level === 'alarm',
    tempAlarmAbove,
    pirActive: state.sensors?.pir === 1,
    cameraMotion: Boolean(state.camera?.enabled && state.camera?.ok && state.camera?.motion),
    cameraMotionScore:
      typeof state.camera?.score === 'number' && Number.isFinite(state.camera.score)
        ? state.camera.score
        : 0,
    cameraFps:
      typeof state.camera?.fps === 'number' && Number.isFinite(state.camera.fps)
        ? state.camera.fps
        : 0,
    intruder,
    doorKnown: Boolean(state.door?.known),
    doorUnlocked: state.door?.relay === 1,
    lockdown: state.door?.lockdown === 1,
    wantLockdown: Boolean(state.door?.want_lockdown),
    doorTrigger: state.door?.trigger ?? null,
    banner,
    ai,
    link: {
      seq: typeof state.link?.seq === 'number' ? state.link.seq : 0,
      ageMs: typeof state.link?.age_ms === 'number' ? state.link.age_ms : -1,
      sigMode: state.link?.sig_mode || 'fnv16',
      frames: state.link?.stats?.frames ?? 0,
      badSig: state.link?.stats?.bad_sig ?? 0,
      replays: state.link?.stats?.replays ?? 0,
      malformed: state.link?.stats?.malformed ?? 0,
      sim: Boolean(state.sim),
    },
  };
}
