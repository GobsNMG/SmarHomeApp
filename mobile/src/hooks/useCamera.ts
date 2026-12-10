import { useCallback, useEffect, useState } from 'react';
import { useSettings } from '../context/SettingsContext';
import { useSmartHome } from '../context/SmartHomeContext';
import { CameraStatusResponse } from '../types/smarthome';

/**
 * Decoupled Camera hook.
 * Strictly separated from sensor monitoring so camera streaming / status checks
 * never block or mix with Arduino sensor telemetry.
 * Reads live Pi hub camera status in raspberry_pi_ssh mode and REST API status
 * in backend_api mode.
 */
export function useCamera() {
  const { apiClient, configLoaded, clientConfig } = useSettings();
  const { cameraStatus, refreshAll, loading: smartHomeLoading } = useSmartHome();
  const [backendCamera, setBackendCamera] = useState<CameraStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPiMode = clientConfig.providerMode === 'raspberry_pi_ssh';

  const loadStatus = useCallback(async () => {
    if (isPiMode) {
      setError(null);
      await refreshAll();
      setLoading(false);
      return;
    }

    try {
      setError(null);
      const data = await apiClient.getCameraStatus();
      setBackendCamera(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to fetch camera status');
    } finally {
      setLoading(false);
    }
  }, [apiClient, isPiMode, refreshAll]);

  const checkCameraConnection = useCallback(async () => {
    setChecking(true);
    try {
      setError(null);
      if (isPiMode) {
        await refreshAll();
      } else {
        const data = await apiClient.checkCamera();
        setBackendCamera(data);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Camera connection check failed');
    } finally {
      setChecking(false);
    }
  }, [apiClient, isPiMode, refreshAll]);

  useEffect(() => {
    if (!configLoaded || isPiMode) return;
    let cancelled = false;
    void apiClient
      .getCameraStatus()
      .then((data) => {
        if (cancelled) return;
        setError(null);
        setBackendCamera(data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to fetch camera status');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiClient, configLoaded, isPiMode]);

  return {
    camera: isPiMode ? cameraStatus : backendCamera,
    loading: isPiMode ? smartHomeLoading && !cameraStatus.configured : loading,
    checking,
    error,
    loadStatus,
    checkCameraConnection,
  };
}
