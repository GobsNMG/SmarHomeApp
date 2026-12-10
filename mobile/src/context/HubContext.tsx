import { useRouter } from 'expo-router';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { AlarmOverlayModal } from '../components/glassy/AlarmOverlayModal';
import { AlertsDialogModal } from '../components/glassy/AlertsDialogModal';
import { HomeSwitcherModal } from '../components/glassy/HomeSwitcherModal';
import { PinModal } from '../components/glassy/PinModal';
import { SnapshotModal } from '../components/glassy/SnapshotModal';
import { TextPromptModal } from '../components/glassy/TextPromptModal';
import { ToastBanner } from '../components/glassy/ToastBanner';
import {
  dispatchLocalAlertNotification,
  initializeNotifications,
} from '../services/notificationService';
import { EncryptedHubClient } from '../services/smarthome/EncryptedHubClient';
import { LiveHubSync, type LiveTransportMode } from '../services/smarthome/LiveHubSync';
import { ApiError, SmartHomeHubClient } from '../services/smarthome/SmartHomeHubClient';
import type { HomeCredentials } from '../services/smarthome/homesStore';
import type { HubClient } from '../services/smarthome/hubClient';
import {
  BAD_HUB_REPLY_MESSAGE,
  pairEncryptedWithHub,
  pairWithHub,
  verifyPairedHub,
  type PairingPayload,
} from '../services/smarthome/pairing';
import { normalizeBaseUrl } from '../services/smarthome/parsers';
import {
  homesStore,
  loadSavedThemeMode,
  saveThemeMode,
} from '../services/smarthome/tokenStorage';
import { darkAppTheme, lightAppTheme, type AppTheme } from '../theme/theme';
import type {
  ConnectionPhase,
  HubEvent,
  HubState,
  StoredHome,
  ThemeMode,
} from '../types/hub';

const DEFAULT_SERVER_URL = 'http://192.168.0.103:8080';

export interface HubActions {
  toast: (msg: string, error?: boolean) => void;
  run: (fn: () => Promise<unknown>, okMsg?: string) => Promise<void>;
  askPIN: (title?: string) => Promise<string | null>;
  askText: (title: string, placeholder?: string) => Promise<string | null>;
  showSnapshot: (name: string, caption?: string) => void;
}

type PromptState =
  | { kind: 'pin'; title: string; resolve: (value: string | null) => void }
  | {
      kind: 'text';
      title: string;
      placeholder?: string;
      resolve: (value: string | null) => void;
    }
  | { kind: 'snapshot'; name: string; caption?: string };

/**
 * Atomic binding of a home ID, its hub URL, and its own credentials.
 * - `kind: 'encrypted'` carries ONLY the phone's X25519 private key and pinned hub public key
 *   (never a Bearer token) and can never downgrade to plain HTTP.
 * - `kind: 'token'` carries ONLY a legacy/manual Bearer token.
 */
type ActiveSession =
  | {
      kind: 'token';
      homeId: string;
      hubUrl: string;
      token: string;
    }
  | {
      kind: 'encrypted';
      homeId: string;
      hubUrl: string;
      hubKey: string;
      secretKey: string;
    };

function sessionFromHome(home: StoredHome, creds: HomeCredentials): ActiveSession {
  if (creds.kind === 'encrypted') {
    return {
      kind: 'encrypted',
      homeId: home.phoneId,
      hubUrl: home.activeHub,
      hubKey: creds.hubKey,
      secretKey: creds.secretKey,
    };
  }
  return {
    kind: 'token',
    homeId: home.phoneId,
    hubUrl: home.activeHub,
    token: creds.token,
  };
}

interface HubContextValue {
  hydrated: boolean;
  authenticated: boolean;
  homes: StoredHome[];
  activeHome: StoredHome | null;
  serverUrl: string;
  token: string | null;
  authNotice: string | null;
  badReplyNotice: string | null;
  themeMode: ThemeMode;
  appTheme: AppTheme;
  isDark: boolean;
  phase: ConnectionPhase;
  transport: LiveTransportMode;
  state: HubState | null;
  events: HubEvent[];
  unreadAlerts: number;
  lastSyncedAt: string | null;
  lastError: string | null;
  client: HubClient | null;
  actions: HubActions;
  connect: (url: string, bearerToken: string) => Promise<void>;
  completePairing: (
    payload: PairingPayload,
    phoneName: string,
    signal?: AbortSignal
  ) => Promise<StoredHome>;
  switchHome: (phoneId: string) => Promise<boolean>;
  removeHomeLocally: (
    phoneId: string,
    opts?: { noticeIfNoneLeft?: string; toastMessage?: string }
  ) => Promise<boolean>;
  removePhoneFromHome: (phoneId: string) => Promise<boolean>;
  logout: (notice?: string) => Promise<void>;
  reportUnauthorized: (phoneId: string) => void;
  updateServerUrl: (url: string) => Promise<void>;
  reconnect: () => void;
  refreshNow: () => Promise<void>;
  toggleTheme: () => void;
  openAlertsModal: () => void;
  openHomeSwitcher: () => void;
}

const HubContext = createContext<HubContextValue | null>(null);

export function useHub(): HubContextValue {
  const ctx = useContext(HubContext);
  if (!ctx) throw new Error('useHub must be used inside HubProvider');
  return ctx;
}

export function HubProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [hydrated, setHydrated] = useState(false);
  const [homes, setHomes] = useState<StoredHome[]>([]);
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(null);
  const [defaultServerUrl, setDefaultServerUrl] = useState(DEFAULT_SERVER_URL);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [badReplyNotice, setBadReplyNotice] = useState<string | null>(null);
  const [themeMode, setThemeMode] = useState<ThemeMode>('light');

  const [phase, setPhase] = useState<ConnectionPhase>('offline');
  const [transport, setTransport] = useState<LiveTransportMode>('sse-xhr');
  const [state, setState] = useState<HubState | null>(null);
  const [events, setEvents] = useState<HubEvent[]>([]);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [alertsModalVisible, setAlertsModalVisible] = useState(false);
  const [homeSwitcherVisible, setHomeSwitcherVisible] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  const [dismissedAlarmKey, setDismissedAlarmKey] = useState<string | null>(null);
  const [toastData, setToastData] = useState<{ id: number; msg: string; error: boolean } | null>(
    null
  );
  const [prompt, setPrompt] = useState<PromptState | null>(null);

  const promptRef = useRef<PromptState | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncRef = useRef<LiveHubSync | null>(null);
  const activeSessionRef = useRef<ActiveSession | null>(null);
  const homesRef = useRef<StoredHome[]>([]);
  const handlingUnauthorizedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    activeSessionRef.current = activeSession;
  }, [activeSession]);

  useEffect(() => {
    homesRef.current = homes;
  }, [homes]);

  const isDark = themeMode === 'dark';
  const appTheme = isDark ? darkAppTheme : lightAppTheme;

  const activeHome = useMemo(
    () => (activeSession ? homes.find((h) => h.phoneId === activeSession.homeId) ?? null : null),
    [homes, activeSession]
  );

  const serverUrl = activeSession?.hubUrl ?? defaultServerUrl;
  const token = activeSession?.kind === 'token' ? activeSession.token : null;

  // Bootstrap persisted theme, multi-home metadata, legacy migration, and active SecureStore credentials.
  useEffect(() => {
    let active = true;
    Promise.all([
      loadSavedThemeMode(),
      homesStore.bootstrap(),
      initializeNotifications().catch(() => null),
    ]).then(([savedTheme, boot]) => {
      if (!active) return;
      setThemeMode(savedTheme);
      setHomes(boot.homes);

      if (boot.activeHome && boot.activeCredentials) {
        setDefaultServerUrl(boot.activeHome.activeHub);
        setActiveSession(sessionFromHome(boot.activeHome, boot.activeCredentials));
      } else if (boot.legacyServerUrl) {
        try {
          setDefaultServerUrl(normalizeBaseUrl(boot.legacyServerUrl));
        } catch {
          setDefaultServerUrl(DEFAULT_SERVER_URL);
        }
      }
      setHydrated(true);
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const actions = useMemo<HubActions>(() => {
    const openPrompt = (next: PromptState | null) => {
      const prev = promptRef.current;
      promptRef.current = next;
      if (prev && prev !== next && prev.kind !== 'snapshot') {
        prev.resolve(null);
      }
      setPrompt(next);
    };

    const toast = (msg: string, error = false) => {
      setToastData({ id: Date.now(), msg, error });
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => setToastData(null), error ? 5000 : 3600);
    };

    return {
      toast,
      async run(fn, okMsg) {
        try {
          await fn();
          if (okMsg) toast(okMsg, false);
        } catch (err) {
          toast(err instanceof Error ? err.message : String(err), true);
        }
      },
      askPIN: (title = 'Enter Master PIN') =>
        new Promise((resolve) => openPrompt({ kind: 'pin', title, resolve })),
      askText: (title, placeholder) =>
        new Promise((resolve) =>
          openPrompt({ kind: 'text', title, placeholder, resolve })
        ),
      showSnapshot: (name, caption) =>
        openPrompt({ kind: 'snapshot', name, caption }),
    };
  }, []);

  const actionsRef = useRef(actions);
  useEffect(() => {
    actionsRef.current = actions;
  }, [actions]);

  const resetLiveViewState = useCallback(() => {
    setState(null);
    setEvents([]);
    setUnreadAlerts(0);
    setAlertsModalVisible(false);
    setDismissedAlarmKey(null);
    setLastSyncedAt(null);
    setLastError(null);
    setBadReplyNotice(null);
  }, []);

  const handleHomeUnauthorized = useCallback(
    async (phoneId: string) => {
      if (handlingUnauthorizedRef.current.has(phoneId)) {
        return;
      }
      handlingUnauthorizedRef.current.add(phoneId);
      try {
        const wasActive = activeSessionRef.current?.homeId === phoneId;
        if (wasActive) {
          syncRef.current?.stop();
          syncRef.current = null;
        }

        const result = await homesStore.handleHomeUnauthorized(phoneId);
        setHomes(result.homes);

        if (wasActive) {
          setHomeSwitcherVisible(false);
          resetLiveViewState();

          if (result.nextActiveHome && result.nextActiveCredentials) {
            setDefaultServerUrl(result.nextActiveHome.activeHub);
            setActiveSession(sessionFromHome(result.nextActiveHome, result.nextActiveCredentials));
            setPhase('connecting');
            actionsRef.current.toast(result.notice, true);
          } else {
            setActiveSession(null);
            setPhase('offline');
            setAuthNotice(result.notice);
          }
        } else {
          actionsRef.current.toast(result.notice, true);
        }
      } finally {
        handlingUnauthorizedRef.current.delete(phoneId);
      }
    },
    [resetLiveViewState]
  );

  const handleHomeBadReply = useCallback((phoneId: string, reason?: string) => {
    if (activeSessionRef.current?.homeId !== phoneId) return;
    const msg = reason?.trim() || BAD_HUB_REPLY_MESSAGE;
    setBadReplyNotice(msg);
    setLastError(msg);
    setPhase('offline');
    actionsRef.current.toast(msg, true);
  }, []);

  const reportUnauthorized = useCallback(
    (phoneId: string) => {
      void handleHomeUnauthorized(phoneId);
    },
    [handleHomeUnauthorized]
  );

  const handleActiveUnauthorized = useCallback(() => {
    const boundHomeId = activeSession?.homeId;
    if (!boundHomeId) return;
    void handleHomeUnauthorized(boundHomeId);
  }, [activeSession?.homeId, handleHomeUnauthorized]);

  const client = useMemo<HubClient | null>(() => {
    if (!activeSession) return null;
    if (activeSession.kind === 'encrypted') {
      try {
        return new EncryptedHubClient({
          hub: activeSession.hubUrl,
          hubKey: activeSession.hubKey,
          phoneId: activeSession.homeId,
          secretKey: activeSession.secretKey,
        });
      } catch {
        return null;
      }
    }
    return new SmartHomeHubClient({
      baseUrl: activeSession.hubUrl,
      token: activeSession.token,
    });
  }, [activeSession]);

  // Synchronize live state & events for the active home only.
  useEffect(() => {
    if (!client || !activeSession) {
      syncRef.current?.stop();
      syncRef.current = null;
      return;
    }

    const boundHomeId = activeSession.homeId;
    client.setUnauthorizedHandler(() => {
      void handleHomeUnauthorized(boundHomeId);
    });
    client.setBadReplyHandler?.((reason) => {
      handleHomeBadReply(boundHomeId, reason);
    });

    const sync = new LiveHubSync(client, {
      onSnapshot: (snap) => {
        setPhase(snap.phase);
        setTransport(snap.transport);
        setState(snap.state);
        setEvents(snap.events);
        setLastSyncedAt(snap.lastSyncedAt);
        setLastError(snap.lastError);
        if (snap.phase === 'online') {
          setBadReplyNotice(null);
        }
        if (!snap.state?.banner) {
          setDismissedAlarmKey(null);
        }

        const remoteHomeName = snap.state?.home?.trim();
        if (remoteHomeName) {
          const currentEntry = homesRef.current.find((h) => h.phoneId === boundHomeId);
          if (currentEntry && currentEntry.home !== remoteHomeName) {
            void homesStore
              .updateHomeMetadata(boundHomeId, { home: remoteHomeName })
              .then((updated) => {
                setHomes(updated);
              });
          }
        }
      },
      onAlertEvent: (ev) => {
        setUnreadAlerts((n) => n + 1);
        actionsRef.current.toast(ev.msg, true);
        void dispatchLocalAlertNotification({
          id: String(ev.id),
          type: ev.kind,
          category: 'CRITICAL',
          severity: 'critical',
          title: `SmartHome Alert · ${ev.kind}`,
          description: ev.msg,
          timestamp: ev.time,
          source_sensor: ev.kind,
          is_read: false,
          is_resolved: false,
          resolved_at: null,
          source_mode: 'hardware',
        });
      },
      onUnauthorized: () => {
        void handleHomeUnauthorized(boundHomeId);
      },
      onBadReply: (reason) => {
        handleHomeBadReply(boundHomeId, reason);
      },
    });

    syncRef.current = sync;
    sync.start();

    return () => {
      sync.stop();
      client.close?.();
      if (syncRef.current === sync) {
        syncRef.current = null;
      }
    };
  }, [client, activeSession, handleHomeUnauthorized, handleHomeBadReply]);

  const closePrompt = useCallback((value: string | null) => {
    const active = promptRef.current;
    promptRef.current = null;
    setPrompt(null);
    if (active && active.kind !== 'snapshot') {
      active.resolve(value);
    }
  }, []);

  /**
   * Advanced flow: connect manually with a server URL and shared SMARTHOME_API_TOKEN.
   */
  const connect = useCallback(
    async (rawUrl: string, rawToken: string) => {
      const cleanUrl = normalizeBaseUrl(rawUrl);
      const cleanToken = rawToken.trim();
      const probe = new SmartHomeHubClient({ baseUrl: cleanUrl, token: cleanToken });
      const initialState = await probe.getState();

      const { homes: nextHomes, activeHome: savedHome } = await homesStore.upsertTokenHome({
        url: cleanUrl,
        token: cleanToken,
        homeName: initialState.home,
      });

      syncRef.current?.stop();
      syncRef.current = null;
      resetLiveViewState();

      setAuthNotice(null);
      setHomes(nextHomes);
      setDefaultServerUrl(savedHome.activeHub);
      setState(initialState);
      setLastSyncedAt(new Date().toISOString());
      setActiveSession({
        kind: 'token',
        homeId: savedHome.phoneId,
        hubUrl: savedHome.activeHub,
        token: cleanToken,
      });
      setPhase('connecting');
    },
    [resetLiveViewState]
  );

  /**
   * QR pairing flow:
   * - If QR carries `key`: generates fresh per-home X25519 keys, pairs via `pairSecurely()`,
   *   verifies `GET /api/state` over `EncryptedHubClient`, stores `secretOf(keys)` exclusively in
   *   SecureStore (`smarthome_phonekey_<phoneId>`) and public metadata (`hubKey`) in AsyncStorage.
   * - If QR has no `key`: preserves the existing token pairing flow.
   */
  const completePairing = useCallback(
    async (
      payload: PairingPayload,
      phoneName: string,
      signal?: AbortSignal
    ): Promise<StoredHome> => {
      if (payload.key) {
        const encResult = await pairEncryptedWithHub(payload, { phoneName });
        const probe = new EncryptedHubClient({
          hub: encResult.activeHub,
          hubKey: encResult.hubKey,
          phoneId: encResult.phoneId,
          keys: encResult.keys,
        });
        let initialState: HubState;
        try {
          initialState = await probe.getState();
        } finally {
          probe.close();
        }

        const finalHomeName =
          initialState.home && initialState.home.trim()
            ? initialState.home.trim().slice(0, 40)
            : encResult.home;

        const entry: StoredHome = {
          phoneId: encResult.phoneId,
          home: finalHomeName,
          hubs: encResult.hubs,
          activeHub: encResult.activeHub,
          hubKey: encResult.hubKey,
          pairedAt: encResult.pairedAt,
          authKind: 'encrypted',
          phoneName: encResult.phoneName,
        };

        const { homes: nextHomes, activeHome: savedHome } =
          await homesStore.addOrUpdateEncryptedHome(entry, encResult.secretKey, true);

        syncRef.current?.stop();
        syncRef.current = null;
        setHomeSwitcherVisible(false);
        resetLiveViewState();

        setAuthNotice(null);
        setHomes(nextHomes);
        setDefaultServerUrl(savedHome.activeHub);
        setState(initialState);
        setLastSyncedAt(new Date().toISOString());
        setActiveSession({
          kind: 'encrypted',
          homeId: savedHome.phoneId,
          hubUrl: savedHome.activeHub,
          hubKey: encResult.hubKey,
          secretKey: encResult.secretKey,
        });
        setPhase('connecting');
        actionsRef.current.toast(`Paired with ${savedHome.home}`, false);
        return savedHome;
      }

      // Legacy non-key QR pairing (token flow)
      const pairResult = await pairWithHub(payload, { phoneName, signal });
      const initialState = await verifyPairedHub(pairResult, { signal });

      const finalHomeName =
        initialState.home && initialState.home.trim()
          ? initialState.home.trim().slice(0, 40)
          : pairResult.home;

      const entry: StoredHome = {
        phoneId: pairResult.phoneId,
        home: finalHomeName,
        hubs: pairResult.hubs,
        activeHub: pairResult.activeHub,
        pairedAt: pairResult.pairedAt,
        authKind: 'paired',
        phoneName: pairResult.phoneName,
      };

      const { homes: nextHomes, activeHome: savedHome } = await homesStore.addOrUpdateHome(
        entry,
        pairResult.token,
        true
      );

      syncRef.current?.stop();
      syncRef.current = null;
      setHomeSwitcherVisible(false);
      resetLiveViewState();

      setAuthNotice(null);
      setHomes(nextHomes);
      setDefaultServerUrl(savedHome.activeHub);
      setState(initialState);
      setLastSyncedAt(new Date().toISOString());
      setActiveSession({
        kind: 'token',
        homeId: savedHome.phoneId,
        hubUrl: savedHome.activeHub,
        token: pairResult.token,
      });
      setPhase('connecting');
      actionsRef.current.toast(`Paired with ${savedHome.home}`, false);

      return savedHome;
    },
    [resetLiveViewState]
  );

  const switchHome = useCallback(
    async (phoneId: string): Promise<boolean> => {
      if (activeSessionRef.current?.homeId === phoneId) {
        setHomeSwitcherVisible(false);
        return true;
      }

      const selected = await homesStore.selectActiveHome(phoneId);
      if (!selected) {
        actionsRef.current.toast(
          'Credentials for this home are unavailable on this device. Scan a new code.',
          true
        );
        return false;
      }

      syncRef.current?.stop();
      syncRef.current = null;
      setHomeSwitcherVisible(false);
      resetLiveViewState();

      setAuthNotice(null);
      setDefaultServerUrl(selected.home.activeHub);
      setActiveSession(sessionFromHome(selected.home, selected.credentials));
      setPhase('connecting');
      actionsRef.current.toast(`Switched to ${selected.home.home}`, false);
      return true;
    },
    [resetLiveViewState]
  );

  const removeHomeLocally = useCallback(
    async (
      phoneId: string,
      opts?: { noticeIfNoneLeft?: string; toastMessage?: string }
    ): Promise<boolean> => {
      const wasActive = activeSessionRef.current?.homeId === phoneId;
      if (wasActive) {
        syncRef.current?.stop();
        syncRef.current = null;
      }

      const result = await homesStore.removeHome(phoneId);
      setHomes(result.homes);

      if (wasActive) {
        setHomeSwitcherVisible(false);
        resetLiveViewState();
        if (result.nextActiveHome && result.nextActiveCredentials) {
          setDefaultServerUrl(result.nextActiveHome.activeHub);
          setActiveSession(sessionFromHome(result.nextActiveHome, result.nextActiveCredentials));
          setPhase('connecting');
          actionsRef.current.toast(
            opts?.toastMessage ??
              (result.removed
                ? `Removed ${result.removed.home} · Switched to ${result.nextActiveHome.home}`
                : `Switched to ${result.nextActiveHome.home}`),
            false
          );
          return true;
        }
        setActiveSession(null);
        setPhase('offline');
        setAuthNotice(opts?.noticeIfNoneLeft ?? null);
        return false;
      }

      if (opts?.toastMessage || result.removed) {
        actionsRef.current.toast(
          opts?.toastMessage ?? `Removed ${result.removed?.home ?? 'home'} from this phone`,
          false
        );
      }
      return true;
    },
    [resetLiveViewState]
  );

  const removePhoneFromHome = useCallback(
    async (phoneId: string): Promise<boolean> => {
      const target = homesRef.current.find((h) => h.phoneId === phoneId);
      if (!target || (target.authKind !== 'encrypted' && target.authKind !== 'paired')) {
        return false;
      }

      // Close switcher modal first so PinModal never collides with another React Native Modal.
      setHomeSwitcherVisible(false);

      const pin = await actionsRef.current.askPIN(
        `Enter PIN to remove this phone from ${target.home}`
      );
      if (!pin) return false;

      const creds = await homesStore.loadHomeCredentials(target);
      if (!creds) {
        await removeHomeLocally(target.phoneId, {
          noticeIfNoneLeft: `Removed this phone from ${target.home}.`,
          toastMessage: `Removed ${target.home} from this phone`,
        });
        return true;
      }

      // Strict per-home isolation & no downgrade: encrypted homes ONLY use EncryptedHubClient.
      const dedicatedClient: HubClient =
        creds.kind === 'encrypted'
          ? new EncryptedHubClient({
              hub: target.activeHub,
              hubKey: creds.hubKey,
              phoneId: target.phoneId,
              secretKey: creds.secretKey,
            })
          : new SmartHomeHubClient({
              baseUrl: target.activeHub,
              token: creds.token,
            });

      try {
        await dedicatedClient.removePhone(target.phoneId, pin);
        await removeHomeLocally(target.phoneId, {
          noticeIfNoneLeft: `Removed this phone from ${target.home}.`,
          toastMessage: `Removed this phone from ${target.home}`,
        });
        return true;
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.status === 409) {
            actionsRef.current.toast(err.message || 'Wrong PIN', true);
            return false;
          }
          if (err.status === 404) {
            await removeHomeLocally(target.phoneId, {
              noticeIfNoneLeft: `Phone was no longer registered in ${target.home}.`,
              toastMessage: `Phone was already removed from ${target.home}. Removed locally.`,
            });
            return true;
          }
          if (err.status === 401 || err.code === 'phone_removed') {
            await handleHomeUnauthorized(target.phoneId);
            return true;
          }
          actionsRef.current.toast(err.message, true);
          return false;
        }
        actionsRef.current.toast(
          err instanceof Error ? err.message : 'Unable to reach hub',
          true
        );
        return false;
      } finally {
        dedicatedClient.close?.();
      }
    },
    [handleHomeUnauthorized, removeHomeLocally]
  );

  /**
   * Disconnects & clears credentials ONLY for the currently active home.
   */
  const logout = useCallback(
    async (notice?: string) => {
      const current = activeSessionRef.current;
      if (!current) {
        setAuthNotice(notice ?? null);
        return;
      }
      await removeHomeLocally(current.homeId, {
        noticeIfNoneLeft: notice ?? 'Disconnected by user',
      });
    },
    [removeHomeLocally]
  );

  const updateServerUrl = useCallback(async (rawUrl: string) => {
    const cleanUrl = normalizeBaseUrl(rawUrl);
    const current = activeSessionRef.current;
    setDefaultServerUrl(cleanUrl);
    if (!current) {
      await homesStore.saveLegacyServerUrl(cleanUrl);
      return;
    }
    const updated = await homesStore.updateHomeMetadata(current.homeId, {
      activeHub: cleanUrl,
    });
    setHomes(updated);
    setBadReplyNotice(null);
    setActiveSession((prev) =>
      prev && prev.homeId === current.homeId ? { ...prev, hubUrl: cleanUrl } : prev
    );
  }, []);

  const reconnect = useCallback(() => {
    setBadReplyNotice(null);
    syncRef.current?.reconnectNow();
  }, []);

  const refreshNow = useCallback(async () => {
    await syncRef.current?.refreshOnce();
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeMode((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      void saveThemeMode(next);
      return next;
    });
  }, []);

  const openAlertsModal = useCallback(() => {
    setUnreadAlerts(0);
    setAlertsModalVisible(true);
  }, []);

  const openHomeSwitcher = useCallback(() => {
    setHomeSwitcherVisible(true);
  }, []);

  const alarmSnapshotUri = useMemo(() => {
    const snap = state?.banner?.snapshot;
    if (!client || client.encrypted || !snap || !client.getSnapshotRequest) return null;
    try {
      return client.getSnapshotRequest(snap).uri;
    } catch {
      return null;
    }
  }, [client, state?.banner?.snapshot]);

  const modalSnapshotName = prompt?.kind === 'snapshot' ? prompt.name : null;
  const modalSnapshotUri = useMemo(() => {
    if (!modalSnapshotName || !client || client.encrypted || !client.getSnapshotRequest) {
      return null;
    }
    try {
      return client.getSnapshotRequest(modalSnapshotName).uri;
    } catch {
      return null;
    }
  }, [client, modalSnapshotName]);

  const activeAlarmKey = state?.banner
    ? `${state.banner.kind}-${state.banner.at}`
    : null;

  const contextValue = useMemo<HubContextValue>(
    () => ({
      hydrated,
      authenticated: Boolean(activeSession),
      homes,
      activeHome,
      serverUrl,
      token,
      authNotice,
      badReplyNotice,
      themeMode,
      appTheme,
      isDark,
      phase,
      transport,
      state,
      events,
      unreadAlerts,
      lastSyncedAt,
      lastError,
      client,
      actions,
      connect,
      completePairing,
      switchHome,
      removeHomeLocally,
      removePhoneFromHome,
      logout,
      reportUnauthorized,
      updateServerUrl,
      reconnect,
      refreshNow,
      toggleTheme,
      openAlertsModal,
      openHomeSwitcher,
    }),
    [
      hydrated,
      activeSession,
      homes,
      activeHome,
      serverUrl,
      token,
      authNotice,
      badReplyNotice,
      themeMode,
      appTheme,
      isDark,
      phase,
      transport,
      state,
      events,
      unreadAlerts,
      lastSyncedAt,
      lastError,
      client,
      actions,
      connect,
      completePairing,
      switchHome,
      removeHomeLocally,
      removePhoneFromHome,
      logout,
      reportUnauthorized,
      updateServerUrl,
      reconnect,
      refreshNow,
      toggleTheme,
      openAlertsModal,
      openHomeSwitcher,
    ]
  );

  return (
    <HubContext.Provider value={contextValue}>
      {children}

      {client ? (
        <AlarmOverlayModal
          state={state}
          client={client}
          token={token}
          snapshotUri={alarmSnapshotUri}
          dismissedKey={dismissedAlarmKey}
          isDark={isDark}
          onUnauthorized={handleActiveUnauthorized}
          onAck={() => void actions.run(() => client.acknowledge(), 'Alert acknowledged')}
          onDisarm={async () => {
            const pin = await actions.askPIN('Enter PIN to disarm');
            if (!pin) return;
            await actions.run(() => client.disarm(pin), 'Disarmed');
          }}
          onLockdown={() =>
            void actions.run(() => client.setLockdown(true), 'Lockdown enabled')
          }
          onMinimize={() => setDismissedAlarmKey(activeAlarmKey)}
        />
      ) : null}

      <AlertsDialogModal
        visible={alertsModalVisible}
        events={events}
        isDark={isDark}
        onClose={() => setAlertsModalVisible(false)}
        onInspectSnapshot={(name, caption) => actions.showSnapshot(name, caption)}
        onOpenActivityLog={() => router.push('/(tabs)/activity')}
      />

      <HomeSwitcherModal
        visible={homeSwitcherVisible}
        homes={homes}
        activeHomeId={activeSession?.homeId ?? null}
        isDark={isDark}
        onClose={() => setHomeSwitcherVisible(false)}
        onSelectHome={(phoneId) => {
          void switchHome(phoneId);
        }}
        onAddHome={() => {
          setHomeSwitcherVisible(false);
          router.push('/pair');
        }}
        onRemoveLocal={(home) => {
          void removeHomeLocally(home.phoneId);
        }}
        onRemoveFromHome={(home) => {
          void removePhoneFromHome(home.phoneId);
        }}
      />

      <PinModal
        visible={prompt?.kind === 'pin'}
        title={prompt?.kind === 'pin' ? prompt.title : 'Enter PIN'}
        isDark={isDark}
        onCancel={() => closePrompt(null)}
        onSubmit={(pin) => closePrompt(pin)}
      />

      <TextPromptModal
        visible={prompt?.kind === 'text'}
        title={prompt?.kind === 'text' ? prompt.title : ''}
        placeholder={prompt?.kind === 'text' ? prompt.placeholder : undefined}
        isDark={isDark}
        onCancel={() => closePrompt(null)}
        onSubmit={(val) => closePrompt(val)}
      />

      {client ? (
        <SnapshotModal
          visible={prompt?.kind === 'snapshot'}
          client={client}
          snapshotName={modalSnapshotName}
          uri={modalSnapshotUri}
          token={token}
          caption={prompt?.kind === 'snapshot' ? prompt.caption : undefined}
          isDark={isDark}
          onUnauthorized={handleActiveUnauthorized}
          onClose={() => closePrompt(null)}
        />
      ) : null}

      {toastData ? (
        <ToastBanner
          key={toastData.id}
          message={toastData.msg}
          error={toastData.error}
          isDark={isDark}
        />
      ) : null}
    </HubContext.Provider>
  );
}
