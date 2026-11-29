# Polish pass progress

Started 2026-10-15 (Claude, from the plan agreed with Randel). Each item is
type-checked (`npm run type-check` gives 0 errors before and after) and written
back to the repo as soon as it is done. Undo any edit with the matching patch
in `karela-changes/patches/` (`patch -R`), or restore the file from git.

Not tested on a phone. Each item needs a device check.

## Things you need to do (nothing here has been done yet)

On your PC:
- [ ] Look at `git status`. Stage only the files listed in this note. Nothing from this pass is committed.
- [ ] Run `npm run type-check` and `npm run lint` once. They were clean for me (0 type errors, 32 lint warnings).
- [ ] Remove the unused chart library: `npm uninstall react-native-wagmi-charts --legacy-peer-deps`.
- [ ] Decide `MIN_AGE` (currently a placeholder of 13) in `services/signupValidation.ts` and the checkbox wording in `app/auth/signup.tsx`.

Indoor XP (the feature is off until all of these are done):
- [ ] Run `supabase/16_indoor_sessions.sql` in the Supabase SQL Editor of the APP project, after 15. Never the website project.
- [ ] Run the two permission queries at the bottom of that file. They should return true, then false.
- [ ] Set `INDOOR_REWARDS = true` in `services/indoorSession.ts`.
- [ ] Device test: one workout over 5 minutes (XP should show), then one in airplane mode (should say "waiting to sync", then sync when back online).
- [ ] Optional: run `supabase/tests` (`npm test` there) to see the SQL tests, including the new `t16.mjs`.

On a phone, for the earlier polish items (none tested on a device):
- [ ] Signup: field errors, consent checkbox, age check.
- [ ] Profile fails to load (airplane mode at login): the retry screen shows and Try again works.
- [ ] Civic map markers show the check, clock or dots badge.
- [ ] Ani chat remembers the last few turns.
- [ ] Screen reader pass (TalkBack or VoiceOver) on login, dashboard and quests.

Before the health tracker (see `docs/HEALTH_TRACKER_PLAN.md`):
- [ ] Email FNRI in writing about reusing the Philippine food composition data.
- [ ] Take the privacy points in section 6 of the plan to a lawyer.
- [ ] Answer the open decisions in section 9 of the plan.

## Done
- [x] M3 time zones: `app/drawer/dashboard.tsx` used the UTC date for the daily
      quest check; it now uses `dayKey()` like `QuestEngine`. (`onboarding.ts`
      was already fixed.)
- [x] H9 signup: new `services/signupValidation.ts` (ranges match
      `supabase/07_close_stats_hole.sql`), field errors with icon and text,
      password 8+ with a letter and a number, consent text and checkbox,
      minimum age.
      **Decision for you:** `MIN_AGE = 13` in `signupValidation.ts` is a
      placeholder. Change it there and in the checkbox wording in
      `app/auth/signup.tsx`.

- [x] M9 accessibility labels on login, signup, dashboard, calendar, profile,
      civic HUD, quest cards and run history. Civic map markers now show status
      with a badge icon (check, clock, dots) as well as colour.
- [x] M8 `AuthGate` shows a "Couldn't load your profile" screen with Try again
      and Log out, instead of an endless spinner (`profileFailed` in `AuthContext`).
- [x] H10 `ai_coach.tsx` sends the last 6 chat turns (400 characters each) to
      Ani. This sends more of what the user typed to Google Gemini, so the
      consent text on signup already covers it.
- [x] Indoor workout: `app/indoor.tsx` and `services/indoorSession.ts`. Pick a type
      (treadmill, strength, cardio, class), timer with pause that survives the app
      closing, effort 1 to 5, treadmill distance typed by the user (saved as
      entered by you), recent list. Stored on the phone only. It pays no XP or
      Gems: `INDOOR_REWARDS = false` until a server function exists. Entry card
      on the dashboard; route registered in `app/_layout.tsx`.

- [x] Indoor XP, server side: draft `supabase/16_indoor_sessions.sql` and `tests/t16.mjs`
      (17 checks pass on PGlite, loaded twice). `finish_indoor_session()` pays XP only:
      3 per minute, 60 minutes counted, effort x0.8 to x1.2, 200 XP a day, nothing
      under 5 minutes, one UUID so a retry pays once. No Gems, no streak.
      **Not run on any database.** Numbers are a proposal: `karela_indoor_rules()`.
- [x] Indoor XP, app side: `syncIndoorSessions()` in `services/indoorSession.ts` sends
      finished sessions, keeps them on the phone when offline or when 16 isn't run
      yet, and retries when the screen opens. The screen shows XP earned and
      "waiting to sync". Stays off while `INDOOR_REWARDS = false`.
      **To turn on:** run `16` on the APP database, check the two permission
      queries at the end of the file, then set `INDOOR_REWARDS = true`.

## Next
- [ ] M13 remove unused `react-native-wagmi-charts`: run
      `npm uninstall react-native-wagmi-charts --legacy-peer-deps` yourself
- [x] Docs: root `CLAUDE.md` offline note, `docs/COMPUTATIONS.md` note on server-paid rewards.
- [ ] Doc lines still out of date: README and `docs/aboutkarela.md` "as of 2026-10-09" dates, README ESLint/TypeScript counts (re-run `npm run lint` and `npm run type-check` first)

## Later (talked through, not started)
- [ ] Health tracker (gym progress, protein, fiber, vitamins, focuses, food missions, Ani suggestions):
      full plan in `docs/HEALTH_TRACKER_PLAN.md`. First steps are not code: ask FNRI in writing
      about reusing the food data, take the privacy points to a lawyer, and decide the open
      questions in section 9 of the plan.
