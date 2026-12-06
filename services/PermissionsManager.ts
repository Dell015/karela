import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Location from 'expo-location';
import { Alert, Linking } from 'react-native';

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
        // Expo Go can't ask for background location (its Info.plist lacks the keys).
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
                        'finish. You can still run without it if you keep the screen on.',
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
        Alert.alert(
            "Location is off",
            "Karela needs your location to track runs. Turn on location for Karela in Settings.",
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
