import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Pedometer } from 'expo-sensors';
import { Platform } from 'react-native';

export type MotionPermissionStatus = 'granted' | 'denied' | 'undetermined' | 'expo-go' | 'unavailable';

export const isAndroidExpoGo = () =>
  Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

export const requiresMotionPermission = () =>
  Platform.OS !== 'android' || !(Number(Platform.Version) < 29);

/** Unsupported runtimes are different from a permission the person can enable. */
export const getMotionPermission = async (requestPermission = false): Promise<{
  status: MotionPermissionStatus;
  canAskAgain: boolean;
}> => {
  // Android Expo Go omits ACTIVITY_RECOGNITION. App config cannot add it to Expo Go.
  if (isAndroidExpoGo()) return { status: 'expo-go', canAskAgain: false };
  if (!(await Pedometer.isAvailableAsync())) return { status: 'unavailable', canAskAgain: false };

  // Physical activity became a runtime permission in Android 10 (API 29).
  if (!requiresMotionPermission()) {
    return { status: 'granted', canAskAgain: false };
  }

  let permission = await Pedometer.getPermissionsAsync();
  if (requestPermission && permission.status !== 'granted' && permission.canAskAgain) {
    permission = await Pedometer.requestPermissionsAsync();
  }
  return { status: permission.status, canAskAgain: permission.canAskAgain };
};
