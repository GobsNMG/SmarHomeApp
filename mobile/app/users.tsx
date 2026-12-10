import { useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackdrop } from '../src/components/glassy/GlassBackdrop';
import { GlassCard } from '../src/components/glassy/GlassCard';
import { UsersPanel } from '../src/components/glassy/UsersPanel';
import { useHub } from '../src/context/HubContext';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../src/theme/theme';
import type { ResidentUser } from '../src/types/hub';

/**
 * Standalone Users route linked from Home & Security screens.
 */
export default function UsersScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state, client, activeHome, isDark, actions } = useHub();
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;

  const goBackSafely = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/security');
    }
  };

  const handleEnroll = async () => {
    if (!client) return;
    const name = await actions.askText('Resident Name', 'e.g. Stefan');
    if (!name) return;
    const pin = await actions.askPIN('Enter Master PIN to start enrollment');
    if (!pin) return;
    await actions.run(
      () => client.startEnroll(name, pin),
      `Enrollment started for ${name}`
    );
  };

  const handleToggleUser = async (u: ResidentUser) => {
    if (!client) return;
    const pin = await actions.askPIN(
      `Enter PIN to ${u.enabled ? 'disable' : 'enable'} ${u.name}`
    );
    if (!pin) return;
    await actions.run(
      () => client.setUserEnabled(u.id, !u.enabled, pin),
      `${u.name} ${u.enabled ? 'disabled' : 'enabled'}`
    );
  };

  const handleDeleteUser = async (u: ResidentUser) => {
    if (!client) return;
    const pin = await actions.askPIN(`Enter PIN to delete ${u.name}`);
    if (!pin) return;
    await actions.run(() => client.deleteUser(u.id, pin), `Removed ${u.name}`);
  };

  return (
    <GlassBackdrop isDark={isDark}>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          {
            paddingTop: Math.max(12, insets.top + 8),
            paddingBottom: Math.max(24, insets.bottom + 16),
          },
        ]}
      >
        <View style={styles.header}>
          <Pressable
            onPress={goBackSafely}
            style={[
              styles.backBtn,
              { backgroundColor: glass.card, borderColor: glass.rim },
            ]}
          >
            <ArrowLeft size={18} color={glass.ink} />
          </Pressable>
          <View style={styles.headerText}>
            <Text style={[styles.headerTitle, { color: glass.ink }]}>
              Users & RFID Access
            </Text>
            <Text style={[styles.headerSub, { color: glass.muted }]}>
              Manage authorized RFID residents and card enrollment
            </Text>
          </View>
        </View>

        {!state || !client ? (
          <GlassCard
            isDark={isDark}
            title="Hub Not Ready"
            subtitle="Waiting for live state from SmartHome Go hub."
          />
        ) : (
          <UsersPanel
            state={state}
            isDark={isDark}
            activePhoneId={activeHome?.phoneId}
            onEnroll={() => void handleEnroll()}
            onCancelEnroll={() =>
              void actions.run(() => client.cancelEnroll(), 'Enrollment cancelled')
            }
            onToggleUser={(u) => void handleToggleUser(u)}
            onDeleteUser={(u) => void handleDeleteUser(u)}
            onSimRfid={(tag) =>
              void actions.run(() => client.simRfid(tag), `Simulated RFID tap ${tag}`)
            }
          />
        )}
      </ScrollView>
    </GlassBackdrop>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: 14,
    gap: 14,
    maxWidth: 720,
    width: '100%',
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
    gap: 1,
  },
  headerTitle: {
    fontFamily: FONTS.extrabold,
    fontSize: 19,
  },
  headerSub: {
    fontFamily: FONTS.medium,
    fontSize: 12,
  },
});
