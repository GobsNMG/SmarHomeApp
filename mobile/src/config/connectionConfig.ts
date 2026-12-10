import { Platform } from 'react-native';

import { RaspberryPiConnectionConfig } from '../types/RaspberryPi';
import { AlertThresholdSettings, DataProviderMode } from '../types/Sensor';

/**
 * Default development host for reaching the local SSH tunnel from Expo:
 * - Android Emulator maps host loopback to 10.0.2.2
 * - Web / iOS Simulator / local tooling use localhost
 * - Physical Android device on LAN should set tunnelHost to the dev machine's LAN IP in Settings
 */
const DEFAULT_TUNNEL_HOST = Platform.OS === 'android' ? '10.0.2.2' : 'localhost';

export const DEFAULT_PROVIDER_MODE: DataProviderMode = 'raspberry_pi_ssh';

/**
 * Temporary development configuration for accessing the Raspberry Pi 4 hub
 * (`127.0.0.1:8080` on the Pi) via an SSH local port-forwarding tunnel.
 * SSH credentials are NEVER stored or handled inside the mobile application.
 */
export const DEV_RASPBERRY_PI_CONFIG: RaspberryPiConnectionConfig = {
  piSshHost: '192.168.0.103',
  piSshUser: 'admin',
  piSshPort: 22,
  tunnelHost: DEFAULT_TUNNEL_HOST,
  tunnelPort: 8080,
  useSshTunnel: true,
  apiToken: '',
  pollIntervalMs: 1500,
  requestTimeoutMs: 4500,
  maxReconnectDelayMs: 15000,
};

/**
 * Future production configuration for the dedicated Smart Home FastAPI backend
 * running directly on Raspberry Pi 4.
 */
export const PROD_BACKEND_CONFIG = {
  serverIp: DEFAULT_TUNNEL_HOST,
  serverPort: 8000,
};

/**
 * Alert threshold configuration.
 * - `gas_alarm_below: 100` comes directly from HackAtlonACIEE (`GAS_EMERGENCY_RAW = 100`
 *   in `sketch_dec9a.ino` and `-gas-alarm-below 100` in `main.go`). Clean air reads ~1017.
 * - Temperature, humidity, and `gas_warning_below` are PROVISIONAL app-side thresholds
 *   because HackAtlonACIEE does not define temperature/humidity alarm limits.
 */
export const PROVISIONAL_ALERT_THRESHOLDS: AlertThresholdSettings = {
  temp_min: 15,
  temp_max: 30,
  humidity_min: 25,
  humidity_max: 70,
  gas_alarm_below: 100,
  gas_warning_below: 250,
  cooldown_seconds: 60,
  motion_alerts_enabled: true,
};
