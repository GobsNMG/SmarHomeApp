import type { ConnectionPhase, HubEvent, HubState } from '../../types/hub';
import { ApiError } from './SmartHomeHubClient';
import type { HubClient } from './hubClient';
import { BAD_HUB_REPLY_MESSAGE } from './pairing';
import { SSEParser, parseApiError } from './parsers';
import { SecureHubError } from './secureChannel';

const HEARTBEAT_WATCHDOG_MS = 40_000;
const XHR_FIRST_BYTE_TIMEOUT_MS = 6_000;
const XHR_MAX_BUFFER_CHARS = 1_500_000;
const FALLBACK_POLL_INTERVAL_MS = 1_500;
const MAX_EVENTS = 500;

export type LiveTransportMode =
  | 'sse-fetch'
  | 'sse-xhr'
  | 'poll'
  | 'encrypted-sse-fetch'
  | 'encrypted-sse-xhr'
  | 'encrypted-poll';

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
  onBadReply?: (reason: string) => void;
}

function isReactNativeRuntime(): boolean {
  return typeof navigator !== 'undefined' && navigator.product === 'ReactNative';
}

function isUnauthorizedError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.status === 401 || err.code === 'phone_removed';
  }
  if (err instanceof SecureHubError) {
    return err.code === 'phone_removed';
  }
  return false;
}

function isBadReplyError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.code === 'bad_reply' || err.code === 'invalid_key';
  }
  if (err instanceof SecureHubError) {
    return err.code === 'bad_reply' || err.code === 'invalid_key';
  }
  return false;
}

/**
 * Coordinates live HubState + HubEvent synchronization against SmartHome Go API.
 *
 * Supports BOTH:
 * - Encrypted homes (`client.encrypted === true`): uses sealed `/api/s` requests and
 *   `/api/s/stream` via `openEncryptedStream()` (POST + `StreamDecoder.push()`), never
 *   downgrading to plain HTTP or Bearer tokens, and halting immediately on `bad_reply`.
 * - Legacy/token homes (`client.encrypted === false`): uses Bearer-authenticated `/api/stream`
 *   with automatic polling fallback.
 */
export class LiveHubSync {
  private readonly client: HubClient;
  private readonly callbacks: LiveHubSyncCallbacks;

  private phase: ConnectionPhase = 'connecting';
  private transport: LiveTransportMode;
  private state: HubState | null = null;
  private events: HubEvent[] = [];
  private newestEventId = 0;
  private lastSyncedAt: string | null = null;
  private lastError: string | null = null;

  private closed = false;
  private haltedForBadReply = false;
  private backoffMs = 1000;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private firstChunkTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private activeAbort: AbortController | null = null;
  private activeXhr: XMLHttpRequest | null = null;
  private xhrUnsupported = false;

  constructor(client: HubClient, callbacks: LiveHubSyncCallbacks) {
    this.client = client;
    this.callbacks = callbacks;
    this.transport = client.encrypted ? 'encrypted-sse-xhr' : 'sse-xhr';
  }

  start(): void {
    if (this.closed) return;
    this.haltedForBadReply = false;
    this.phase = 'connecting';
    this.emit();
    void this.bootstrap();
  }

  reconnectNow(): void {
    if (this.closed) return;
    this.haltedForBadReply = false;
    this.clearTimers();
    this.abortActiveStream();
    this.client.close?.();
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
    if (this.closed || this.haltedForBadReply) return;
    try {
      const [nextState, recent] = await Promise.all([
        this.client.getState(),
        this.client.getEvents(
          this.newestEventId > 0 ? { since: this.newestEventId, limit: 100 } : { limit: 300 }
        ),
      ]);
      if (this.closed || this.haltedForBadReply) return;
      this.applyState(nextState);
      this.mergePolledEvents(recent, this.events.length > 0);
      this.emit();
    } catch (err) {
      if (isUnauthorizedError(err)) {
        this.handleUnauthorized(err instanceof Error ? err.message : 'unauthorized');
        return;
      }
      if (isBadReplyError(err)) {
        this.handleBadReply(BAD_HUB_REPLY_MESSAGE);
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

  private handleBadReply(reason: string): void {
    if (this.closed || this.haltedForBadReply) return;
    this.haltedForBadReply = true;
    this.clearTimers();
    this.abortActiveStream();
    this.phase = 'offline';
    this.lastError = reason;
    this.emit();
    this.callbacks.onBadReply?.(reason);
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

  private handleDecodedStreamMessage(eventName: string, data: unknown): void {
    try {
      if (eventName === 'hello') {
        this.phase = 'online';
        this.lastSyncedAt = new Date().toISOString();
        this.lastError = null;
        this.backoffMs = 1000;
        this.emit();
      } else if (eventName === 'state') {
        const nextState = (typeof data === 'string' ? JSON.parse(data) : data) as HubState;
        if (!nextState || typeof nextState !== 'object') return;
        this.applyState(nextState);
        this.emit();
      } else if (eventName === 'event') {
        const ev = (typeof data === 'string' ? JSON.parse(data) : data) as HubEvent;
        if (!ev || typeof ev !== 'object' || typeof ev.id !== 'number') return;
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
    if (this.closed || this.haltedForBadReply) return;
    try {
      const [initialEvents, initialState] = await Promise.all([
        this.client.getEvents({ limit: 300 }).catch((err) => {
          if (isUnauthorizedError(err) || isBadReplyError(err)) throw err;
          return null;
        }),
        this.client.getState().catch((err) => {
          if (isUnauthorizedError(err) || isBadReplyError(err)) throw err;
          return null;
        }),
      ]);

      if (this.closed || this.haltedForBadReply) return;

      if (Array.isArray(initialEvents)) {
        this.mergePolledEvents(initialEvents, false);
      }
      if (initialState) {
        this.applyState(initialState);
      }
      this.emit();
    } catch (err) {
      if (isUnauthorizedError(err)) {
        this.handleUnauthorized(err instanceof Error ? err.message : 'unauthorized');
        return;
      }
      if (isBadReplyError(err)) {
        this.handleBadReply(BAD_HUB_REPLY_MESSAGE);
        return;
      }
    }

    if (!this.closed && !this.haltedForBadReply) {
      void this.openStreamOrPoll();
    }
  }

  private async openStreamOrPoll(): Promise<void> {
    if (this.closed || this.haltedForBadReply) return;
    this.abortActiveStream();
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (this.firstChunkTimer) {
      clearTimeout(this.firstChunkTimer);
      this.firstChunkTimer = null;
    }

    if (this.client.encrypted) {
      if (!isReactNativeRuntime()) {
        const fetchResult = await this.tryEncryptedFetchSSE();
        if (this.closed || this.haltedForBadReply) return;
        if (fetchResult === 'ended') {
          this.scheduleReconnect();
          return;
        }
      }

      if (!this.xhrUnsupported && typeof XMLHttpRequest !== 'undefined') {
        await this.tryEncryptedXhrSSE();
        return;
      }

      this.startPollingLoop();
      return;
    }

    // Legacy Bearer-token SSE flow
    if (!isReactNativeRuntime()) {
      const fetchResult = await this.tryFetchSSE();
      if (this.closed || this.haltedForBadReply) return;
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

  // ---- Encrypted SSE transports (`/api/s/stream`) ----

  private async tryEncryptedFetchSSE(): Promise<'ended' | 'unsupported'> {
    if (!this.client.openEncryptedStream) {
      return 'unsupported';
    }

    let streamSpec;
    try {
      streamSpec = await this.client.openEncryptedStream();
    } catch (err) {
      if (isUnauthorizedError(err)) {
        this.handleUnauthorized(err instanceof Error ? err.message : 'phone_removed');
        return 'ended';
      }
      if (isBadReplyError(err)) {
        this.handleBadReply(BAD_HUB_REPLY_MESSAGE);
        return 'ended';
      }
      this.lastError = err instanceof Error ? err.message : 'Unable to open encrypted stream';
      return 'ended';
    }

    if (this.closed || this.haltedForBadReply) return 'ended';

    const ctrl = new AbortController();
    this.activeAbort = ctrl;
    let connectTimeout: ReturnType<typeof setTimeout> | null = setTimeout(
      () => ctrl.abort(new Error('Encrypted stream connection timed out')),
      10_000
    );

    try {
      const response = await fetch(streamSpec.url, {
        method: 'POST',
        headers: streamSpec.headers,
        body: streamSpec.body,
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
        if (parsed.code === 'session_expired') {
          this.client.close?.();
          return 'ended';
        }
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

      this.transport = 'encrypted-sse-fetch';
      const reader = response.body.getReader();
      const decoder =
        typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;
      const kickWatchdog = this.armWatchdog(() =>
        ctrl.abort(new Error('Encrypted SSE heartbeat timeout'))
      );

      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done || this.closed || this.haltedForBadReply) break;
          kickWatchdog();
          const text = decoder
            ? decoder.decode(value, { stream: true })
            : decodeUtf8Fallback(value);
          // If StreamDecoder.push throws (tampered/broken frame), abort & reconnect with a fresh openStream().
          const messages = streamSpec.decoder.push(text);
          for (const msg of messages) {
            this.handleDecodedStreamMessage(msg.event, msg.data);
          }
        }
      } finally {
        reader.releaseLock();
      }
      return 'ended';
    } catch (err) {
      if (this.closed || this.haltedForBadReply) return 'ended';
      if (isUnauthorizedError(err)) {
        this.handleUnauthorized(err instanceof Error ? err.message : 'phone_removed');
        return 'ended';
      }
      this.lastError = err instanceof Error ? err.message : 'Encrypted stream interrupted';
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

  private async tryEncryptedXhrSSE(): Promise<void> {
    if (!this.client.openEncryptedStream) {
      this.startPollingLoop();
      return;
    }

    let streamSpec;
    try {
      streamSpec = await this.client.openEncryptedStream();
    } catch (err) {
      if (isUnauthorizedError(err)) {
        this.handleUnauthorized(err instanceof Error ? err.message : 'phone_removed');
        return;
      }
      if (isBadReplyError(err)) {
        this.handleBadReply(BAD_HUB_REPLY_MESSAGE);
        return;
      }
      this.lastError = err instanceof Error ? err.message : 'Unable to open encrypted stream';
      this.scheduleReconnect();
      return;
    }

    if (this.closed || this.haltedForBadReply) return;

    const xhr = new XMLHttpRequest();
    this.activeXhr = xhr;
    this.transport = 'encrypted-sse-xhr';
    let last = 0;
    let receivedProgress = false;

    const kickWatchdog = this.armWatchdog(() => {
      this.lastError = 'Encrypted SSE heartbeat timeout';
      xhr.abort();
    });

    this.firstChunkTimer = setTimeout(() => {
      if (this.closed || this.haltedForBadReply || receivedProgress) return;
      this.xhrUnsupported = true;
      this.abortActiveStream();
      this.startPollingLoop();
    }, XHR_FIRST_BYTE_TIMEOUT_MS);

    xhr.open('POST', streamSpec.url, true);
    for (const [headerName, headerValue] of Object.entries(streamSpec.headers)) {
      xhr.setRequestHeader(headerName, headerValue);
    }

    xhr.onprogress = () => {
      if (this.closed || this.haltedForBadReply) return;
      if (xhr.status >= 400) return;
      receivedProgress = true;
      if (this.firstChunkTimer) {
        clearTimeout(this.firstChunkTimer);
        this.firstChunkTimer = null;
      }
      kickWatchdog();
      const text = xhr.responseText ?? '';
      if (text.length > last) {
        const delta = text.slice(last);
        last = text.length;
        try {
          const messages = streamSpec.decoder.push(delta);
          for (const msg of messages) {
            this.handleDecodedStreamMessage(msg.event, msg.data);
          }
        } catch {
          // StreamDecoder threw: abort XHR and reconnect with a brand-new openStream().
          this.lastError = 'Encrypted stream frame error — reconnecting';
          this.abortActiveStream();
          if (!this.closed && !this.haltedForBadReply) {
            this.scheduleReconnect();
          }
          return;
        }
      }
      if (text.length > XHR_MAX_BUFFER_CHARS) {
        this.abortActiveStream();
        if (!this.closed && !this.haltedForBadReply) {
          void this.tryEncryptedXhrSSE();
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
      if (this.closed || this.haltedForBadReply) return;
      if (xhr.status === 401) {
        const parsed = parseApiError(401, xhr.statusText, xhr.responseText || '');
        if (parsed.code === 'session_expired') {
          this.client.close?.();
          this.scheduleReconnect();
          return;
        }
        this.handleUnauthorized(parsed.message);
        return;
      }
      if (errMsg) {
        this.lastError = errMsg;
      }
      this.scheduleReconnect();
    };

    xhr.onerror = () => finish('Encrypted stream network error');
    xhr.ontimeout = () => finish('Encrypted stream timed out');
    xhr.onloadend = () => {
      if (!this.closed && !this.haltedForBadReply) finish();
    };

    xhr.send(streamSpec.body);
  }

  // ---- Legacy Bearer-token SSE transports (`/api/stream`) ----

  private async tryFetchSSE(): Promise<'ended' | 'unsupported'> {
    if (!this.client.buildUrl || !this.client.authHeaders) {
      return 'unsupported';
    }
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
            this.handleDecodedStreamMessage(msg.event, msg.data);
          }
        }
      } finally {
        reader.releaseLock();
      }
      return 'ended';
    } catch (err) {
      if (this.closed) return 'ended';
      if (isUnauthorizedError(err)) {
        this.handleUnauthorized(err instanceof Error ? err.message : 'unauthorized');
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
    if (!this.client.buildUrl || !this.client.getToken) {
      this.startPollingLoop();
      return;
    }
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
          this.handleDecodedStreamMessage(msg.event, msg.data);
        }
      }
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
    this.transport = this.client.encrypted ? 'encrypted-poll' : 'poll';
    const step = async () => {
      if (this.closed || this.haltedForBadReply) return;
      try {
        const [st, evs] = await Promise.all([
          this.client.getState(),
          this.client.getEvents(
            this.newestEventId > 0 ? { since: this.newestEventId, limit: 50 } : { limit: 150 }
          ),
        ]);
        if (this.closed || this.haltedForBadReply) return;
        this.applyState(st);
        this.mergePolledEvents(evs, true);
        this.emit();
        this.pollTimer = setTimeout(step, FALLBACK_POLL_INTERVAL_MS);
      } catch (err) {
        if (this.closed || this.haltedForBadReply) return;
        if (isUnauthorizedError(err)) {
          this.handleUnauthorized(err instanceof Error ? err.message : 'unauthorized');
          return;
        }
        if (isBadReplyError(err)) {
          this.handleBadReply(BAD_HUB_REPLY_MESSAGE);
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
    if (this.closed || this.haltedForBadReply || this.reconnectTimer) return;
    this.phase = 'offline';
    this.emit();
    const wait = this.backoffMs;
    this.backoffMs = Math.min(15_000, Math.round(this.backoffMs * 1.6));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.closed || this.haltedForBadReply) return;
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
