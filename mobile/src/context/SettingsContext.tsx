import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  DEFAULT_PROVIDER_MODE,
  DEV_RASPBERRY_PI_CONFIG,
  PROD_BACKEND_CONFIG,
  PROVISIONAL_ALERT_THRESHOLDS,
} from '../config/connectionConfig';
import { SmartHomeApiClient } from '../services/api';
import { RaspberryPiConnection } from '../services/raspberry/RaspberryPiConnection';
import { AppTheme, darkAppTheme, lightAppTheme } from '../theme/theme';
import { PiHubState, RaspberryPiConnectionConfig } from '../types/RaspberryPi';
import { ClientServerConfig, HealthResponse } from '../types/smarthome';

const STORAGE_KEY = '@smarthome/client_config_v2';

const DEFAULT_CLIENT_CONFIG: ClientServerConfig = {
  providerMode: DEFAULT_PROVIDER_MODE,
  serverIp: PROD_BACKEND_CONFIG.serverIp,
  serverPort: PROD_BACKEND_CONFIG.serverPort,
  temperatureUnit: 'C',
  themePreference: 'dark',
  localNotificationsEnabled: true,
  kioskAutoRefreshSeconds: 5,
  offlineFallbackEnabled: false,
  raspberryPi: DEV_RASPBERRY_PI_CONFIG,
  localThresholds: PROVISIONAL_ALERT_THRESHOLDS,
};

interface SettingsContextValue {
  clientConfig: ClientServerConfig;
  configLoaded: boolean;
  theme: AppTheme;
  apiClient: SmartHomeApiClient;
  updateClientConfig: (patch: Partial<ClientServerConfig>) => Promise<void>;
  testServerConnection: (
    ip?: string,
    port?: number
  ) => Promise<{ health: HealthResponse; latencyMs: number }>;
  testRaspberryPiConnection: (
    override?: Partial<RaspberryPiConnectionConfig>
  ) => Promise<{ state: PiHubState; latencyMs: number }>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [clientConfig, setClientConfig] = useState<ClientServerConfig>(DEFAULT_CLIENT_CONFIG);
  const [configLoaded, setConfigLoaded] = useState(false);

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!mounted || !raw) return;
        try {
          const parsed = JSON.parse(raw) as Partial<ClientServerConfig>;
          setClientConfig((prev) => ({
            ...prev,
            ...parsed,
            raspberryPi: {
              ...prev.raspberryPi,
              ...(parsed.raspberryPi ?? {}),
            },
            localThresholds: {
              ...prev.localThresholds,
              ...(parsed.localThresholds ?? {}),
            },
          }));
        } catch {
          // ignore corrupted storage
        }
      })
      .finally(() => {
        if (mounted) setConfigLoaded(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const apiClient = useMemo(
    () => new SmartHomeApiClient(clientConfig.serverIp, clientConfig.serverPort),
    [clientConfig.serverIp, clientConfig.serverPort]
  );

  const theme = useMemo(
    () => (clientConfig.themePreference === 'light' ? lightAppTheme : darkAppTheme),
    [clientConfig.themePreference]
  );

  const updateClientConfig = useCallback(async (patch: Partial<ClientServerConfig>) => {
    setClientConfig((prev) => {
      const next: ClientServerConfig = {
        ...prev,
        ...patch,
        raspberryPi: patch.raspberryPi
          ? { ...prev.raspberryPi, ...patch.raspberryPi }
          : prev.raspberryPi,
        localThresholds: patch.localThresholds
          ? { ...prev.localThresholds, ...patch.localThresholds }
          : prev.localThresholds,
      };
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const testServerConnection = useCallback(
    async (ip?: string, port?: number) => {
      const targetIp = ip?.trim() || clientConfig.serverIp;
      const targetPort = port || clientConfig.serverPort;
      const probe = new SmartHomeApiClient(targetIp, targetPort, 4500);
      return probe.getHealth();
    },
    [clientConfig.serverIp, clientConfig.serverPort]
  );

  const testRaspberryPiConnection = useCallback(
    async (override?: Partial<RaspberryPiConnectionConfig>) => {
      const targetCfg: RaspberryPiConnectionConfig = {
        ...clientConfig.raspberryPi,
        ...override,
      };
      const probe = new RaspberryPiConnection(targetCfg);
      return probe.testConnection();
    },
    [clientConfig.raspberryPi]
  );

  return (
    <SettingsContext.Provider
      value={{
        clientConfig,
        configLoaded,
        theme,
        apiClient,
        updateClientConfig,
        testServerConnection,
        testRaspberryPiConnection,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider');
  return ctx;
}
