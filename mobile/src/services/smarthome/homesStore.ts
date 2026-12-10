import type { HomeAuthKind, StoredHome } from '../../types/hub';
import { normalizeBaseUrl } from './parsers';

export const HOMES_STORAGE_KEY = '@smarthome_homes_v1';
export const ACTIVE_HOME_STORAGE_KEY = '@smarthome_active_home_v1';
export const LEGACY_SERVER_URL_STORAGE_KEY = '@smarthome_server_url_v1';
export const LEGACY_SECURE_TOKEN_KEY = 'smarthome_api_bearer_token_v1';
export const TOKEN_KEY_PREFIX = 'smarthome_token_';
export const PHONE_KEY_PREFIX = 'smarthome_phonekey_';

const SAFE_ID_RE = /^[A-Za-z0-9._-]{1,80}$/;
const HUB_KEY_RE = /^[A-Za-z0-9_-]{43}$/;

export interface KeyValueStorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface SecretStorageAdapter {
  getSecret(key: string): Promise<string | null>;
  setSecret(key: string, value: string): Promise<void>;
  deleteSecret(key: string): Promise<void>;
}

/**
 * Strict per-home credentials union: an encrypted home carries ONLY its X25519 private key
 * and pinned hub public key (never a Bearer token), so encrypted homes can never downgrade.
 */
export type HomeCredentials =
  | { kind: 'token'; token: string }
  | { kind: 'encrypted'; secretKey: string; hubKey: string };

export interface BootstrapHomesResult {
  homes: StoredHome[];
  activeHome: StoredHome | null;
  activeCredentials: HomeCredentials | null;
  /** Convenience alias: non-null only when activeCredentials.kind === 'token'. */
  activeToken: string | null;
  legacyServerUrl: string | null;
}

export interface RemoveHomeResult {
  removed: StoredHome | null;
  homes: StoredHome[];
  nextActiveHome: StoredHome | null;
  nextActiveCredentials: HomeCredentials | null;
  /** Convenience alias: non-null only when nextActiveCredentials.kind === 'token'. */
  nextActiveToken: string | null;
}

export interface UnauthorizedRemovalResult extends RemoveHomeResult {
  notice: string;
}

export function tokenKeyForHome(phoneId: string): string {
  const clean = phoneId.trim();
  if (!SAFE_ID_RE.test(clean)) {
    throw new Error('Invalid phoneId for secure token storage');
  }
  return `${TOKEN_KEY_PREFIX}${clean}`;
}

export function phoneKeyForHome(phoneId: string): string {
  const clean = phoneId.trim();
  if (!SAFE_ID_RE.test(clean)) {
    throw new Error('Invalid phoneId for secure key storage');
  }
  return `${PHONE_KEY_PREFIX}${clean}`;
}

export function homeLabelFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(normalizeBaseUrl(rawUrl));
    return parsed.host.slice(0, 40) || 'SmartHome';
  } catch {
    const cleaned = rawUrl.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim();
    return cleaned.slice(0, 40) || 'SmartHome';
  }
}

export function formatRemovedNotice(homeName?: string | null): string {
  const label = homeName && homeName.trim() ? homeName.trim() : 'this home';
  return `This phone was removed from ${label}. Scan a new code.`;
}

function sanitizeStoredHome(raw: unknown): StoredHome | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const phoneId = typeof obj.phoneId === 'string' ? obj.phoneId.trim() : '';
  if (!SAFE_ID_RE.test(phoneId)) {
    return null;
  }

  let activeHub: string;
  try {
    activeHub = typeof obj.activeHub === 'string' ? normalizeBaseUrl(obj.activeHub) : '';
  } catch {
    return null;
  }
  if (!activeHub) return null;

  const rawHubs = Array.isArray(obj.hubs) ? obj.hubs : [];
  const hubs: string[] = [];
  for (const h of rawHubs) {
    if (typeof h === 'string') {
      try {
        const normalized = normalizeBaseUrl(h);
        if (!hubs.includes(normalized)) {
          hubs.push(normalized);
        }
      } catch {
        // skip invalid hub entries
      }
    }
  }
  if (!hubs.includes(activeHub)) {
    hubs.unshift(activeHub);
  }

  const rawHome = typeof obj.home === 'string' ? obj.home.trim().slice(0, 40) : '';
  const home = rawHome || homeLabelFromUrl(activeHub);
  const pairedAt =
    typeof obj.pairedAt === 'string' && obj.pairedAt.trim()
      ? obj.pairedAt.trim()
      : new Date().toISOString();

  const authKind: HomeAuthKind =
    obj.authKind === 'encrypted'
      ? 'encrypted'
      : obj.authKind === 'token'
      ? 'token'
      : 'paired';

  const rawHubKey = typeof obj.hubKey === 'string' ? obj.hubKey.trim() : '';
  const hubKey = HUB_KEY_RE.test(rawHubKey) ? rawHubKey : undefined;
  if (authKind === 'encrypted' && !hubKey) {
    return null;
  }

  const phoneName =
    typeof obj.phoneName === 'string' && obj.phoneName.trim()
      ? obj.phoneName.trim().slice(0, 40)
      : undefined;

  const clean: StoredHome = {
    phoneId,
    home,
    hubs,
    activeHub,
    pairedAt,
    authKind,
  };
  if (hubKey) {
    clean.hubKey = hubKey;
  }
  if (phoneName) {
    clean.phoneName = phoneName;
  }
  return clean;
}

function stripToNonSecretHome(entry: StoredHome): StoredHome {
  const clean: StoredHome = {
    phoneId: entry.phoneId.trim(),
    home: entry.home.trim().slice(0, 40) || homeLabelFromUrl(entry.activeHub),
    hubs: [...entry.hubs],
    activeHub: entry.activeHub,
    pairedAt: entry.pairedAt,
    authKind: entry.authKind,
  };
  if (entry.hubKey && HUB_KEY_RE.test(entry.hubKey.trim())) {
    clean.hubKey = entry.hubKey.trim();
  }
  if (entry.phoneName && entry.phoneName.trim()) {
    clean.phoneName = entry.phoneName.trim().slice(0, 40);
  }
  return clean;
}

function tokenFromCredentials(creds: HomeCredentials | null): string | null {
  return creds?.kind === 'token' ? creds.token : null;
}

/**
 * Multi-home storage manager.
 *
 * Security invariants:
 * - Only non-secret `StoredHome` metadata (including public `hubKey`) is ever persisted
 *   in AsyncStorage (`@smarthome_homes_v1`).
 * - Encrypted phone private keys live exclusively in SecureStore under `smarthome_phonekey_<phoneId>`.
 * - Legacy/token Bearer secrets live exclusively in SecureStore under `smarthome_token_<phoneId>`.
 * - Handling 401 / `phone_removed` deletes ONLY the affected home's secret and metadata,
 *   preserving all other homes.
 */
export class HomesStore {
  private readonly kv: KeyValueStorageAdapter;
  private readonly secrets: SecretStorageAdapter;

  constructor(deps: { kv: KeyValueStorageAdapter; secrets: SecretStorageAdapter }) {
    this.kv = deps.kv;
    this.secrets = deps.secrets;
  }

  async loadHomes(): Promise<StoredHome[]> {
    try {
      const raw = await this.kv.getItem(HOMES_STORAGE_KEY);
      if (!raw || !raw.trim()) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      const out: StoredHome[] = [];
      const seen = new Set<string>();
      for (const item of parsed) {
        const clean = sanitizeStoredHome(item);
        if (clean && !seen.has(clean.phoneId)) {
          seen.add(clean.phoneId);
          out.push(clean);
        }
      }
      return out;
    } catch {
      return [];
    }
  }

  async saveHomes(homes: StoredHome[]): Promise<void> {
    const nonSecret = homes.map(stripToNonSecretHome);
    await this.kv.setItem(HOMES_STORAGE_KEY, JSON.stringify(nonSecret));
  }

  async loadActiveHomeId(): Promise<string | null> {
    try {
      const raw = await this.kv.getItem(ACTIVE_HOME_STORAGE_KEY);
      return raw && raw.trim() ? raw.trim() : null;
    } catch {
      return null;
    }
  }

  async saveActiveHomeId(phoneId: string | null): Promise<void> {
    if (!phoneId || !phoneId.trim()) {
      await this.kv.removeItem(ACTIVE_HOME_STORAGE_KEY);
      return;
    }
    await this.kv.setItem(ACTIVE_HOME_STORAGE_KEY, phoneId.trim());
  }

  async loadHomeToken(phoneId: string): Promise<string | null> {
    try {
      const val = await this.secrets.getSecret(tokenKeyForHome(phoneId));
      return val && val.trim() ? val.trim() : null;
    } catch {
      return null;
    }
  }

  async saveHomeToken(phoneId: string, token: string): Promise<void> {
    const clean = token.trim();
    if (!clean) {
      await this.deleteHomeToken(phoneId);
      return;
    }
    await this.secrets.setSecret(tokenKeyForHome(phoneId), clean);
  }

  async deleteHomeToken(phoneId: string): Promise<void> {
    try {
      await this.secrets.deleteSecret(tokenKeyForHome(phoneId));
    } catch {
      // ignore missing key
    }
  }

  async loadHomeSecretKey(phoneId: string): Promise<string | null> {
    try {
      const val = await this.secrets.getSecret(phoneKeyForHome(phoneId));
      return val && val.trim() ? val.trim() : null;
    } catch {
      return null;
    }
  }

  async saveHomeSecretKey(phoneId: string, secretKey: string): Promise<void> {
    const clean = secretKey.trim();
    if (!clean) {
      await this.deleteHomeSecretKey(phoneId);
      return;
    }
    await this.secrets.setSecret(phoneKeyForHome(phoneId), clean);
  }

  async deleteHomeSecretKey(phoneId: string): Promise<void> {
    try {
      await this.secrets.deleteSecret(phoneKeyForHome(phoneId));
    } catch {
      // ignore missing key
    }
  }

  async loadHomeCredentials(home: StoredHome): Promise<HomeCredentials | null> {
    if (home.authKind === 'encrypted') {
      if (!home.hubKey || !HUB_KEY_RE.test(home.hubKey)) {
        return null;
      }
      const secretKey = await this.loadHomeSecretKey(home.phoneId);
      if (!secretKey) return null;
      return { kind: 'encrypted', secretKey, hubKey: home.hubKey };
    }
    const token = await this.loadHomeToken(home.phoneId);
    if (!token) return null;
    return { kind: 'token', token };
  }

  async loadLegacyServerUrl(): Promise<string | null> {
    try {
      const val = await this.kv.getItem(LEGACY_SERVER_URL_STORAGE_KEY);
      return val && val.trim() ? val.trim() : null;
    } catch {
      return null;
    }
  }

  async saveLegacyServerUrl(url: string): Promise<void> {
    try {
      await this.kv.setItem(LEGACY_SERVER_URL_STORAGE_KEY, url.trim());
    } catch {
      // ignore storage errors
    }
  }

  /**
   * Loads saved homes + active home credentials, performing one-time migration from legacy
   * single-token storage (`smarthome_api_bearer_token_v1` + `@smarthome_server_url_v1`)
   * if present and no multi-home list exists yet.
   */
  async bootstrap(): Promise<BootstrapHomesResult> {
    let homes = await this.loadHomes();
    let activeId = await this.loadActiveHomeId();
    const legacyServerUrl = await this.loadLegacyServerUrl();

    if (homes.length === 0) {
      const legacyToken = await this.secrets.getSecret(LEGACY_SECURE_TOKEN_KEY).catch(() => null);
      if (legacyToken && legacyToken.trim() && legacyServerUrl) {
        try {
          const cleanUrl = normalizeBaseUrl(legacyServerUrl);
          const migrated: StoredHome = {
            phoneId: 'token_legacy',
            home: homeLabelFromUrl(cleanUrl),
            hubs: [cleanUrl],
            activeHub: cleanUrl,
            pairedAt: new Date().toISOString(),
            authKind: 'token',
          };
          await this.saveHomeToken(migrated.phoneId, legacyToken.trim());
          homes = [migrated];
          activeId = migrated.phoneId;
          await this.saveHomes(homes);
          await this.saveActiveHomeId(activeId);
          await this.secrets.deleteSecret(LEGACY_SECURE_TOKEN_KEY).catch(() => {});
        } catch {
          // Invalid legacy URL: leave unmigrated and let ConnectScreen handle fresh setup.
        }
      }
    }

    if (homes.length === 0) {
      return {
        homes: [],
        activeHome: null,
        activeCredentials: null,
        activeToken: null,
        legacyServerUrl,
      };
    }

    const orderedCandidates: StoredHome[] = [];
    if (activeId) {
      const preferred = homes.find((h) => h.phoneId === activeId);
      if (preferred) orderedCandidates.push(preferred);
    }
    for (const h of homes) {
      if (!orderedCandidates.some((c) => c.phoneId === h.phoneId)) {
        orderedCandidates.push(h);
      }
    }

    for (const candidate of orderedCandidates) {
      const creds = await this.loadHomeCredentials(candidate);
      if (creds) {
        if (activeId !== candidate.phoneId) {
          await this.saveActiveHomeId(candidate.phoneId);
        }
        return {
          homes,
          activeHome: candidate,
          activeCredentials: creds,
          activeToken: tokenFromCredentials(creds),
          legacyServerUrl,
        };
      }
    }

    return {
      homes,
      activeHome: null,
      activeCredentials: null,
      activeToken: null,
      legacyServerUrl,
    };
  }

  /**
   * Saves a legacy paired or manual token home's Bearer token to SecureStore and non-secret
   * metadata to AsyncStorage.
   */
  async addOrUpdateHome(
    entry: StoredHome,
    token: string,
    setActive = true
  ): Promise<{ homes: StoredHome[]; activeHome: StoredHome }> {
    const cleanEntry = stripToNonSecretHome(entry);
    await this.saveHomeToken(cleanEntry.phoneId, token);

    const existing = await this.loadHomes();
    const idx = existing.findIndex((h) => h.phoneId === cleanEntry.phoneId);
    const nextHomes =
      idx >= 0
        ? existing.map((h, i) => (i === idx ? cleanEntry : h))
        : [...existing, cleanEntry];

    await this.saveHomes(nextHomes);
    if (setActive) {
      await this.saveActiveHomeId(cleanEntry.phoneId);
    }
    await this.saveLegacyServerUrl(cleanEntry.activeHub);

    return { homes: nextHomes, activeHome: cleanEntry };
  }

  /**
   * Saves an encrypted home's phone private key strictly to SecureStore (`smarthome_phonekey_<id>`)
   * and ONLY public metadata (`hubKey`, `home`, `hubs`, `activeHub`, `phoneId`) to AsyncStorage.
   */
  async addOrUpdateEncryptedHome(
    entry: StoredHome,
    secretKey: string,
    setActive = true
  ): Promise<{ homes: StoredHome[]; activeHome: StoredHome }> {
    if (entry.authKind !== 'encrypted' || !entry.hubKey || !HUB_KEY_RE.test(entry.hubKey.trim())) {
      throw new Error('Encrypted home requires authKind "encrypted" and a valid hubKey');
    }
    const cleanEntry = stripToNonSecretHome(entry);
    await this.saveHomeSecretKey(cleanEntry.phoneId, secretKey);
    await this.deleteHomeToken(cleanEntry.phoneId);

    const existing = await this.loadHomes();
    const idx = existing.findIndex((h) => h.phoneId === cleanEntry.phoneId);
    const nextHomes =
      idx >= 0
        ? existing.map((h, i) => (i === idx ? cleanEntry : h))
        : [...existing, cleanEntry];

    await this.saveHomes(nextHomes);
    if (setActive) {
      await this.saveActiveHomeId(cleanEntry.phoneId);
    }
    await this.saveLegacyServerUrl(cleanEntry.activeHub);

    return { homes: nextHomes, activeHome: cleanEntry };
  }

  /**
   * Saves or updates an advanced manual Bearer-token connection as a `'token'` home.
   */
  async upsertTokenHome(opts: {
    url: string;
    token: string;
    homeName?: string | null;
  }): Promise<{ homes: StoredHome[]; activeHome: StoredHome }> {
    const cleanUrl = normalizeBaseUrl(opts.url);
    const existing = await this.loadHomes();
    const match = existing.find((h) => h.authKind === 'token' && h.activeHub === cleanUrl);
    const phoneId =
      match?.phoneId ??
      `tok_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    const homeName =
      opts.homeName && opts.homeName.trim()
        ? opts.homeName.trim().slice(0, 40)
        : match?.home || homeLabelFromUrl(cleanUrl);

    const entry: StoredHome = {
      phoneId,
      home: homeName,
      hubs: [cleanUrl],
      activeHub: cleanUrl,
      pairedAt: match?.pairedAt ?? new Date().toISOString(),
      authKind: 'token',
    };

    return this.addOrUpdateHome(entry, opts.token, true);
  }

  /**
   * Updates non-secret metadata (e.g., synced home name from `/api/state` or edited hub URL).
   */
  async updateHomeMetadata(
    phoneId: string,
    patch: Partial<Pick<StoredHome, 'home' | 'activeHub' | 'hubs' | 'phoneName'>>
  ): Promise<StoredHome[]> {
    const existing = await this.loadHomes();
    let changed = false;
    const nextHomes = existing.map((h) => {
      if (h.phoneId !== phoneId) return h;
      const updatedHub =
        typeof patch.activeHub === 'string' ? normalizeBaseUrl(patch.activeHub) : h.activeHub;
      const updatedHubs = Array.isArray(patch.hubs)
        ? patch.hubs.map(normalizeBaseUrl)
        : h.hubs.includes(updatedHub)
        ? h.hubs
        : [updatedHub, ...h.hubs];
      const updatedHome =
        typeof patch.home === 'string' && patch.home.trim()
          ? patch.home.trim().slice(0, 40)
          : h.home;
      const updatedPhoneName =
        typeof patch.phoneName === 'string' && patch.phoneName.trim()
          ? patch.phoneName.trim().slice(0, 40)
          : h.phoneName;

      if (
        updatedHome !== h.home ||
        updatedHub !== h.activeHub ||
        updatedPhoneName !== h.phoneName ||
        JSON.stringify(updatedHubs) !== JSON.stringify(h.hubs)
      ) {
        changed = true;
      }

      return stripToNonSecretHome({
        ...h,
        home: updatedHome,
        activeHub: updatedHub,
        hubs: updatedHubs,
        phoneName: updatedPhoneName,
      });
    });

    if (changed) {
      await this.saveHomes(nextHomes);
      const updated = nextHomes.find((h) => h.phoneId === phoneId);
      if (updated) {
        await this.saveLegacyServerUrl(updated.activeHub);
      }
    }
    return nextHomes;
  }

  /**
   * Switches the active home strictly to `phoneId` and loads ONLY its own credentials.
   */
  async selectActiveHome(
    phoneId: string
  ): Promise<{ home: StoredHome; credentials: HomeCredentials; token: string | null } | null> {
    const homes = await this.loadHomes();
    const target = homes.find((h) => h.phoneId === phoneId);
    if (!target) return null;
    const credentials = await this.loadHomeCredentials(target);
    if (!credentials) return null;
    await this.saveActiveHomeId(target.phoneId);
    await this.saveLegacyServerUrl(target.activeHub);
    return { home: target, credentials, token: tokenFromCredentials(credentials) };
  }

  /**
   * Removes ONLY the specified home's secrets (token and/or phone key) and metadata entry,
   * preserving all other homes. Falls back to the next remaining home with stored credentials.
   */
  async removeHome(phoneId: string): Promise<RemoveHomeResult> {
    const homes = await this.loadHomes();
    const removed = homes.find((h) => h.phoneId === phoneId) ?? null;
    const remaining = homes.filter((h) => h.phoneId !== phoneId);
    const currentActiveId = await this.loadActiveHomeId();

    await Promise.all([this.deleteHomeToken(phoneId), this.deleteHomeSecretKey(phoneId)]);
    await this.saveHomes(remaining);

    // If a different home was already active and still exists with credentials, preserve it.
    if (currentActiveId && currentActiveId !== phoneId) {
      const existingActive = remaining.find((h) => h.phoneId === currentActiveId);
      if (existingActive) {
        const existingCreds = await this.loadHomeCredentials(existingActive);
        if (existingCreds) {
          return {
            removed,
            homes: remaining,
            nextActiveHome: existingActive,
            nextActiveCredentials: existingCreds,
            nextActiveToken: tokenFromCredentials(existingCreds),
          };
        }
      }
    }

    for (const candidate of remaining) {
      const candidateCreds = await this.loadHomeCredentials(candidate);
      if (candidateCreds) {
        await this.saveActiveHomeId(candidate.phoneId);
        await this.saveLegacyServerUrl(candidate.activeHub);
        return {
          removed,
          homes: remaining,
          nextActiveHome: candidate,
          nextActiveCredentials: candidateCreds,
          nextActiveToken: tokenFromCredentials(candidateCreds),
        };
      }
    }

    await this.saveActiveHomeId(null);
    return {
      removed,
      homes: remaining,
      nextActiveHome: null,
      nextActiveCredentials: null,
      nextActiveToken: null,
    };
  }

  /**
   * Handles a 401 Unauthorized / `phone_removed` response for `phoneId`: deletes ONLY that
   * home's secret and metadata entry, preserves all other homes, and returns the exact notice.
   */
  async handleHomeUnauthorized(phoneId: string): Promise<UnauthorizedRemovalResult> {
    const result = await this.removeHome(phoneId);
    return {
      ...result,
      notice: formatRemovedNotice(result.removed?.home),
    };
  }
}
