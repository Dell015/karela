import AsyncStorage from "@react-native-async-storage/async-storage";
import { lockoutMs } from "@/services/loginThrottleMath";

/** Wrong-password count on this phone, kept across restarts (QA M11). */
const KEY = "karela.loginFailures";
type State = { failures: number; lastAt: number };

const read = async (): Promise<State> => {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const s = raw ? (JSON.parse(raw) as State) : null;
    // A day without trying starts the count over.
    if (!s || Date.now() - s.lastAt > 24 * 60 * 60 * 1000) return { failures: 0, lastAt: 0 };
    return s;
  } catch {
    return { failures: 0, lastAt: 0 };
  }
};

/** Milliseconds left before another try is allowed (0 = go ahead). */
export const loginWaitMs = async () => {
  const s = await read();
  return Math.max(0, s.lastAt + lockoutMs(s.failures) - Date.now());
};

export const recordLoginFailure = async () => {
  const s = await read();
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify({ failures: s.failures + 1, lastAt: Date.now() }));
  } catch {}
};

export const clearLoginFailures = async () => {
  try {
    await AsyncStorage.removeItem(KEY);
  } catch {}
};
