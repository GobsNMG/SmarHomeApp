import { WebSocketIncomingMessage, WebSocketState } from '../types/smarthome';

interface WebSocketCallbacks {
  onStateChange: (state: WebSocketState) => void;
  onMessage: (message: WebSocketIncomingMessage) => void;
  onError?: (reason: string) => void;
}

export class SmartHomeWebSocket {
  private url: string;
  private callbacks: WebSocketCallbacks;
  private socket: WebSocket | null = null;
  private shouldReconnect = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private connectTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private lastPongAt = 0;

  constructor(ip: string, port: number, callbacks: WebSocketCallbacks) {
    this.url = `ws://${ip}:${port}/ws`;
    this.callbacks = callbacks;
  }

  public updateEndpoint(ip: string, port: number): void {
    const nextUrl = `ws://${ip}:${port}/ws`;
    if (nextUrl === this.url && this.socket) {
      return;
    }
    this.url = nextUrl;
    if (this.shouldReconnect) {
      this.reconnectNow();
    }
  }

  public connect(): void {
    this.shouldReconnect = true;
    this.openSocket(false);
  }

  public reconnectNow(): void {
    this.clearTimers();
    this.closeSocketOnly();
    this.reconnectAttempt = 0;
    this.shouldReconnect = true;
    this.openSocket(false);
  }

  public disconnect(): void {
    this.shouldReconnect = false;
    this.clearTimers();
    this.closeSocketOnly();
    this.callbacks.onStateChange('disconnected');
  }

  private closeSocketOnly(): void {
    if (this.socket) {
      try {
        this.socket.onopen = null;
        this.socket.onmessage = null;
        this.socket.onerror = null;
        this.socket.onclose = null;
        this.socket.close();
      } catch {
        // ignore close errors
      }
      this.socket = null;
    }
  }

  private clearTimers(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.connectTimeoutTimer) {
      clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
  }

  private openSocket(isRetry: boolean): void {
    this.clearTimers();
    this.closeSocketOnly();
    this.callbacks.onStateChange(isRetry ? 'reconnecting' : 'connecting');

    try {
      const ws = new WebSocket(this.url);
      this.socket = ws;

      this.connectTimeoutTimer = setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          this.callbacks.onError?.('WebSocket connection timed out');
          ws.close();
        }
      }, 6000);

      ws.onopen = () => {
        if (this.connectTimeoutTimer) {
          clearTimeout(this.connectTimeoutTimer);
          this.connectTimeoutTimer = null;
        }
        this.reconnectAttempt = 0;
        this.lastPongAt = Date.now();
        this.callbacks.onStateChange('connected');
        this.startHeartbeat();
      };

      ws.onmessage = (event) => {
        this.lastPongAt = Date.now();
        try {
          const parsed = JSON.parse(String(event.data)) as WebSocketIncomingMessage;
          if (parsed && typeof parsed === 'object' && 'type' in parsed) {
            this.callbacks.onMessage(parsed);
          }
        } catch {
          this.callbacks.onError?.('Received malformed WebSocket payload');
        }
      };

      ws.onerror = () => {
        this.callbacks.onError?.('WebSocket transport error');
      };

      ws.onclose = () => {
        this.clearTimers();
        this.socket = null;
        if (this.shouldReconnect) {
          this.scheduleReconnect();
        } else {
          this.callbacks.onStateChange('disconnected');
        }
      };
    } catch (err: unknown) {
      this.callbacks.onError?.(
        err instanceof Error ? err.message : 'Failed to create WebSocket'
      );
      if (this.shouldReconnect) {
        this.scheduleReconnect();
      }
    }
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => {
      if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
      // If silent for > 25s, force reconnect
      if (Date.now() - this.lastPongAt > 25000) {
        this.callbacks.onError?.('WebSocket heartbeat timeout');
        this.socket.close();
        return;
      }
      try {
        this.socket.send(JSON.stringify({ type: 'ping' }));
      } catch {
        // ignore send errors; onclose handles reconnect
      }
    }, 10000);
  }

  private scheduleReconnect(): void {
    this.callbacks.onStateChange('reconnecting');
    const delayMs = Math.min(15000, 1000 * Math.pow(1.6, this.reconnectAttempt));
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      if (this.shouldReconnect) {
        this.openSocket(true);
      }
    }, delayMs);
  }
}
