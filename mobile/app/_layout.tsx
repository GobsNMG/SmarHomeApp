import 'react-native-get-random-values';

import {
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
  Manrope_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/manrope';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { GlassBackdrop } from '../src/components/glassy/GlassBackdrop';
import { HubProvider, useHub } from '../src/context/HubContext';

function RootNavigator() {
  const { hydrated, authenticated, appTheme, isDark } = useHub();

  if (!hydrated) {
    return (
      <GlassBackdrop isDark={isDark}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={appTheme.glass.primary} />
        </View>
      </GlassBackdrop>
    );
  }

  return (
    <PaperProvider theme={appTheme.paper}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
        <Stack.Protected guard={authenticated} redirectTo="connect">
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="settings" options={{ headerShown: false }} />
          <Stack.Screen name="users" options={{ headerShown: false }} />
          <Stack.Screen name="prepare" options={{ headerShown: false }} />
          <Stack.Screen name="vacation" options={{ headerShown: false }} />
          <Stack.Screen name="kiosk" options={{ headerShown: false }} />
        </Stack.Protected>

        <Stack.Protected guard={!authenticated} redirectTo="(tabs)">
          <Stack.Screen name="connect" options={{ headerShown: false }} />
        </Stack.Protected>

        <Stack.Screen
          name="pair"
          options={{
            headerShown: false,
            presentation: 'modal',
          }}
        />
        <Stack.Screen name="+not-found" options={{ headerShown: false }} />
      </Stack>
    </PaperProvider>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
  });

  if (!fontsLoaded) {
    return (
      <SafeAreaProvider>
        <View style={{ flex: 1, backgroundColor: '#291f1b' }} />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <HubProvider>
        <RootNavigator />
      </HubProvider>
    </SafeAreaProvider>
  );
}
