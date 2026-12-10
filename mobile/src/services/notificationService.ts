import { Platform } from 'react-native';
import { isRunningInExpoGo } from 'expo';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import Constants from 'expo-constants';
import { AlertRecord } from '../types/smarthome';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

export async function initializeNotifications(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return null;
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('critical-alerts', {
      name: 'Critical Smart Home Alerts',
      importance: AndroidImportance.MAX,
      vibrationPattern: [0, 300, 150, 300],
      lightColor: '#EF4444',
      sound: 'default',
    });
  }

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;
  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== 'granted') {
    return null;
  }

  if (!Device.isDevice || isRunningInExpoGo()) {
    return null;
  }

  try {
    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
    if (!projectId) {
      return null;
    }
    const token = await Notifications.getExpoPushTokenAsync({ projectId });
    return token.data;
  } catch {
    return null;
  }
}

export async function dispatchLocalAlertNotification(alert: AlertRecord): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `[${alert.category}] ${alert.title}`,
        body: alert.description,
        sound: 'default',
        priority:
          alert.severity === 'critical'
            ? Notifications.AndroidNotificationPriority.MAX
            : Notifications.AndroidNotificationPriority.HIGH,
        data: {
          alertId: alert.id,
          category: alert.category,
          sourceSensor: alert.source_sensor,
        },
      },
      trigger: null,
    });
  } catch {
    // Notification delivery is best-effort if OS permission is denied
  }
}

export async function sendTestNotification(): Promise<boolean> {
  if (Platform.OS === 'web') {
    return false;
  }
  const { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') {
    const req = await Notifications.requestPermissionsAsync();
    if (req.status !== 'granted') return false;
  }

  await Notifications.scheduleNotificationAsync({
    content: {
      title: '[CRITICAL] Smart Home Test Alert',
      body: 'Mobile notification pipeline is active and configured.',
      sound: 'default',
    },
    trigger: null,
  });
  return true;
}
