import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { ThemeMode } from '../../types/hub';

const SECURE_TOKEN_KEY = 'smarthome_api_bearer_token_v1';
const SERVER_URL_STORAGE_KEY = '@smarthome_server_url_v1';
const THEME_STORAGE_KEY = '@smarthome_theme_mode_v1';

// Web keeps the Bearer token strictly in heap memory (never localStorage/sessionStorage).
let webMemoryToken: string | null = null;

/**
 * Loads the persisted Bearer token from native SecureStore (Android Keystore / iOS Keychain).
 * On web, returns only the in-memory token for the active tab session.
 */
export async function loadBearerToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return webMemoryToken;
  }
  try {
    const value = await SecureStore.getItemAsync(SECURE_TOKEN_KEY);
    return value && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Saves the Bearer token exclusively in native SecureStore (Android/iOS),
 * or in process memory on web. Never stores secrets in AsyncStorage or URLs.
 */
export async function saveBearerToken(token: string): Promise<void> {
  const clean = token.trim();
  if (!clean) {
    await clearBearerToken();
    return;
  }
  if (Platform.OS === 'web') {
    webMemoryToken = clean;
    return;
  }
  await SecureStore.setItemAsync(SECURE_TOKEN_KEY, clean, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

/** Removes the stored Bearer token on logout or 401 unauthorized responses. */
export async function clearBearerToken(): Promise<void> {
  webMemoryToken = null;
  if (Platform.OS === 'web') {
    return;
  }
  try {
    await SecureStore.deleteItemAsync(SECURE_TOKEN_KEY);
  } catch {
    // ignore missing key
  }
}

/** Non-secret server URL preference (LAN / WireGuard VPN endpoint). */
export async function loadSavedServerUrl(): Promise<string | null> {
  try {
    const val = await AsyncStorage.getItem(SERVER_URL_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export async function saveServerUrl(url: string): Promise<void> {
  try {
    await AsyncStorage.setItem(SERVER_URL_STORAGE_KEY, url.trim());
  } catch {
    // ignore storage errors
  }
}

/** Non-secret UI theme preference (`dark` | `light`). */
export async function loadSavedThemeMode(): Promise<ThemeMode> {
  try {
    const val = await AsyncStorage.getItem(THEME_STORAGE_KEY);
    return val === 'light' || val === 'dark' ? val : 'light';
  } catch {
    return 'light';
  }
}

export async function saveThemeMode(mode: ThemeMode): Promise<void> {
  try {
    await AsyncStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}
