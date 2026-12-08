import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Location from 'expo-location';
import { Alert, Linking, Platform } from 'react-native';

const BG_ASKED_KEY = 'karela.bgLocationAsked';

/**
 * Location permissions (QA M-2).
 *
 * - requestLocation(): "while using the app" only. Used on onboarding, Home
 *   and the run map. Never asks for background.
 * - requestBackgroundForRun(): asked once, the first time the user taps
 *   Start, after a short explanation that names the feature (Google Play's
 *   "prominent disclosure"). Saying no is fine: runs still record with the
 *   screen on.
 */
export const PermissionManager = {
    requestLocation: async () => {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
            PermissionManager.showDeniedAlert();
            return false;
        }
        return true;
    },

    requestBackgroundForRun: async (): Promise<void> => {
        // Background location is unsupported in Expo Go on both Android and iOS.
        if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return;
        try {
            if ((await Location.getBackgroundPermissionsAsync()).status === 'granted') return;
            let asked: string | null = null;
            try { asked = await AsyncStorage.getItem(BG_ASKED_KEY); } catch {}
            if (asked) return;
            try { await AsyncStorage.setItem(BG_ASKED_KEY, '1'); } catch {}

            const wantsIt = await new Promise<boolean>((resolve) => {
                Alert.alert(
                    'Keep recording with the screen off?',
                    'Karela uses your location in the background to keep recording your run ' +
                        '(distance, route and your Ghost) when the screen is locked or the app ' +
                        'is closed. It only does this during a run you start, and stops when you ' +
                        'finish. You can still run without it if you keep the screen on.' +
                        (Platform.OS === 'android' && Number(Platform.Version) >= 30
                            ? '\n\nOn the next screen, choose Allow all the time. If app info opens, tap Permissions > Location first.'
                            : ''),
                    [
                        { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
                        { text: 'Continue', onPress: () => resolve(true) },
                    ],
                    { cancelable: true, onDismiss: () => resolve(false) },
                );
            });
            if (!wantsIt) return;
            const { status } = await Location.requestBackgroundPermissionsAsync();
            if (status !== 'granted') {
                console.warn('Background location denied: the run records while the screen is on.');
            }
        } catch (e) {
            console.warn('Background location request failed:', e);
        }
    },

    showDeniedAlert: () => {
        const appName = Constants.executionEnvironment === ExecutionEnvironment.StoreClient ? "Expo Go" : "Karela";
        const locationChoice = Platform.OS === "android"
            ? (Number(Platform.Version) >= 29 ? "Permissions > Location > Allow only while using the app" : "Permissions > Location > Allow")
            : "Location > While Using the App";
        const preciseHint = Platform.OS === "android" && Number(Platform.Version) >= 31
            ? " If shown, turn on Use precise location for run tracking."
            : "";
        Alert.alert(
            "Location is off",
            `Karela needs your location to track runs. Open ${appName} settings, then choose ${locationChoice}.${preciseHint}`,
            [
                { text: "Cancel", style: "cancel" },
                { text: "Open Settings", onPress: () => Linking.openSettings() }
            ]
        );
    },

    checkLocationStatus: async () => {
        const { status } = await Location.getForegroundPermissionsAsync();
        return status === 'granted';
    }
}
