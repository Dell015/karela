# Karela QA Report and to-do list

**Updated:** 2026-10-09 (checks re-run and the work committed late on 2026-10-08 added. Replaces the 2026-10-07 report; every old finding is carried over below with its new status)
**Scope:** the whole app (`app/`, `components/`, `hooks/`, `services/`, `context/`), all 13 SQL files (schema plus 12 migrations), config, and the docs and landing-page claims about the app.

This is the one place that says what is done and what is left. Section 3 is **your** list (things only you can do). Section 5 is the work list, most urgent first.

---

## 1. How this was checked

| Check | Result |
| --- | --- |
| `npm run type-check` (strict TypeScript) | **8 errors** in the app (was 0 on 2026-10-08). All type mismatches, not crashes; see T1 in 5.1b. (Errors in `app-example/`, the old Expo starter, are ignored: it is gitignored and can be deleted.) |
| `npm run lint` | **0 errors, 32 warnings** (was 51 findings with 4 errors on 2026-10-07). Details in 5.6. |
| `npx expo-doctor` | **21 of 21 checks pass** (2026-10-08, not re-run; needs internet). |
| Bundling | `npx expo export` builds for **Android and iOS** with no errors (2026-10-08, not re-run). |
| SQL tests (`supabase/tests`) | **104 of 105 pass** for migrations 10 to 13 (shop, streaks, squads, guilds, territory), on a throwaway Postgres. The one failure is a timing fault in the test, not in the guild code (T2 in 5.1b). Because `npm test` stops at the first failing file, run the four files one by one to see all results. |
| Code read | Every finding from the old report re-checked against today's code. |

**Not checked:**
- **Nothing was run on a phone.** "Done" below means the code is written, type-checks, bundles and (for SQL) passes tests, not that I watched it work on a device. Section 8 is the device test list.
- **I can't see your live Supabase project.** I can't tell which migrations you have run. Section 3 lists the ones I wrote that need running.
- **I can't see EAS** (cloud build) settings or your git history for `.env`.
- `.env` was not read. (expo-doctor printed only the *names* of the variables it loaded: the Gemini and weather keys are now set.)

---

## 2. Status at a glance

| Area | Status | Summary |
| --- | --- | --- |
| Build, types, lint | **Good, 8 type errors** | No lint errors, both platforms bundle; 8 new type mismatches (T1) |
| Auth and profile | **Good, needs signup checks** | Login, signup, verification, profile editing, profile photos. Signup still has no validation or consent (H9) |
| Settings and privacy | **Done** (needs 08) | Privacy Zones, daily reminder, permissions, change password, download data, delete account, honest "Your data" page |
| Streaks | **Done** (needs 10) | Server counts streaks; Freeze, Repair and Collective Shield all protect days |
| Shop | **Done** (needs 10 and 13) | Real catalogue, server-checked purchases, cosmetics on map and profile |
| Squads, guilds, territory | **Done** (needs 11 to 13, plus landmarks) | Full rules on the server, three-tab screen, map zones |
| Run tracking | **Better, one gap left** | New run screen, run outbox with crash recovery and offline finishing, summary opened by id (C5, C7). Still no background tracking (C6) |
| Progress and stats | **Done** | Progress and Your activity read every finished run, with real pace and bar charts (M15) |
| Rewards (XP, Gems) | **Server-side once `15_` is run** | Runs, quests, first-week days and civic reports are paid by server functions; the app can't add XP or Gems (C1, H2, H3). Distance itself still comes from the phone (H4) |
| Civic engine | **Mostly locked** | Writes locked (05), decay scheduled (06). Photos public, reports readable by all, rewards farmable (C4, H5, H6) |
| Ani | **Safer, still client-side** | Wellness-only rules in every prompt. Key in the app, no chat memory (C3, H10) |
| Offline-first | **Built for runs** | Runs and territory uploads queue offline with UUIDs (C7, needs device test) |
| Accessibility | **Improving** | 83 labels/roles now (was 0 on 2026-10-07). Colour-only states remain in places |
| Tests | **SQL only** | 105 SQL tests (104 pass, see T2). No app tests; jest isn't installed (M12) |
| Icons and art | **Done** | Custom Karela icon set and 18 low-poly 3D renders |

---

## 3. Waiting on you (only you can do these)

1. **Run the SQL migrations in Supabase, in this order** (SQL Editor, one file at a time). Each file is safe to run twice and ends with checks you can run.
   | File | What it does | Without it |
   | --- | --- | --- |
   | `07_close_stats_hole.sql` | Logged-out callers can't change stats; signup can't inject XP; only 4 profile columns editable | **Urgent security hole stays open** |
   | `08_account_deletion.sql` | Delete account works | Delete account says "not switched on yet" |
   | `09_profile_pictures.sql` | Profile photo storage | Photo upload says "not switched on yet" |
   | `10_streak_protection_and_shop.sql` | Shop, Streak Freeze/Repair, server streak | Shop shows "not switched on"; streaks fall back to the old count |
   | `11_squads.sql` | Squads and Collective Shield | Squad tab can't load |
   | `12_guilds.sql` | Guilds and badges | Guild tab can't load |
   | `13_territory.sql` | Landmarks, territory scoring, Territory Boost, buffs | Territory tab and map zones can't load |
   | `14_finish_run.sql` | Saves a run and its distance in one step, once per run id | Runs still save (once, by id), but a lost reply could add the distance total twice |
   | `15_server_rewards.sql` | The server pays runs, quests, first-week days and civic reports; the app can't add XP or Gems | **Anyone logged in can still give themselves XP and Gems**; first-week Gems are never paid |
2. **Add landmarks:** the first three (Ugac Sur, Ugac Norte, Buntun) are in `supabase/landmarks_tuguegarao.sql`; run it. Add more there.
3. **Decide the privacy wording about Ani.** `docs/aboutkarela.md` says body data is "never shared with third parties", but Ani's prompts send display name, weight, age, notes for Ani and run summaries to Google Gemini. The in-app "Your data" page describes what really happens. Either change the spec wording or trim the prompts (or both).
4. ~~**Check the app id**~~ Done 2026-12-09: now `com.karela.app` (was `com.worshestershire.karela`). Run `npx expo prebuild --clean` before the next local Android build. (M13)
5. **Set the EAS environment variables** (Supabase URL and anon key, Google Maps) before a cloud build: `docs/BUILDING.md`. Gemini and weather keys stay in Supabase secrets. (H8)
6. **Check git history for `.env`:** `git log --all --full-history -- .env`. If it prints anything, rotate those keys. (C3)
7. **Squad leadership limit:** decided 2026-12-10, once every 7 days (`31_`).
8. **Point the website host at `website-v2/`** (the old `website/` folder was deleted).
9. **Run the device tests** in section 8.

---

## 4. What's complete

**This round (2026-10-08)**
- **Settings rebuilt:** sample-data button removed; Reset progress fixed (it used to *set* XP to 3,500 and level 4); Privacy Zones (5 zones, 100 m, stored only on the phone, route points inside never saved); daily reminder outside Quiet Hours (10 PM to 7 AM); permission status and shortcuts; keep screen on during runs; change password (checks the current one); download my data; delete account (typed confirmation, dry run first so nothing is half-deleted); "Your data" page that matches the code.
- **Profile photos:** take or choose, square crop, small upload, location data stripped, shown on Profile, Home, Progress and Settings, removed with the account.
- **Streak protection** (`10_`): the server counts streaks from runs plus protected days. Streak Freezes are used automatically for missed days (only when they cover the whole gap), Streak Repair fixes a single missed day, and the squad Collective Shield protects today. Old H1 is fixed.
- **Shop** (`10_`, `13_`): Streak Freeze 80 (hold 2), Streak Repair 150, Bayanihan Boost 120 (+25% civic XP, 24 h), Territory Boost 150 (guild, 1.2x, 24 h), 5 run trails and 3 photo frames (300 / 600). Prices live in the database. Every purchase is checked and paid on the server in one transaction. Cosmetics show on the run map and around profile photos.
- **Squads** (`11_`): create at Level 3, 3 to 12 members, invite code with leader/co-leader approval, roles, hand-over, remove, rename every 7 days, rejoin after 24 h, 10 pending requests max, Squad XP that keeps leavers' contributions, Collective Shield (200 Gems split, 6 PM to midnight, refunds if unfilled).
- **Guilds** (`12_`): found at 5,000 Squad XP and 3 members, up to 10 squads, applications, guild roles and hand-over, leadership passes on automatically when people leave, guild closes when its last squad leaves, all five spec badges with their buffs (Pioneer +2% XP 30 days, Century Walkers +5% Gems, Bayanihan Heart map theme, Iron Streak 500 Gems once; Vanguard Guild shown as "coming later").
- **Territory** (`13_`): landmark zones, monthly scoring, last-month winner holds, 150% weekly challenge, 14-day forfeit, Territory Boost. The phone sends only km inside each zone (never the route), queued offline with a UUID so retries never double-count. Zones and holder colours show on the run map.
- **Icons and art:** a custom Karela SVG icon set (`components/icons/KarelaIcon.tsx`) used in the drawer, dock, Shop, Squad and guild screens, streak and Gem displays; 18 low-poly 3D renders (about 4 KB each) for Shop items and badges, with the render script saved in `scripts/render-game-art/`.
- **Run screen and stats** (committed late on 2026-10-08): a live stats panel on the run screen (`components/run/RunHUD.tsx`); your position shown as an arrow that turns with your heading (`components/run/UserMarker.tsx`); one shared set of run maths (`services/runMath.ts`: distance, time from the clock, pace, XP at 1 per 10 m, calories from body weight) so the run screen, summary and saved run agree; Progress, Your activity and the performance graph read every finished run through `services/runAnalytics.ts` and draw real pace and bar charts (`components/charts/`); the ghost marker moves more smoothly.
- **Gem packs and Scout Pass screens** (2026-10-09): Shop has a Scout Pass entry and four Gem packs; `app/scout-pass.tsx` shows the benefits, your season level from real run XP and the 20-level track. Screens only (N7). Not yet tried on a phone.
- **Territory map** (2026-10-09): Territory tab > See the map opens `app/territory-map.tsx`, with every landmark circle filled in its holder's colour, a legend of who holds what, and a card with this month's km when you tap a circle. Not yet tried on a phone.
- **Housekeeping:** project folders reorganized (docs in `docs/`, 3D sources in `assets/3d/source/`, 40 MB of unused files removed); dead sample-data seeders removed; a misleading notification-permission prompt removed; old client-side gem prices removed (the server holds them).

**Earlier rounds (still true)**
- Civic tables locked to server functions (`05_`), decay scheduled hourly (`06_`): old C2 and C8 are fixed once those are run.
- Ani: wellness-only rules in every prompt; never diagnoses.
- Storm safety (Bayanihan Tier 0 and 1 from live weather): Ani stops asking you to run in strong wind, heavy rain or thunderstorms.
- Calendar on real run history; dashboard Today card; screen transitions; Customize Ani; flag placement on the map.
- GPS pipeline (Kalman smoothing, jump and speed rejection), streak multiplier tiers match the spec, atomic stat increments, RLS on every table.

---

## 5. To do, most urgent first

Status words: **Open** (not started), **Partly** (some done, see note), **Fixed** (kept here for the record).

### 5.1 Critical (fix before any real user)

**C1. Rewards are still decided by the phone. (Fixed by `15_`, 2026-10-11)**
`15_server_rewards.sql`: `finish_run` works out a run's XP, Gems, calories, streak and quest progress from its distance and time; `claim_mission` checks and pays a quest at once; `submit_civic_report` pays the report itself; `reset_my_progress` replaces the phone's reset. The app can't call `increment_stats`, `set_stats` takes only body details, Ani notes and quest dates, and the app can only expire a quest (new quests get capped XP, a minimum target and a limit per day / week / month). All numbers are in `karela_reward_rules()`. The app falls back to the old way until `15_` is run. 30 SQL checks in `supabase/tests/t15.mjs`; the civic report function itself needs PostGIS and isn't covered there (test it on the device).
*Still open:* the distance itself still comes from the phone (H4; the server caps it at 35 km/h). Civic rewards are still paid when a report is sent (C4).

**C3. Gemini and weather keys ship inside the app. (Fixed 2026-12-09, needs the secrets set and a device test)** Two Edge Functions hold the keys: `supabase/functions/ani` builds every prompt on the server with Ani's rules, reads the athlete details from the profile, checks AI consent and allows 50 calls a day; `supabase/functions/weather` rounds the location to about 1 km and allows 150 calls a day. Calls are counted in `edge_calls` (`23_edge_calls.sql`). The app calls them through `services/edgeFunctions.ts`. *Still to do:* set `GEMINI_API_KEY` and `OPENWEATHER_API_KEY` in Edge Functions > Secrets, and replace the old Gemini key (it shipped inside earlier builds). Check git history for `.env` (section 3).

**C4. Civic rewards can be farmed. (Fixed 2026-12-10, `30_`)**
The server sets the radius (`15_`), pays nothing until independent neighbours confirm (`18_`), counts reporters from the same squad or guild, or sent close together, as one, and limits paid reports a day. The last gap is closed by `30_`: every report needs its own photo, uploaded to the reporter's own folder in the private bucket and not used by another report. Owner decision 2026-10-11 still stands: no daily cap on sending reports; the same-area, same-day duplicate check still applies.

**C5. Anyone can award themselves a run with a link. (Fixed 2026-10-11)**
`app/summary.tsx` now opens a run by its id from the phone's outbox (`services/runOutbox.ts`); the link carries only the id. With `15_` the server works out the rewards from the distance and time (C1).

**C6. Runs stop when the screen locks. (Built 2026-10-11, needs device test in a development build)** `services/backgroundRun.ts`: during a run a background location task records GPS fixes while the app is in the background (Android: foreground service with a "Karela is recording your run" notification, stopped if the app is force-closed). Privacy Zone points are dropped before they're saved. Back in the app they join the trail through the same checks as live GPS (`hooks/useLocationEngine.ts`). A run cut off by a force-close gets its screen-locked points too. Time was already read from the clock. `app.config.js` now turns on iOS background location and has plain permission text.
*Limits:* needs "Allow all the time" location; without it, or in **Expo Go** (no background tasks), the run records only with the screen on, as before. Distance inside a Privacy Zone while the screen is locked isn't counted (those points are never stored). A change to `app.config.js` needs a new build (`npx expo prebuild --clean` locally; EAS does it itself).

**C7. A run is lost if the app is killed or offline. (Built 2026-10-11, needs device test)**
`services/runOutbox.ts`: a run gets a UUID at Start and is saved to the SQLite table `run_outbox` every 20 s and when the app goes to the background (Privacy Zone points removed first). If the app is killed, the map offers "Review and save" or "Discard" next time. "Save and finish" queues the run; sync runs right away, at sign-in and whenever the app comes back to the front. Each sync step (history, totals, streak, XP, Gems, quests, territory, Ani's summary) is ticked off on the phone, so a retry never repeats a finished step; `finish_run` (`14_`) ignores a repeated id. The row and its route are deleted once everything is sent.
*Closed by `15_`:* a lost reply after XP, Gems or quest progress could repeat them; with `15_` they're paid inside `finish_run`, once per run id. Territory km are now worked out from the route with Privacy Zone points removed (before, from the full route), so a landmark that overlaps a zone can count a little less.

**C2. Anyone could edit civic nodes. (Fixed by `05_`)**
**C8. Civic nodes never decayed. (Fixed by `06_`)**

### 5.1b Found on 2026-10-09 (fix first, both are small)

**T1. 8 TypeScript errors. (Fixed 2026-10-11)** `KarelaIcon` now takes a `ColorValue`; `calculateDistance` takes any `{ latitude, longitude }` (the dummy ids in `app/territory-map.tsx` were removed). `npm run type-check` passes. They came in with the latest commits. None should crash the app, but `npm run type-check` no longer passes.
- `app/drawer/_layout.tsx` lines 115, 122, 129: the drawer gives `KarelaIcon` a `ColorValue`, but its `color` prop only accepts a `string`.
- `services/privacyZones.ts:21`, `services/runMath.ts:29`, `services/territory.ts:87-88`: `calculateDistance` (`services/tracker/geoUtils.ts`) asks for a `MapCoordinate`, which is stricter than the plain `{ latitude, longitude }` points these callers pass.
*Fix:* widen `KarelaIcon`'s `color` to `ColorValue` (or `String(color)` in the drawer), and let `calculateDistance` take any `{ latitude: number; longitude: number }`.

**T2. One SQL test depends on the time of day. (Fixed 2026-10-11)** The Century Walkers run is now logged a minute after founding; `npm test` runs all four files, 105 of 105 pass. `supabase/tests/t12.mjs` (Century Walkers) logs its 1,000 km run at 8:00 AM Manila time today, but the guild is founded "now". After 8 AM the run is earlier than the guild, so it doesn't count and the check fails. It passed when it was written because that was before 8 AM. The guild code is right; the test is wrong. Because the files run with `&&`, the failure also stops `t13` (territory) from running under `npm test`. Run alone, `t13` passes 21 of 21.
*Fix:* log that run a minute after the guild is founded (for example `now() + interval '1 minute'`).

**T3. Territory bars could draw in the wrong order and overflow. (Fixed 2026-10-09)** `get_territories` doesn't promise an order for `month_top`, but the Territory tab treated the first entry as the leader and sized every bar against it. Found while building the demo data. The tab now sorts by km itself (`components/guild/TerritoryTab.tsx`); no SQL change needed.

### 5.2 High

**H2. Quest claim isn't atomic, and its XP comes from the phone. (Fixed by `15_`)** `claim_mission` locks the quest, checks the goal, marks it claimed and pays in one transaction. New quests' XP is capped at the app's own formula (`scaleXP` for the level, times 1.3), so Ani's quests can't carry more.

**H3. The 7-day onboarding never advances. (Fixed by `15_`)** First-week quests carry their day (`missions.onboarding_day`); claiming one pays that day's Gems and moves to the next day on the server. The day key is the local date now. Amounts are copied from `services/onboarding.ts` (Day 4 pays 30 Gems; the spec now says the same).

**H4. Distance is easy to cheat. (Built 2026-12-09, needs device test)** Live stretches with fewer than 0.25 steps per metre over 30 s don't count, and neither does a 25 km/h average held for 20 s (`services/tracker/motionCheck.ts`). Sector Gems are paid only for 500 m lines crossed ahead of the ghost, at most one per 500 m the server counts (`22_sector_gems.sql`). *Limits:* the step check needs the step counter (not in Expo Go on Android, not with the screen locked); a bike slower than 25 km/h still counts on phones without it. The thresholds need a phone test. Sector counts come from the phone, capped by the server.

**H5. Civic photos are public. (Fixed by `21_`, 2026-12-09)** The bucket is private, uploads go only to the user's own folder with size and type limits, and photos are cleaned of EXIF before upload (P1). Profile photos are public by design (unguessable names), noted on the "Your data" page.

**H6. Every user can read every report, with who and where. (Fixed by `21_`, 2026-12-09)** Users read only their own reports; nodes are shared without who reported them.

**H8. A cloud build will probably stop at launch. (Fixed on our side 2026-12-10; you set the values)** Each EAS profile now reads its own EAS environment (`eas.json`), and a cloud build stops with a clear message if the Supabase values are missing instead of making an app that closes on launch (`app.config.js`). Steps: `docs/BUILDING.md`.

**H9. Signup has no validation, consent or age gate. (Fixed 2026-12-10, `28_`)** The form checks every field (`services/signupValidation.ts`), requires the data notice to be accepted and 18 or older, and asks separately about Ani using Google Gemini. The server now saves that Gemini answer (it was dropped before, and a missing answer counted as yes), records when the notice was accepted, and refuses ages under 18. Only an explicit yes turns Gemini on; accounts made before this need to switch Ani on again in Settings.

**H10. Ani forgets the conversation. (Fixed)** The last 6 turns go with each message, through the `ani` Edge Function (C3).

**H11. The website says things the app doesn't do yet. (Fixed 2026-12-10)** The page now describes only what the app does and marks the rest as planned. See section 7.

**H1. Streak from the wrong place, freezes did nothing. (Fixed by `10_`)**
**H7. No account deletion; fake privacy rows. (Fixed by `08_`, Privacy Zones, and Settings)**
**H12. Developer tools in Settings. (Fixed: removed)**

### 5.3 New this round

**N1. Squad and guild changes don't notify anyone.** Join requests, accepted requests, shields and applications only show when the screen is opened. *Fix:* push notifications (needs a push service and the notification plan in the spec).
**N2. Squad leadership can change hands without limit. (Fixed 2026-12-10, `31_`)** Once every 7 days, like renaming. A leader leaving still hands over automatically, and that starts the 7 days too.
**N3. No landmarks yet (Fixed)** Ugac Sur, Ugac Norte and Buntun (given by the owner 2026-10-09) are in the live database. Add more in `supabase/landmarks_tuguegarao.sql`.
**N4. Seasonal Gem cap not built** (spec: Gems above 500 at season end become Legacy Tokens). Needs a season length decision.
**N5. Squad Vision (opt-in live squad locations) not built.** Must stay opt-in and off by default.
**N7. Gem packs and the Scout Pass are screens only.** After the developer accounts (owner, 2026-12-10). `services/store.ts` has `STORE_OPEN = false`; Buy says nothing was charged.
**N6. Reset progress lowers Squad XP.** To discuss with the owner together with how squads and guilds work.

### 5.3b Study log (2026-12-09)

**S1. The RQ1 study couldn't be measured from the app. (Built 2026-12-09, needs device test)** The paper's analysis needs run starts (route completion rate), each saved run's predicted vs actual pace per minute (MAPE), a team-controlled study arm, and a Ghost history that survives a new phone. Now: a finished run is kept automatically when it passes the quality check (`keepCheck` in `services/runMath.ts`: 50 m, 2 minutes, mostly counted, 10 GPS fixes), with Discard for mistakes, and one Done button replaces "Save and finish" + "Save as ghost". The phone logs run starts offline and sends each kept run's one-minute paces, the AEDFM prediction and the Ghost type (`services/studyLog.ts`, `services/studyMath.ts`), with no coordinates. The team sets each participant's arm and start date on the server (`24_study_log.sql`); the app reads only which Ghost to use and no longer has a study option in Settings. A new phone rebuilds its Ghost history from the server. Enrolment and analysis queries: `docs/STUDY_GUIDE.md`. *Limits:* calibration learned on an old phone isn't restored; runs from before 24 have no segments.

### 5.3c Paper features built 2026-12-09 (need device test)

**P1. Report photos kept their GPS and phone details.** Now every civic photo and profile picture is redrawn from its pixels and saved as a new JPEG (`services/photoPrep.ts`), which drops EXIF (location, phone model, time). Report photos are capped at 1280 px, profile pictures at 512 px. *Check on a device:* download a report photo from the `civic-photos` bucket and confirm it has no GPS tags.

**P2. Civic reports needed a connection.** Now a report is saved on the phone first (`services/civicOutbox.ts`, photo copied to app storage) and sent when online, at sign-in or when Karela comes back to the front. It keeps its capture time and a UUID, so a retry never counts twice (`25_offline_civic_reports.sql`). Reports older than the 72-hour window are refused, not counted late.

**P3. Civic Quests weren't built.** The run map now offers a verified or aging hazard within 150 m of the planned route (or 300 m away with no route) as a checkpoint, and asks "Still there?" when you pass within 25 m; "Still there" re-confirms it (`services/civicQuests.ts`, `components/run/CivicQuestCard.tsx`). The hazard sheet has "Add to my route" too. No XP is attached.

**P4. Discover a Group and cleanups weren't built.** Squad leaders can list the squad as open with an area; anyone can search open squads and ask to join (the leader still accepts; the invite code is never shown). New Cleanups tab: leaders and co-leaders plan a cleanup at a verified hazard within 3 km (day, time, note); anyone within 10 km sees it, taps "I'm going", and sees only how many are going (`26_groups_and_cleanups.sql`, `components/guild/CleanupsTab.tsx`). No XP or Gems.

**P5. Quests were made by an AI call per user per day. (Built 2026-12-10, needs `32_`)** Daily, weekly and monthly quests now come from written templates, sized on the server from the user's own runs, their difficulty setting (Easy, Normal, Hard, Surprise) and their health limits, which always win (`supabase/32_quest_templates.sql`, Settings > Quests and health, `docs/MISSION_DESIGN.md`). Daily is simple, weekly depends on the situation (coming back, almost at a streak milestone, or a push), and monthly is an improvement goal. No Gemini call.

### 5.4 Medium

- **M1. Two GPS engines (Fixed).** Only the run screen starts `useLocationEngine`; Home uses a one-off approximate fix.
- **M2. Performance on low-end Android (Partly, 2026-12-10).** The trail is one line per colour and skips points under 4 m apart (the saved run keeps every fix). Flag and hazard markers on the run map no longer redraw every frame. On Android the Home map is a still picture (lite mode). Ani's 3D model is still on Home: Settings > Lighter Karela swaps it for her picture. The summary opens by id. *Still to check on a low-end phone:* a 60-minute run stays smooth.
- **M3. Time zones (Fixed).** Day keys use the phone's local date (`dayKey`); the remaining `toISOString()` calls are full timestamps. The server uses Philippine time throughout.
- **M4. Speed quests are tracked by distance (Fixed 2026-12-10, `29_`).** Each speed quest now has a target pace (4 to 20 km/h, set by the server). Only runs that average at least that pace add their km; slower runs still count for distance quests. The quest text says so.
- **M5. Adaptive features run on empty input (Fixed 2026-12-10).** The run screen gives Resonance the real ghost gap. Quests are now sized on the server from the user's last 4 weeks of runs (`32_`), so they no longer depend on what the phone sends.
- **M6. Stats are estimates shown as facts (Fixed 2026-12-10).** Calories are labelled estimates (body weight × km). Steps now come from the phone's step counter for each run (kept on the phone, `services/runSteps.ts`); runs without a count (older runs, motion access off) fall back to 1,310 per km and the label then says "Steps, est.". All-day steps are planned: `docs/FUTURE_DAILY_MOVEMENT.md`.
- **M8. Robustness (Fixed 2026-12-10).** Levelling up happens on the server in the same write as the reward (`karela_award`), so the phone-side level-up and its lock are gone. The old phone-side XP, Gems, totals, streak and quest-progress writes (all refused by the server since `15_`/`20_`) are removed. `getMissions` returns the newest 200. A failed profile load shows AuthGate's retry screen.
- **M9. Accessibility (Fixed 2026-12-10, needs a TalkBack check).** Every screen with buttons has labels and roles. The ghost line on the run screen says "Ghost 40 m ahead/behind" in words and now uses its own arrow for each state, so nothing relies on colour alone. Ani's home card is a labelled button, and the background grain is hidden from screen readers. *Check on a phone:* TalkBack through Home, Run, Quests, Squad and Settings.
- **M10. Routing uses the public OSRM demo server (Decided 2026-12-10: keep it for the pilot).** OSRM works out walking routes between flags. If the demo server fails or times out, the app already draws straight lines between the flags (`buildDirectLineRoute` in `services/tracker/routingService.ts`), so a run can still start.
- **M11. Auth hardening (Fixed 2026-12-10).** After 5 wrong passwords in a row, login waits 30 s, doubling to at most 5 minutes, and the count survives a restart (`services/loginThrottle.ts`). Supabase's own rate limit gets a plain message. Weather already follows the phone's location; Tuguegarao is only the fallback until GPS answers.
- **M12. No app tests (Fixed).** `npm test` runs 88 Jest tests (ghost engine, run maths, Civic Quests, cleanup times, login lockout). SQL tests are in `supabase/tests`.
- **M13. App id looked like a typo (Fixed 2026-12-09).** Now `com.karela.app` on iOS and Android, set before any store upload. `react-native-wagmi-charts` is already gone.
- **M14. Reconfirming a civic node has no limit (Fixed 2026-12-10, `27_`).** "Still there" counts only within 50 m of the hazard, once per hazard per day, and 20 times a day per user. The position is checked, not stored. Older app builds' calls do nothing.
- **M15. Progress stats only counted runs saved as a ghost (Fixed).** Progress and Your activity now read `run_history` (every finished run) through `services/runAnalytics.ts`, with real charts (`components/charts/`).
- **M7. Placeholder screens (Fixed).** Calendar uses real data, Shop and Guilds are real, the random build id is gone.

### 5.5 Low

- **L1. Unused code (Fixed 2026-12-10).** Kept on purpose: `app/dashboard/character_creation.tsx`, for the planned character creator. Removed: the race-widget notification code, the unused SQLite mission cache, `components/AvatarView.tsx`, `services/QuestGenerator.ts`, `hooks/useQuestEngine.ts`, sample-data seeders, unused styles, client-side gem prices.
- **L2. (Fixed 2026-12-10)** `console.log` is only on developer screens. `any` went from about 70 to 4: profiles, stats, quests, routes, locations, SQLite rows and icon names are typed, and caught errors are read with `services/errorInfo.ts`. The 4 left are in the 3D model (`AniModel.tsx`, `character_creation.tsx`) and one animated text prop (`kit.tsx`), where the libraries give no usable types.
- **L3. (Fixed 2026-12-10)** One distance function, `calculateDistance` in `services/tracker/geoUtils.ts`; the four copies now use it.
- **L5. Two ghost systems (Fixed 2026-12-08).** Every tier (adaptive, best run, Ani Pacer) is now one distance-over-time target in `services/tracker/GhostEngine.ts` (see `docs/GHOST_ROUTE_INDEPENDENCE_LOG.md`).
- **L6. The ghost replayed from its own start point (Fixed 2026-12-08).** The ghost no longer follows an old route; it is placed on today's flags or trail.
- **L7. Emoji in alerts (Fixed).** None left.

### 5.6 Lint warnings (32, no errors)

22 are `react-hooks/refs` in `app/index.tsx` (animation values read during render). The rest are `set-state-in-effect` in older screens, two `purity` false alarms in `ai_coach.tsx` (`Date.now()` in a tap handler), and unused variables listed in L1/L2.

---

## 6. Spec features still not built

Indoor mode, stride calibration, anti-cheat beyond speed (H4), Bayanihan Tiers 2 to 4 (admin escalation; Tier 0 and 1 are automatic), exportable civic reports, LGU admin panel, Vanguard reviewer system (so the Vanguard Guild badge can't be earned yet), B2B quest nodes, Scout Pass, seasonal Gem cap (N4), Squad Vision (N5), the player character (`character_creation` is a stub), Ani outfits, i18n (Filipino, Ibanag), error monitoring, push notifications (weekly summary, streak at risk, shield alerts, Ani weekly plan), Community Hero mode.

---

## 7. Landing page claims vs the app

Updated 2026-12-10 (QA H11): `website-v2/index.html` now says only what the app does, and marks the rest as planned.

| Was | Now says |
| --- | --- |
| Five photo checks: metadata fingerprint, before/after pair, Vanguard audit, rotating QR | The five checks that exist: in-app camera, one new photo per report (`30_`), three independent neighbours (`18_`), farming limits (`27_`), photos cleaned and private (`21_`, P1) |
| Tiers 2 to 4 shown as working | Tiers 0 and 1 live; 2 to 4 "designed but not yet live" |
| "What movement counts? All of it: commutes, walks, errands" | Every tracked walk and run, step-checked; all-day steps are next (see `docs/FUTURE_DAILY_MOVEMENT.md`) |
| "Does it work offline? Fully" | Runs and civic reports save offline; Ani and the map need data |
| "Quests generated for you and your city" | Sized to your level, your own pace data and the weather |
| "Verified reports local governments can export" | Verified hazard data, export planned |
| "Privacy Zones are never stored, even locally"; "Accelerometer data is discarded"; "deletion within 72 hours" | Routes inside zones are never saved and the zones stay on the phone; step counts aren't uploaded; deletion is immediate |

Still true as written: offline runs with UUIDs (once C7 passes on a device), storm rule for Tiers 0 and 1, raw GPS stays on the phone, stale reports expire.

---

## 8. Device test list

Test on a mid-range Android phone (and an iPhone if you can). Expected failures are marked.

**Settings, profile, privacy**
- [ ] Profile > tap photo > take and choose a photo; it shows on Home and Settings. *(needs 09)*
- [ ] Add a Privacy Zone at home, run out of it, save as ghost; the saved route starts outside the circle.
- [ ] Daily reminder arrives at the chosen hour; turning notifications off in phone settings shows the warning in Settings.
- [ ] Change password, log out, log in with the new one.
- [ ] Download my data opens the share sheet with your data.
- [ ] Delete a throwaway account; you land on login and can't log back in. *(needs 08)*

**Rewards** *(needs 15)*
- [ ] Finish a 2 km run: about +200 XP (more on a streak) and +20 Gems; the profile shows them after the summary closes.
- [ ] Claim a finished quest: the XP and Gems shown match the profile. Tap claim twice quickly: paid once.
- [ ] A new account: the Day 1 quest appears; finish 500 m and claim it: +20 Gems, and the next day brings Day 2.
- [ ] Send a civic report: "+50 XP, +5 Gems" (more on a streak); the third report nearby: "+200 XP, +20 Gems". A civic quest moves by one.
- [ ] Settings > Reset progress: level 1, 0 km, Gems kept.
- [ ] Edit weight and Ani notes in the profile: saved.

**Shop and streaks** *(needs 10)*
- [ ] Buy a Streak Freeze; skip a day; open the app: the streak is kept and you hold one fewer.
- [ ] Miss one day with no freeze; the Shop offers Streak Repair; buy it; the streak comes back.
- [ ] Buy a trail; start a run; the line is the new colour (coral still means vehicle). Buy a frame; it shows around your photo.
- [ ] Buy the Bayanihan Boost; send a civic report; the alert shows the boost.

**Squads, guilds, territory** *(needs 11 to 13, and 2 to 3 test accounts)*
- [ ] Reach Level 3, start a squad, share the code, join from another account, accept.
- [ ] After 6 PM, with a member on a streak who hasn't run: two members chip in to 200; that member's streak survives the night.
- [ ] Squad with 5,000 Squad XP founds a guild; a second squad applies and is accepted.
- [ ] Add a landmark near you; run inside its circle; the guild's km shows in the Territory tab and the circle on the map turns the guild's colour.
- [ ] Turn on airplane mode, run inside a zone, finish, then go online and reopen the app: the km arrive once.

**Run outbox** *(C5, C7; best with 14 run)*
- [ ] Run 1 km, force-close the app mid-run, reopen, open the map: "You have an unsaved run" shows about the distance you'd covered by the last save (up to 20 s missing). "Review and save" opens the summary; save it; it shows once in Calendar.
- [ ] Same, but tap "Discard": nothing is saved and the prompt doesn't come back.
- [ ] Airplane mode on: run, end, "Save and finish": "Saved on this phone" shows. Airplane mode off, bring Karela back to the front: distance, XP and the Calendar entry arrive once.
- [ ] Turn off the connection right after tapping "Save and finish" (or force-close during the save), then reopen online: the run is counted once, not twice.
- [ ] Open `karela://summary?meters=99999&seconds=60&kcal=1&xp=99999`: "Run not found", nothing awarded.
- [ ] Settings > Reset progress with a run waiting offline: the waiting run is gone too.

**Screen locked** *(C6; development build, location set to "Allow all the time")*
- [ ] Start a run, lock the screen, walk 500 m, unlock: the trail has no gap and the distance includes those 500 m. Android shows "Karela is recording your run" while it's locked, and the notification goes when the run ends.
- [ ] Same with Privacy Zone at home: the saved route has a gap inside the circle.
- [ ] Lock the screen mid-run, then force-close Karela from the recent apps: the notification goes; reopen the map: "You have an unsaved run" with the distance up to the force-close.
- [ ] In Expo Go: a run still starts and records with the screen on; nothing crashes.
- [ ] Location set to "While using the app" only: the run still records with the screen on.

**Paper features** *(P1 to P4; 2 test accounts)*
- [ ] Report a hazard, download its photo from Supabase Storage > `civic-photos`, open its properties: no GPS or camera details.
- [ ] Airplane mode on: report a hazard, "Report saved on your phone" shows. Airplane mode off, bring Karela to the front: the report arrives once.
- [ ] Place a route past a verified hazard: "Civic Quest nearby" shows; Add to route makes it a flag. Run past it: "Still there?" shows within 25 m. Check the card doesn't cover the run controls.
- [ ] Squad leader: Settings > Open to new members, area "Caritan". Second account (no squad): Squad > Find a squad, search "carit", Ask to join; leader accepts.
- [ ] Leader: Cleanups > Plan a cleanup at a verified hazard tomorrow 6 AM. Second account nearby: it shows, "I'm going" makes it 2 going. Leader cancels: it's gone for both.

**QA fixes 2026-12-10** *(27 and 28 applied 2026-12-10)*
- [ ] Tap a verified hazard far away, then "Still there": "Get within 50 m" shows. Walk to it and tap again: it counts. Tap again: "already confirmed today".
- [ ] Sign up with the Gemini box unticked: Settings shows Ani off and she uses ready-made quests. Sign up ticked: Ani is on.
- [ ] Sign up with age 17: the form stops you.
- [ ] Run for 30+ minutes: the trail still looks smooth and the map doesn't lag.

**More QA fixes 2026-12-10** *(29 and 30 applied 2026-12-10)*
- [ ] Get a weekly speed quest (it rotates in every third week). Walk 1 km slowly: the speed quest doesn't move, distance quests do. Run 1 km above the quest's pace: it moves.
- [ ] Type a wrong password 5 times: the 6th try says to wait 30 seconds. The right password after the wait logs in, and the count resets.
- [ ] Report a hazard: it still sends with its photo. Offline report: still arrives once when back online.

**Builds and Progress 2026-12-10** *(development build)*
- [ ] `eas build --profile development --platform android` finishes and the app opens past the splash screen (H8).
- [ ] Run 1 km with motion access on, then open Progress > Today: "Steps" (no "est.") shows close to what the phone's own step count says (M6).
- [ ] Settings > Lighter Karela on: Home shows Ani's picture, not the 3D model. Home's map shows your dot (M2).
- [ ] Squad leader hands over leadership; the new leader can't hand it back the same day (N2).

**Quests from templates** *(needs 32; an account past its first week)*
- [ ] Open Home on a new day: Quests shows one daily, one weekly and one monthly quest with numbers that fit your recent runs.
- [ ] Settings > Quests and health: pick Hard. Next week's weekly quest is a bit bigger (this week's doesn't change).
- [ ] Turn on "Walking only" and save: no pace quests appear from then on. Answer "Yes" to the doctor question: quests stay small, and the note to see a doctor shows.
- [ ] Download my data includes your health limits. Clear them: they're gone.

**Run tracking** *(still expected to fail)*
- [ ] Ride a bike at 20 km/h: counted as running? *(H4)*

**Map**
- [ ] On an iPhone, place a civic flag by dragging the map under the marker: the flag lands where the marker points.

**Ani**
- [ ] Ask two questions where the second depends on the first. *(H10: she forgets)*
- [ ] Tell Ani your knee hurts: the answer is cautious and suggests rest or a doctor.

---

## 9. Suggested order of work

1. **You:** run `07_` today (security), then `08_` to `13_`, add landmarks, set EAS variables.
2. ~~**T1 + T2**~~ done 2026-10-11.
3. ~~**C5 + C7**~~ built 2026-10-11 (run `14_`, then the device tests for runs below).
4. ~~**C1 + H2 + H3**~~ built 2026-10-11 (run `15_`, then the reward device tests in section 8).
5. ~~**C6**~~ built 2026-10-11 (test it in a development build).
6. **C3 + H10:** Ani behind an Edge Function, with chat memory.
7. **Before a pilot:** H5, H6, C4, H9, N1, and the privacy wording decision.
8. **Quality:** jest and app tests (M12), M2 performance, M3 dates, accessibility on older screens, remove dead code (L1).

---

## 10. How to re-run these checks

```bash
npm install --legacy-peer-deps
npm run type-check                 # app: 0 errors; app-example/ errors can be ignored or the folder deleted
npm run lint                       # 0 errors, 32 warnings today
npx expo-doctor                    # needs internet
npx expo export --platform android --output-dir /tmp/karela-export   # bundles?
cd supabase/tests && npm install && npm test                        # 145 SQL checks, all pass; stops at the first failing file
for f in t10 t11 t12 t13 t14 t15; do node $f.mjs; done               # all six files, even if one fails
git log --all --full-history -- .env                                # should print nothing
```
