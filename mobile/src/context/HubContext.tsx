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
import { PinModal } from '../components/glassy/PinModal';
import { SnapshotModal } from '../components/glassy/SnapshotModal';
import { TextPromptModal } from '../components/glassy/TextPromptModal';
import { ToastBanner } from '../components/glassy/ToastBanner';
import {
  dispatchLocalAlertNotification,
  initializeNotifications,
} from '../services/notificationService';
import { LiveHubSync, type LiveTransportMode } from '../services/smarthome/LiveHubSync';
import { SmartHomeHubClient } from '../services/smarthome/SmartHomeHubClient';
import { normalizeBaseUrl } from '../services/smarthome/parsers';
import {
  clearBearerToken,
  loadBearerToken,
  loadSavedServerUrl,
  loadSavedThemeMode,
  saveBearerToken,
  saveServerUrl,
  saveThemeMode,
} from '../services/smarthome/tokenStorage';
import { darkAppTheme, lightAppTheme, type AppTheme } from '../theme/theme';
import type { ConnectionPhase, HubEvent, HubState, ThemeMode } from '../types/hub';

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

interface HubContextValue {
  hydrated: boolean;
  authenticated: boolean;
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
  logout: (notice?: string) => Promise<void>;
  updateServerUrl: (url: string) => Promise<void>;
  reconnect: () => void;
  refreshNow: () => Promise<void>;
  toggleTheme: () => void;
  openAlertsModal: () => void;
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
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER_URL);
  const [token, setToken] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [themeMode, setThemeMode] = useState<ThemeMode>('light');

  const [phase, setPhase] = useState<ConnectionPhase>('offline');
  const [transport, setTransport] = useState<LiveTransportMode>('sse-xhr');
  const [state, setState] = useState<HubState | null>(null);
  const [events, setEvents] = useState<HubEvent[]>([]);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [alertsModalVisible, setAlertsModalVisible] = useState(false);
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

  const isDark = themeMode === 'dark';
  const appTheme = isDark ? darkAppTheme : lightAppTheme;

  // Bootstrap persisted non-secret preferences + hardware SecureStore token.
  useEffect(() => {
    let active = true;
    Promise.all([
      loadSavedThemeMode(),
      loadSavedServerUrl(),
      loadBearerToken(),
      initializeNotifications().catch(() => null),
    ]).then(([savedTheme, savedUrl, savedToken]) => {
      if (!active) return;
      setThemeMode(savedTheme);
      if (savedUrl) {
        try {
          setServerUrl(normalizeBaseUrl(savedUrl));
        } catch {
          setServerUrl(DEFAULT_SERVER_URL);
        }
      }
      if (savedToken) {
        setToken(savedToken);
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

  const logout = useCallback(async (notice?: string) => {
    syncRef.current?.stop();
    syncRef.current = null;
    await clearBearerToken();
    setToken(null);
    setState(null);
    setEvents([]);
    setUnreadAlerts(0);
    setAlertsModalVisible(false);
    setPhase('offline');
    setLastError(null);
    setAuthNotice(notice ?? null);
  }, []);

  const handleUnauthorized = useCallback(
    (reason: string) => {
      void logout(
        reason && reason !== 'unauthorized'
          ? `Session ended: ${reason}. Re-enter the Bearer token.`
          : 'Authentication required. Enter a valid Bearer token.'
      );
    },
    [logout]
  );

  const client = useMemo(() => {
    if (!token) return null;
    return new SmartHomeHubClient({
      baseUrl: serverUrl,
      token,
      onUnauthorized: handleUnauthorized,
    });
  }, [serverUrl, token, handleUnauthorized]);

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
      toastTimerRef.current = setTimeout(() => setToastData(null), 3600);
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
  actionsRef.current = actions;

  // Synchronize live state & events from the Go backend.
  useEffect(() => {
    if (!client || !token) {
      syncRef.current?.stop();
      syncRef.current = null;
      return;
    }

    const sync = new LiveHubSync(client, {
      onSnapshot: (snap) => {
        setPhase(snap.phase);
        setTransport(snap.transport);
        setState(snap.state);
        setEvents(snap.events);
        setLastSyncedAt(snap.lastSyncedAt);
        setLastError(snap.lastError);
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
      onUnauthorized: handleUnauthorized,
    });

    syncRef.current = sync;
    sync.start();

    return () => {
      sync.stop();
      if (syncRef.current === sync) {
        syncRef.current = null;
      }
    };
  }, [client, token, handleUnauthorized]);

  // Reset alarm overlay dismissal whenever the server clears `state.banner`.
  useEffect(() => {
    if (!state?.banner) {
      setDismissedAlarmKey(null);
    }
  }, [state?.banner]);

  const closePrompt = useCallback((value: string | null) => {
    const active = promptRef.current;
    promptRef.current = null;
    setPrompt(null);
    if (active && active.kind !== 'snapshot') {
      active.resolve(value);
    }
  }, []);

  const connect = useCallback(async (rawUrl: string, rawToken: string) => {
    const cleanUrl = normalizeBaseUrl(rawUrl);
    const cleanToken = rawToken.trim();
    const probe = new SmartHomeHubClient({ baseUrl: cleanUrl, token: cleanToken });
    const initialState = await probe.getState();
    await saveServerUrl(cleanUrl);
    await saveBearerToken(cleanToken);
    setAuthNotice(null);
    setServerUrl(cleanUrl);
    setState(initialState);
    setToken(cleanToken);
    setPhase('connecting');
  }, []);

  const updateServerUrl = useCallback(async (rawUrl: string) => {
    const cleanUrl = normalizeBaseUrl(rawUrl);
    await saveServerUrl(cleanUrl);
    setServerUrl(cleanUrl);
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
      authenticated: Boolean(token),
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
      logout,
      updateServerUrl,
      reconnect,
      refreshNow,
      toggleTheme,
      openAlertsModal,
    }),
    [
      hydrated,
      token,
      serverUrl,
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
      logout,
      updateServerUrl,
      reconnect,
      refreshNow,
      toggleTheme,
      openAlertsModal,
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
          onUnauthorized={handleUnauthorized}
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
          onUnauthorized={handleUnauthorized}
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
