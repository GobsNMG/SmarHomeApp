import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { ThemeMode } from '../../types/hub';
import {
  HomesStore,
  LEGACY_SERVER_URL_STORAGE_KEY,
  type KeyValueStorageAdapter,
  type SecretStorageAdapter,
} from './homesStore';

const THEME_STORAGE_KEY = '@smarthome_theme_mode_v1';

// Web keeps Bearer tokens strictly in heap memory (never localStorage/sessionStorage).
const webMemorySecrets = new Map<string, string>();

const asyncStorageAdapter: KeyValueStorageAdapter = {
  async getItem(key: string): Promise<string | null> {
    return AsyncStorage.getItem(key);
  },
  async setItem(key: string, value: string): Promise<void> {
    await AsyncStorage.setItem(key, value);
  },
  async removeItem(key: string): Promise<void> {
    await AsyncStorage.removeItem(key);
  },
};

const secureStoreAdapter: SecretStorageAdapter = {
  async getSecret(key: string): Promise<string | null> {
    if (Platform.OS === 'web') {
      return webMemorySecrets.get(key) ?? null;
    }
    try {
      const value = await SecureStore.getItemAsync(key);
      return value && value.trim() ? value.trim() : null;
    } catch {
      return null;
    }
  },
  async setSecret(key: string, value: string): Promise<void> {
    const clean = value.trim();
    if (!clean) {
      await this.deleteSecret(key);
      return;
    }
    if (Platform.OS === 'web') {
      webMemorySecrets.set(key, clean);
      return;
    }
    await SecureStore.setItemAsync(key, clean, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  },
  async deleteSecret(key: string): Promise<void> {
    webMemorySecrets.delete(key);
    if (Platform.OS === 'web') {
      return;
    }
    try {
      await SecureStore.deleteItemAsync(key);
    } catch {
      // ignore missing key
    }
  },
};

/** Default platform-bound multi-home store (AsyncStorage metadata + SecureStore/RAM secrets). */
export const homesStore = new HomesStore({
  kv: asyncStorageAdapter,
  secrets: secureStoreAdapter,
});

/** Non-secret server URL preference (LAN / WireGuard VPN endpoint). */
export async function loadSavedServerUrl(): Promise<string | null> {
  try {
    const val = await AsyncStorage.getItem(LEGACY_SERVER_URL_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export async function saveServerUrl(url: string): Promise<void> {
  try {
    await AsyncStorage.setItem(LEGACY_SERVER_URL_STORAGE_KEY, url.trim());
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
