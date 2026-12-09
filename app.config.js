// app.config.js replaces app.json so we can read .env variables at build time.
// Expo loads this file before bundling and injects process.env from the shell
// environment (and from .env via the `env:` block in app.json / dotenv loading).
// Any EXPO_PUBLIC_* variable in .env is available here as process.env.EXPO_PUBLIC_*

// A cloud build has no .env (it's kept out of git), so the values must be set
// in EAS for the build's environment (docs/BUILDING.md). Stop the build here
// rather than ship an app that closes on launch (QA H8).
if (process.env.EAS_BUILD) {
  const missing = ["EXPO_PUBLIC_SUPABASE_URL", "EXPO_PUBLIC_SUPABASE_ANON_KEY"].filter((k) => !process.env[k]);
  if (missing.length) {
    throw new Error(
      `Missing ${missing.join(", ")} for this EAS build. ` +
        `Set them with "eas env:create" for the build's environment (docs/BUILDING.md).`,
    );
  }
  if (!process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY) {
    console.warn("EXPO_PUBLIC_GOOGLE_MAPS_API_KEY is not set: the map will be blank on Android.");
  }
}

export default {
  expo: {
    name: "karela",
    slug: "karela",
    version: "1.0.0",
    orientation: "portrait",
    icon: "./assets/images/icon.png",
    scheme: "karela",
    userInterfaceStyle: "dark", // Karela is dark-only: alerts, keyboards and pickers match

    ios: {
      supportsTablet: true,
      // Permanent once uploaded to TestFlight / the App Store (QA M13, 2026-12-09).
      bundleIdentifier: "com.karela.app",
      config: {
        // Reads EXPO_PUBLIC_GOOGLE_MAPS_API_KEY from .env
        googleMapsApiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY,
      },
      infoPlist: {
        UIBackgroundModes: ["location", "fetch", "remote-notification"],
        NSLocationAlwaysAndWhenInUseUsageDescription:
          "Karela tracks your race against the ghost even when the screen is locked.",
        NSLocationAlwaysUsageDescription:
          "Karela requires background location to sync your progress with the ghost runner.",
        NSLocationWhenInUseUsageDescription:
          "Karela uses your location to show your progress on the map.",
        NSCameraUsageDescription:
          "Karela uses your camera to capture photo proof for civic reports during your runs.",
        NSMotionUsageDescription:
          "Karela uses motion sensors to detect your running cadence and verify physical activity.",
      },
    },

    android: {
      adaptiveIcon: {
        backgroundColor: "#0E1916",
        foregroundImage: "./assets/images/android-icon-foreground.png",
        backgroundImage: "./assets/images/android-icon-background.png",
        monochromeImage: "./assets/images/android-icon-monochrome.png",
      },
      config: {
        googleMaps: {
          // Reads EXPO_PUBLIC_GOOGLE_MAPS_API_KEY from .env
          apiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY,
        },
      },
      // Permanent once uploaded to Google Play (QA M13, 2026-12-09).
      package: "com.karela.app",
      permissions: [
        "ACCESS_FINE_LOCATION",
        "ACCESS_COARSE_LOCATION",
        "ACCESS_BACKGROUND_LOCATION",
        "FOREGROUND_SERVICE",
        "FOREGROUND_SERVICE_LOCATION",
        "POST_NOTIFICATIONS",
        "CAMERA",
        "ACTIVITY_RECOGNITION",
      ],
    },

    plugins: [
      "expo-router",
      [
        "expo-splash-screen",
        {
          image: "./assets/images/splash-icon.png",
          imageWidth: 160,
          resizeMode: "contain",
          // The app's own background, so the splash hands over to the first
          // screen with no white flash (docs/UI_PLAN.md 3.1).
          backgroundColor: "#0E1916",
          dark: { backgroundColor: "#0E1916" },
        },
      ],
      [
        // Fonts built into the app, so text never flashes the system font
        // in a development or store build. Expo Go still loads them at
        // runtime (app/_layout.tsx).
        "expo-font",
        {
          fonts: [
            "./assets/fonts/Excon-Thin.otf",
            "./assets/fonts/Excon-Light.otf",
            "./assets/fonts/Excon-Regular.otf",
            "./assets/fonts/Excon-Medium.otf",
            "./assets/fonts/Excon-Bold.otf",
            "./assets/fonts/Excon-Black.otf",
          ],
        },
      ],
      "expo-sqlite",
      "expo-notifications",
      "@react-native-community/datetimepicker",
      "expo-asset",
      "expo-web-browser",
      [
        "expo-location",
        {
          // Background location keeps a run recording with the screen
          // locked (services/backgroundRun.ts). Needs a development or
          // store build; Expo Go can't run it.
          locationAlwaysAndWhenInUsePermission:
            "Karela keeps recording your run when the screen is locked. Your route stays on your phone.",
          locationAlwaysPermission:
            "Karela keeps recording your run when the screen is locked. Your route stays on your phone.",
          locationWhenInUsePermission:
            "Karela uses your location to show your progress on the map.",
          isIosBackgroundLocationEnabled: true,
          isAndroidBackgroundLocationEnabled: true,
          isAndroidForegroundServiceEnabled: true,
        },
      ],
      [
        "expo-sensors",
        {
          motionPermission:
            "Karela uses motion sensors to detect your running cadence and verify physical activity.",
        },
      ],
      [
        "expo-image-picker",
        {
          cameraPermission:
            "Karela uses your camera to capture photo proof for civic reports.",
          photosPermission:
            "Karela needs photo access to attach images to civic reports.",
        },
      ],
      "expo-task-manager",
      "expo-image",
      "expo-status-bar",
    ],

    experiments: {
      typedRoutes: true,
    },

    extra: {
      router: {},
      eas: {
        projectId: "359c761a-0018-47f6-b179-f43ce8b0922a",
      },
    },
  },
};
