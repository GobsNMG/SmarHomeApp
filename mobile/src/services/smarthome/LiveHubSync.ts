import type { ConnectionPhase, HubEvent, HubState } from '../../types/hub';
import { SSEParser, parseApiError } from './parsers';
import { ApiError, SmartHomeHubClient } from './SmartHomeHubClient';

const HEARTBEAT_WATCHDOG_MS = 40_000;
const XHR_FIRST_BYTE_TIMEOUT_MS = 6_000;
const XHR_MAX_BUFFER_CHARS = 1_500_000;
const FALLBACK_POLL_INTERVAL_MS = 1_500;
const MAX_EVENTS = 500;

export type LiveTransportMode = 'sse-fetch' | 'sse-xhr' | 'poll';

export interface LiveSyncSnapshot {
  phase: ConnectionPhase;
  transport: LiveTransportMode;
  state: HubState | null;
  events: HubEvent[];
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface LiveHubSyncCallbacks {
  onSnapshot: (snap: LiveSyncSnapshot) => void;
  onAlertEvent?: (event: HubEvent) => void;
  onUnauthorized?: (reason: string) => void;
}

function isReactNativeRuntime(): boolean {
  return typeof navigator !== 'undefined' && navigator.product === 'ReactNative';
}

/**
 * Coordinates live HubState + HubEvent synchronization against SmartHome Go API.
 *
 * Strategy:
 * 1. Fetch initial `/api/events?limit=300` and `/api/state`.
 * 2. Connect `/api/stream` SSE using `Authorization: Bearer <token>`:
 *    - On Web / Node 18+: uses `fetch().body.getReader()`.
 *    - On React Native (Android/iOS): skips `fetch` ReadableStream (which hangs on Hermes)
 *      and opens progressive `XMLHttpRequest` SSE directly, rotating buffers cleanly
 *      to avoid unbounded memory growth.
 *    - Falls back automatically to non-overlapping polling (`/api/state` + `/api/events?since=`)
 *      if XHR cannot stream incrementally.
 * 3. Watchdog restarts stalled streams after 40s without heartbeat/state.
 * 4. Exponential backoff reconnect (`1s -> 15s`), halting cleanly on `401`.
 */
export class LiveHubSync {
  private readonly client: SmartHomeHubClient;
  private readonly callbacks: LiveHubSyncCallbacks;

  private phase: ConnectionPhase = 'connecting';
  private transport: LiveTransportMode = 'sse-fetch';
  private state: HubState | null = null;
  private events: HubEvent[] = [];
  private newestEventId = 0;
  private lastSyncedAt: string | null = null;
  private lastError: string | null = null;

  private closed = false;
  private backoffMs = 1000;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private firstChunkTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private activeAbort: AbortController | null = null;
  private activeXhr: XMLHttpRequest | null = null;
  private xhrUnsupported = false;

  constructor(client: SmartHomeHubClient, callbacks: LiveHubSyncCallbacks) {
    this.client = client;
    this.callbacks = callbacks;
  }

  start(): void {
    if (this.closed) return;
    this.phase = 'connecting';
    this.emit();
    void this.bootstrap();
  }

  reconnectNow(): void {
    if (this.closed) return;
    this.clearTimers();
    this.abortActiveStream();
    this.backoffMs = 1000;
    this.xhrUnsupported = false;
    this.phase = 'connecting';
    this.lastError = null;
    this.emit();
    void this.bootstrap();
  }

  stop(): void {
    this.closed = true;
    this.clearTimers();
    this.abortActiveStream();
  }

  async refreshOnce(): Promise<void> {
    if (this.closed) return;
    try {
      const [nextState, recent] = await Promise.all([
        this.client.getState(),
        this.client.getEvents(
          this.newestEventId > 0 ? { since: this.newestEventId, limit: 100 } : { limit: 300 }
        ),
      ]);
      this.applyState(nextState);
      this.mergePolledEvents(recent, this.events.length > 0);
      this.emit();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        this.handleUnauthorized(err.message);
        return;
      }
      this.lastError = err instanceof Error ? err.message : String(err);
      this.emit();
    }
  }

  private emit(): void {
    this.callbacks.onSnapshot({
      phase: this.phase,
      transport: this.transport,
      state: this.state,
      events: this.events,
      lastSyncedAt: this.lastSyncedAt,
      lastError: this.lastError,
    });
  }

  private clearTimers(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (this.firstChunkTimer) {
      clearTimeout(this.firstChunkTimer);
      this.firstChunkTimer = null;
    }
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private abortActiveStream(): void {
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
    if (this.activeXhr) {
      try {
        this.activeXhr.onreadystatechange = null;
        this.activeXhr.onprogress = null;
        this.activeXhr.onerror = null;
        this.activeXhr.ontimeout = null;
        this.activeXhr.onloadend = null;
        this.activeXhr.abort();
      } catch {
        // ignore
      }
      this.activeXhr = null;
    }
  }

  private handleUnauthorized(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.clearTimers();
    this.abortActiveStream();
    this.phase = 'offline';
    this.lastError = reason;
    this.emit();
    this.callbacks.onUnauthorized?.(reason);
  }

  private applyState(nextState: HubState): void {
    this.state = nextState;
    this.phase = 'online';
    this.lastSyncedAt = new Date().toISOString();
    this.lastError = null;
    this.backoffMs = 1000;
  }

  private mergePolledEvents(list: HubEvent[], notifyNewAlerts: boolean): void {
    if (!Array.isArray(list) || list.length === 0) return;
    const seen = new Set(this.events.map((e) => e.id));
    const fresh: HubEvent[] = [];
    for (const ev of list) {
      if (!seen.has(ev.id)) {
        seen.add(ev.id);
        fresh.push(ev);
      }
      if (ev.id > this.newestEventId) {
        this.newestEventId = ev.id;
      }
    }
    if (fresh.length === 0) return;
    fresh.sort((a, b) => b.id - a.id);
    this.events = [...fresh, ...this.events]
      .sort((a, b) => b.id - a.id)
      .slice(0, MAX_EVENTS);

    if (notifyNewAlerts) {
      for (let i = fresh.length - 1; i >= 0; i--) {
        if (fresh[i].level === 'alert') {
          this.callbacks.onAlertEvent?.(fresh[i]);
        }
      }
    }
  }

  private handleSSEMessage(eventName: string, data: string): void {
    try {
      if (eventName === 'hello') {
        this.phase = 'online';
        this.lastSyncedAt = new Date().toISOString();
        this.lastError = null;
        this.backoffMs = 1000;
        this.emit();
      } else if (eventName === 'state') {
        const nextState = JSON.parse(data) as HubState;
        this.applyState(nextState);
        this.emit();
      } else if (eventName === 'event') {
        const ev = JSON.parse(data) as HubEvent;
        if (ev.id <= this.newestEventId) return;
        this.newestEventId = ev.id;
        this.events = [ev, ...this.events].slice(0, MAX_EVENTS);
        this.lastSyncedAt = new Date().toISOString();
        this.emit();
        if (ev.level === 'alert') {
          this.callbacks.onAlertEvent?.(ev);
        }
      } else if (eventName === 'heartbeat') {
        this.phase = 'online';
        this.lastSyncedAt = new Date().toISOString();
        this.lastError = null;
        this.emit();
      }
    } catch {
      // Ignore single malformed JSON frame without dropping SSE connection.
    }
  }

  private async bootstrap(): Promise<void> {
    if (this.closed) return;
    try {
      const [initialEvents, initialState] = await Promise.all([
        this.client.getEvents({ limit: 300 }).catch((err) => {
          if (err instanceof ApiError && err.status === 401) throw err;
          return null;
        }),
        this.client.getState().catch((err) => {
          if (err instanceof ApiError && err.status === 401) throw err;
          return null;
        }),
      ]);

      if (this.closed) return;

      if (Array.isArray(initialEvents)) {
        this.mergePolledEvents(initialEvents, false);
      }
      if (initialState) {
        this.applyState(initialState);
      }
      this.emit();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        this.handleUnauthorized(err.message);
        return;
      }
    }

    if (!this.closed) {
      void this.openStreamOrPoll();
    }
  }

  private async openStreamOrPoll(): Promise<void> {
    if (this.closed) return;
    this.abortActiveStream();
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (this.firstChunkTimer) {
      clearTimeout(this.firstChunkTimer);
      this.firstChunkTimer = null;
    }

    // On Web / Node 18+, fetch().body.getReader() provides true ReadableStream SSE.
    // On React Native (Hermes), skip fetch ReadableStream so we do not block for 10s
    // before falling back to progressive XHR SSE or polling.
    if (!isReactNativeRuntime()) {
      const fetchResult = await this.tryFetchSSE();
      if (this.closed) return;
      if (fetchResult === 'ended') {
        this.scheduleReconnect();
        return;
      }
    }

    if (!this.xhrUnsupported && typeof XMLHttpRequest !== 'undefined') {
      this.tryXhrSSE();
      return;
    }

    this.startPollingLoop();
  }

  private armWatchdog(onStall: () => void): () => void {
    const kick = () => {
      if (this.watchdogTimer) clearTimeout(this.watchdogTimer);
      this.watchdogTimer = setTimeout(() => {
        onStall();
      }, HEARTBEAT_WATCHDOG_MS);
    };
    kick();
    return kick;
  }

  private async tryFetchSSE(): Promise<'ended' | 'unsupported'> {
    const ctrl = new AbortController();
    this.activeAbort = ctrl;
    let connectTimeout: ReturnType<typeof setTimeout> | null = setTimeout(
      () => ctrl.abort(new Error('SSE connection timed out')),
      10_000
    );

    try {
      const response = await fetch(this.client.buildUrl('/api/stream'), {
        method: 'GET',
        headers: this.client.authHeaders({ Accept: 'text/event-stream' }),
        cache: 'no-store',
        signal: ctrl.signal,
      });

      if (connectTimeout) {
        clearTimeout(connectTimeout);
        connectTimeout = null;
      }

      if (response.status === 401) {
        const raw = await response.text().catch(() => '');
        const parsed = parseApiError(response.status, response.statusText, raw);
        this.handleUnauthorized(parsed.message);
        return 'ended';
      }

      if (!response.ok) {
        const raw = await response.text().catch(() => '');
        const parsed = parseApiError(response.status, response.statusText, raw);
        this.lastError = parsed.message;
        return 'ended';
      }

      if (!response.body || typeof response.body.getReader !== 'function') {
        ctrl.abort();
        return 'unsupported';
      }

      this.transport = 'sse-fetch';
      const reader = response.body.getReader();
      const decoder =
        typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;
      const parser = new SSEParser();
      const kickWatchdog = this.armWatchdog(() => ctrl.abort(new Error('SSE heartbeat timeout')));

      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done || this.closed) break;
          kickWatchdog();
          const text = decoder
            ? decoder.decode(value, { stream: true })
            : decodeUtf8Fallback(value);
          const messages = parser.feed(text);
          for (const msg of messages) {
            this.handleSSEMessage(msg.event, msg.data);
          }
        }
      } finally {
        reader.releaseLock();
      }
      return 'ended';
    } catch (err) {
      if (this.closed) return 'ended';
      if (err instanceof ApiError && err.status === 401) {
        this.handleUnauthorized(err.message);
        return 'ended';
      }
      this.lastError = err instanceof Error ? err.message : 'Stream connection interrupted';
      return 'ended';
    } finally {
      if (connectTimeout) clearTimeout(connectTimeout);
      if (this.watchdogTimer) {
        clearTimeout(this.watchdogTimer);
        this.watchdogTimer = null;
      }
      if (this.activeAbort === ctrl) {
        this.activeAbort = null;
      }
    }
  }

  private tryXhrSSE(): void {
    const xhr = new XMLHttpRequest();
    this.activeXhr = xhr;
    this.transport = 'sse-xhr';
    const parser = new SSEParser();
    let offset = 0;
    let receivedProgress = false;

    const kickWatchdog = this.armWatchdog(() => {
      this.lastError = 'SSE heartbeat timeout';
      xhr.abort();
    });

    this.firstChunkTimer = setTimeout(() => {
      if (this.closed || receivedProgress) return;
      // Progressive XHR failed to deliver any chunk within 6s: switch cleanly to polling.
      this.xhrUnsupported = true;
      this.abortActiveStream();
      this.startPollingLoop();
    }, XHR_FIRST_BYTE_TIMEOUT_MS);

    xhr.open('GET', this.client.buildUrl('/api/stream'), true);
    xhr.setRequestHeader('Authorization', `Bearer ${this.client.getToken()}`);
    xhr.setRequestHeader('Accept', 'text/event-stream');

    xhr.onreadystatechange = () => {
      if (this.closed) return;
      if (xhr.readyState >= 2 && (xhr.status === 401 || xhr.status === 403)) {
        const parsed = parseApiError(xhr.status, xhr.statusText, '');
        if (xhr.status === 401) {
          this.handleUnauthorized(parsed.message);
        } else {
          this.lastError = parsed.message;
        }
      }
    };

    xhr.onprogress = () => {
      if (this.closed) return;
      receivedProgress = true;
      if (this.firstChunkTimer) {
        clearTimeout(this.firstChunkTimer);
        this.firstChunkTimer = null;
      }
      kickWatchdog();
      const text = xhr.responseText ?? '';
      if (text.length > offset) {
        const delta = text.slice(offset);
        offset = text.length;
        for (const msg of parser.feed(delta)) {
          this.handleSSEMessage(msg.event, msg.data);
        }
      }
      // Rotate long-lived XHR connection cleanly before responseText bloats mobile RAM.
      if (text.length > XHR_MAX_BUFFER_CHARS) {
        this.abortActiveStream();
        if (!this.closed) {
          this.tryXhrSSE();
        }
      }
    };

    const finish = (errMsg?: string) => {
      if (this.firstChunkTimer) {
        clearTimeout(this.firstChunkTimer);
        this.firstChunkTimer = null;
      }
      if (this.watchdogTimer) {
        clearTimeout(this.watchdogTimer);
        this.watchdogTimer = null;
      }
      if (this.activeXhr === xhr) {
        this.activeXhr = null;
      }
      if (this.closed) return;
      if (xhr.status === 401) {
        const parsed = parseApiError(401, xhr.statusText, xhr.responseText || '');
        this.handleUnauthorized(parsed.message);
        return;
      }
      if (errMsg) {
        this.lastError = errMsg;
      }
      this.scheduleReconnect();
    };

    xhr.onerror = () => finish('Stream network error');
    xhr.ontimeout = () => finish('Stream request timed out');
    xhr.onloadend = () => {
      if (!this.closed) finish();
    };

    xhr.send();
  }

  private startPollingLoop(): void {
    this.transport = 'poll';
    const step = async () => {
      if (this.closed) return;
      try {
        const [st, evs] = await Promise.all([
          this.client.getState(),
          this.client.getEvents(
            this.newestEventId > 0 ? { since: this.newestEventId, limit: 50 } : { limit: 150 }
          ),
        ]);
        if (this.closed) return;
        this.applyState(st);
        this.mergePolledEvents(evs, true);
        this.emit();
        this.pollTimer = setTimeout(step, FALLBACK_POLL_INTERVAL_MS);
      } catch (err) {
        if (this.closed) return;
        if (err instanceof ApiError && err.status === 401) {
          this.handleUnauthorized(err.message);
          return;
        }
        this.phase = 'offline';
        this.lastError = err instanceof Error ? err.message : 'Polling failed';
        this.emit();
        this.scheduleReconnect();
      }
    };
    void step();
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer) return;
    this.phase = 'offline';
    this.emit();
    const wait = this.backoffMs;
    this.backoffMs = Math.min(15_000, Math.round(this.backoffMs * 1.6));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.closed) return;
      this.phase = 'connecting';
      this.emit();
      void this.bootstrap();
    }, wait);
  }
}

function decodeUtf8Fallback(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  try {
    return decodeURIComponent(escape(out));
  } catch {
    return out;
  }
}
