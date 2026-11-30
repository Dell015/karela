import { DynamicDock } from "@/components/DynamicDock";
import { KARELA } from "@/styles/designSystem";
import { Tabs } from "expo-router/js-tabs";
import React from "react";

/**
 * The main app: four tabs and the Run button, drawn by DynamicDock.
 * (The folder is still called "drawer" so every existing link keeps
 * working; the side drawer itself is gone, docs/UI_PLAN.md section 4.)
 *
 * Tab switches are instant, like iOS. Settings, Shop, Progress, Calendar
 * and Ani are pushed on top from the root stack (app/_layout.tsx), with the
 * native slide and swipe back.
 */
export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <DynamicDock {...props} />}
      screenOptions={{
        headerShown: false,
        animation: "none",
        sceneStyle: { backgroundColor: KARELA.color.bg },
      }}
    >
      <Tabs.Screen name="dashboard" />
      <Tabs.Screen name="quests" />
      <Tabs.Screen name="guilds" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}
