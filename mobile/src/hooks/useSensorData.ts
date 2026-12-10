import { useSmartHome } from '../context/SmartHomeContext';

/**
 * Common provider-agnostic hook for screens/components consuming real-time
 * sensor telemetry, alerts, motion history, and sync status.
 */
export function useSensorData() {
  const {
    providerMode,
    connectionStatus,
    lastSyncTimestamp,
    piTelemetry,
    sensors,
    systemStatus,
    alerts,
    motionEvents,
    lastMotionTimestamp,
    overallStatus,
    loading,
    error,
    refreshAll,
    fetchHistory,
  } = useSmartHome();

  return {
    providerMode,
    connectionStatus,
    lastSyncTimestamp,
    piTelemetry,
    sensors,
    systemStatus,
    alerts,
    motionEvents,
    lastMotionTimestamp,
    overallStatus,
    loading,
    error,
    refresh: refreshAll,
    fetchHistory,
  };
}
