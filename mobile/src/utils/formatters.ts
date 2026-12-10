import {
  AlertCategory,
  AlertSeverity,
  CameraConnectionStatus,
  OverallHomeStatus,
  SensorStatus,
  TemperatureUnit,
} from '../types/smarthome';
import { SmartHomeSemanticColors } from '../theme/theme';

export function convertTemperature(valueC: number, unit: TemperatureUnit): number {
  if (unit === 'F') {
    return (valueC * 9) / 5 + 32;
  }
  return valueC;
}

export function formatTemperature(
  value: number | boolean | null | undefined,
  unit: TemperatureUnit
): string {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return '--';
  }
  const converted = convertTemperature(value, unit);
  return `${converted.toFixed(1)}°${unit}`;
}

export function formatHumidity(value: number | boolean | null | undefined): string {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return '--';
  }
  return `${value.toFixed(1)}%`;
}

export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'No updates yet';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 5) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

export function getStatusVisuals(
  status: SensorStatus | OverallHomeStatus | CameraConnectionStatus | 'online',
  colors: SmartHomeSemanticColors
): { color: string; bg: string; label: string } {
  switch (status) {
    case 'normal':
    case 'online':
      return { color: colors.normal, bg: colors.normalBg, label: status === 'online' ? 'Online' : 'Normal' };
    case 'warning':
    case 'connecting':
      return {
        color: colors.warning,
        bg: colors.warningBg,
        label: status === 'connecting' ? 'Connecting' : 'Warning',
      };
    case 'critical':
    case 'error':
      return {
        color: colors.critical,
        bg: colors.criticalBg,
        label: status === 'error' ? 'Error' : 'Critical',
      };
    case 'not_connected':
      return { color: colors.info, bg: colors.infoBg, label: 'Not Connected' };
    case 'offline':
    default:
      return { color: colors.offline, bg: colors.offlineBg, label: 'Offline' };
  }
}

export function getAlertVisuals(
  category: AlertCategory,
  severity: AlertSeverity,
  colors: SmartHomeSemanticColors
): { color: string; bg: string; icon: string } {
  if (category === 'CRITICAL' || severity === 'critical') {
    return { color: colors.critical, bg: colors.criticalBg, icon: 'alert-octagon' };
  }
  if (category === 'WARNING' || severity === 'warning') {
    return { color: colors.warning, bg: colors.warningBg, icon: 'alert' };
  }
  if (category === 'MOTION') {
    return { color: colors.info, bg: colors.infoBg, icon: 'motion-sensor' };
  }
  return { color: colors.offline, bg: colors.offlineBg, icon: 'lan-disconnect' };
}
