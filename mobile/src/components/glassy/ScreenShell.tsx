import { useRouter } from 'expo-router';
import React, { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useHub } from '../../context/HubContext';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../../theme/theme';
import { GlassBackdrop } from './GlassBackdrop';
import { GlassCard } from './GlassCard';
import { TopBar } from './TopBar';

interface ScreenShellProps {
  children: (props: { isDark: boolean }) => ReactNode;
  waitForState?: boolean;
}

/**
 * Shared glassy mobile chrome for all 5 main tabs:
 * GlassBackdrop -> SafeArea TopBar (Status Chips + Theme + Alerts Bell + Settings) -> Pull-to-refresh ScrollView.
 */
export function ScreenShell({ children, waitForState = true }: ScreenShellProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    homes,
    activeHome,
    state,
    phase,
    isDark,
    lastError,
    badReplyNotice,
    unreadAlerts,
    toggleTheme,
    openAlertsModal,
    openHomeSwitcher,
    refreshNow,
    reconnect,
  } = useHub();
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshNow();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <GlassBackdrop isDark={isDark}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: Math.max(12, insets.top + 8),
            paddingBottom: Math.max(24, insets.bottom + 14),
          },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={glass.primary}
            colors={[glass.teal]}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        <TopBar
          state={state}
          phase={phase}
          isDark={isDark}
          homeName={activeHome?.home}
          homesCount={homes.length}
          unreadAlerts={unreadAlerts}
          onToggleTheme={toggleTheme}
          onOpenAlerts={openAlertsModal}
          onOpenSettings={() => router.push('/settings')}
          onOpenHomeSwitcher={openHomeSwitcher}
        />

        {badReplyNotice ? (
          <GlassCard
            isDark={isDark}
            tone="coral"
            title="Hub Verification Failed"
            subtitle={badReplyNotice}
          >
            <View style={styles.waitActions}>
              <Text
                onPress={reconnect}
                style={[styles.retryLink, { color: glass.coral }]}
              >
                Tap to retry once
              </Text>
            </View>
          </GlassCard>
        ) : null}

        {waitForState && !state ? (
          <GlassCard
            isDark={isDark}
            tone={phase === 'offline' ? 'coral' : 'ink'}
            title={phase === 'offline' ? 'Hub Offline' : 'Connecting to SmartHome Hub'}
            subtitle={
              lastError
                ? lastError
                : 'Waiting for initial telemetry from the Raspberry Pi Go server…'
            }
            rightSlot={!badReplyNotice ? <ActivityIndicator color={glass.primary} /> : undefined}
          >
            <View style={styles.waitActions}>
              <Text
                onPress={reconnect}
                style={[styles.retryLink, { color: glass.teal }]}
              >
                Tap to retry connection
              </Text>
            </View>
          </GlassCard>
        ) : (
          children({ isDark })
        )}
      </ScrollView>
    </GlassBackdrop>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 14,
    gap: 14,
    maxWidth: 720,
    width: '100%',
    alignSelf: 'center',
  },
  waitActions: {
    paddingTop: 4,
  },
  retryLink: {
    fontFamily: FONTS.bold,
    fontSize: 13,
  },
});
