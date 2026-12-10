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
import { LiveHubSync, type LiveTransportMode } from '../services/smarthome/LiveHubSync';
import { ApiError, SmartHomeHubClient } from '../services/smarthome/SmartHomeHubClient';
import {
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
 * Atomic binding of a home ID, its hub URL, and its own Bearer token.
 * Bundling these together prevents any intermediate render from pairing Home A's token
 * with Home B's URL.
 */
interface ActiveSession {
  homeId: string;
  hubUrl: string;
  token: string;
}

interface HubContextValue {
  hydrated: boolean;
  authenticated: boolean;
  homes: StoredHome[];
  activeHome: StoredHome | null;
  serverUrl: string;
  token: string | null;
  authNotice: string | null;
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
  client: SmartHomeHubClient | null;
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
  const token = activeSession?.token ?? null;

  // Bootstrap persisted theme, multi-home metadata, legacy migration, and active SecureStore token.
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

      if (boot.activeHome && boot.activeToken) {
        setDefaultServerUrl(boot.activeHome.activeHub);
        setActiveSession({
          homeId: boot.activeHome.phoneId,
          hubUrl: boot.activeHome.activeHub,
          token: boot.activeToken,
        });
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

          if (result.nextActiveHome && result.nextActiveToken) {
            setDefaultServerUrl(result.nextActiveHome.activeHub);
            setActiveSession({
              homeId: result.nextActiveHome.phoneId,
              hubUrl: result.nextActiveHome.activeHub,
              token: result.nextActiveToken,
            });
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

  const client = useMemo(() => {
    if (!activeSession) return null;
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

    const sync = new LiveHubSync(client, {
      onSnapshot: (snap) => {
        setPhase(snap.phase);
        setTransport(snap.transport);
        setState(snap.state);
        setEvents(snap.events);
        setLastSyncedAt(snap.lastSyncedAt);
        setLastError(snap.lastError);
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
    });

    syncRef.current = sync;
    sync.start();

    return () => {
      sync.stop();
      if (syncRef.current === sync) {
        syncRef.current = null;
      }
    };
  }, [client, activeSession, handleHomeUnauthorized]);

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
   * 1. POST {hub}/api/pair (no Authorization header, tries hubs in order)
   * 2. Immediately verifies the issued token via GET /api/state on the responding hub
   * 3. Persists token in SecureStore (`smarthome_token_<phoneId>`) and metadata in AsyncStorage
   * 4. Switches active home cleanly and shows "Paired with <home>" toast
   */
  const completePairing = useCallback(
    async (
      payload: PairingPayload,
      phoneName: string,
      signal?: AbortSignal
    ): Promise<StoredHome> => {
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
      setActiveSession({
        homeId: selected.home.phoneId,
        hubUrl: selected.home.activeHub,
        token: selected.token,
      });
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
        if (result.nextActiveHome && result.nextActiveToken) {
          setDefaultServerUrl(result.nextActiveHome.activeHub);
          setActiveSession({
            homeId: result.nextActiveHome.phoneId,
            hubUrl: result.nextActiveHome.activeHub,
            token: result.nextActiveToken,
          });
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
      if (!target || target.authKind !== 'paired') {
        return false;
      }

      // Close switcher modal first so PinModal never collides with another React Native Modal.
      setHomeSwitcherVisible(false);

      const pin = await actionsRef.current.askPIN(
        `Enter PIN to remove this phone from ${target.home}`
      );
      if (!pin) return false;

      const targetToken = await homesStore.loadHomeToken(target.phoneId);
      if (!targetToken) {
        await removeHomeLocally(target.phoneId, {
          noticeIfNoneLeft: `Removed this phone from ${target.home}.`,
          toastMessage: `Removed ${target.home} from this phone`,
        });
        return true;
      }

      // Strict per-home isolation: send ONLY target's token to target's hub.
      const dedicatedClient = new SmartHomeHubClient({
        baseUrl: target.activeHub,
        token: targetToken,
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
          if (err.status === 401) {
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
      }
    },
    [handleHomeUnauthorized, removeHomeLocally]
  );

  /**
   * Disconnects & clears token ONLY for the currently active home.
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
    setActiveSession((prev) =>
      prev && prev.homeId === current.homeId ? { ...prev, hubUrl: cleanUrl } : prev
    );
  }, []);

  const reconnect = useCallback(() => {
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
    if (!client || !snap) return null;
    try {
      return client.getSnapshotRequest(snap).uri;
    } catch {
      return null;
    }
  }, [client, state?.banner?.snapshot]);

  const modalSnapshotUri = useMemo(() => {
    if (prompt?.kind !== 'snapshot' || !client) return null;
    try {
      return client.getSnapshotRequest(prompt.name).uri;
    } catch {
      return null;
    }
  }, [client, prompt]);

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

      {client && token ? (
        <AlarmOverlayModal
          state={state}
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

      {token ? (
        <SnapshotModal
          visible={prompt?.kind === 'snapshot'}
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
