# Building Karela (development, preview, store)

Expo Go can't test background location (C6), the step counter in a build, or
the native map key. These need a build made by EAS, Expo's cloud build service.
Android needs only a free Expo account. iPhone needs an Apple Developer account.

## One-time setup

1. Install the EAS command line and sign in (the free Expo account the team uses):

   ```
   npm install -g eas-cli
   eas login
   ```

2. Put the app's public settings in EAS. `.env` is kept out of git, so the cloud
   build can't see it. Use the same values as your `.env` (never paste them in
   chat or commit them). Do this once per environment you build:

   ```
   eas env:create --environment development --name EXPO_PUBLIC_SUPABASE_URL --value "https://....supabase.co" --visibility plaintext
   eas env:create --environment development --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value "..." --visibility sensitive
   eas env:create --environment development --name EXPO_PUBLIC_GOOGLE_MAPS_API_KEY --value "..." --visibility sensitive
   ```

   Repeat with `--environment preview` and `--environment production` when you
   build those. Check with `eas env:list --environment development`.

   Gemini and OpenWeatherMap keys do NOT go here. They are Supabase Edge
   Function secrets and never ship inside the app (QA C3).

   If a value is missing, the build now stops with a message naming it
   (`app.config.js`), instead of making an app that closes on launch (QA H8).

## Android development build (for testing C6, H4, M6)

```
eas build --profile development --platform android
```

When it finishes, EAS prints a link and a QR code. Open it on the Android
phone and install the APK (allow "install unknown apps" for your browser if
asked). Then on the computer:

```
npx expo start --dev-client
```

and open Karela on the phone; it connects like Expo Go does, but with the
native features turned on.

## Android test build for teammates and participants

```
eas build --profile preview --platform android
```

A standalone APK that doesn't need the computer. Share the link EAS gives.

## iPhone (after the Apple Developer account is active)

```
eas build --profile development --platform ios
```

EAS asks to sign in to Apple and register the iPhone. For TestFlight use
`--profile production` and then `eas submit --platform ios`.

## Store builds

`--profile production`. The version number goes up by itself
(`appVersionSource: remote`). The app id is `com.karela.app` on both stores and
can't change after the first upload.
