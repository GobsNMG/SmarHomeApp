import { useCallback } from 'react';
import { useSettings } from '../context/SettingsContext';
import { useSmartHome } from '../context/SmartHomeContext';
import { RaspberryPiConnectionConfig } from '../types/RaspberryPi';
import { DataProviderMode } from '../types/Sensor';

/**
 * Centralized hook for managing the Raspberry Pi / SSH tunnel connection,
 * provider switching (dev SSH vs prod backend), and manual reconnection.
 */
export function useRaspberryPiConnection() {
  const { clientConfig, updateClientConfig, testRaspberryPiConnection } = useSettings();
  const { providerMode, connectionStatus, lastSyncTimestamp, reconnect } = useSmartHome();

  const updateRaspberryPiConfig = useCallback(
    async (patch: Partial<RaspberryPiConnectionConfig>) => {
      await updateClientConfig({
        raspberryPi: {
          ...clientConfig.raspberryPi,
          ...patch,
        },
      });
    },
    [clientConfig.raspberryPi, updateClientConfig]
  );

  const switchProviderMode = useCallback(
    async (mode: DataProviderMode) => {
      await updateClientConfig({ providerMode: mode });
    },
    [updateClientConfig]
  );

  return {
    providerMode,
    config: clientConfig.raspberryPi,
    connectionStatus,
    lastSyncTimestamp,
    reconnect,
    testConnection: testRaspberryPiConnection,
    updateRaspberryPiConfig,
    switchProviderMode,
  };
}
