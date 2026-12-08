# Android checkbox and permission fix log

Updated 2026-12-08, Asia/Manila. Project: `C:/Users/Randel/karela`.

The reported phone is a Vivo V30. The latest screenshot identifies the host as Expo Go 58.0.5. Its Android version and Funtouch OS version have not been supplied. This log covers the signup checkboxes, the misleading motion permission dialog, Android permission differences, the resulting changes, and verification.

The key finding is that Android Expo Go cannot provide Pedometer access. Searching its settings for Physical activity will not fix that limitation. An installed Karela development or release build has its own native permissions. [Expo Pedometer documentation](https://docs.expo.dev/versions/latest/sdk/pedometer/)

## Reported problems and investigation

1. The initial workspace, `C:/Users/Randel/OneDrive/Documents/ChatGPT/Karela`, was empty. The owner then provided the actual project path above. The repository is an Expo SDK 58, React Native 0.88.1 app with a separate website in `website-v2/`. The website is outside this fix.
2. The signup screenshot showed both consent labels without their checkbox indicators. In `app/auth/signup.tsx`, the indicators were Ionicons font glyphs. Their exact device failure was not reproduced; the change removes the font dependency from both indicators.
3. Both indicators were replaced with 24 by 24 native bordered boxes and SVG checkmarks. A fixed box width and flexible label reserve space on narrow screens. The existing consent state, full-row tap handling, validation, checkbox accessibility role, and checked accessibility state were retained.
4. The next screenshot showed an Android alert directing the person to the iOS Privacy & Security / Motion & Fitness menu. `hooks/useMotionShield.ts` contained that fixed iOS message.
5. The first motion patch separated Android and iOS instructions, checked whether the OS could ask again, and rechecked permission when the app became active after Settings. Ten mocked flow checks passed. However, that patch incorrectly assumed Android Expo Go could expose the permission if the host app was named correctly. The accompanying advice to enable it in Expo Go was wrong and is superseded by the finding above.
6. The later screenshot showed Expo Go's App info page. Current Expo documentation was checked against the installed `expo-sensors` native source. Expo Go's fixed native permission set, rather than a hidden Vivo menu, explains this dead end. Adding a permission in Karela's `app.config.js` cannot change the installed Expo Go binary. [Expo permission configuration](https://docs.expo.dev/guides/permissions/)
7. The audit also checked foreground and background location, notification requests, app settings navigation, and the reminder flow. Native source reads were limited to relevant packages and generated manifest declarations. `.env` was not read; Expo lint runs used `EXPO_NO_DOTENV=1`.

## Android version compatibility

The API level determines these branches; the phone model alone does not. Manufacturer menus and translations can differ. Android's app-details settings action identifies the installed host package, so the existing `Linking.openSettings()` behavior is retained instead of hardcoding a Vivo, Samsung, or Pixel top-level menu. [Android app settings action](https://developer.android.com/reference/android/provider/Settings#ACTION_APPLICATION_DETAILS_SETTINGS)

| Version | Relevant behavior | Karela handling |
| --- | --- | --- |
| Android 7 to 9, API 24 to 28 | Step counters have no separate Physical activity runtime permission. Android 10 introduced that permission. | Check hardware in a Karela build; skip the motion permission request and avoid a settings link for a switch that does not exist. |
| Android 10, API 29 | Step access requires Physical activity permission. Background location becomes a separate permission; its system dialog can offer Allow all the time. | Request supported native permissions using Expo APIs. |
| Android 11 and later, API 30 and later | Repeated denials can prevent another prompt. Background location's Allow all the time option is on a settings page. One-time permissions and unused-app permission resets require fresh permission reads. | Respect `canAskAgain`, explain the background settings step, and reread access after returning to the app. |
| Android 12 and later, API 31 and later | A person can choose approximate location even when precise location is requested. | The denied-location guidance mentions Use precise location only on these versions. GPS accuracy still needs device testing. |
| Android 13 and later, API 33 and later | Notifications require runtime permission. A denied status is not sufficient by itself to decide that asking again is impossible. | Read `canAskAgain`; create the Android reminder channel before an eligible notification request. |
| Android 14 and later, API 34 and later | Native location foreground services also need the corresponding manifest declaration. | Existing `app.config.js` already declares `FOREGROUND_SERVICE_LOCATION`; no new native configuration was introduced here. |

Sources: [Android 10 physical activity changes](https://developer.android.com/about/versions/10/privacy/changes#physical-activity-recognition), [background location requests](https://developer.android.com/develop/sensors-and-location/location/permissions/background), [Android 11 permission behavior](https://developer.android.com/about/versions/11/privacy/permissions), [Android 12 location accuracy](https://developer.android.com/develop/sensors-and-location/location/permissions/runtime), [notification permission](https://developer.android.com/develop/ui/compose/notifications/notification-permission), and [Expo location permissions](https://docs.expo.dev/versions/latest/sdk/location/#permissions).

## Expo Go and installed Karela builds

| Feature | Android Expo Go | Karela development or release build |
| --- | --- | --- |
| App info and OS permission owner | Expo Go | Karela |
| Foreground GPS tracking | Available with the host's location permission; keep the app visible. | Available with Karela's location permission. |
| Pedometer and step tracking | Unsupported in the current Expo Go distribution. No Settings instruction or permission request is shown. | Check for hardware and request access on Android 10 and later. |
| Screen-off and background run recording | Unsupported by this app's Expo background-task flow. | Requires native configuration and the applicable permissions; still requires device validation. |
| Local daily reminders | Available, subject to the host's notification settings. | Available, subject to Karela's notification settings. |
| Remote push notifications | Unavailable in Android Expo Go starting with SDK 53. | Requires a configured native build. The daily reminder in this project is a local notification. |

These are separate capabilities: granting location does not supply step tracking, and granting notifications does not enable a background service in Expo Go. [Expo Location](https://docs.expo.dev/versions/latest/sdk/location/), [Expo Notifications](https://docs.expo.dev/versions/latest/sdk/notifications/)

The run screen calculates displayed distance from GPS path points through `services/runMath.ts:pathDistance`. This change preserves that calculation, its vehicle-speed exclusions, and reward rules. The Expo Go run screen now states that it uses GPS and must remain visible. The internal motion-based signal in `useLocationEngine` is not presented as verified step data in Expo Go.

## Files changed

| File | Change |
| --- | --- |
| `app/auth/signup.tsx` | Replace font-based consent indicators with fixed bordered boxes and SVG checkmarks. This was the first fix in the session. |
| `services/motionPermissions.ts` | Centralize unsupported-host detection, hardware checks, the Android API 29 boundary, native permission reads, and eligible requests. Distinguish `expo-go`, `unavailable`, and actual permission statuses. |
| `hooks/useMotionShield.ts` | Use the support check before native access. Unsupported hosts and missing hardware do not trigger a denied-permission dialog. Preserve Settings resume checks, duplicate-request protection, watcher cleanup, and the existing movement timeout. |
| `app/settings/index.tsx` | Add a Physical activity / Motion & Fitness row. Unsupported states are informational, without a misleading settings action. Explain the Expo Go host, suppress background-permission reads there, and make location help and notification copy match the host. |
| `services/PermissionsManager.ts` | Name Expo Go or Karela correctly in location guidance; account for older Android labels, Android 12 precise location, and Android 11 background location settings. Retain the Expo Go background-request guard. |
| `services/reminders.ts` | Use the full notification permission response, including `canAskAgain`; create the reminder channel before requesting eligible Android access; reuse channel setup when scheduling. |
| `app/run.tsx` | Explain GPS-only, screen-visible operation before starting an Android Expo Go run. |
| `scripts/check-android-permissions.cjs` | Add reproducible checks using mocked native APIs and the installed TypeScript compiler. No new dependency is required. |
| `README.md` | Link this process log from the project introduction. |

## Verification process and results

Before applying the compatibility changes, source snapshots and SHA-256 guards were used to ensure the files had not changed during review. Changes were prepared in the writable workspace. Normal Git status and diff commands reported a work-tree error in this environment, so before/after files were compared directly with `git diff --no-index`. No commit or push was requested or performed.

Earlier checks in this session:

- Signup: active app type checking passed with the untouched Expo example excluded in memory. Lint completed with 0 errors and 12 existing warnings. The full type check reported errors in `app-example/`.
- First motion patch: 10 mocked permission and lifecycle checks passed, including denial, Settings return, duplicate events, unmount, revocation, and missing hardware. These did not establish Expo Go native support; the compatibility checks below cover that missing distinction.
- An ADB check could not start its daemon in the tool environment. It did not establish whether a physical device was connected. No screenshot-driven device test or new Android build has been completed.

Current compatibility validation:

- `node scripts/check-android-permissions.cjs`: 33 mocked checks passed on the installed project files, covering API levels 24 to 37, Android Expo Go, iOS Expo Go, absent hardware, blocked permissions, Settings return, watcher cleanup, notification channel ordering, and host-specific location help.
- `npm run type-check`: failed with 39 existing errors, all in the untouched `app-example/` folder. No TypeScript errors were reported outside that folder, including the changed app code.
- `npm run lint`: passed with 0 errors and 12 existing warnings in unrelated app components.
- Direct ESLint check of the changed hook, three permission/reminder services, and compatibility script: passed with 0 errors and 0 warnings.
- Before/after review and added-line whitespace checks passed for all six modified files. Existing CRLF line endings were retained; the check treated carriage returns as line endings.
- The extra lint pass initially caught an undeclared CommonJS global in the new check script and a namespace re-export resolution issue for the notification enum. An explicit global declaration and named public notification imports resolved them; compatibility checks and type checking were rerun after that adjustment.
- Physical Vivo V30 checks, real notification delivery, native sensor readings, and a new Android binary remain unverified.

Reproduce the checks from the project root:

```powershell
node scripts/check-android-permissions.cjs
npm run type-check
$env:EXPO_NO_DOTENV = '1'
npm run lint
node node_modules/eslint/bin/eslint.js hooks/useMotionShield.ts services/motionPermissions.ts services/PermissionsManager.ts services/reminders.ts scripts/check-android-permissions.cjs --no-cache
```

Expo lint's default scope does not include every changed hook, service, or script; the direct ESLint command covers those files. In the restricted tool environment, ESLint's cache location was redirected to a writable temporary path with an extra `-- --cache-location` passthrough after `expo lint`. Type errors in the untouched `app-example/` folder are reported separately from app errors.

The automated checks simulate platform and native responses. They do not certify actual Android versions, OEM menus, sensor accuracy, background delivery, or notification appearance.

## Device checks still required

1. On the Vivo V30, record the Android and Funtouch OS versions and confirm the Expo Go version.
2. Reload Karela in Expo Go. Open the run map: no Physical activity settings alert should appear. The ready card should state that step tracking is unavailable and GPS requires keeping Karela visible.
3. Open Karela Settings. Physical activity should say Unavailable, explain Expo Go's limitation, and have no settings action. Location guidance should identify Expo Go and should not offer background recording there.
4. Recheck both signup consent boxes, checked and unchecked, with normal and enlarged text. Confirm that tapping either its box or its label toggles the correct choice and that required consent still validates.
5. Test the daily reminder with notification permission not yet granted, denied once when retry is permitted, and blocked. Confirm that a real local notification appears at the selected time; mocked tests do not send one.
6. Use a Karela development or release build to test real step counting, denial, enabling access from Settings, and resuming without reopening the run screen. Test a device without a step counter if available.
7. In that build, verify background location on Android 10 and Android 11 or later, precise and approximate access on Android 12 or later, and notification behavior on Android 13 or later. Test screen lock and return separately from foreground GPS.
8. Recheck iOS motion and location permissions separately; the Android Expo Go exclusion must not disable iOS Expo Go motion access.

Reloading JavaScript can deliver these UI and request-flow changes inside Expo Go. Enabling capabilities absent from Expo Go requires a native Karela build; changing JavaScript or searching different settings menus cannot add them.
