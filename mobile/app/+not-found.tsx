import { useRouter } from 'expo-router';
import { Compass } from 'lucide-react-native';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { GlassBackdrop } from '../src/components/glassy/GlassBackdrop';
import { GlassCard } from '../src/components/glassy/GlassCard';
import { useHub } from '../src/context/HubContext';
import { DARK_GLASSY, FONTS, LIGHT_GLASSY } from '../src/theme/theme';

export default function NotFoundScreen() {
  const router = useRouter();
  const { isDark } = useHub();
  const glass = isDark ? DARK_GLASSY : LIGHT_GLASSY;

  return (
    <GlassBackdrop isDark={isDark}>
      <View style={styles.center}>
        <GlassCard
          isDark={isDark}
          raised
          title="Screen Not Found"
          subtitle="The requested SmartHome route does not exist."
          rightSlot={<Compass size={22} color={glass.ochre} />}
        >
          <Pressable
            onPress={() => router.replace('/(tabs)')}
            style={[styles.btn, { backgroundColor: glass.primary }]}
          >
            <Text style={[styles.btnText, { color: glass.onPrimary }]}>
              Return to Home
            </Text>
          </Pressable>
        </GlassCard>
      </View>
    </GlassBackdrop>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  btn: {
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  btnText: {
    fontFamily: FONTS.bold,
    fontSize: 14,
  },
});
