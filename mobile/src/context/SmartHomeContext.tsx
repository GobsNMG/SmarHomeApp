import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';

import { DEV_RASPBERRY_PI_CONFIG, PROD_BACKEND_CONFIG } from '../config/connectionConfig';
import { localMockDataService } from '../services/mockService';
import {
  dispatchLocalAlertNotification,
  initializeNotifications,
} from '../services/notificationService';
import { RealtimeSensorService } from '../services/raspberry/RealtimeSensorService';
import { SmartHomeWebSocket } from '../services/websocket';
import {
  DataProviderMode,
  NormalizedTelemetryBatch,
  PiTelemetrySummary,
  ProviderConnectionStatus,
} from '../types/Sensor';
import {
  AlertRecord,
  CameraStatusResponse,
  HistoryPoint,
  HistoryResponse,
  MockScenario,
  OverallHomeStatus,
  RuntimeSettings,
  SensorName,
  SensorSnapshot,
  SystemStatusResponse,
  TimeRange,
  WebSocketIncomingMessage,
  WebSocketState,
} from '../types/smarthome';
import { useSettings } from './SettingsContext';

const EMPTY_SENSORS: Record<SensorName, SensorSnapshot> = {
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

const INITIAL_CAMERA_STATUS: CameraStatusResponse = {
  configured: false,
  status: 'not_connected',
  protocol: 'unconfigured',
  stream_url: null,
  snapshot_url: null,
  last_updated: null,
  message: 'Camera is not connected yet.',
};

interface SmartHomeContextValue {
  providerMode: DataProviderMode;
  connectionStatus: ProviderConnectionStatus;
  lastSyncTimestamp: string | null;
  cameraStatus: CameraStatusResponse;
  piTelemetry: PiTelemetrySummary | null;
  sensors: Record<SensorName, SensorSnapshot>;
  systemStatus: SystemStatusResponse | null;
  backendSettings: RuntimeSettings | null;
  alerts: AlertRecord[];
  motionEvents: HistoryPoint[];
  lastMotionTimestamp: string | null;
  wsState: WebSocketState;
  loading: boolean;
  error: string | null;
  overallStatus: OverallHomeStatus;
  unreadAlertsCount: number;
  activeAlertsCount: number;
  criticalAlertsCount: number;
  refreshAll: () => Promise<void>;
  reconnect: () => void;
  markAlertRead: (id: string) => Promise<void>;
  markAlertResolved: (id: string) => Promise<void>;
  markAllAlertsRead: () => Promise<void>;
  saveBackendSettings: (patch: Partial<RuntimeSettings>) => Promise<RuntimeSettings>;
  triggerMockEvent: (scenario: MockScenario) => Promise<void>;
  fetchHistory: (range: TimeRange, sensor?: SensorName) => Promise<HistoryResponse>;
}

const SmartHomeContext = createContext<SmartHomeContextValue | null>(null);

export function SmartHomeProvider({ children }: { children: React.ReactNode }) {
  const { apiClient, clientConfig, configLoaded, updateClientConfig } = useSettings();

  const [sensors, setSensors] = useState<Record<SensorName, SensorSnapshot>>(EMPTY_SENSORS);
  const [systemStatus, setSystemStatus] = useState<SystemStatusResponse | null>(null);
  const [backendSettings, setBackendSettings] = useState<RuntimeSettings | null>(null);
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [motionEvents, setMotionEvents] = useState<HistoryPoint[]>([]);
  const [cameraStatus, setCameraStatus] = useState<CameraStatusResponse>(INITIAL_CAMERA_STATUS);
  const [piTelemetry, setPiTelemetry] = useState<PiTelemetrySummary | null>(null);
  const [wsState, setWsState] = useState<WebSocketState>('connecting');
  const [lastSyncTimestamp, setLastSyncTimestamp] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ProviderConnectionStatus>({
    state: 'connecting',
    sshTunnelActive: false,
    raspberryPiOnline: false,
    arduinoConnected: false,
    dataSourceStatus: 'connecting',
    host: DEV_RASPBERRY_PI_CONFIG.tunnelHost,
    port: DEV_RASPBERRY_PI_CONFIG.tunnelPort,
    lastSyncAt: null,
    latencyMs: null,
    lastError: null,
    reconnectAttempt: 0,
    providerMode: clientConfig.providerMode,
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<SmartHomeWebSocket | null>(null);
  const piServiceRef = useRef<RealtimeSensorService | null>(null);
  const notifEnabledRef = useRef<boolean>(clientConfig.localNotificationsEnabled);

  useEffect(() => {
    notifEnabledRef.current = clientConfig.localNotificationsEnabled;
  }, [clientConfig.localNotificationsEnabled]);

  const synthesizedPiSettings = useMemo<RuntimeSettings>(
    () => ({
      operation_mode: 'hardware',
      thresholds: {
        temp_min: clientConfig.localThresholds.temp_min,
        temp_max: clientConfig.localThresholds.temp_max,
        humidity_min: clientConfig.localThresholds.humidity_min,
        humidity_max: clientConfig.localThresholds.humidity_max,
        gas_raw_threshold: clientConfig.localThresholds.gas_alarm_below,
      },
      notifications: {
        enabled: clientConfig.localNotificationsEnabled,
        critical_enabled: true,
        warning_enabled: true,
        motion_enabled: clientConfig.localThresholds.motion_alerts_enabled,
        system_enabled: true,
        cooldown_seconds: clientConfig.localThresholds.cooldown_seconds,
      },
      hardware: {
        transport: 'serial',
        protocol: 'json',
        serial_port: 'auto (/dev/ttyACM*)',
        serial_baudrate: 115200,
        mqtt_broker_host: 'localhost',
        mqtt_broker_port: 1883,
        mqtt_topic_prefix: 'smarthome/sensors',
        heartbeat_timeout_seconds: 10,
      },
      camera: {
        stream_url: cameraStatus.stream_url,
        snapshot_url: cameraStatus.snapshot_url,
        protocol: cameraStatus.protocol,
      },
    }),
    [clientConfig.localThresholds, clientConfig.localNotificationsEnabled, cameraStatus]
  );

  const applyPiBatch = useCallback((batch: NormalizedTelemetryBatch) => {
    setSensors(batch.sensors);
    setSystemStatus(batch.systemStatus);
    setCameraStatus(batch.camera);
    setPiTelemetry(batch.piTelemetry ?? null);
    setLoading(false);

    if (batch.systemStatus.raspberry_pi_online) {
      setError(null);
      setLastSyncTimestamp(batch.timestamp);
    }

    if (batch.motionDetectedEdge) {
      setMotionEvents((prev) => [
        {
          timestamp: batch.timestamp,
          value: 1,
          raw_value: batch.sensors.motion.raw_value,
          detected: true,
          status: batch.sensors.motion.status,
        },
        ...prev.slice(0, 99),
      ]);
    }

    const piService = piServiceRef.current;
    if (piService) {
      setAlerts(piService.getService().getAlerts());
    }
  }, []);

  const refreshAll = useCallback(async () => {
    if (clientConfig.providerMode === 'raspberry_pi_ssh') {
      const service = piServiceRef.current;
      if (!service) return;
      try {
        setError(null);
        const batch = await service.getCurrentReadings();
        applyPiBatch(batch);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to reach Raspberry Pi hub';
        setError(msg);
      } finally {
        setLoading(false);
      }
      return;
    }

    try {
      setError(null);
      const [sensorsRes, sysRes, alertsRes, settingsRes, motionRes] = await Promise.all([
        apiClient.getSensors(),
        apiClient.getSystemStatus(),
        apiClient.getAlerts(),
        apiClient.getSettings(),
        apiClient.getSensorDetail('motion'),
      ]);
      setSensors(sensorsRes.sensors);
      setSystemStatus(sysRes);
      setAlerts(alertsRes.alerts);
      setBackendSettings(settingsRes);
      setMotionEvents(motionRes.motion_events);
      setLastSyncTimestamp(sensorsRes.timestamp);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to connect to Smart Home server';
      setError(msg);
      if (clientConfig.offlineFallbackEnabled) {
        setSensors(localMockDataService.nextTick());
        setSystemStatus(localMockDataService.getSystemStatus());
      }
    } finally {
      setLoading(false);
    }
  }, [apiClient, applyPiBatch, clientConfig.offlineFallbackEnabled, clientConfig.providerMode]);

  const handleWsMessage = useCallback((msg: WebSocketIncomingMessage) => {
    if (msg.type === 'initial_state') {
      setSensors(msg.sensors);
      setAlerts(msg.alerts);
      setCameraStatus(msg.camera);
      setError(null);
      setLoading(false);
      setLastSyncTimestamp(msg.timestamp);
      setSystemStatus((prev) =>
        prev
          ? {
              ...prev,
              mode: msg.mode,
              arduino_connected: msg.arduino_connected,
              raspberry_pi_online: true,
              timestamp: msg.timestamp,
            }
          : prev
      );
      return;
    }

    if (msg.type === 'sensor_update') {
      setLastSyncTimestamp(msg.timestamp);
      setSensors((prev) => {
        const current = prev[msg.sensor] ?? EMPTY_SENSORS[msg.sensor];
        const nextVal = typeof msg.value === 'number' ? msg.value : current.min_value;
        const minVal =
          typeof msg.value === 'number'
            ? current.min_value !== null
              ? Math.min(current.min_value, msg.value)
              : nextVal
            : current.min_value;
        const maxVal =
          typeof msg.value === 'number'
            ? current.max_value !== null
              ? Math.max(current.max_value, msg.value)
              : nextVal
            : current.max_value;

        return {
          ...prev,
          [msg.sensor]: {
            ...current,
            online: msg.online,
            status: msg.status,
            value: msg.value,
            raw_value: msg.raw_value,
            detected: msg.detected,
            unit: msg.unit,
            last_updated: msg.timestamp,
            min_value: minVal,
            max_value: maxVal,
          },
        };
      });

      if (msg.sensor === 'motion' && msg.detected) {
        setMotionEvents((prev) => [
          {
            timestamp: msg.timestamp,
            value: 1,
            raw_value: null,
            detected: true,
            status: msg.status,
          },
          ...prev.slice(0, 49),
        ]);
      }
      return;
    }

    if (msg.type === 'alert_created') {
      setAlerts((prev) => {
        if (prev.some((a) => a.id === msg.alert.id)) return prev;
        return [msg.alert, ...prev];
      });
      if (notifEnabledRef.current && msg.alert.severity === 'critical') {
        dispatchLocalAlertNotification(msg.alert).catch(() => {});
      }
      return;
    }

    if (msg.type === 'alert_updated') {
      setAlerts((prev) => prev.map((a) => (a.id === msg.alert.id ? msg.alert : a)));
      return;
    }

    if (msg.type === 'alerts_cleared_unread') {
      setAlerts((prev) => prev.map((a) => ({ ...a, is_read: true })));
      return;
    }

    if (msg.type === 'camera_status') {
      setCameraStatus(msg.camera);
      return;
    }

    if (msg.type === 'system_status') {
      setSystemStatus((prev) =>
        prev
          ? {
              ...prev,
              mode: msg.mode,
              arduino_connected: msg.arduino_connected,
              raspberry_pi_online: true,
              timestamp: msg.timestamp,
            }
          : prev
      );
    }
  }, []);

  // Initialize push notifications (register token only when backend_api mode is active)
  useEffect(() => {
    if (!configLoaded) return;
    initializeNotifications()
      .then((token) => {
        if (token && clientConfig.providerMode === 'backend_api') {
          apiClient.registerPushToken(token, Platform.OS).catch(() => {});
        }
      })
      .catch(() => {});
  }, [apiClient, clientConfig.providerMode, configLoaded]);

  // Keep local thresholds synchronized with active Raspberry Pi service without reconnecting
  useEffect(() => {
    if (piServiceRef.current) {
      piServiceRef.current.updateThresholds(clientConfig.localThresholds);
    }
  }, [clientConfig.localThresholds]);

  // Connect active data provider (temporary Raspberry Pi SSH tunnel OR future FastAPI backend)
  useEffect(() => {
    if (!configLoaded) return;

    let cancelled = false;
    // Reset transient state when switching providers/endpoints
    const resetTimer = setTimeout(() => {
      if (cancelled) return;
      setSensors(EMPTY_SENSORS);
      setSystemStatus(null);
      setAlerts([]);
      setMotionEvents([]);
      setCameraStatus(INITIAL_CAMERA_STATUS);
      setPiTelemetry(null);
      setLastSyncTimestamp(null);
      setError(null);
      setLoading(true);
    }, 0);

    if (clientConfig.providerMode === 'raspberry_pi_ssh') {
      const piService = new RealtimeSensorService(
        clientConfig.raspberryPi,
        clientConfig.localThresholds
      );
      piServiceRef.current = piService;

      const unsubscribe = piService.subscribeToUpdates({
        onData: (batch) => {
          applyPiBatch(batch);
        },
        onConnectionChange: (status) => {
          setConnectionStatus(status);
          setWsState(status.state);
          if (status.lastError && status.state !== 'connected') {
            setError(status.lastError);
          } else if (status.state === 'connected') {
            setError(null);
          }
        },
        onAlert: (alert) => {
          if (notifEnabledRef.current && alert.severity === 'critical') {
            dispatchLocalAlertNotification(alert).catch(() => {});
          }
        },
        onCameraChange: (cam) => {
          setCameraStatus(cam);
        },
        onError: (msg) => {
          setError(msg);
          setLoading(false);
        },
      });

      return () => {
        cancelled = true;
        clearTimeout(resetTimer);
        unsubscribe();
        piService.disconnect();
        if (piServiceRef.current === piService) {
          piServiceRef.current = null;
        }
      };
    }

    // Future / production FastAPI + WebSocket provider
    const initialRefreshTimer = setTimeout(() => {
      if (!cancelled) {
        void refreshAll();
      }
    }, 0);
    const ws = new SmartHomeWebSocket(clientConfig.serverIp, clientConfig.serverPort, {
      onStateChange: (state) => {
        setWsState(state);
        setConnectionStatus({
          state,
          sshTunnelActive: false,
          raspberryPiOnline: state === 'connected',
          arduinoConnected: Boolean(systemStatus?.arduino_connected),
          dataSourceStatus:
            state === 'connected'
              ? 'connected'
              : state === 'reconnecting' || state === 'connecting'
              ? 'connecting'
              : 'disconnected',
          host: clientConfig.serverIp || PROD_BACKEND_CONFIG.serverIp,
          port: clientConfig.serverPort || PROD_BACKEND_CONFIG.serverPort,
          lastSyncAt: lastSyncTimestamp,
          latencyMs: null,
          lastError: null,
          reconnectAttempt: 0,
          providerMode: 'backend_api',
        });
        if (state === 'connected') {
          setError(null);
        }
      },
      onMessage: handleWsMessage,
      onError: () => {
        // Handled cleanly via ConnectionBanner
      },
    });
    wsRef.current = ws;
    ws.connect();

    return () => {
      cancelled = true;
      clearTimeout(resetTimer);
      clearTimeout(initialRefreshTimer);
      ws.disconnect();
      wsRef.current = null;
    };
    // Intentionally depend on connection endpoints & providerMode, NOT localThresholds
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    configLoaded,
    clientConfig.providerMode,
    clientConfig.serverIp,
    clientConfig.serverPort,
    clientConfig.raspberryPi.piSshHost,
    clientConfig.raspberryPi.piSshPort,
    clientConfig.raspberryPi.piSshUser,
    clientConfig.raspberryPi.tunnelHost,
    clientConfig.raspberryPi.tunnelPort,
    clientConfig.raspberryPi.useSshTunnel,
    clientConfig.raspberryPi.apiToken,
    clientConfig.raspberryPi.pollIntervalMs,
    clientConfig.raspberryPi.requestTimeoutMs,
  ]);

  // Optional local offline fallback ticker only when explicitly opted-in (backend_api mode)
  useEffect(() => {
    if (
      clientConfig.providerMode !== 'backend_api' ||
      !clientConfig.offlineFallbackEnabled ||
      wsState === 'connected'
    ) {
      return;
    }
    const timer = setInterval(() => {
      setSensors(localMockDataService.nextTick());
      setSystemStatus(localMockDataService.getSystemStatus());
    }, 3000);
    return () => clearInterval(timer);
  }, [clientConfig.offlineFallbackEnabled, clientConfig.providerMode, wsState]);

  const reconnect = useCallback(() => {
    if (clientConfig.providerMode === 'raspberry_pi_ssh') {
      piServiceRef.current?.reconnect();
      return;
    }
    refreshAll();
    wsRef.current?.reconnectNow();
  }, [clientConfig.providerMode, refreshAll]);

  const markAlertRead = useCallback(
    async (id: string) => {
      if (clientConfig.providerMode === 'raspberry_pi_ssh') {
        const updated = piServiceRef.current?.markAlertRead(id);
        if (updated) {
          setAlerts((prev) => prev.map((a) => (a.id === id ? updated : a)));
        }
        return;
      }
      const res = await apiClient.markAlertRead(id);
      setAlerts((prev) => prev.map((a) => (a.id === id ? res.alert : a)));
    },
    [apiClient, clientConfig.providerMode]
  );

  const markAlertResolved = useCallback(
    async (id: string) => {
      if (clientConfig.providerMode === 'raspberry_pi_ssh') {
        const updated = piServiceRef.current?.markAlertResolved(id);
        if (updated) {
          setAlerts((prev) => prev.map((a) => (a.id === id ? updated : a)));
        }
        return;
      }
      const res = await apiClient.markAlertResolved(id);
      setAlerts((prev) => prev.map((a) => (a.id === id ? res.alert : a)));
    },
    [apiClient, clientConfig.providerMode]
  );

  const markAllAlertsRead = useCallback(async () => {
    if (clientConfig.providerMode === 'raspberry_pi_ssh') {
      piServiceRef.current?.markAllAlertsRead();
      setAlerts((prev) => prev.map((a) => ({ ...a, is_read: true })));
      return;
    }
    await apiClient.markAllAlertsRead();
    setAlerts((prev) => prev.map((a) => ({ ...a, is_read: true })));
  }, [apiClient, clientConfig.providerMode]);

  const saveBackendSettings = useCallback(
    async (patch: Partial<RuntimeSettings>) => {
      if (clientConfig.providerMode === 'raspberry_pi_ssh') {
        const nextThresholds = {
          ...clientConfig.localThresholds,
          ...(patch.thresholds
            ? {
                temp_min: patch.thresholds.temp_min,
                temp_max: patch.thresholds.temp_max,
                humidity_min: patch.thresholds.humidity_min,
                humidity_max: patch.thresholds.humidity_max,
                gas_alarm_below: patch.thresholds.gas_raw_threshold,
              }
            : {}),
          ...(patch.notifications
            ? {
                cooldown_seconds: patch.notifications.cooldown_seconds,
                motion_alerts_enabled: patch.notifications.motion_enabled,
              }
            : {}),
        };
        await updateClientConfig({ localThresholds: nextThresholds });
        piServiceRef.current?.updateThresholds(nextThresholds);
        return {
          ...synthesizedPiSettings,
          thresholds: {
            temp_min: nextThresholds.temp_min,
            temp_max: nextThresholds.temp_max,
            humidity_min: nextThresholds.humidity_min,
            humidity_max: nextThresholds.humidity_max,
            gas_raw_threshold: nextThresholds.gas_alarm_below,
          },
          notifications: {
            ...synthesizedPiSettings.notifications,
            cooldown_seconds: nextThresholds.cooldown_seconds,
            motion_enabled: nextThresholds.motion_alerts_enabled,
          },
        };
      }

      const updated = await apiClient.updateSettings(patch);
      setBackendSettings(updated);
      await refreshAll();
      return updated;
    },
    [
      apiClient,
      clientConfig.localThresholds,
      clientConfig.providerMode,
      refreshAll,
      synthesizedPiSettings,
      updateClientConfig,
    ]
  );

  const triggerMockEvent = useCallback(
    async (scenario: MockScenario) => {
      if (clientConfig.providerMode === 'raspberry_pi_ssh') {
        throw new Error('Mock simulator is only available in Backend API Mock Mode.');
      }
      await apiClient.triggerMockEvent(scenario);
    },
    [apiClient, clientConfig.providerMode]
  );

  const fetchHistory = useCallback(
    async (range: TimeRange, sensor?: SensorName) => {
      if (clientConfig.providerMode === 'raspberry_pi_ssh') {
        if (!piServiceRef.current) {
          return {
            range,
            mode: 'hardware' as const,
            temperature: [],
            humidity: [],
            gas: [],
            motion_events: [],
            system_events: [],
            alerts: [],
          };
        }
        return piServiceRef.current.getHistory(range, sensor);
      }
      if (clientConfig.offlineFallbackEnabled && wsState !== 'connected') {
        return localMockDataService.getHistory(range);
      }
      return apiClient.getHistory(range, sensor);
    },
    [apiClient, clientConfig.offlineFallbackEnabled, clientConfig.providerMode, wsState]
  );

  const unreadAlertsCount = useMemo(
    () => alerts.filter((a) => !a.is_read).length,
    [alerts]
  );
  const activeAlertsCount = useMemo(
    () => alerts.filter((a) => !a.is_resolved).length,
    [alerts]
  );
  const criticalAlertsCount = useMemo(
    () => alerts.filter((a) => !a.is_resolved && a.severity === 'critical').length,
    [alerts]
  );

  const overallStatus = useMemo<OverallHomeStatus>(() => {
    if (
      wsState !== 'connected' &&
      !clientConfig.offlineFallbackEnabled &&
      !systemStatus?.raspberry_pi_online
    ) {
      return 'offline';
    }
    if (systemStatus && !systemStatus.arduino_connected) {
      return 'offline';
    }
    if (
      criticalAlertsCount > 0 ||
      Object.values(sensors).some((s) => s.status === 'critical')
    ) {
      return 'critical';
    }
    if (
      activeAlertsCount > 0 ||
      Object.values(sensors).some((s) => s.status === 'warning')
    ) {
      return 'warning';
    }
    return 'normal';
  }, [
    wsState,
    clientConfig.offlineFallbackEnabled,
    systemStatus,
    criticalAlertsCount,
    activeAlertsCount,
    sensors,
  ]);

  const lastMotionTimestamp = useMemo(() => {
    if (motionEvents.length > 0) return motionEvents[0].timestamp;
    return sensors.motion.detected ? sensors.motion.last_updated : null;
  }, [motionEvents, sensors.motion]);

  const effectiveSettings =
    clientConfig.providerMode === 'raspberry_pi_ssh'
      ? synthesizedPiSettings
      : backendSettings;

  const effectiveConnectionStatus = useMemo<ProviderConnectionStatus>(() => {
    if (clientConfig.providerMode === 'raspberry_pi_ssh') {
      return connectionStatus;
    }
    return {
      ...connectionStatus,
      state: wsState,
      raspberryPiOnline: wsState === 'connected' || Boolean(systemStatus?.raspberry_pi_online),
      arduinoConnected: Boolean(systemStatus?.arduino_connected),
      lastSyncAt: lastSyncTimestamp,
      providerMode: 'backend_api',
    };
  }, [
    clientConfig.providerMode,
    connectionStatus,
    lastSyncTimestamp,
    systemStatus?.arduino_connected,
    systemStatus?.raspberry_pi_online,
    wsState,
  ]);

  return (
    <SmartHomeContext.Provider
      value={{
        providerMode: clientConfig.providerMode,
        connectionStatus: effectiveConnectionStatus,
        lastSyncTimestamp,
        cameraStatus,
        piTelemetry,
        sensors,
        systemStatus,
        backendSettings: effectiveSettings,
        alerts,
        motionEvents,
        lastMotionTimestamp,
        wsState,
        loading,
        error,
        overallStatus,
        unreadAlertsCount,
        activeAlertsCount,
        criticalAlertsCount,
        refreshAll,
        reconnect,
        markAlertRead,
        markAlertResolved,
        markAllAlertsRead,
        saveBackendSettings,
        triggerMockEvent,
        fetchHistory,
      }}
    >
      {children}
    </SmartHomeContext.Provider>
  );
}

export function useSmartHome(): SmartHomeContextValue {
  const ctx = useContext(SmartHomeContext);
  if (!ctx) throw new Error('useSmartHome must be used inside SmartHomeProvider');
  return ctx;
}
