import type { Appliance, HubState, Level, Tone } from '../../types/hub';

export interface ParsedError {
  code: string;
  message: string;
}

const SNAPSHOT_NAME_RE = /^[0-9]{8}-[0-9]{6}\.[0-9]{3}-[a-z-]+\.jpg$/;

/** Parses SmartHome Go backend's standard {"error":{"code","message"}} JSON envelope. */
export function parseApiError(status: number, statusText: string, rawBody: string): ParsedError {
  const fallbackCode =
    status === 401
      ? 'unauthorized'
      : status === 403
      ? 'forbidden'
      : status === 409
      ? 'conflict'
      : status === 413
      ? 'payload_too_large'
      : status === 503
      ? 'service_unavailable'
      : 'http_error';
  const fallbackMessage = statusText || `HTTP ${status}`;
  if (!rawBody.trim()) {
    return { code: fallbackCode, message: fallbackMessage };
  }
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: string | { code?: string; message?: string };
    };
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      return { code: fallbackCode, message: parsed.error };
    }
    if (parsed.error && typeof parsed.error === 'object') {
      return {
        code:
          typeof parsed.error.code === 'string' && parsed.error.code
            ? parsed.error.code
            : fallbackCode,
        message:
          typeof parsed.error.message === 'string' && parsed.error.message
            ? parsed.error.message
            : fallbackMessage,
      };
    }
  } catch {
    // Non-JSON response body (e.g. proxy error text).
  }
  return { code: fallbackCode, message: fallbackMessage };
}

export interface SSEMessage {
  event: string;
  data: string;
}

/**
 * Incremental Server-Sent Events parser.
 * Works identically on fetch() ReadableStream chunks and XMLHttpRequest incremental slices.
 */
export class SSEParser {
  private buffer = '';
  private eventName = 'message';
  private dataLines: string[] = [];

  feed(chunk: string): SSEMessage[] {
    if (!chunk) return [];
    this.buffer += chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const out: SSEMessage[] = [];
    for (;;) {
      const nl = this.buffer.indexOf('\n');
      if (nl < 0) break;
      const line = this.buffer.slice(0, nl);
      this.buffer = this.buffer.slice(nl + 1);

      if (line === '') {
        if (this.dataLines.length > 0) {
          out.push({ event: this.eventName, data: this.dataLines.join('\n') });
        }
        this.eventName = 'message';
        this.dataLines = [];
        continue;
      }
      if (line.startsWith(':')) {
        continue;
      }
      const colon = line.indexOf(':');
      const field = colon < 0 ? line : line.slice(0, colon);
      let value = colon < 0 ? '' : line.slice(colon + 1);
      if (value.startsWith(' ')) value = value.slice(1);
      if (field === 'event') {
        this.eventName = value || 'message';
      } else if (field === 'data') {
        this.dataLines.push(value);
      }
    }
    return out;
  }

  reset(): void {
    this.buffer = '';
    this.eventName = 'message';
    this.dataLines = [];
  }
}

/** Ensures snapshot filenames match SmartHome's strict regex to avoid path traversal. */
export function validateSnapshotName(name: string): string {
  const trimmed = name.trim();
  if (!SNAPSHOT_NAME_RE.test(trimmed)) {
    throw new Error('Invalid snapshot filename');
  }
  return trimmed;
}

/** Normalizes and validates a user-entered SmartHome server URL (LAN or WireGuard VPN). */
export function normalizeBaseUrl(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Server URL is required');
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Invalid server URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Do not embed credentials inside the server URL');
  }
  if (parsed.search || parsed.hash) {
    throw new Error('Do not include query strings or fragments in the server URL');
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.protocol}//${parsed.host}${cleanPath}`;
}

export function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function fmtClock(d: Date): string {
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function fmtDuration(totalSeconds: number | null | undefined): string {
  if (totalSeconds == null || !Number.isFinite(totalSeconds) || totalSeconds < 0) return 'N/A';
  const s = Math.floor(totalSeconds);
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function levelTone(level: Level): Tone {
  if (level === 'alert') return 'coral';
  if (level === 'warn') return 'ochre';
  return 'ink';
}

export function greeting(d = new Date()): string {
  const h = d.getHours();
  if (h < 5) return 'Good night';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export function aiView(s: HubState) {
  const a = s.ai ?? {
    enabled: false,
    ready: false,
    active: false,
    ok: false,
    infer_ms: 0,
    persons: [],
    age_ms: -1,
  };
  const fresh = a.ok && a.age_ms >= 0 && a.age_ms < 2500;
  return {
    a,
    looking: a.ready && a.active && a.ok,
    persons: fresh ? a.persons ?? [] : [],
  };
}

export function doorView(s: HubState, now = Date.now()) {
  const d = s.door;
  const lockdown = d.lockdown === 1 || d.want_lockdown;
  if (!d.known) {
    return {
      state: 'UNKNOWN',
      sub: 'no telemetry from the Arduino',
      tone: 'ink' as Tone,
      lockdown,
      open: false,
      pending: false,
    };
  }
  const open = d.relay === 1;
  let sub = `relay ${d.relay} · last trigger ${d.trigger}`;
  if (d.pending) {
    sub = `${d.pending.cmd} sent (${d.pending.source}${d.pending.user ? ` · ${d.pending.user}` : ''}) — waiting for Arduino…`;
  } else if (d.last_scan && now - Date.parse(d.last_scan.at) < 8000) {
    sub = d.last_scan.granted
      ? `RFID: ${d.last_scan.name || d.last_scan.tag} — access granted`
      : `RFID ${d.last_scan.tag} — access denied`;
  }
  if (lockdown && d.lockdown !== 1) {
    sub += ' · lockdown not yet confirmed';
  }
  const tone: Tone = lockdown && !open ? 'coral' : open || d.pending ? 'ochre' : 'teal';
  return {
    state: (open ? 'UNLOCKED' : 'LOCKED') + (lockdown ? ' · LOCKDOWN' : ''),
    sub,
    tone,
    lockdown,
    open,
    pending: Boolean(d.pending),
  };
}

export function modeView(s: HubState) {
  const sec = s.security;
  const away = sec.mode === 'AWAY';
  const watch = s.ai?.ready ? 'PIR + camera AI watching' : 'PIR + camera watching';
  const tone: Tone = sec.intruder ? 'coral' : away ? (sec.armed ? 'teal' : 'ochre') : 'ink';
  return {
    away,
    state: away ? (sec.armed ? 'ARMED' : 'ARMING') : 'HOME',
    sub: away
      ? sec.armed
        ? watch
        : `leave now · ${sec.arm_in_s}s`
      : 'intruder detection off',
    tone,
  };
}

export function statusChips(
  s: HubState | null,
  connected: boolean
): { key: string; text: string; tone: Tone }[] {
  if (!s || !connected) {
    return [
      {
        key: 'link',
        text: connected ? 'connecting…' : 'hub offline',
        tone: connected ? 'ink' : 'coral',
      },
    ];
  }
  const l = s.link;
  const link = l.online
    ? { text: `Arduino online · seq ${l.seq}`, tone: 'teal' as Tone }
    : l.connected
    ? { text: 'Arduino: no valid data', tone: 'ochre' as Tone }
    : { text: 'Arduino disconnected', tone: 'coral' as Tone };
  if (s.sim) link.text += ' (sim)';
  const rejected = l.stats.bad_sig + l.stats.replays;
  const sec = s.security;
  return [
    { key: 'link', ...link },
    {
      key: 'sig',
      text: `sig ${l.sig_mode} · ${rejected} rejected`,
      tone: l.sig_mode === 'none' || rejected > 0 ? 'ochre' : 'teal',
    },
    {
      key: 'mode',
      text: sec.mode === 'AWAY' ? (sec.armed ? 'ARMED' : `ARMING ${sec.arm_in_s}s`) : 'HOME',
      tone: sec.mode === 'AWAY' ? 'coral' : 'teal',
    },
  ];
}

export function homeSummary(s: HubState): string {
  if (s.banner) return s.banner.msg;
  const d = doorView(s);
  const m = modeView(s);
  const parts = [
    !s.door.known
      ? 'Door state unknown'
      : d.lockdown
      ? 'Lockdown on'
      : d.open
      ? 'Door unlocked'
      : 'Door locked',
    m.away ? (s.security.armed ? 'Armed' : `Arming · ${s.security.arm_in_s}s`) : 'Home mode',
  ];
  if (s.sensors?.t != null) {
    parts.push(`${s.sensors.t.toFixed(1)}°C inside`);
  }
  return parts.join(' · ');
}

export function applianceState(x: Appliance): string {
  if (x.inhibit) return `BLOCKED: ${x.inhibit}`;
  if (!x.on) return 'off';
  switch (x.kind) {
    case 'ac':
      return x.active
        ? `${x.mode === 'cool' ? 'cooling' : x.mode ?? 'active'} · ${Math.round(x.watts)} W`
        : 'at setpoint · idle';
    case 'heater':
      return x.active ? `heating · ${Math.round(x.watts)} W` : 'at setpoint · idle';
    case 'light':
      return `${x.level}% · ${x.watts.toFixed(1)} W`;
    case 'fan':
      return `speed ${x.level} · ${Math.round(x.watts)} W`;
    default:
      return 'on';
  }
}
