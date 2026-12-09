import { Backdrop } from "@/components/ui/Backdrop";
import { Button } from "@/components/ui/Button";
import { PermissionManager } from "@/services/PermissionsManager";
import { KARELA } from "@/styles/designSystem";
import { Stack, useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import { FlatList, Image, StatusBar, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, {
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * First-run slides. The native splash (app.config.js) fades straight into
 * this screen, so there's no second, fake loading bar. Titles are plain
 * white, one main button, Skip in the corner.
 */
const LOGO_IMAGE = require("@/assets/images/karela_logo.png");

const SLIDES = [
  { id: "1", title: "Your run starts\nwith one step.", description: "The hardest part is showing up. Ani helps with the rest.", image: LOGO_IMAGE },
  { id: "2", title: "A coach who\nreads your day", description: "Ani adjusts your quests to how your body and the weather are doing.", image: require("@/assets/images/Onboarding/slide2.png") },
  { id: "3", title: "Every step\ncounts", description: "Tracking keeps working with no signal and syncs when you are back online.", image: require("@/assets/images/Onboarding/slide3.png") },
  { id: "4", title: "Race your\nghost", description: "Your ghost is built from how you actually run, not from your personal best.", image: require("@/assets/images/Onboarding/slide4.png") },
  { id: "5", title: "Safety\ncomes first", description: "Ani checks the weather and never pushes you to run in a storm.", image: require("@/assets/images/Onboarding/slide5.png") },
  { id: "6", title: "Ready to\nrun?", description: "Allow location so Karela can track your runs.", image: require("@/assets/images/Onboarding/slide6.png") },
];

/** What FlatList passes to onViewableItemsChanged. */
type Viewable = Parameters<NonNullable<React.ComponentProps<typeof FlatList>["onViewableItemsChanged"]>>[0];

/** One page dot: stretches into a pill as its slide comes into view. Transform only. */
const Dot = ({ i, x, width }: { i: number; x: SharedValue<number>; width: number }) => {
  const style = useAnimatedStyle(() => {
    const p = interpolate(x.value, [(i - 1) * width, i * width, (i + 1) * width], [0, 1, 0], "clamp");
    return { opacity: 0.3 + p * 0.7, transform: [{ scaleX: 1 + p * 2 }] };
  });
  return <Animated.View style={[styles.dot, style]} />;
};

export default function Index() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [currentIndex, setCurrentIndex] = useState(0);
  const slidesRef = useRef<FlatList<(typeof SLIDES)[number]>>(null);
  const x = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    x.value = e.contentOffset.x;
  });

  // Stable across renders, as FlatList requires.
  const [viewableItemsChanged] = useState(() => ({ viewableItems }: Viewable) => {
    const i = viewableItems?.[0]?.index;
    if (typeof i === "number") setCurrentIndex(i);
  });

  const last = currentIndex === SLIDES.length - 1;

  const next = async () => {
    if (!last) {
      slidesRef.current?.scrollToIndex({ index: currentIndex + 1 });
      return;
    }
    const hasPermission = await PermissionManager.requestLocation();
    if (hasPermission) router.push("/auth/login");
  };

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />
      <StatusBar barStyle="light-content" />
      <Backdrop />

      <View style={[styles.skip, { top: insets.top + KARELA.space.sm }]}>
        {!last && <Button label="Skip" variant="link" onPress={() => router.push("/auth/login")} />}
      </View>

      <Animated.FlatList
        ref={slidesRef}
        data={SLIDES}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onViewableItemsChanged={viewableItemsChanged}
        viewabilityConfig={{ viewAreaCoveragePercentThreshold: 50 }}
        keyExtractor={(item) => item.id}
        style={{ flex: 1 }}
        renderItem={({ item }) => (
          <View style={[styles.item, { width, paddingTop: insets.top + 56 }]}>
            <View style={styles.imageWrap}>
              <Image
                source={item.image}
                style={[styles.image, { width: width * 0.82 }]}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
            </View>
            <View style={styles.text}>
              <Text style={styles.title} accessibilityRole="header">
                {item.title}
              </Text>
              <Text style={styles.description}>{item.description}</Text>
            </View>
          </View>
        )}
      />

      <View style={styles.dots}>
        {SLIDES.map((s, i) => (
          <Dot key={s.id} i={i} x={x} width={width} />
        ))}
      </View>

      <View style={[styles.footer, { paddingBottom: insets.bottom + KARELA.space.lg }]}>
        <Button label={last ? "Allow location" : "Next"} size="lg" block onPress={next} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: KARELA.color.bg },
  skip: { position: "absolute", right: KARELA.space.xl, zIndex: 2, minHeight: 44, justifyContent: "center" },
  item: { flex: 1, alignItems: "center" },
  imageWrap: { flex: 0.62, justifyContent: "center", alignItems: "center" },
  image: { height: "80%", resizeMode: "contain" },
  text: { flex: 0.38, width: "86%", alignItems: "center", gap: KARELA.space.md },
  title: { ...KARELA.text.largeTitle, textAlign: "center", color: KARELA.color.textPrimary },
  description: { ...KARELA.text.body, fontSize: 16, lineHeight: 23, color: KARELA.color.textSecondary, textAlign: "center" },
  dots: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 14, height: 32 },
  dot: { width: 8, height: 6, borderRadius: 3, backgroundColor: KARELA.color.brand },
  footer: { paddingHorizontal: KARELA.space.xl, paddingTop: KARELA.space.md },
});
