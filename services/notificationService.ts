import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

export const NotificationService = {
  // 1. Setup the visual channel for Android
  setup: async () => {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('race-tracker', {
        name: 'Ghost Race Tracker',
        importance: Notifications.AndroidImportance.LOW,
        showBadge: false,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      });
    }

    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
        shouldShowBanner: true,
        shouldShowList: true,
      }),
    });
  }
};