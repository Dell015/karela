# Route independent AEDFM ghost change log

Date: 2026-12-08, Asia/Manila. Project: `C:/Users/Randel/karela`.

Karela's ghost now represents distance over moving time on any route. A previous
run supplies performance history, rather than a map path that the player must
repeat. Current flags or today's recorded trail determine only where the marker
is drawn. This log records the implementation process, file changes, checks, and
remaining phone tests requested by the owner.

## Requirements and initial findings

The task was supplied as pasted text after discussion of the old adaptive ghost.
The previous implementation generated five-second waypoints on the latest saved
route, stopped at that route's end, and generated only 30 minutes of adaptive
waypoints. The run screen also hid ghosts recorded more than 300 m away and
displayed the old route as a ghost line. Ani Pacer returned no waypoints, causing
the UI to ask for a first saved run.

The new requirement keeps the forecasting model, 28-day aggregation, parameter
fitting, calibration, confidence, and RQ1 study arms intact. Only the application
of the forecast changes. Flags are optional and editable during a run.

One important discrepancy was found before implementation: the older equations
in COMPUTATIONS.md express lambda per second, while the current engine stores
lambda per minute and divides elapsed seconds by 60 in `predictPace`. The new
distance integral therefore uses `k = model.lambda / 60`. It does not remove that
conversion or retune the model. Sections 3.1 to 3.3 retain their original
mathematical notation; section 3.4 now explains how it maps to stored units.

## Implementation process

1. Read the pasted requirements and `CLAUDE.md`; checked the project for additional
   `AGENTS.md` instructions. No additional file was found. `.env` was not read.
2. Traced `AdaptiveGhostEngine`, `GhostModelManager`, `GhostEngine`, the location
   and route-builder hooks, the run screen, HUD, SQLite history format, and both
   computation references. Confirmed that `pathDistance` is the displayed user
   distance and that the existing elapsed-time getter excludes explicit pauses.
3. Saved before-change snapshots and SHA-256 guards in temporary staging. Normal
   Git work-tree commands still fail in this tool environment, so review used
   direct before/after files. No commit or push was performed.
4. Added a closed-form distance integral using `Math.expm1` for numerical
   stability near zero decay. Removed route-based synthetic waypoint generation.
5. Replaced coordinate-based opponents with a discriminated distance target:
   adaptive model, personal-best cumulative profile, or steady Ani Pacer.
6. Preserved the existing longest-distance best-run selection and the static RQ1
   arm. Personal-best history is converted to time/distance samples before it
   reaches the run screen; historical coordinates are never drawn there.
7. Separated drawing from scoring. Planned-route placement clamps at the last
   flag. Free/off-route placement walks backward through today's counted trail
   when behind and stays at the user when ahead. A named 35 m path tolerance
   allows for GPS drift; its suitability still needs device testing.
8. Added a shared one-second clock that reads the existing elapsed-time getter
   and current drawing context. A 30-second explicit pause produces no distance
   or marker-target updates. Changing the plan does not replace the opponent or
   restart the clock.
9. Kept the complete planned route separate from the trimmed gold remaining
   line. Enabled adding, moving, dragging on Android, and deleting flags during a
   run. The plan keeps its race-start anchor. Pending moves identify a flag by
   ID, and older routing responses cannot overwrite a newer plan. Auto-follow
   yields while the player places a flag.
10. Updated both HUD sizes to the sign convention `ghost − user`, including the
    Resonance input. The pre-run toggle visibly names the selected tier. Removed
    the old-location alert, distance-from-start gate, and historical ghost line.
11. Added a marker with the previous circle appearance. Coordinates are sampled
    once per second and smoothed by the existing maps package's native
    `animateMarkerToCoordinate` command. Reanimated's Reduce Motion setting
    disables that transition. This avoids JS updates on every animation frame;
    native visual behavior still needs testing on the actual map providers.
12. Installed Jest 30.5.2 as an exact development dependency, with lifecycle
    scripts disabled and the repository's required legacy-peer-deps option. The
    lockfile gained 339 package entries; no existing package version changed.
    Added a small TypeScript transformer using the already-installed compiler,
    rather than a React Native test runtime or another transformer dependency.
13. Ran tests, type checking, and lint. Corrected the marker ref type, React
    Compiler focus-callback dependencies, and test-harness typing/lint findings.
    Ghost selection now rereads the persisted study arm on focus and freezes the
    selected opponent for the race. Repeated checks passed as recorded below.
14. Updated the computation references and this log, and linked the log from
    README. Supabase SQL, `website-v2/`, native project files, and reward rules
    were not changed.

## File changes

| File | Change |
| --- | --- |
| `services/engines/AdaptiveGhostEngine.ts` | Add pure `ghostDistanceAt`; remove route synthesis and its unused coordinate type/interpolator. Keep forecasting and fitting functions unchanged. |
| `services/tracker/GhostEngine.ts` | Add distance-only target types, personal-best profile conversion/interpolation, Ani pace, current-plan/trail projection, and the shared 1 Hz clock. Retain the distance helper used by the screen. |
| `services/engines/GhostModelManager.ts` | Return route-free targets for the existing fallback ladder and study arm; remove reference-route and generation-duration requirements. |
| `hooks/useLocationEngine.ts` | Use the existing pause-aware getter to drive the shared clock and expose distance plus current-context marker position. Keep location recording and filtering rules. |
| `hooks/useRouteBuilder.ts` | Preserve the complete plan, anchor it at the current race start, and handle edits and delayed routing safely. |
| `app/run.tsx` | Select and preview the tier, supply current drawing context, use HUD distance for the gap, enable live flag edits, and remove old-route drawing and gating. |
| `components/run/RunHUD.tsx` | Use positive = ghost ahead and the requested ahead/behind wording in the common status row visible in both HUD sizes. |
| `components/run/GhostMarker.tsx` | Extract the existing marker appearance. After the marker follow-up below, always pass the live target coordinate; native animation remains optional and respects Reduce Motion. |
| `jest.config.cjs` | Configure a Node test environment, the ghost suites, path aliases, and the small TypeScript transformer. |
| `scripts/jest-typescript.cjs` | Transpile TypeScript for pure logic and mocked-hook tests without loading Expo's native runtime. |
| `tests/ghost/ghostDistanceAt.test.ts` | Cover zero/negative time, pre/post fatigue, near-zero lambda, monotonicity, invalid input, and derivative agreement with the unchanged speed forecast. |
| `tests/ghost/GhostEngine.test.ts` | Cover route-free Ani/PB behavior, profile conversion, planned-path clamping, free/off-route placement, and HUD-consistent trail exclusions. |
| `tests/ghost/GhostModelManager.test.ts` | Cover 0, 1, 2, and 3-run tiers, the static study arm, and adaptive selection without a reference route. |
| `tests/ghost/GhostClock.test.ts` | Cover a 30-second pause, resume, cleanup, the one-second update limit, and flag edits without distance reset. |
| `tests/ghost/RouteBuilder.test.ts` | Cover retained full plans, race-start anchors, deleting all flags, delayed moves, and stale routing responses. |
| `package.json` | Add Jest as a development dependency; the existing `npm test` script already invokes Jest. |
| `package-lock.json` | Record the Jest dependency tree without upgrading existing package versions. |
| `docs/COMPUTATIONS.md` | Replace section 3.4 with the distance integral, units, gap sign, drawing rules, and limitations; update the route-free fallback descriptions. |
| `docs/CALCULATIONS_EXPLAINED.md` | Update sections 4.8 to 4.10 and stale implementation/constant rows to describe current behavior. |
| `docs/GHOST_ROUTE_INDEPENDENCE_LOG.md` | Record the requested process, file changes, results, and phone checks. |
| `README.md` | Link this log from the documentation table. |

## Initial verification results

- `npm test -- --runInBand --no-cache`: **33 tests passed in 5 suites**.
- `npm run type-check`: **39 errors, all in the unchanged `app-example/` folder**;
  no errors in the app changes or new tests. Those old example errors remain.
- `npm run lint`: **0 errors, 12 existing warnings** in app components.
- Direct ESLint over every changed app, hook, service, script, config, and test:
  **0 errors, 3 existing warnings** in the run screen and location hook.
- The earlier Android permission compatibility script also passed its **33
  checks**, confirming that this work did not break those mocked permission flows.
- Source comparison confirmed that all seven protected function bodies are
  identical to their pre-change versions after normalizing line endings:
  `segmentRun`, `computeRollingBaseline`, `fitDecayModel`, `buildDecayModel`,
  `applyCalibration`, `predictPace`, and `calibrateModel`.
- Final before/after whitespace and file review passed: 12 modified files and 9 new files. An extra end-of-file blank line found during review was removed; the fitting-unit note was clarified. Existing source line endings were retained where applicable.

Reproduce from the project root:

```powershell
npm test -- --runInBand --no-cache
npm run type-check
$env:EXPO_NO_DOTENV = '1'
npm run lint
node scripts/check-android-permissions.cjs
```

Expo lint's default scope covers app/components, so the additional direct ESLint
pass included `hooks/`, the changed engine files, `tests/ghost/`, the Jest config,
and the transformer. In the restricted tool environment, the ESLint cache was
redirected to a writable temporary directory. No new native build was produced.

## Assumptions and limits

- **Units remain per minute in the stored model.** The distance integral converts
  units; the training equations and parameter values are not retuned.
- **History remains opt-in.** The existing Save as ghost action supplies the
  model's recent 28-day history. Ordinary completed runs that are not saved as
  ghosts do not count toward its 0 / 1–2 / 3+ ladder.
- **Legacy personal-best timing is approximate.** Old rows contain wall-clock GPS
  timestamps and a moving-duration total, without exact historical pause
  intervals. The profile normalizes its time axis to that duration and scales
  distance to the saved total. Unusable detail falls back to the saved average.
- **PB finish behavior remains a replay.** Its distance holds at the saved total
  after its saved duration; adaptive and Ani targets are not capped by an old
  route or by the former 30-minute waypoint horizon.
- **The 1.4 m/s Ani value is inherited.** It is now named
  `ANI_PACER_SPEED_MPS`, with an owner-confirmation comment. It is not represented
  as a validated average human pace.
- **The forecast assumes comparable effort.** Hills, weather, surfaces, and
  unmarked stops are not inputs to this change. Explicit pause controls freeze
  moving time. A pace-derived slowdown is not a direct physiological measurement.
- **Map rendering is not verified on a physical phone.** The automated checks
  exercise logic and mocked hook behavior, not GPS accuracy, marker animation,
  or the Vivo V30 map UI. Background operation retains the earlier Expo Go
  limitations documented in `ANDROID_PERMISSION_FIX_LOG.md`.

## Phone test checklist

1. **Free run, no flags:** enable the named ghost and start. An ahead ghost stays
   on your location while the HUD reports its lead. When it falls behind, it
   should appear on today's trail. No old saved line or location alert appears.
2. **Run with flags:** enable the ghost and start. Check its position along the
   planned route. Move a flag, add another, and delete one during the run. Time,
   ghost distance, and gap must continue; only placement changes. Beyond the final
   flag, the drawing stays there while the forecast continues.
3. **Leave the planned path:** the ghost should switch to today's trail behavior.
   Delete every flag and confirm that the free run continues without resetting.
4. **Pause for 30 seconds:** the moving timer, ghost distance, and ghost target
   should stay still. Resume and confirm the opponent advances from the paused
   moving time, without including those 30 seconds. Native animation may finish
   its current transition of at most 900 ms when the pause begins.
5. **Compare HUD sizes:** collapsed and expanded views must both show
   `Ghost 35 m ahead` / `Ghost 12 m behind`, with kilometres above 1 km.
6. **Check the history ladder:** 0 recent saved ghost runs gives Ani Pacer;
   1–2 gives Your best run; 3+ gives Adaptive ghost. Confirm the pre-run toggle
   label, including a history recorded in another location.
7. **Check the RQ1 control arm:** set Static Ghost in Research study settings.
   With 3+ recent saved ghost runs, the toggle must still say Your best run.
   Returning to the adaptive arm must restore Adaptive ghost.
8. **Check native drawing:** on Vivo Android and on iOS if available, verify smooth
   marker movement, visibility, Reduce Motion, map dragging during flag placement,
   and route edits with slow/offline routing. These checks remain outstanding.

## Marker movement follow up

Date: 2026-12-08. The owner reported an increasing ghost lead with a stationary
marker and confirmed that checkpoint flags were set.

Inspection found that the drawing component saved the first target in
`useState(coordinate)` and always passed that initial value to the native
marker. Later targets were sent only through
`animateMarkerToCoordinate`. If that command was ignored, missed during map
readiness, or otherwise failed to move the native marker, React supplied no new
coordinate. The exact native condition on the Vivo V30 has not been observed.

A regression test reproduced the prop failure before the fix: the flag-path
forecast moved from 14 m at 10 seconds to 28 m at 20 seconds, but the component
still supplied the 14 m coordinate. All three new marker tests failed against
the old component.

The fix removes the stored initial coordinate and passes
`coordinate={coordinate}` to the marker on every one-second target update.
The animation command is retained as an optional transition; it is no longer the
only way to supply the current position. Forecast distance, flag projection,
free-run rules, pause timing, calibration, and rewards are unchanged. In a free
run, an ahead ghost still stays at the user's position by design.

Follow-up file changes:

- `components/run/GhostMarker.tsx`: use the live coordinate prop.
- `tests/ghost/GhostMarker.test.ts`: add component-level regressions for flag
  movement without an effective native command, regular coordinate/animation
  updates, and Reduce Motion.
- `scripts/jest-typescript.cjs`: enable the automatic JSX transform so the
  existing Jest setup can load the TSX component. No dependency was added.
- `docs/COMPUTATIONS.md` and `docs/CALCULATIONS_EXPLAINED.md`: clarify
  live-coordinate updates and optional animation.
- This log: preserve the report, reproduction, correction, and checks.

Follow-up verification:

- Jest: **36 tests passed in 6 suites**, including all three new regressions.
- Changed-file ESLint: **0 errors and 0 warnings**.
- Full Expo lint: **0 errors and 12 existing warnings**.
- Type check: **39 errors, all in the unchanged app-example folder**; none in
  the active app or tests.
- Direct before/after diff review found no added whitespace problems in the
  marker implementation.

Phone recheck: reload the project in Expo Go, add a flag path long enough for
several seconds of movement, enable the ghost, and start while near the planned
path. The marker coordinate should advance with the forecast even if its native
animation is unavailable. Then pause and resume. Physical position, smoothness,
and map-provider behavior remain to be confirmed on the Vivo V30.
