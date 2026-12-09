# Future: count all-day movement, keep runs as a focus mode

Status: **planned, not built.** Owner's request, 2026-12-10. Nothing here is in
the app yet.

## The idea

Karela's original promise is to reward the movement other apps don't see:
walking to class, errands, the commute. Today Karela only counts what happens
between Start and Done on the run screen. The plan:

1. **All day, in the background:** Karela counts the user's steps and
   estimated walking distance for the whole day, even with the app closed.
2. **Focus run (what the run screen is today):** the user presses Start to get
   the map, trail, flags, ghost and live pace. A finished run shows that run.
3. **The day's overview:** total estimated movement for the day, with the
   tracked runs shown as part of it, for example
   "Today: 8,420 steps, about 5.9 km. 2.1 km of it in a run."
4. **Rewards for the unnoticed movement**, on top of run rewards.

## Keeping it light on the battery

Continuous GPS all day would drain a phone in hours, so the all-day count
**must not use GPS**. Phones already count steps in a low-power chip whether
Karela runs or not; Karela only needs to read that count.

| Phone | Where the day's steps come from | Notes |
| --- | --- | --- |
| Android | **Health Connect** (Android's shared health store; built in from Android 14, an app from the Play Store before that) | Reads steps (and distance, if the phone records it) for any time range. Needs a development build and a Health Connect permission. Library: `react-native-health-connect` (to check before adding). |
| iPhone | **Core Motion pedometer** (`Pedometer.getStepCountAsync` in expo-sensors already works on iOS, last 7 days) or HealthKit | No extra battery. Works in a development build. |
| Fallback | Steps counted while Karela is open (what M6 uses now) | Undercounts; label it. |

Karela reads the count when the app opens and a few times a day (a light
background fetch), never continuously. Distance is estimated from steps and
the user's height (stride ≈ a fraction of height) and always labelled
"about" / "est.".

## How Karela reads the count (step by step)

1. **Permission, once.** Android: Karela asks for Health Connect's "Steps"
   read permission (Android shows its own screen). iPhone: the Motion & Fitness
   prompt Karela already uses for the run step check.
2. **Ask for a total, not a stream.** When the app opens, Karela asks "how many
   steps between midnight and now?". Android: Health Connect's aggregate
   steps query for that time range. iPhone: Core Motion's
   `queryPedometerData(from:to:)` (in expo-sensors as
   `Pedometer.getStepCountAsync(start, end)`). Each returns one number.
3. **A few times a day in the background.** A background fetch (the
   `expo-background-task` kind, which the phone runs when it's convenient,
   roughly every few hours) repeats step 2 so the day's total is ready and a
   reminder can say "3,200 steps so far". No GPS, no sensor kept awake.
4. **Turn steps into distance.** Steps × stride length, stride from height (a
   common estimate for walking is about 0.41 × height), labelled "about".
5. **Send one number per day** to the server (date, steps, est. km), which pays
   the capped passive XP and updates quests.

Why it's cheap on battery: the step counting itself already happens in the
phone's motion chip all day, for every app. Karela only asks for the total a
few times, which costs about as much as opening a small screen.

## How it should look

- **Home:** "Today" ring: steps and est. km, with the run part highlighted.
- **Run summary:** unchanged, the run only.
- **Progress:** day by day, two layers in each bar: all-day movement and runs.

## Rewards and fairness (to decide)

- Passive steps earn a **small, capped** daily XP (for example a few XP per
  1,000 steps, capped per day), so they count without beating real runs.
- Step counters can be fooled (phone shakers, swinging an arm). Keep passive
  rewards small and capped; keep Gems, sectors and ghost wins for tracked runs,
  which have GPS and the step check.
- Passive movement never pays during storm Tiers 2 to 4 (same safety rule).

## Privacy

- Only daily step totals (and maybe est. km) are uploaded, never times of day
  or places. Health Connect / HealthKit access is asked for separately, with a
  plain reason, and can be turned off in Settings.
- Step data is health-related under RA 10173: say what is read and why at the
  moment of asking.

## The study

The RQ1 study measures runs (route completion, pace MAPE). Passive steps must
not change those numbers: keep them in separate fields and say so in the paper.

## Questions before building

1. How many XP (if any) for passive steps, and what daily cap?
2. Should passive steps count toward quests (for example "walk 6,000 steps
   today"), the streak, or both?
3. Do we require Health Connect on Android, or offer it as optional with the
   in-app count as fallback?
4. Does the paper need to describe this, or is it after the study?
