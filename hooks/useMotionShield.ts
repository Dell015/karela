import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Pedometer } from 'expo-sensors';
import { getMotionPermission } from '@/services/motionPermissions';
import { useState, useEffect, useRef } from 'react';
import { Alert, AppState, Linking, Platform } from 'react-native';

const showMotionSettingsAlert = () => {
  const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
  const appName = isExpoGo ? 'Expo Go' : 'Karela';
  const isAndroid = Platform.OS === 'android';
  const instructions = isAndroid
    ? `Tap Open Settings to open ${appName}'s app settings, then:\n1. Tap Permissions.\n2. Tap Physical activity.\n3. Choose Allow.\n\nReturn to Karela when you are done.`
    : `Tap Open Settings and turn on Motion & Fitness for ${appName}, then return to Karela.`;

  Alert.alert(
    isAndroid ? 'Allow physical activity' : 'Allow motion access',
    `Karela uses motion data to tell running apart from riding in a vehicle, so your distance counts fairly.\n\n${instructions}`,
    [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open Settings', onPress: () => Linking.openSettings() },
    ],
  );
};

export const useMotionShield = () => {
  const [isPhysicallyMoving, setIsPhysicallyMoving] = useState(false);
  const [stepCount, setStepCount] = useState(0);
  const [permissionDenied, setPermissionDenied] = useState(false);
  // True while the step counter is watching. stepCount counts from when it
  // started, so it is only meaningful while this is true (QA H4 step check).
  const [stepsAvailable, setStepsAvailable] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let subscription: ReturnType<typeof Pedometer.watchStepCount> | null = null;
    let cancelled = false;
    let checking = false;

    const stopWatching = () => {
      subscription?.remove();
      subscription = null;
      setStepsAvailable(false);
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    };

    const watchMovement = async (requestPermission: boolean) => {
      // Returning from a system permission prompt can also emit "active".
      if (cancelled || checking) return;
      checking = true;

      try {
        const permission = await getMotionPermission(requestPermission);
        if (cancelled) return;

        // Expo Go and missing hardware cannot be fixed in phone settings.
        if (permission.status === 'expo-go' || permission.status === 'unavailable') {
          setPermissionDenied(false);
          return;
        }

        const granted = permission.status === 'granted';
        setPermissionDenied(!granted);

        if (!granted) {
          stopWatching();
          setIsPhysicallyMoving(false);
          // Re-check silently after Settings; do not keep showing the dialog.
          if (requestPermission) showMotionSettingsAlert();
          return;
        }

        if (subscription) return;
        subscription = Pedometer.watchStepCount(result => {
          if (cancelled) return;
          setStepCount(result.steps);
          setIsPhysicallyMoving(true);

          if (timeoutRef.current) clearTimeout(timeoutRef.current);

          // Reset movement flag after 5 seconds of no new steps.
          timeoutRef.current = setTimeout(() => {
            setIsPhysicallyMoving(false);
            timeoutRef.current = null;
          }, 5000);
        });
        setStepCount(0);
        setStepsAvailable(true);
      } catch (error) {
        if (!cancelled) console.warn('Motion sensor setup failed:', error);
      } finally {
        checking = false;
      }
    };

    const appStateSubscription = AppState.addEventListener('change', state => {
      if (state === 'active') void watchMovement(false);
    });
    void watchMovement(true);

    return () => {
      cancelled = true;
      appStateSubscription.remove();
      stopWatching();
    };
  }, []);

  return { isPhysicallyMoving, stepCount, stepsAvailable, permissionDenied };
};
