import type { HomeAuthKind, StoredHome } from '../../types/hub';
import { normalizeBaseUrl } from './parsers';

export const HOMES_STORAGE_KEY = '@smarthome_homes_v1';
export const ACTIVE_HOME_STORAGE_KEY = '@smarthome_active_home_v1';
export const LEGACY_SERVER_URL_STORAGE_KEY = '@smarthome_server_url_v1';
export const LEGACY_SECURE_TOKEN_KEY = 'smarthome_api_bearer_token_v1';
export const TOKEN_KEY_PREFIX = 'smarthome_token_';

const SAFE_ID_RE = /^[A-Za-z0-9._-]{1,80}$/;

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

export interface BootstrapHomesResult {
  homes: StoredHome[];
  activeHome: StoredHome | null;
  activeToken: string | null;
  legacyServerUrl: string | null;
}

export interface RemoveHomeResult {
  removed: StoredHome | null;
  homes: StoredHome[];
  nextActiveHome: StoredHome | null;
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
  const authKind: HomeAuthKind = obj.authKind === 'token' ? 'token' : 'paired';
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
  if (entry.phoneName && entry.phoneName.trim()) {
    clean.phoneName = entry.phoneName.trim().slice(0, 40);
  }
  return clean;
}

/**
 * Multi-home storage manager.
 *
 * Security invariants:
 * - Only non-secret `StoredHome` metadata is ever persisted in AsyncStorage (`@smarthome_homes_v1`).
 * - Each home's Bearer token is persisted separately in SecureStore under `smarthome_token_<phoneId>`
 *   (or RAM-only on web), avoiding SecureStore item size limits and preventing cross-home leakage.
 * - Handling 401 deletes ONLY the affected home's token and metadata, preserving all other homes.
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
   * Loads saved homes + active home token, performing one-time migration from legacy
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
          // Delete legacy token only after durable write of the migrated home + token.
          await this.secrets.deleteSecret(LEGACY_SECURE_TOKEN_KEY).catch(() => {});
        } catch {
          // Invalid legacy URL: leave unmigrated and let ConnectScreen handle fresh setup.
        }
      }
    }

    if (homes.length === 0) {
      return { homes: [], activeHome: null, activeToken: null, legacyServerUrl };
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
      const token = await this.loadHomeToken(candidate.phoneId);
      if (token) {
        if (activeId !== candidate.phoneId) {
          await this.saveActiveHomeId(candidate.phoneId);
        }
        return {
          homes,
          activeHome: candidate,
          activeToken: token,
          legacyServerUrl,
        };
      }
    }

    return { homes, activeHome: null, activeToken: null, legacyServerUrl };
  }

  /**
   * Saves a paired or token home's secret to SecureStore and non-secret metadata to AsyncStorage.
   */
  async addOrUpdateHome(
    entry: StoredHome,
    token: string,
    setActive = true
  ): Promise<{ homes: StoredHome[]; activeHome: StoredHome }> {
    const cleanEntry = stripToNonSecretHome(entry);
    // Validate key and persist token exclusively in SecretStorage BEFORE touching AsyncStorage.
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
   * Switches the active home strictly to `phoneId` and loads ONLY its own token.
   */
  async selectActiveHome(phoneId: string): Promise<{ home: StoredHome; token: string } | null> {
    const homes = await this.loadHomes();
    const target = homes.find((h) => h.phoneId === phoneId);
    if (!target) return null;
    const token = await this.loadHomeToken(target.phoneId);
    if (!token) return null;
    await this.saveActiveHomeId(target.phoneId);
    await this.saveLegacyServerUrl(target.activeHub);
    return { home: target, token };
  }

  /**
   * Removes ONLY the specified home's token and metadata entry, preserving all other homes.
   * If the removed home was active, falls back to the next remaining home with a stored token.
   */
  async removeHome(phoneId: string): Promise<RemoveHomeResult> {
    const homes = await this.loadHomes();
    const removed = homes.find((h) => h.phoneId === phoneId) ?? null;
    const remaining = homes.filter((h) => h.phoneId !== phoneId);
    const currentActiveId = await this.loadActiveHomeId();

    await this.deleteHomeToken(phoneId);
    await this.saveHomes(remaining);

    // If a different home was already active and still exists with a token, preserve it.
    if (currentActiveId && currentActiveId !== phoneId) {
      const existingActive = remaining.find((h) => h.phoneId === currentActiveId);
      if (existingActive) {
        const existingToken = await this.loadHomeToken(existingActive.phoneId);
        if (existingToken) {
          return {
            removed,
            homes: remaining,
            nextActiveHome: existingActive,
            nextActiveToken: existingToken,
          };
        }
      }
    }

    for (const candidate of remaining) {
      const candidateToken = await this.loadHomeToken(candidate.phoneId);
      if (candidateToken) {
        await this.saveActiveHomeId(candidate.phoneId);
        await this.saveLegacyServerUrl(candidate.activeHub);
        return {
          removed,
          homes: remaining,
          nextActiveHome: candidate,
          nextActiveToken: candidateToken,
        };
      }
    }

    await this.saveActiveHomeId(null);
    return {
      removed,
      homes: remaining,
      nextActiveHome: null,
      nextActiveToken: null,
    };
  }

  /**
   * Handles a 401 Unauthorized response for `phoneId`: deletes ONLY that home's token
   * and metadata entry, preserves all other homes, and returns the exact user-facing notice.
   */
  async handleHomeUnauthorized(phoneId: string): Promise<UnauthorizedRemovalResult> {
    const result = await this.removeHome(phoneId);
    return {
      ...result,
      notice: formatRemovedNotice(result.removed?.home),
    };
  }
}
