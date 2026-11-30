import { haptic, pressScale, spring } from "@/styles/motion";
import React from "react";
import { GestureResponderEvent, Pressable, PressableProps, StyleProp, ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type Feedback = keyof typeof haptic | "none";

export interface PressableScaleProps extends Omit<PressableProps, "style" | "children"> {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** How far it shrinks: buttons a bit, cards less, icons more. */
  kind?: keyof typeof pressScale;
  /** Haptic on press. Most things: none. Commit actions: "commit". */
  feedback?: Feedback;
}

/**
 * The one press behaviour for the whole app, like iOS: it shrinks the
 * moment a finger lands (not on release) and springs back. The spring is
 * interruptible, so quick taps never snap. Runs on the UI thread.
 * With Reduce Motion on, the spring jumps, so nothing moves.
 */
export const PressableScale = ({
  children,
  style,
  kind = "button",
  feedback = "none",
  onPressIn,
  onPressOut,
  onPress,
  disabled,
  ...rest
}: PressableScaleProps) => {
  const scale = useSharedValue(1);
  // The pressable itself scales, so its size and tap area are the style's.
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <AnimatedPressable
      {...rest}
      style={[style, animated]}
      disabled={disabled}
      onPressIn={(e: GestureResponderEvent) => {
        scale.value = withSpring(pressScale[kind], spring.press);
        onPressIn?.(e);
      }}
      onPressOut={(e: GestureResponderEvent) => {
        scale.value = withSpring(1, spring.press);
        onPressOut?.(e);
      }}
      onPress={(e: GestureResponderEvent) => {
        if (feedback !== "none") haptic[feedback]();
        onPress?.(e);
      }}
    >
      {children}
    </AnimatedPressable>
  );
};
