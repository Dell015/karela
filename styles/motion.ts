/**
 * Karela motion: one place for every spring, timing and haptic.
 *
 * Why it feels like iOS (see docs/UI_PLAN.md):
 *   - springs, not fixed curves: fast start, slow settle, no hard stop
 *   - interruptible: a new target keeps the current velocity
 *   - run on the UI thread (Reanimated), and only transform / opacity move
 *   - feedback on press-in, haptics only for actions that matter
 *
 * Names follow Apple's spring presets. Bounce (dampingRatio < 1) is only
 * for rewards. Every spring follows the system Reduce Motion setting
 * (ReduceMotion.System is Reanimated's default).
 *
 * Reanimated note: in duration mode the spring settles in about 1.5x the
 * duration given, so these values are a little shorter than Apple's.
 */
import * as Haptics from "expo-haptics";
import {
  Easing,
  ReduceMotion,
  WithSpringConfig,
  WithTimingConfig,
} from "react-native-reanimated";

export const spring = {
  /** Finger down / up on buttons and cards. Firm, no overshoot. */
  press: { duration: 160, dampingRatio: 1 } as WithSpringConfig,
  /** Toggles, chips, the dock indicator, small moves. */
  snappy: { duration: 260, dampingRatio: 1 } as WithSpringConfig,
  /** Cards appearing, progress bars, sheets. */
  smooth: { duration: 420, dampingRatio: 1 } as WithSpringConfig,
  /** Rewards only: quest claimed, level up, report verified. */
  bouncy: { duration: 480, dampingRatio: 0.68 } as WithSpringConfig,
} as const;

/** Colour and opacity crossfades, where a spring adds nothing. */
export const fade: WithTimingConfig = {
  duration: 180,
  easing: Easing.out(Easing.cubic),
  reduceMotion: ReduceMotion.Never, // a fade is already the reduced version
};

/** Numbers counting up (XP, Gems, km). */
export const countUp: WithTimingConfig = {
  duration: 600,
  easing: Easing.out(Easing.cubic),
};

/** Scale a pressed thing goes to. Cards move less than buttons. */
export const pressScale = { button: 0.96, card: 0.98, icon: 0.9 } as const;

/** First-load list entrance: rise this far, stagger this much, at most this many rows. */
export const entrance = { rise: 8, stagger: 30, maxItems: 6 } as const;

/**
 * Haptics with a meaning each. Never on scroll or passive updates.
 * Errors are ignored: some phones have no haptic engine.
 */
export const haptic = {
  /** tab, chip, segmented control */
  select: () => Haptics.selectionAsync().catch(() => {}),
  /** start a run, send a report, buy */
  commit: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}),
  /** a light tap for secondary buttons */
  tap: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}),
  /** reward claimed, level up, report verified */
  success: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}),
  /** stop, delete, something went wrong */
  warn: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {}),
};
