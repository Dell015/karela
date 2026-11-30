import { KARELA } from "@/styles/designSystem";
import React from "react";
import { StyleProp, Text, TextStyle } from "react-native";

/**
 * Kept so old imports compile. Headings are plain white now (IMPLEMENTATION_PLAN.md 1):
 * gradient text was one of the "AI-made" tells, and MaskedView no longer
 * type-checks with React 19. Nothing in the app uses this any more.
 */
export const GradientText = ({ text, style }: { text: string; style?: StyleProp<TextStyle> }) => (
  <Text style={[{ color: KARELA.color.textPrimary }, style]}>{text}</Text>
);
