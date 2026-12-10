import { useRouter } from 'expo-router';
import {
  Activity,
  ArrowLeft,
  DoorClosed,
  DoorOpen,
  Shield,
  ShieldAlert,
  Thermometer,
  Wind,
  Zap,
} from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackdrop } from '../src/components/glassy/GlassBackdrop';
import { GlassCard } from '../src/components/glassy/GlassCard';
import { SensorTile } from '../src/components/glassy/SensorTile';
import { StatusPill } from '../src/components/glassy/StatusPill';
import { useHub } from '../src/context/HubContext';
import { doorView, fmtClock, modeView } from '../src/services/smarthome/parsers';
import { DARK_GLASSY, FONTS, getTonePalette, LIGHT_GLASSY } from '../src/theme/theme';

export default function KioskScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state, phase, isDark } = useHub();
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const goBackSafely = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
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
          <Text style={[styles.clockText, { color: glass.ink }]}>{fmtClock(clock)}</Text>
          <StatusPill
            isDark={isDark}
            tone={phase === 'online' ? 'teal' : 'coral'}
            label={phase.toUpperCase()}
          />
        </View>

        {!state ? (
          <GlassCard
            isDark={isDark}
            title="Waiting for Hub Telemetry"
            subtitle="Kiosk overview updates automatically once connected."
          />
        ) : (
          <>
            <View style={styles.row}>
              <GlassCard
                isDark={isDark}
                tone={doorView(state).tone}
                title="Door"
                subtitle={doorView(state).sub}
                style={styles.halfCard}
                rightSlot={
                  doorView(state).open ? (
                    <DoorOpen size={20} color={getTonePalette(doorView(state).tone, glass).fg} />
                  ) : (
                    <DoorClosed size={20} color={getTonePalette(doorView(state).tone, glass).fg} />
                  )
                }
              >
                <Text
                  style={[
                    styles.bigVal,
                    { color: getTonePalette(doorView(state).tone, glass).fg },
                  ]}
                >
                  {doorView(state).state}
                </Text>
              </GlassCard>

              <GlassCard
                isDark={isDark}
                tone={modeView(state).tone}
                title="Security"
                subtitle={modeView(state).sub}
                style={styles.halfCard}
                rightSlot={
                  state.security.intruder ? (
                    <ShieldAlert size={20} color={glass.coral} />
                  ) : (
                    <Shield size={20} color={getTonePalette(modeView(state).tone, glass).fg} />
                  )
                }
              >
                <Text
                  style={[
                    styles.bigVal,
                    { color: getTonePalette(modeView(state).tone, glass).fg },
                  ]}
                >
                  {modeView(state).state}
                </Text>
              </GlassCard>
            </View>

            <View style={styles.row}>
              <SensorTile
                isDark={isDark}
                label="Temperature"
                value={state.sensors?.t != null ? state.sensors.t.toFixed(1) : '--'}
                unit="°C"
                tone={state.security.heat_alarm ? 'coral' : 'ochre'}
                icon={<Thermometer size={16} color={glass.ochre} />}
              />
              <SensorTile
                isDark={isDark}
                label="Gas"
                value={state.sensors ? String(state.sensors.gas) : '--'}
                unit="ADC"
                tone={state.security.gas_emergency ? 'coral' : 'teal'}
                icon={<Wind size={16} color={glass.teal} />}
              />
              <SensorTile
                isDark={isDark}
                label="PIR"
                value={state.sensors ? (state.sensors.pir === 1 ? 'MOTION' : 'CLEAR') : '--'}
                tone={state.sensors?.pir === 1 ? 'ochre' : 'teal'}
                icon={<Activity size={16} color={glass.teal} />}
              />
              <SensorTile
                isDark={isDark}
                label="Power"
                value={String(Math.round(state.power_w))}
                unit="W"
                tone="ink"
                icon={<Zap size={16} color={glass.ochre} />}
              />
            </View>
          </>
        )}
      </ScrollView>
    </GlassBackdrop>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: 16,
    gap: 14,
    maxWidth: 920,
    width: '100%',
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
  clockText: {
    fontFamily: FONTS.extrabold,
    fontSize: 28,
    letterSpacing: -0.6,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  halfCard: {
    flex: 1,
    minWidth: 240,
  },
  bigVal: {
    fontFamily: FONTS.extrabold,
    fontSize: 24,
  },
});
