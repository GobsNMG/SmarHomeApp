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

import { ConnectScreen } from '../src/components/glassy/ConnectScreen';
import { GlassBackdrop } from '../src/components/glassy/GlassBackdrop';
import { HubProvider, useHub } from '../src/context/HubContext';

function RootNavigator() {
  const {
    hydrated,
    authenticated,
    serverUrl,
    authNotice,
    appTheme,
    isDark,
    toggleTheme,
    connect,
  } = useHub();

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
      {!authenticated ? (
        <ConnectScreen
          initialServerUrl={serverUrl}
          authNotice={authNotice}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          onConnect={connect}
        />
      ) : (
        <Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="settings" options={{ headerShown: false }} />
          <Stack.Screen name="users" options={{ headerShown: false }} />
          <Stack.Screen name="kiosk" options={{ headerShown: false }} />
          <Stack.Screen name="+not-found" options={{ headerShown: false }} />
        </Stack>
      )}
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
