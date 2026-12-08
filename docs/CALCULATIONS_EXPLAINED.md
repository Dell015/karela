# Karela: every calculation, explained

This document covers every calculation in the Karela app and its Supabase back end: what each one does, the formula, the numbers it uses, a worked example, and which file it lives in.

It was written by reading the code itself (the `main` branch after the November 30, 2026 merge), not by copying the plan in `docs/aboutkarela.md`. Where the code and the plan differ, this document follows the code and says so. Section 14 lists every difference found.

**Status labels used below**

| Label | Meaning |
| --- | --- |
| **Live** | Built, and it changes what the user sees or earns. |
| **Built, not used** | The code exists, but nothing calls it yet, or it is called with empty input. |
| **Server** | Worked out in Supabase (SQL). The server is the one that pays XP and Gems. |
| **Phone** | Worked out in the app, on the device. |

---

## Contents

1. [The big picture](#1-the-big-picture)
2. [GPS layer: cleaning the location](#2-gps-layer-cleaning-the-location)
3. [Run numbers: distance, time, pace, calories](#3-run-numbers-distance-time-pace-calories)
4. [The running engine: Adaptive Ghost](#4-the-running-engine-adaptive-ghost)
5. [The civic engine: reports, consensus and decay](#5-the-civic-engine-reports-consensus-and-decay)
6. [The Resonance System: when to show civic prompts](#6-the-resonance-system-when-to-show-civic-prompts)
7. [XP, levels, Gems and multipliers](#7-xp-levels-gems-and-multipliers)
8. [Streaks and streak protection](#8-streaks-and-streak-protection)
9. [Quests](#9-quests)
10. [Social: squads, guilds and territory](#10-social-squads-guilds-and-territory)
11. [Shop, Scout Pass and Gem packs](#11-shop-scout-pass-and-gem-packs)
12. [Safety and privacy calculations](#12-safety-and-privacy-calculations)
13. [Stats, charts and badges](#13-stats-charts-and-badges)
14. [Where the code and the plan disagree](#14-where-the-code-and-the-plan-disagree)
15. [All constants in one table](#15-all-constants-in-one-table)

---

## 1. The big picture

What happens to one outdoor run, from GPS to reward:

```
Phone GPS fix (about 1 per second)
   │
   ├─ Display gate (accuracy ≤ 50 m) ──► Kalman filter ──► dot on the map
   │
   └─ During a run:
        Strict gate (accuracy ≤ 20 m)
        Outlier checks (jitter, jumps, impossible speed, vehicle)
        Privacy Zones (points near home are dropped before saving)
            │
            ▼
        Run path ──► distance, time, pace, calories (Phone, for display)
            │
            ├─► Ghost model (Phone, only if the user saves the run as a ghost)
            ├─► Territory km inside landmark zones (Phone, guild members only)
            │
            ▼
        finish_run() on the server: re-checks distance against 35 km/h,
        works out calories, XP, Gems, streak and quest progress, and pays.
```

Rule since migration 15: **the phone shows numbers, the server pays them.** The phone's own XP and calorie math is only a preview. If they ever disagree, the server's number is the real one.

---

## 2. GPS layer: cleaning the location

**Files:** `hooks/useLocationEngine.ts`, `services/tracker/GpsKalmanFilter.ts`, `services/backgroundRun.ts`
**Status:** Live, Phone

### 2.1 Distance between two points (Haversine)

Every distance in the app (run length, ghost route, privacy zones, landmark zones) uses the Haversine formula, which measures the shortest path over the Earth's surface.

```
a = sin²(Δφ / 2) + cos φ₁ × cos φ₂ × sin²(Δθ / 2)
c = 2 × atan2(√a, √(1 − a))
d = R × c
```

| Symbol | Meaning |
| --- | --- |
| φ₁, φ₂ | latitudes in radians |
| Δφ, Δθ | difference in latitude and longitude, in radians (θ for longitude, so it doesn't clash with λ, the decay rate) |
| R | Earth's radius, 6,371,000 m |
| d | distance in metres |

**Example:** two points 0.001° of latitude apart are 6,371,000 × 0.001 × π / 180 = **111.19 m** apart.

The same formula is written four times in the code (`geoUtils.ts`, `useLocationEngine.ts`, `AdaptiveGhostEngine.ts`, and PostGIS on the server). They give the same answer.

### 2.2 Kalman filter (smoothing the dot)

GPS readings jump around. The Kalman filter blends each new reading with where it thinks you are, and trusts the new reading more when the phone says it is accurate.

It runs separately on latitude and longitude. For every fix:

```
1. Predict:  variance = variance + (Δt_ms × Q²) / 1000
2. Gain:     K = variance / (variance + accuracy²)
3. Update:   position = position + K × (measurement − position)
             variance = (1 − K) × variance
```

| Symbol | Meaning | Value |
| --- | --- | --- |
| accuracy | the phone's reported accuracy, in metres | at least 1 m |
| variance | how unsure the filter is, in m² | starts at accuracy² of the first fix |
| Q | how fast the position can change (process noise) | 5 if raw speed > 4 m/s, 3 if > 2 m/s, else 1.5 |
| K | how much to trust the new reading | 0 (ignore) to 1 (trust fully) |

**Example:** first fix with 10 m accuracy, so variance = 100. One second later, at running speed (Q = 3), a fix with 8 m accuracy arrives:

```
variance = 100 + (1000 × 9) / 1000 = 109
K        = 109 / (109 + 64)        = 0.63
```

The dot moves 63% of the way toward the new reading. The new variance is 40.3, so the estimated accuracy is √40.3 = 6.35 m.

The filter is never reset between runs, so the dot stays on screen when a run starts.

### 2.3 Which fixes are used

Each fix goes through these checks in order:

| Step | Rule | Why |
| --- | --- | --- |
| Display gate | drop if accuracy is unknown or worse than 50 m | so the map still shows a location indoors |
| Kalman filter | smooth the position (2.2) | |
| Run check | only continue if a run is going | |
| Strict gate | drop if accuracy is worse than 20 m | the run path needs good fixes |
| Jitter | drop if it moved less than 2.5 m since the last kept point | standing still makes GPS wander |
| Teleport | drop if it moved more than 100 m since the last kept point | GPS spikes |
| Speed | drop if implied speed > 12.5 m/s (45 km/h), unless already flagged as a vehicle | impossible on foot |
| Vehicle flag | mark the point as vehicle if GPS speed, rounded to whole km/h, is over 35 km/h | rides don't count |

```
implied speed (m/s) = distance moved / seconds since last kept point
vehicle             = round(GPS speed × 3.6) > 35
```

**Screen locked:** the background task saves fixes with the same 20 m gate, and drops any fix inside a Privacy Zone before it is written. When the app comes back to the front, those points go through the same jitter, teleport, speed and vehicle checks.

### 2.4 Compass heading

```
If GPS speed > 2 m/s and the phone gives a heading:  use the GPS heading
Otherwise use the magnetometer:
    angle    = atan2(−x, y) × 180 / π   (plus 360 if negative)
    change   = ((angle − last + 540) mod 360) − 180     (shortest way round)
    smoothed = (last + change × 0.2 + 360) mod 360
    redraw only if the smoothed heading moved 3° or more
```

The magnetometer is read 4 times a second. The smoothing factor is 0.2; `docs/COMPUTATIONS.md` says 0.1.

### 2.5 Pedometer ("Motion Shield")

**File:** `hooks/useMotionShield.ts`

`isPhysicallyMoving` is true while steps are coming in, and turns false 5 seconds after the last step.

`useLocationEngine` keeps its own `totalDistance` that only counts when steps are coming in. **But the run screen, summary and server all use the path distance in section 3 instead, which doesn't check steps.** So the pedometer does not affect saved distance today. See section 14.

---

## 3. Run numbers: distance, time, pace, calories

**File:** `services/runMath.ts`. It is used by the run screen, the summary and the saved run, so all three show the same numbers.
**Status:** Live, Phone (display) and Server (pays)

### 3.1 Distance

```
distance = sum of Haversine(point[i−1], point[i]) for every segment, skipping:
           segments ending on a vehicle point,
           segments longer than 100 m,
           segments recorded while paused
```

Runs under **50 m** are not saved.

### 3.2 Time

```
time (s) = (now − start − total paused time) / 1000, rounded down
```

It is read from the clock, not counted tick by tick, so it stays right if the screen locks.

### 3.3 Pace and speed

```
pace (s/km)  = seconds / (metres / 1000)
               shown only if distance ≥ 100 m and pace is between 150 s (2:30) and 1,800 s (30:00)
speed (km/h) = (metres / seconds) × 3.6
```

Pace text rounds the seconds first, so 6:59.6 shows as 7:00, not 6:60.

### 3.4 Calories (estimate)

```
calories = (metres / 1000) × weight in kg, rounded
weight   = profile weight if it is between 20 and 300 kg, otherwise 70 kg
```

This is the usual rule of thumb of about 1 kcal per kg per km. It is always labelled as an estimate.

### 3.5 Worked example: one run

A runner who weighs 60 kg runs 5.2 km in 32 min 30 s (1,950 s).

| Number | Calculation | Result |
| --- | --- | --- |
| Pace | 1,950 / 5.2 | 375 s/km = **6:15 /km** |
| Speed | 5,200 / 1,950 × 3.6 | **9.6 km/h** |
| Calories | 5.2 × 60 | **312 kcal** |
| Raw XP | 5,200 / 10 | **520 XP** (before multipliers, section 7) |
| Raw Gems | floor(5,200 / 500) × 5 = 10 × 5 | **50 Gems** (before multipliers) |

### 3.6 What the server re-checks (`finish_run`, migration 15)

```
seconds = floor(seconds sent)
metres  = floor(min(metres sent, seconds × 35 / 3.6))     (no faster than 35 km/h on average)
km      = round(metres / 1000, 2)
kcal    = round(km × weight)                              (same weight rule as 3.4)
```

In the example, the 35 km/h cap allows up to 18,958 m in 1,950 s, so 5,200 m is accepted as sent. The run's UUID makes a retry count only once.

---

## 4. The running engine: Adaptive Ghost

**Files:** `services/engines/AdaptiveGhostEngine.ts` (the math), `services/engines/GhostModelManager.ts` (loading, saving, choosing the ghost), `services/tracker/GhostEngine.ts` (moving the ghost during a run)
**Thesis link:** RQ1, whether a ghost that adapts to fatigue keeps people running more than a fixed personal-best ghost.
**Status:** Live, Phone. The model lives only on the phone (SQLite table `ghost_model`).

### 4.1 The idea

A normal "ghost" replays your best run. Karela's ghost instead models how *you* usually run: your sustainable speed, when you usually start to tire, and how fast you slow down after that. The ghost then runs just ahead of that.

In this engine, "pace" means **speed in metres per second**, not minutes per km. A higher number is faster.

### 4.2 Which runs it learns from

Only runs the user saves as a ghost (the "Save ghost" button on the summary) are used. They are stored in the phone's `ghost_runs` table with their full path, after Privacy Zones are removed. A run that isn't saved as a ghost never reaches the model.

The model looks at runs from the last **28 days**.

### 4.3 Step 1: cut each run into 1-minute segments

```
For each run:
    segment number = floor(seconds since start / 60)
    segment speed  = metres in that segment / segment length in seconds
```

### 4.4 Step 2: baseline speed (P_baseline)

This is your sustainable speed, averaged over recent weeks, with recent weeks counting more.

```
For each run in the last 28 days with distance > 0 and duration > 0:
    run speed = distance / duration                   (m/s)
    week      = floor(days ago / 7)                   (0 = this week)

week average  = mean of run speeds in that week
weight        = e^(−0.15 × week)
P_baseline    = Σ(weight × week average) / Σ(weight)
```

| Week | Weight |
| --- | --- |
| This week (0) | 1.000 |
| Last week (1) | 0.861 |
| 2 weeks ago | 0.741 |
| 3 weeks ago | 0.638 |

**Example:** week averages of 2.6, 2.5, 2.3 and 2.4 m/s (this week first):

```
P_baseline = (1.000×2.6 + 0.861×2.5 + 0.741×2.3 + 0.638×2.4) / (1.000 + 0.861 + 0.741 + 0.638)
           = 2.465 m/s   (about 6:46 /km)
```

### 4.5 Step 3: when fatigue starts and how fast you slow down

This only runs once there are **3 or more** ghost runs. Each run needs at least 5 points and 3 segments.

```
threshold = 0.9 × P_baseline

fatigue onset = start of the first segment whose speed is below the threshold
                right after a segment that was at or above it

If a run never drops below the threshold:
    onset = end of the run, λ = 0.001 (the minimum)

Otherwise, for every segment from the onset on:
    ratio = segment speed / P_baseline          (only if 0 < ratio < 1)
    λ_est = −ln(ratio) / ((segment start − onset) / 60)      (minutes)
    keep λ_est only if 0 < λ_est < 0.1
    run λ = mean of the kept values, clamped to 0.001 to 0.05

Across all runs:
    λ         = mean of run λ values, clamped to 0.001 to 0.05   (0.01 if none)
    t_fatigue = mean of onsets, at least 120 s                    (600 s if none)
```

λ ("lambda") is measured **per minute** after fatigue onset (changed 2026-11-30; it was per second).

### 4.6 Step 4: the effort decay formula

```
predicted speed at time t:
    P(t) = P_baseline × e^(−λ × max(0, t − t_fatigue) / 60)      (t in seconds, λ per minute)
```

Before `t_fatigue` you hold your baseline. After it, your predicted speed falls exponentially.

**Example** with P_baseline = 2.5 m/s and t_fatigue = 600 s (10 min):

| λ (per minute) | at 5 min | at 10 min | at 15 min | at 20 min | at 30 min |
| --- | --- | --- | --- | --- | --- |
| 0.001 (the lowest allowed) | 2.50 | 2.50 | 2.49 | 2.48 | 2.45 |
| 0.01 (the default) | 2.50 | 2.50 | 2.38 | 2.26 | 2.05 |
| 0.05 (the highest allowed) | 2.50 | 2.50 | 1.95 | 1.52 | 0.92 |

With the default, a runner is predicted at about 82% of baseline 20 minutes after tiring. (When λ was per second, the lowest value predicted 30% and the default a near stop within 5 minutes.)

### 4.7 Step 5: model confidence

```
confidence = min(1, number of runs / 10)
```

Confidence grows to 1.0 at 10 runs. Quests use the model only when confidence > 0.3 (4 runs or more).

### 4.8 Step 6: forecast distance for the next run

The ghost races a distance-over-time target on any path. Its speed is the existing
forecast multiplied by 1.02. The pure `ghostDistanceAt(tSeconds, model)`
function integrates that speed exactly, converting the stored per-minute lambda
to a per-second rate. See COMPUTATIONS.md section 3.4 for the closed form.

**Example:** at 2.5 m/s before fatigue, the ghost covers
2.5 × 1.02 × 600 = 1,530 m in the first 10 moving minutes. It is not limited by
an old route's length or the former 30-minute generated waypoint list.

### 4.9 Which ghost the user gets

| Ghost runs in the last 28 days | Ghost used |
| --- | --- |
| 0 | Ani Pacer: a constant 1.4 m/s distance target, pending owner confirmation of the existing game pace. |
| 1 or 2 | Your best run: cumulative distance over time from the longest saved run, without route replay. |
| 3 or more | Adaptive ghost: the model's distance integral; no reference route is required. |

The static study arm keeps Your best run at every nonzero run count. Rebuilding,
fitting, calibration, and confidence rules are unchanged. Legacy personal-best
timestamps are normalized to the saved moving duration; missing detail falls back
to saved distance divided by duration.

### 4.10 Drawing and comparing the ghost

Once per second, the existing pause-aware elapsed-time getter drives the chosen
opponent. The live gap is `ghost distance − HUD user distance`. Positive
means Ghost ahead; negative means Ghost behind. Collapsed and full HUD views show
the same value. Resonance uses the same sign convention.

The marker is placed along the full current flag path when the user is on it,
clamped at the final flag for drawing only. Without flags, or more than 35 m off
the path, a behind ghost sits that gap distance back on today's valid trail. An
ahead ghost sits at the user and the HUD conveys its lead. Every one-second sample
updates the live marker coordinate prop. Native animation is optional and respects
Reduce Motion; an ignored animation command cannot pin the coordinate to its start.

Flags can be edited during the run. Their complete path is separate from the gold
remaining line, so trimming or changing the plan cannot reset the opponent's
distance. The forecast assumes comparable effort across paths; hills and unmarked
stops are not modeled.

### 4.11 Learning after each run (calibration)

When the user saves a run as a ghost and a model already exists:

```
for each 1-minute segment of the new run:
    predicted = P(segment midpoint)
    delta     = (actual − predicted) / predicted
    fatigue shift −1 if actual < 0.9 × P_baseline and midpoint < t_fatigue   (tired earlier)
    fatigue shift +1 if actual ≥ 0.9 × P_baseline and midpoint > t_fatigue   (held on longer)

average delta  = mean of the deltas
new P_baseline = P_baseline × (1 + 0.1 × average delta)
new λ          = λ × 1.05 if average delta < 0, else λ × 0.97     (kept in 0.001 to 0.05)
new t_fatigue  = t_fatigue + fatigue shift × 0.1 × 30 s          (at least 120 s)
run count + 1, confidence recomputed
```

**Example:** the user ran 4% faster than predicted on average and held on for 6 segments longer than expected. The baseline rises 0.4%, λ drops 3%, and t_fatigue moves 6 × 3 = 18 s later.

**Kept across rebuilds (changed 2026-11-30):** the three updates are stored as corrections: a baseline multiplier, a λ multiplier and a fatigue shift in seconds. When the model is rebuilt from the 28-day window (4.9), the corrections are applied to the fresh fit, so calibration is no longer erased after a day. They are bounded so they can't drift without limit: baseline 0.85 to 1.15×, λ 0.5 to 2×, fatigue shift ±300 s.

---

## 5. The civic engine: reports, consensus and decay

**Files:** `services/engines/CivicEngine.ts` (phone), `supabase/03_civic_engine.sql`, `05_lock_down_civic.sql`, `06_schedule_decay.sql`, `15_server_rewards.sql` (server)
**Thesis link:** RQ2, whether multi-user verification gives more participation and fewer false reports than one-tap reporting.
**Status:** Live, Server. Everything that decides or pays happens on the server.

### 5.1 The categories

| Category | Decay rate μ (per day) | Why |
| --- | --- | --- |
| Trash (`trash`) | 0.15 | usually cleared within days |
| Flooding (`flooding`) | 0.08 | seasonal |
| Blocked drain (`drain_blockage`) | 0.08 | medium |
| Damaged infrastructure (`damaged_infrastructure`) | 0.03 | lasts weeks or months |
| Unsafe area (`unsafe_area`) | 0.05 | medium-slow |
| anything else | 0.10 | fallback in SQL |

### 5.2 What happens when a report is sent (`submit_civic_report`)

```
1. Duplicate check:
     Same user, same category, within 25 m, same date  →  refused ("You already reported this area today")

2. Find a node to join:
     the nearest node with the same category, status pending or verified, within 25 m
     If found: join it (if it's verified, its confidence resets to 1.0)
     If not:   create a new pending node with that category's μ

3. Save the report (user, node, location, category, photo link, compass heading)

4. Consensus check (5.3)

5. Pay the reward (5.4)
```

The 25 m radius is always the server's own value. The app can't change it.

### 5.3 Spatial consensus (DBSCAN-inspired)

```
reporters = number of DIFFERENT users who reported
            the same category,
            within 25 m of the node,
            within 72 hours before or after the node was first reported

save reporters on the node
if reporters ≥ 3:
    if the node is pending: mark it verified, set verified time, confidence = 1.0
    return "consensus reached"
```

| Parameter | Value | Meaning |
| --- | --- | --- |
| ε (epsilon) | 25 m | how close reports must be |
| minPts | 3 | different users needed |
| time window | 72 h | either side of the first report |

Counting *different* users is what stops one person verifying their own report.

**Example:** Ana reports trash at 7:00, Ben 10 m away at 9:00, Carlo 20 m away the next day. That's 3 different users within 25 m and 72 h, so the node becomes **verified** when Carlo's report arrives.

### 5.4 Civic rewards

```
XP base   = 50 for a normal report,   200 if consensus was reached on this report
Gem base  =  5 for a normal report,    20 if consensus was reached on this report

raw XP = round(XP base × Bayanihan Boost)          (1.25 while the boost is on, else 1)
XP     = round(floor(raw XP × streak multiplier) × guild XP multiplier)
Gems   = round(Gem base × guild Gem multiplier)
civic quests: progress + 1
```

**Example:** a report that verifies a node, by a user on an 8-day streak (1.5×) with the Bayanihan Boost on (1.25×) and no guild buffs:

```
raw XP = round(200 × 1.25)    = 250
XP     = floor(250 × 1.5) × 1 = 375
Gems   = 20
```

Consensus is "reached" on every report made after a node has 3 reporters, not only on the third. So the 4th and 5th reporters also get the 200 XP and 20 Gems. See section 14.

### 5.5 Temporal decay (`apply_temporal_decay`, every hour)

```
confidence = 1.0 × e^(−μ × days since last confirmed)
             days since = (now − last confirmed, or verified time, or first report) / 86,400 s

verified and confidence < 0.5   →  aging
aging and confidence < 0.1      →  expired
pending and older than 72 h     →  expired
```

It runs every hour inside the database with `pg_cron` (migration 06).

How long until a node changes state, if nobody reconfirms it:

| Category | μ | Becomes aging after | Expires after |
| --- | --- | --- | --- |
| Trash | 0.15 | 4.6 days | 15.4 days |
| Flooding, blocked drain | 0.08 | 8.7 days | 28.8 days |
| Unsafe area | 0.05 | 13.9 days | 46.1 days |
| Damaged infrastructure | 0.03 | 23.1 days | 76.8 days |

(Aging: e^(−μd) = 0.5, so d = ln 2 / μ. Expired: d = ln 10 / μ.)

### 5.6 Reconfirming ("Still there?")

```
if the node is verified or aging:
    last confirmed = now, confidence = 1.0, status = verified
```

A new report that joins a verified node does the same. A report near an **aging** node does not join it; it starts a new pending node.

### 5.7 Lifecycle

```
Pending ──(3 different users within 25 m and 72 h)──► Verified ──(confidence < 0.5)──► Aging ──(< 0.1)──► Expired
   │                                                      ▲                              │
   └──(no consensus within 72 h)──► Expired               └──────── reconfirmed ─────────┘
```

### 5.8 Nodes on the map

`get_nearby_nodes` returns nodes within **500 m** (by default) that are not expired, nearest first.

### 5.9 Civic Contribution Score

**Status: Built, not used.** `calculateCivicScore()` exists in `CivicEngine.ts`, but no screen or server function calls it.

```
C = (run XP × streak multiplier) + (V × category base × B)
```

| Symbol | Values |
| --- | --- |
| V (verification) | 0, 0.5 or 1 |
| category base | trash 100, flooding 150, blocked drain 150, damaged infrastructure 200, unsafe area 175 |
| B (Bayanihan) | 1.5 during an emergency, else 1.0 |

The LGU metrics in the plan (Zone Civic Index, Disaster Response Velocity, Community Coverage Rate) are not built.

---

## 6. The Resonance System: when to show civic prompts

**File:** `services/engines/ResonanceSystem.ts`
**Thesis link:** RQ3, whether hiding civic prompts when the runner is tired improves combined engagement without hurting the run.
**Status:** Live, Phone, in its simpler form. The run screen always passes no ghost model, so the model-based version is never used.

### 6.1 Stamina score

```
stamina = 1 − fatigue        (both from 0 to 1)

With a ghost model (never used today):
    fatigue = max(0, 1 − current speed / P(elapsed time))

Without a model (what runs today):
    speed fatigue = max(0, 1 − current speed / average speed so far)
    time fatigue  = min(0.5, elapsed seconds / 6,000)        (0.1 per 10 minutes, up to 0.5)
    fatigue       = the larger of the two
```

Current speed is the GPS speed, rounded to whole km/h and converted back to m/s.

### 6.2 Cooldown

```
cooldown = distance ≥ 1,000 m  AND  current speed / average speed < 0.5
```

### 6.3 Role

| Condition (checked in this order) | Role | Civic prompts allowed |
| --- | --- | --- |
| stamina < 0.2 | Suppressed | none. The Report button shows "Paused" and is locked. |
| cooldown, or stamina < 0.3 | Vanguard | reconfirm, quick report, detailed report, cleanup |
| stamina ≥ 0.6 | Scout | reconfirm, quick report |
| otherwise (0.3 to 0.6) | Vanguard | as Vanguard |

**Example:** a steady runner (current speed = average) at 40 minutes has time fatigue 2,400 / 6,000 = 0.4, so stamina is 0.6 and they are still a Scout. At 41 minutes they become a Vanguard. A runner who slows to a walk (speed ratio 0.15) has fatigue 0.85 and stamina 0.15, so prompts are suppressed.

### 6.4 Civic load and route detours

**Status: Built, not used** by any screen yet.

```
load = stamina
load = min(1, load × 1.2)   if there are civic nodes nearby
load = min(1, load × 1.5)   if the role is Vanguard
load = 0                    if suppressed

detour toward a node only if: not suppressed AND detour ≤ 50 m AND load ≥ 0.5
```

---

## 7. XP, levels, Gems and multipliers

**Files:** `supabase/15_server_rewards.sql` (pays), `services/streakMultiplier.ts`, `services/gemSystem.ts`, `services/buffs.ts`, `services/runMath.ts` (show)
**Status:** Live, Server

### 7.1 Base amounts (`karela_reward_rules()`)

| Source | XP | Gems |
| --- | --- | --- |
| Run | 1 per 10 m | 5 per full 500 m ("sector") |
| Civic report sent | 50 | 5 |
| Civic report that reaches consensus | 200 | 20 |
| Quest | set per quest, capped (section 9) | civic quest +10, weekly +5, monthly +15 |
| First-week quest (days 1 to 7) | 100, 150, 150, 200, 150, 200, 300 | 20, 15, 15, 30, 15, 25, 50 |
| Indoor workout (draft, off) | section 7.6 | none |
| Iron Streak guild badge | none | 500 split among members, once |

### 7.2 Streak multiplier (XP only)

| Streak (days) | Multiplier | Tier name |
| --- | --- | --- |
| 1 to 3 | 1.0× | Baseline |
| 4 to 6 | 1.2× | Building |
| 7 to 13 | 1.5× | Committed |
| 14 to 29 | 2.0× | Dedicated |
| 30+ | 3.0× | Consistency Cap |

Gems are never multiplied by the streak.

### 7.3 The order multipliers are applied

```
XP   = round( floor(raw XP × streak multiplier) × guild XP multiplier )
Gems = round( raw Gems × guild Gem multiplier )
```

| Multiplier | Value | When |
| --- | --- | --- |
| Guild XP (Pioneer badge) | 1.02 | for 30 days after the guild first holds a landmark |
| Guild Gems (Century Walkers badge) | 1.05 | permanently, after 1,000 km since the guild was founded |
| Bayanihan Boost | 1.25 | civic XP only, 24 hours after buying it |

For a run, the server settles the streak **before** paying, so today's run already counts toward today's multiplier.

**Example:** the 5.2 km run from 3.5, on an 8-day streak (1.5×), in a guild with both badges:

```
XP   = round(floor(520 × 1.5) × 1.02) = round(780 × 1.02) = round(795.6) = 796
Gems = round(50 × 1.05)              = round(52.5)       = 53   (SQL rounds halves up)
```

### 7.4 Levels

Every level needs 1,000 XP. The server stores the level and the XP within the level.

```
total XP = (level − 1) × 1,000 + xp
after a reward:
    level = floor(total XP / 1,000) + 1
    xp    = total XP mod 1,000
```

**Example:** a total of 12,345 XP is level 13, with 345 / 1,000 XP toward level 14.

### 7.5 The Gem balance

Gems are added by `karela_award` and spent by `karela_spend_gems`. Spending locks the profile row first, so two taps can't spend the same Gems. The balance can't go below zero ("Not enough Gems").

### 7.6 Indoor workouts (migration 16, draft; `INDOOR_REWARDS = false`)

```
seconds = min(seconds sent, 6 hours, time since start + 60 s)
minutes = min(seconds / 60, 60)
if minutes ≥ 5 and the workout started within the last 7 days:
    XP = floor(minutes × 3 × (0.7 + 0.1 × effort))      (effort 1 to 5, 3 if not given)
    XP = min(XP, 200 − indoor XP already earned today)   (Manila day)
```

| Effort | Multiplier |
| --- | --- |
| 1 (easy) | 0.8 |
| 3 (default) | 1.0 |
| 5 (all out) | 1.2 |

**Example:** 45 minutes at effort 5 gives floor(45 × 3 × 1.2) = **162 XP**. A second 45-minute session the same day gets at most 38 more.

Indoor XP has no streak multiplier, no guild buff and no Gems, and it doesn't move the streak or quests. Typed treadmill distance is saved but earns nothing.

The phone measures workout time from timestamps:

```
elapsed = (banked time + (now − resumed at, if running)) / 1000
```

---

## 8. Streaks and streak protection

**Files:** `supabase/10_streak_protection_and_shop.sql` (counts), `services/streakService.ts` (shows)
**Status:** Live, Server. All days are Philippine time (`Asia/Manila`).

### 8.1 What counts as a day

```
run day       = a Manila date with at least one finished run in run_history
protected day = a Manila date covered by a Streak Freeze, Streak Repair or Collective Shield
covered day   = run day OR protected day
```

### 8.2 Counting the streak

```
streak ending on day D:
    walk back from D one day at a time (up to 400 days)
    run day       → streak + 1, keep going
    protected day → streak unchanged, keep going
    neither       → stop

current streak = streak ending today      if today is covered
               = streak ending yesterday  otherwise (today can still be saved)
```

A protected day keeps the streak alive but doesn't add a day to it.

**Example:** runs on Mon, Tue, Wed, a freeze on Thu, a run on Fri. On Friday the streak is 4 (Mon, Tue, Wed, Fri). Thursday kept it alive without adding to it.

### 8.3 Automatic freezes (`settle_streak`)

Called when the app opens and after every run.

```
last covered day = latest covered day before today
missed days      = (yesterday − last covered day)
if 0 < missed days ≤ freezes held AND there was a streak on the last covered day:
    use one freeze for each missed day
```

Freezes are only used when they can cover the whole gap. Two missed days with one freeze uses nothing, and the streak breaks.

### 8.4 The phone's quick check (`getEffectiveStreak`)

```
effective streak = stored streak   if the last run day or protected day is yesterday or later
                 = 0               otherwise
at risk          = streak > 0 and today isn't covered yet
```

This uses the phone's local date, not Manila time. In the Philippines they are the same.

### 8.5 Streak Repair and Collective Shield

| Item | Rule |
| --- | --- |
| Streak Freeze (80 Gems) | hold up to 2, used automatically (8.3) |
| Streak Repair (150 Gems) | only if yesterday is not covered, the day before is covered, and there was a streak then. Marks yesterday protected. |
| Collective Shield (200 Gems, squad) | from 6 PM Manila time, for a squadmate with a streak who hasn't covered today. Members chip in any amount until 200 is collected, then today is protected for them. Unfilled pools are refunded later. |

---

## 9. Quests

**Files:** `services/engines/QuestEngine.ts` (makes them), `supabase/15_server_rewards.sql` (checks and pays)
**Status:** Live. The phone makes quests, and the server caps and pays them.

### 9.1 How many and how long

| Kind | Made | Lasts |
| --- | --- | --- |
| Daily | 2 (one from Ani, one system distance quest) | 24 h |
| Weekly | 2 (one distance, one that rotates: speed, civic, streak) | 7 days |
| Monthly | 1 (distance) | 30 days |
| Limited | (special events) | 48 h |

The weekly variety quest is picked by `ISO week number mod 3`: 0 = speed, 1 = civic, 2 = streak.

### 9.2 Targets by level

```
base distance (km) = 1.0 + level × 0.3
distance target    = round(base × frequency factor, 1 decimal)
                     factor: daily 1.0, weekly 2.5, monthly 5.0, limited 1.5
speed target (km/h) = round(6.0 + level × 0.2, 1 decimal)
speed quest distance = distance target × 0.6
civic quest reports  = daily 1, weekly 3, monthly 7
streak quest runs    = daily 1, weekly 5, monthly 20, limited 3
```

**Example, level 3:** daily 1.9 km, weekly 4.8 km, monthly 9.5 km, speed target 6.6 km/h.

**With a ghost model** (confidence > 0.3), the distance and speed targets blend toward what the model predicts. **But the quest screens pass no model today (`decayModel: null`), so this part never runs.**

```
expected speed  = P_baseline × e^(−λ × max(0, duration / 2 − t_fatigue))
                  duration: daily 20 min, weekly 40, monthly 60, limited 30
model distance  = expected speed × duration / 1000
blend           = min(0.7, confidence × 0.7)
distance base   = base × (1 − blend) + model distance × blend

model speed     = P_baseline × 3.6 × 0.9
blend           = min(0.6, confidence × 0.6)
speed base      = base × (1 − blend) + model speed × blend
```

### 9.3 Quest XP

```
quest XP = floor(base × (1 + 0.1 × (level − 1)) × type bonus)
           base: daily 100, weekly 300, monthly 750, limited 200
           type bonus: distance 1.0, streak 1.1, speed 1.2, civic 1.3
```

**Example, level 3 daily distance quest:** floor(100 × 1.2) = **120 XP**.

Ani's quest uses the XP Ani suggests (falling back to the level formula). Its distance comes from Ani in metres, divided by 1,000.

### 9.4 What the server enforces on a new quest

```
progress     = 0, status = active (the app can't start a quest already done)
XP           = between 0 and the cap
cap          = floor(base × (1 + 0.1 × (level − 1)) × 1.3)
target       = at least: distance 0.5, speed 0.5, civic 1, streak 1
max new per period: daily 6, weekly 4, monthly 2, limited 2
                    (day, week and month in Manila time)
first-week quests: target, type and XP come from the server's 7-day table, and only the next day is allowed
```

**Example:** at level 3, the daily cap is floor(100 × 1.2 × 1.3) = **156 XP**. Ani's quest can't pay more than that.

### 9.5 Progress and claiming

```
after each run:    distance and speed quests + km run
                   streak quests + 1 (one per run, not per day)
after each report: civic quests + 1

claim (only if progress ≥ target):
    XP   = round(floor(quest XP × streak multiplier) × guild XP multiplier)
    Gems = civic +10, weekly +5, monthly +15 (they add up), or the first-week table
```

Speed quests are counted by distance only. The target speed in the description isn't checked. The Gem numbers the phone puts on quests (for example "3 reports × 10") are not what the server pays. Both are in section 14.

---

## 10. Social: squads, guilds and territory

**Status:** Live, Server (migrations 11, 12, 13)

### 10.1 Squads

| Rule | Value |
| --- | --- |
| Level to create a squad | 3 |
| Members | 3 to 12 (one squad per person) |
| Pending join requests | up to 10 |
| Rename | once every 7 days |
| Rejoin after leaving | after 24 hours |
| Invite code | 6 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no 0, O, 1 or I) |

**Squad XP** counts only XP earned while in the squad:

```
squad XP = banked XP (from members who left)
         + Σ max(0, member's total XP now − their total XP when they joined)
```

### 10.2 Guilds

| Rule | Value |
| --- | --- |
| Total XP to found a guild | 5,000 |
| Squads per guild | up to 10 (each with 3+ members) |
| Guild XP | sum of its squads' XP |
| Guild list order | by guild XP, highest first |

**Guild km since founding** = Σ run distances of current members since the guild was created, in km, rounded to 0.1.

**This week's guild stats:** km run, civic reports, and members who ran at least once.

**Badges** (checked when the guild screen loads):

| Badge | Rule | Effect |
| --- | --- | --- |
| Pioneer | the guild holds a landmark (10.3) | XP × 1.02 for 30 days |
| Century Walkers | 1,000 km since founding | Gems × 1.05, permanent |
| Bayanihan Heart | 50 reports by members on nodes that are now verified | Bayanihan map theme |
| Iron Streak | every member (at least 2) has a streak of 7+ days | 500 Gems, split evenly (rounded down), once |
| Vanguard Guild | 10 Vanguard members | not built (no Vanguard role yet) |

**Example:** a guild of 9 members earns Iron Streak, so each member gets floor(500 / 9) = **55 Gems**.

### 10.3 Landmark territory

**On the phone, after a run (guild members only):**

```
for each landmark:
    metres inside = Σ segment length, for segments where BOTH ends are within the landmark's radius
                    (vehicle segments never count)
    if metres inside ≥ 10: queue (landmark, round(metres) / 1000 km)
```

Only the km per landmark leaves the phone, never the route. Each entry has a UUID, so a retry counts once. Entries older than 7 days are dropped.

**On the server:**

```
km per entry   = min(km sent, 30)
logged time    = between 7 days ago and now
zone km        = Σ km × (1.2 if the Territory Boost was on when logged, else 1)

holder this month = the guild with the most zone km LAST month (Manila months)
    ties: more members wins, then whoever entered the zone first

holder loses it if the guild hasn't logged anything in the zone for 14 days

challenge (or first claim) on the last 7 days:
    top other guild takes it if its 7-day km ≥ 1 km
    AND ≥ 1.5 × the holder's 7-day km
```

| Rule | Value |
| --- | --- |
| Zone radius | 250 m by default (50 to 1,000 m allowed) |
| Challenge ratio | 1.5× |
| Challenge window | 7 days |
| Forfeit after | 14 days without activity |
| Minimum to claim | 1 km |
| Territory Boost | 1.2× for 24 h, 150 Gems |

**Example:** the holder logged 4 km in the zone this week. A challenger needs at least 4 × 1.5 = **6 km** in the same 7 days to take it.

---

## 11. Shop, Scout Pass and Gem packs

### 11.1 Shop prices (Server, `shop_items`)

Prices live in the database, so they can change without an app update.

| Item | Gems | Effect |
| --- | --- | --- |
| Streak Freeze | 80 | protects one missed day, hold up to 2 |
| Streak Repair | 150 | brings back yesterday, after a single missed day |
| Bayanihan Boost | 120 | civic XP × 1.25 for 24 h (can't stack, rebuy when it ends) |
| Territory Boost | 150 | guild zone km × 1.2 for 24 h |
| Trail: aqua, sky, teal | 300 each | run line colour |
| Trail: gold, Karela gradient | 600 each | run line colour |
| Frame: aqua, ember | 300 each | profile photo ring |
| Frame: gold | 600 | profile photo ring |

### 11.2 Gem packs (Phone, screens only; `STORE_OPEN = false`)

| Pack | Price | Gems per ₱1 |
| --- | --- | --- |
| 120 Gems | ₱49 | 2.45 |
| 300 Gems | ₱99 | 3.03 |
| 650 Gems | ₱199 | 3.27 |
| 1,400 Gems | ₱399 | 3.51 |

Nothing is charged yet.

### 11.3 Scout Pass season track (Phone, draft)

```
season XP     = XP from runs since the season start (2026-10-01, 90 days, ₱149)
season level  = min(20, floor(season XP / 750))
progress      = season XP mod 750
```

**Example:** 5,000 season XP is level 6, with 500 / 750 toward level 7.

The "+20% Gems from sectors" benefit is described on screen, but no server function applies it yet.

---

## 12. Safety and privacy calculations

### 12.1 Weather tier (Phone, `services/weatherSafety.ts`)

```
wind (km/h) = OpenWeatherMap wind speed (m/s) × 3.6
Tier 1 (Watch) if wind > 40 km/h, OR rain in the last hour > 10 mm,
               OR a thunderstorm (condition code 200 to 299)
otherwise Tier 0 (Normal)
```

| Situation | Ani's line |
| --- | --- |
| Tier 1 | "Stay in today. A short indoor stretch is a good option." |
| Tier 0 and over 30°C | "It's hot, so go early or late and bring water." |
| Tier 0 otherwise | "Safe for a run." |
| No weather data | "Check the sky before you head out." |

Tiers 2 to 4 (PAGASA bulletins) are set by an admin and are not calculated. Heat index (temperature plus humidity) isn't used yet. The weather is fetched only on the dashboard, by the city name "Tuguegarao".

### 12.2 Privacy Zones (Phone, `services/privacyZones.ts`)

```
a point is private if Haversine(point, zone centre) ≤ 100 m, for any zone
up to 5 zones
```

Private points are removed before a route is saved anywhere (ghost runs, the background table, the outbox). Distance and XP are counted from the full trail first, so a zone never costs the user distance.

### 12.3 Signup limits (Phone, `services/signupValidation.ts`)

| Field | Allowed |
| --- | --- |
| Age | 13 to 100 (13 is a placeholder decision) |
| Weight | 20 to 300 kg |
| Height | 100 to 250 cm |
| Password | 8+ characters, with a letter and a number |
| Username | 3 to 20 letters, numbers or underscores |
| Name | 2 to 60 characters |

---

## 13. Stats, charts and badges

**Files:** `services/runAnalytics.ts`, `services/calendarData.ts`, `services/profileData.ts`, `app/performanceGraph.tsx`
**Status:** Live, Phone. Worked out from the account's `run_history`.

### 13.1 Progress charts

```
bars           = one per day for ranges up to 31 days, one per week for longer ranges
total km       = Σ run distance in the range
active days    = days with at least one run
average pace   = Σ(pace × km) / Σ(km)         (a km-weighted average)
                 only runs ≥ 300 m with pace between 2:30 and 20:00 per km
fastest        = the lowest pace among those runs
pace trend     = average pace of the newer half − average pace of the older half
                 (needs 4+ runs; negative means faster; under 5 s shows as "steady")
best streak    = longest run of consecutive active days inside the range
weekday km     = km per weekday, Monday first
```

The chart's pace filter (up to 20:00 /km) is different from the run screen's (up to 30:00 /km).

### 13.2 Profile records

```
fastest pace = lowest seconds per km among runs of 1 km or more
this week    = metres since Monday 00:00
```

### 13.3 Profile badges

| Badge | Rule |
| --- | --- |
| First run | 1 run |
| 5 km run | longest run ≥ 5,000 m |
| 10 km run | longest run ≥ 10,000 m |
| 50 km total | total ≥ 50,000 m |
| 7-day streak | best streak ≥ 7 |
| 30-day streak | best streak ≥ 30 |
| First report | 1 civic report |
| Confirmed | 1 report on a node that is verified or aging |

### 13.4 Other small numbers

| What | Formula | Where |
| --- | --- | --- |
| CO₂ saved | metres × 0.12 g (about 120 g per km by car) | `geoUtils.ts`. Built, not used. |
| Old streak fallback | consecutive days in the phone's ghost runs | `statsService.ts`, only if the server can't be reached |

---

## 14. Where the code and the plan disagree

These are differences between `docs/aboutkarela.md` / `docs/COMPUTATIONS.md` and the code, or places where the math doesn't do what its name suggests. Each one is worth a decision, especially the ones tied to the thesis questions.

| # | Area | What the plan says | What the code does |
| --- | --- | --- | --- |
| 1 | Pedometer "double lock" | Distance counts only with GPS **and** steps | The saved distance (`pathDistance`) doesn't check steps. The step-checked total isn't used anywhere. |
| 2 | Ghost decay strength (RQ1) | Ghost slows gently after fatigue | **Fixed 2026-11-30:** λ is now per minute (same limits, 0.001 to 0.05). The default predicts about 82% of baseline 20 min after fatigue. |
| 3 | Ghost calibration (RQ1) | Ghost learns after every run | **Fixed 2026-11-30:** calibration is stored as bounded corrections and re-applied after each rebuild. Note it still only runs when the user taps Save as ghost. |
| 4 | Ghost route | Ghost follows your current plan or trail | **Changed 2026-12-08:** scoring is distance over moving time. Only current flags or today's trail determine marker placement. |
| 5 | Ghost model use | Quests and Resonance adapt to the model | Quest screens and the run screen pass `decayModel: null`, so the model never shapes quests or stamina. |
| 6 | Sector Gems | Only sectors where you beat the ghost pay | Every 500 m pays 5 Gems. |
| 7 | Civic "verified" reward | 200 XP when your report verifies a node | Every report after the 3rd reporter also gets the 200 XP and 20 Gems, because consensus is checked again on each report. |
| 8 | Civic duplicate day | Philippine day | The duplicate check uses the database date (UTC), so "today" changes at 8 AM in Manila. |
| 9 | Aging nodes | A new report keeps a node alive | A report near an **aging** node starts a new pending node instead of reviving it. |
| 10 | Civic Contribution Score | The main thesis impact metric | Defined but not used. No LGU metrics are computed. |
| 11 | Resonance (RQ3) | Model-based fatigue | The speed and time heuristic still runs. Ghost-ahead input now follows the route-independent gap; the optional decay-model stamina branch remains unused. |
| 12 | Speed quests | Hold a target speed | Counted by distance only; the speed isn't checked. |
| 13 | Streak quests | "5 runs out of 7 days" | +1 per run, so 5 runs in one day completes it. |
| 14 | Quest Gems | Phone shows e.g. "3 reports × 10 Gems" | The server pays fixed amounts: civic +10, weekly +5, monthly +15. |
| 15 | Scout Pass | +20% Gems from sectors | Not applied on the server. |
| 16 | Heat safety | Weather adjusts expectations | Heat over 30°C is a tip only. No heat index, no check on the run screen. |
| 17 | Compass smoothing | α = 0.1 in COMPUTATIONS.md | α = 0.2 in the code, with a 3° redraw threshold. |
| 18 | Offline sync | Through an Edge Function | Directly through SQL functions (`finish_run` and others). There are no Edge Functions. |
| 19 | Study arms (RQ1) | Control group keeps the static Ghost for six weeks | **Added 2026-11-30:** Settings, Research study, Study group. "Static Ghost (control)" always uses the personal-best Ghost; otherwise the adaptive Ghost starts at the third run. It is stored on the phone only. |

---

## 15. All constants in one table

| Constant | Value | Where |
| --- | --- | --- |
| Earth radius | 6,371,000 m | Haversine |
| Display accuracy gate | 50 m | `useLocationEngine.ts` |
| Recording accuracy gate | 20 m | `useLocationEngine.ts`, `backgroundRun.ts` |
| Jitter threshold | 2.5 m | `useLocationEngine.ts` |
| Teleport threshold / max segment | 100 m | `useLocationEngine.ts`, `runMath.ts` |
| Max human speed | 12.5 m/s | `useLocationEngine.ts` |
| Vehicle speed | 35 km/h | `runMath.ts`, `finish_run` |
| Kalman Q | 1.5 / 3 / 5 m/s | `useLocationEngine.ts` |
| Heading from GPS above | 2 m/s | `useLocationEngine.ts` |
| Compass smoothing | 0.2, redraw at 3° | `useLocationEngine.ts` |
| Pedometer timeout | 5 s | `useMotionShield.ts` |
| Minimum run to save | 50 m | `runMath.ts` |
| Pace shown | 100 m+, 2:30 to 30:00 /km | `runMath.ts` |
| Calories | 1 kcal / kg / km, 70 kg default | `runMath.ts`, `finish_run` |
| Ghost segment | 60 s | `AdaptiveGhostEngine.ts` |
| Ghost runs needed | 3 | `AdaptiveGhostEngine.ts` |
| Ghost window | 28 days | `AdaptiveGhostEngine.ts` |
| Recency α | 0.15 | `AdaptiveGhostEngine.ts` |
| Learning rate η | 0.1 | `AdaptiveGhostEngine.ts` |
| λ range / default | 0.001 to 0.05 / 0.01 (per minute) | `AdaptiveGhostEngine.ts` |
| t_fatigue min / default | 120 s / 600 s | `AdaptiveGhostEngine.ts` |
| Ghost ahead | 2% | `AdaptiveGhostEngine.ts` |
| Ghost distance | Closed-form integral, no generated time horizon | `AdaptiveGhostEngine.ts` |
| Ghost target update | 1,000 ms with native coordinate animation | `GhostEngine.ts`, `GhostMarker.tsx` |
| Civic radius ε | 25 m | `karela_reward_rules`, `check_spatial_consensus` |
| Civic reporters needed | 3 | `check_spatial_consensus` |
| Civic time window | 72 h | `check_spatial_consensus`, `apply_temporal_decay` |
| Aging / expired | confidence < 0.5 / < 0.1 | `apply_temporal_decay` |
| Nearby nodes radius | 500 m | `get_nearby_nodes` |
| Resonance thresholds | Scout 0.6, Vanguard 0.3, Suppressed 0.2 | `ResonanceSystem.ts` |
| Cooldown | 1,000 m and < 50% of average speed | `ResonanceSystem.ts` |
| XP per run | 1 per 10 m | `karela_reward_rules` |
| Sector | 500 m = 5 Gems | `karela_reward_rules` |
| Civic report / verified | 50 XP + 5 Gems / 200 XP + 20 Gems | `karela_reward_rules` |
| XP per level | 1,000 | `karela_award` |
| Streak tiers | 4, 7, 14, 30 days → 1.2, 1.5, 2.0, 3.0 | `karela_streak_multiplier` |
| Quest base XP | daily 100, weekly 300, monthly 750, limited 200 | `QuestEngine.ts`, `karela_reward_rules` |
| Quests per period (server max) | 6 / 4 / 2 / 2 | `karela_reward_rules` |
| Indoor | 3 XP/min, 60 min max, 5 min min, 200 XP/day | `karela_indoor_rules` |
| Squad size | 3 to 12 | `karela_squad_rules` |
| Shield | 200 Gems from 6 PM | `karela_squad_rules` |
| Guild found | 5,000 XP, up to 10 squads | `karela_guild_rules` |
| Badges | Century 1,000 km, Bayanihan 50 reports, Iron 7 days / 500 Gems, Pioneer 30 days | `karela_guild_rules` |
| Territory | 1.5× challenge, 7 days, 14-day forfeit, 1 km min, 30 km max per entry, 1.2× boost | `karela_territory_rules` |
| Privacy zone | 100 m, up to 5 | `localSettings.ts` |
| Weather Watch | wind > 40 km/h, rain > 10 mm/h, thunderstorm | `weatherSafety.ts` |
| Season level | 750 XP, 20 levels | `store.ts` |

---

*Written 2026-11-30 from the code after the Nov 30 merge. When a formula or a constant changes, update this file and `docs/COMPUTATIONS.md` together.*
