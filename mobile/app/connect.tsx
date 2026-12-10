import { useRouter } from 'expo-router';
import React from 'react';

import { ConnectScreen } from '../src/components/glassy/ConnectScreen';
import { useHub } from '../src/context/HubContext';

export default function ConnectRoute() {
  const router = useRouter();
  const { serverUrl, authNotice, isDark, toggleTheme, connect } = useHub();

  return (
    <ConnectScreen
      initialServerUrl={serverUrl}
      authNotice={authNotice}
      isDark={isDark}
      onToggleTheme={toggleTheme}
      onScanQr={() => router.push('/pair')}
      onConnect={connect}
    />
  );
}
