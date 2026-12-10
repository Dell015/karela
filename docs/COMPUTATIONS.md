# Karela — Computations & Formula Reference

> Central reference for every algorithm, formula, and tuning constant in the Karela engines.
> Maps directly to the thesis components (RQ1, RQ2, RQ3).
>
> For plain-language explanations with worked examples, what is live or not, and where the code differs from the plan, see `docs/CALCULATIONS_EXPLAINED.md`.

---

## Table of Contents

1. [GPS Accuracy Layer](#1-gps-accuracy-layer)
2. [Distance Calculation (Haversine)](#2-distance-calculation-haversine)
3. [Adaptive Ghost Engine (RQ1)](#3-adaptive-ghost-engine-rq1)
4. [Civic Engine (RQ2)](#4-civic-engine-rq2)
5. [Resonance System (RQ3)](#5-resonance-system-rq3)
6. [RPG Economy](#6-rpg-economy)
7. [Civic Contribution Score](#7-civic-contribution-score)
8. [Tuning Constants Reference](#8-tuning-constants-reference)

---

## 1. GPS Accuracy Layer

**File:** `services/tracker/GpsKalmanFilter.ts`, `hooks/useLocationEngine.ts`

### 1.1 Kalman Filter (1-D, applied to lat & lng independently)

A stochastic 1-dimensional Kalman filter smooths noisy GPS by weighting each
measurement against the running estimate using GPS-reported accuracy.

**Prediction step** (uncertainty grows with elapsed time):
```
variance = variance + (Δt_ms × Q² / 1000)
```

**Kalman gain:**
```
K = variance / (variance + accuracy²)
```

**Update step:**
```
state    = state + K × (measurement − state)
variance = (1 − K) × variance
```

| Symbol | Meaning | Value |
|--------|---------|-------|
| `Q` | Process noise (m/s) — expected movement speed | 1.5 (walk) / 3 (run) / 5 (sprint), adaptive |
| `accuracy` | GPS horizontal accuracy (m, 1σ) | from device |
| `variance` | Estimate uncertainty (m²) | dynamic |
| `K` | Kalman gain ∈ [0,1] | 0 = ignore fix, 1 = trust fix fully |

**Adaptive process noise** (set per fix based on raw GPS speed):
```
Q = 5    if speed > 4 m/s   (sprinting)
Q = 3    if speed > 2 m/s   (running)
Q = 1.5  otherwise          (walking / stationary)
```

### 1.2 Measurement Pipeline (per GPS fix)

```
1. Display Gate:    reject if accuracy == null OR accuracy > 50 m  (map display)
2. Kalman Filter:   smooth (lat, lng) using accuracy as measurement noise
3. Strict Gate:     reject for path recording if accuracy > 20 m
4. Outlier Rejection:
     reject if distanceMoved < 2.5 m          (jitter while standing)
     reject if distanceMoved > 100 m          (GPS spike / teleport)
     reject if impliedSpeed > 12.5 m/s AND not vehicle  (faster than human)
5. Running checks (live fixes, last 30 s; services/tracker/motionCheck.ts, QA H4):
     vehicle  if average speed > 25 km/h held for 20 s or more
     noSteps  if the step counter is on, ≥ 40 m and ≥ 15 s are covered,
              and steps < 0.25 × metres
6. Distance Accumulation: add distance only if (not vehicle) AND (not noSteps)
```

**Why 0.25 steps per metre.** Running and walking take about 0.45 (sprinting)
to 1.4 (walking) steps per metre; a bike or a vehicle gives close to none. The
gap leaves room for GPS error and step-counter lag. The step check needs the
phone's step counter: it is off in Expo Go on Android and when Physical
activity is denied, and then only the speed checks run. Points recorded with the
screen locked get the speed checks only, because the step counter isn't read in
the background. These thresholds are first estimates to confirm on a phone.

**Implied speed** (outlier check):
```
impliedSpeed = distanceMoved / Δt_seconds   (m/s)
```

### 1.3 Heading Fusion

```
heading = GPS course      if speed > 2 m/s   (GPS course is reliable when moving)
heading = magnetometer    otherwise          (low-pass filtered, α = 0.1)
```

**Magnetometer angle:**
```
angle = atan2(−x, y) × (180 / π)
if angle < 0: angle += 360
smoothed = prev + (angle − prev) × 0.1     (low-pass filter)
```

---

## 2. Distance Calculation (Haversine)

**Files:** `useLocationEngine.ts`, `AdaptiveGhostEngine.ts`, `statsService.ts`

Great-circle distance between two lat/lng points:

```
a = sin²(Δφ/2) + cos(φ₁) × cos(φ₂) × sin²(Δλ/2)
c = 2 × atan2(√a, √(1−a))
d = R × c
```

| Symbol | Meaning | Value |
|--------|---------|-------|
| `φ` | latitude (radians) | — |
| `λ` | longitude (radians) | — |
| `R` | Earth radius | 6,371,000 m |
| `d` | distance | meters |

---

## 3. Adaptive Ghost Engine (RQ1)

**File:** `services/engines/AdaptiveGhostEngine.ts`

> **RQ1:** Does a dynamically decay-adjusted Ghost avatar produce statistically
> higher exercise adherence than a static personal-best Ghost?

### 3.1 Effort Decay Function (core formula)

Predicted pace at elapsed time `t`:
```
P(t) = P_baseline × e^(−λ × max(0, t − t_fatigue))
```

| Symbol | Meaning | Units |
|--------|---------|-------|
| `P(t)` | predicted pace at time t | m/s |
| `P_baseline` | sustainable baseline pace | m/s |
| `λ` (lambda) | individual decay rate | 1/s |
| `t_fatigue` | fatigue onset time | seconds |

- Before `t_fatigue`: pace holds at `P_baseline` (exponent = 0, e⁰ = 1).
- After `t_fatigue`: pace decays exponentially.

### 3.2 Rolling Aggregation (baseline pace)

Recency-weighted average across weekly pace profiles (4-week window):
```
P_composite = Σ(wᵢ × P_weekᵢ) / Σ(wᵢ)

wᵢ = e^(−α × weekIndex)
```

| Symbol | Meaning | Value |
|--------|---------|-------|
| `P_weekᵢ` | mean pace for week i | m/s |
| `wᵢ` | recency weight | — |
| `α` | recency decay rate | 0.15 |
| `weekIndex` | 0 = this week, 1 = last week, … | — |
| window | rolling window | 28 days |

### 3.3 Decay Parameter Fitting

For each historical run:
1. Segment into 1-minute pace segments.
2. Find **fatigue onset**: first segment where `pace < 0.9 × P_baseline`
   following a segment that was `≥ 0.9 × P_baseline`.
3. Estimate λ from decay segments via log-linear regression:
```
λ_est = −ln(P(t) / P_baseline) / (t − t_onset)
```
4. Average λ and t_fatigue across all runs.

**Clamps:**
```
0.001 ≤ λ ≤ 0.05
t_fatigue ≥ 120 s
default t_fatigue = 600 s (if no decay detected)
```

**Implementation units for fitting:** the existing engine divides elapsed seconds by 60
before estimating the stored per-minute rate. The 0.001 to 0.05 limits above
apply to that stored per-minute value. No fitting code or limits changed.

### 3.4 Route independent ghost distance

The AEDFM opponent is a distance-over-moving-time target. No recorded GPS route
is replayed or used as the adaptive target's finish line.

```
ghost_pace(t) = P(t) × (1 + GHOST_AHEAD_FACTOR) = P(t) × 1.02
k = model.lambda / 60                 # stored lambda is per minute; k is per second
v = 1.02 × P_baseline

t ≤ t_fatigue: D_ghost(t) = v × t
t > t_fatigue: D_ghost(t) = v × [t_fatigue + (1 − exp(−k × (t − t_fatigue))) / k]
k → 0:        D_ghost(t) = v × t

gap = D_ghost(t) − D_user(t)
positive gap = ghost ahead; negative gap = ghost behind
```

**Units:** sections 3.1 and 3.3 retain the original per-second mathematical
notation. The existing implementation stores lambda per minute, and its forecast
is `P_baseline × exp(−model.lambda × max(0, t − t_fatigue) / 60)`.
The integral converts to `k` rather than changing that forecast, fitting,
rolling baseline, calibration, confidence, or parameter limits. The implementation
uses `-expm1(-k × delta) / k` for numerical stability near zero.

The run's existing elapsed-time getter excludes pauses. A shared clock evaluates
the opponent at most once per second. `D_user` is the same filtered
`services/runMath.ts:pathDistance` value displayed by the HUD, including its
pause and vehicle exclusions. Both HUD sizes show the same gap; Resonance tests
`gap > 0` to determine whether the ghost is ahead.

Map placement is separate from scoring:

- With flags, project the user onto the nearest segment of the complete
  current planned flag path (`along_user`, metres from the path start), then
  draw the ghost at `along_user + gap`, clamped to the path for drawing only.
  The map therefore shows exactly the HUD gap. (Drawing at `D_ghost` from the
  path start used a different scale from the HUD: GPS wobble and metres run
  before joining the path could show the ghost ahead while the HUD said
  behind.) The projection searches near the previous `along_user`, so an
  out-and-back route stays on the correct leg. Preserve the complete plan
  separately from the gold remaining route, which is trimmed during travel.
- Beyond a 35 m path tolerance, or without flags, use today's trail. A behind
  ghost is drawn `abs(gap)` metres back through HUD-counted trail segments.
- An ahead ghost without a usable planned path stays at the user's coordinate;
  its lead is shown only in the HUD. No future location is invented.
- Moving, adding, or deleting flags changes only placement. It does not change
  the selected opponent, elapsed time, forecast distance, or gap calculation.
- Coordinates are sampled at 1 Hz. Markers glide between samples at constant
  speed (`services/tracker/coordEaser.ts`), which is display only.
  Reduced-motion settings disable the glide.

**Limitation:** the model assumes comparable effort on any path. Hills, surface,
weather, and unmarked stops are not modeled. Explicit in-app pauses freeze the
race clock; this does not make the forecast terrain-aware or measure physiological
fatigue directly.

### 3.5 Reinforcement Calibration (per-run feedback)

After each run, adjust the model using the observed vs. predicted delta:
```
performance_delta = (actual_pace − predicted_pace) / predicted_pace   (per segment)
avg_delta = mean(performance_delta)
```

**Baseline update:**
```
P_baseline_new = P_baseline × (1 + η × avg_delta)
```

**Lambda update:**
```
λ_new = λ × 1.05   if avg_delta < 0   (user fatigued faster → steeper decay)
λ_new = λ × 0.97   if avg_delta ≥ 0   (user held pace → gentler decay)
```

**Fatigue onset update:**
```
t_fatigue_new = t_fatigue + (fatigue_shift × η × 30)
```
where `fatigue_shift` counts segments where fatigue came earlier (−1) or
later (+1) than predicted.

| Symbol | Meaning | Value |
|--------|---------|-------|
| `η` (eta) | learning rate | 0.1 |

### 3.6 Model Confidence

```
confidence = min(1, runCount / 10)
```
Grows linearly to 1.0 at 10 runs.

### 3.7 Fallback Hierarchy

```
runs ≥ 3   → Adaptive ghost: closed-form forecast distance over moving time
runs 1–2   → Your best run: saved cumulative distance over time, without coordinates
runs = 0   → Ani Pacer: constant 1.4 m/s distance target
```

The existing longest-distance criterion selects the personal best from the recent
28-day history. Its cumulative profile is interpolated at each moving second and
holds its final distance after the saved duration. Legacy GPS timestamps are
normalized to the saved moving duration and cumulative distance is scaled to the
saved total; exact historical pause placement cannot be recovered from legacy
rows. If timing detail is unusable, the fallback uses the saved distance/duration
as a constant-speed profile. Old coordinates never become today's ghost route.

The static RQ1 study arm keeps this personal-best profile even with three or more
runs. Both study arms use distance over time. Ani Pacer reuses the old 1.4 m/s
metadata value as `ANI_PACER_SPEED_MPS`; the owner still needs to confirm that
game setting. There is no new claim that it is a population average.

---

## 4. Civic Engine (RQ2)

**Files:** `services/engines/CivicEngine.ts`, `supabase/03_civic_engine.sql`

> **RQ2:** Does geospatial crowdsourcing with multi-user verification produce
> higher civic participation and lower false-report rates than flat single-submission?

### 4.1 Spatial Consensus (DBSCAN-inspired)

A pending node is promoted to **verified** when enough independent reporters
corroborate it within a spatial radius and time window:
```
verified  ⟺  COUNT(DISTINCT user_id) ≥ minPts
             WHERE ST_DWithin(report.location, node.location, ε)
               AND |report.time − node.time| ≤ T_window
               AND report.category = node.category
```

| Symbol | Meaning | Value |
|--------|---------|-------|
| `ε` (epsilon) | cluster radius | 25 m |
| `minPts` | minimum unique reporters | 3 |
| `T_window` | temporal window | 72 hours |

**Anti-gaming:** `COUNT(DISTINCT user_id)` ensures one user cannot self-verify.

### 4.2 Temporal Decay (confidence over time)

```
C(t) = C₀ × e^(−μ × (t − t_verified))
```

| Symbol | Meaning | Value |
|--------|---------|-------|
| `C(t)` | confidence at time t | 0–1 |
| `C₀` | initial confidence | 1.0 |
| `μ` (mu) | decay rate (per day) | category-specific |
| `t − t_verified` | days since last confirmation | days |

**Category-specific decay rates (μ):**

| Category | μ | Reasoning |
|----------|-----|-----------|
| `trash` | 0.15 | Cleared within days |
| `flooding` | 0.08 | Seasonal, variable |
| `drain_blockage` | 0.08 | Medium |
| `damaged_infrastructure` | 0.03 | Persists weeks/months |
| `unsafe_area` | 0.05 | Medium-slow |

### 4.3 Node Lifecycle

```
Pending ──(consensus)──> Verified ──(C < 0.5)──> Aging ──(C < 0.1)──> Expired
                            ↑                        |
                            └──── Reconfirmed ───────┘   (resets C = 1.0)

Pending ──(no consensus within 72h)──> Expired
```

Reconfirmation ("Still There?" tap) sets `last_confirmed = now()`, `C = 1.0`,
and resurrects aging nodes back to verified.

---

## 5. Resonance System (RQ3)

**File:** `services/engines/ResonanceSystem.ts`

> **RQ3:** Does a stamina-aware system that suppresses civic prompts during
> high-fatigue states (and surfaces them during low-intensity phases) improve
> combined engagement without degrading exercise performance?

### 5.1 Stamina Score

```
stamina_score(t) = 1 − normalized_fatigue_index(t)
```

**Fatigue estimation — model-based** (when decay model available):
```
performance_ratio = actual_pace / predicted_pace
fatigue = max(0, 1 − performance_ratio)
```

**Fatigue estimation — heuristic** (no model yet):
```
speed_ratio = current_speed / average_speed
fatigue = max(0, 1 − speed_ratio)
time_decay = min(0.5, elapsed_seconds / 6000)
fatigue = max(fatigue, time_decay)
```

### 5.2 Role Assignment

```
role = suppressed   if stamina < 0.2
role = vanguard     if cooldown OR stamina < 0.3
role = scout        if stamina ≥ 0.6
role = vanguard     otherwise (0.3 ≤ stamina < 0.6)
```

| Threshold | Value |
|-----------|-------|
| Scout threshold | 0.6 |
| Vanguard threshold | 0.3 |
| Suppression threshold | 0.2 |

### 5.3 Cooldown Detection

```
cooldown = (totalDistance ≥ 1000 m) AND (current_speed / avg_speed < 0.5)
```

### 5.4 Civic Load Factor

```
load = stamina_score
load = load × 1.2   if nearbyNodeCount > 0   (lower friction near nodes)
load = load × 1.5   if role == vanguard       (low-intensity = more capacity)
load = 0            if role == suppressed
load = clamp(load, 0, 1)
```

### 5.5 Route Deviation Rule

Ghost route may deviate toward a civic node only if:
```
deviate = (role ≠ suppressed)
        AND (deviationDistance ≤ 50 m)
        AND (civicLoadFactor ≥ 0.5)
```

---

## 6. RPG Economy

**Files:** `services/streakMultiplier.ts`, `services/gemSystem.ts`, `services/buffs.ts`, `context/AuthContext.tsx`; on the server `supabase/10_streak_protection_and_shop.sql` (streaks, Shop), `11_squads.sql` (Collective Shield), `12_guilds.sql` (badges), `13_territory.sql` (Territory Boost, buffs)

### 6.1 Leveling

```
level_up requires exactly 1000 XP per level
displayed_progress = xp_current % 1000
```

On any XP gain that crosses the threshold:
```
while xp ≥ 1000:
    xp -= 1000
    level += 1
```

### 6.2 Streak Multiplier

```
XP_awarded = floor(XP_raw × multiplier)
```

| Streak (days) | Multiplier |
|---------------|------------|
| 1–3 | 1.0× |
| 4–6 | 1.2× |
| 7–13 | 1.5× |
| 14–29 | 2.0× |
| 30+ | 3.0× (cap) |

Breaking the streak resets to 1.0× immediately.
**Gems are NOT multiplied** by the streak (flat rate).

**Guild and Shop buffs** (from `get_my_buffs`, cached in `services/buffs.ts`):
```
XP_awarded   = round(floor(XP_raw × streak_multiplier) × guild_xp_multiplier)
Gems_awarded = round(Gems_raw × guild_gem_multiplier)
civic_XP     = civic_XP_raw × 1.25 while a Bayanihan Boost is active (24 h)
```

| Buff | Value | Source |
|------|-------|--------|
| Pioneer badge | XP × 1.02 for 30 days (runs, quests, civic reports) | first landmark claim |
| Century Walkers badge | Gems × 1.05, permanent | 1,000 km since the guild was founded |
| Bayanihan Boost | civic XP × 1.25 for 24 h | Shop |
| Territory Boost | guild km in landmark zones × 1.2 for 24 h | Shop |

### 6.3 Gem Earnings

| Source | Gems | Status |
|--------|------|--------|
| Sector Bonus (per 500 m sector won against the ghost) | 5 | Built (server, `finish_run`, `22_sector_gems.sql`) |
| Civic report sent (pending) | 5, plus 50 XP | Built (server, `submit_civic_report`; paid before confirmation, QA C4) |
| Civic report that verifies a node (the 3rd nearby report) | 20, plus 200 XP | Built (server, `submit_civic_report`) |
| Iron Streak guild badge (every member on a 7-day streak) | 500, split equally, once | Built (server) |
| B2B QR scan | 20 | Not built |
| Vanguard review | 10 | Not built |

**Sector calculation:**
```
won     = 500 m lines crossed while ahead of the ghost (gap < 0), on the phone
paid    = min(won, floor(paid_distance_m / 500))           on the server
gems    = paid × 5   (then guild and Scout Pass boosts)
```
With the ghost off, no sector is won. The server can't see the ghost, so it
trusts the phone's count only up to one sector per 500 m it counts. An app that
doesn't send the count gets no sector Gems (QA H4).

### 6.4 Gem Sinks (the Shop)

Prices live in the database (`shop_items`), so they can change without an app
update. Every purchase is checked and paid on the server in one transaction.

| Item | Cost | Effect |
|------|------|--------|
| Streak Freeze | 80 | Used by itself for a missed day. Hold up to 2 |
| Streak Repair | 150 | Brings the streak back the day after a single missed day |
| Bayanihan Boost | 120 | +25% civic XP for 24 h |
| Territory Boost | 150 | Guild's zone km count 1.2× for 24 h |
| Trail (aqua, sky, teal) | 300 | Run line colour on the map |
| Trail (gold, Karela gradient) | 600 | Run line colour on the map |
| Photo frame (aqua, ember) | 300 | Ring around the profile photo |
| Photo frame (gold) | 600 | Ring around the profile photo |
| Collective Shield (squad) | 200, split among members | Protects a squadmate's streak today (6 PM to midnight; refunded if not filled) |

Cosmetics are visual only.

**Gem packs** (real money, owner decision 2026-10-09; screens only until store billing is built, `services/store.ts`):

| Pack | Price | Gems per ₱1 |
|------|-------|-------------|
| 120 Gems | ₱49 | 2.45 |
| 300 Gems | ₱99 | 3.03 |
| 650 Gems | ₱199 | 3.27 |
| 1,400 Gems | ₱399 | 3.51 |

The stores keep about 15% of each sale.

**Scout Pass season track:** level = floor(season XP / 750), capped at 20. Season XP is the XP from runs since the season started (`run_history.xp_earned`). Rewards per level are in `SEASON_TRACK` (`services/store.ts`), a draft for the owner to review.

**Seasonal cap (not built yet, QA N4):** Gems above 500 at season end convert
to non-spendable Legacy Tokens.

### 6.5 Streak Calculation (on the server)

The server counts the streak (`settle_streak`, `karela_current_streak`,
`karela_streak_at` in `10_streak_protection_and_shop.sql`). The app calls
`settle_streak` when it opens and after every run. Days are Philippine time.

```
covered(day) = a run that day OR a protected day (freeze, repair or shield)

streak_at(end):
    walk back from `end` one day at a time
    run day       → streak + 1
    protected day → streak unchanged, keep walking
    neither       → stop

current streak = streak_at(today)      if today is covered
               = streak_at(yesterday)  otherwise (today can still be saved)

settle_streak:
    gap = missed days between the last covered day and yesterday
    if 0 < gap ≤ freezes held and the streak before the gap was > 0:
        protect every missed day with a freeze
    (freezes are only used when they cover the whole gap)
    save streak and longest_streak on the profile
```

A protected day keeps the streak alive but doesn't add to it.

### 6.6 Calorie Estimate

```
calories ≈ distance_km × body_weight_kg × 1.0
```

The usual rule of thumb for running and brisk walking (about 1 kcal per kg
per km). Weight comes from the profile; 70 kg if it's missing or outside
20 to 300 kg. Shown as an estimate everywhere. Code: `services/runMath.ts`
(`caloriesFor`), which also holds distance, pace, XP (1 per 10 m) and the
display formats, so the run screen, the summary and the saved run agree.

### 6.8 Saved runs and the study log

A finished run is a **saved run** when it passes `keepCheck` (`services/runMath.ts`):

```
keep = meters ≥ 50  AND  seconds ≥ 120  AND  GPS fixes ≥ 10
       AND  counted distance ÷ distance moved ≥ 0.5
```

Saved runs are kept automatically (the user can discard one). Each one's
one-minute segments are cut with `segmentRun`, exactly as the AEDFM cuts them,
and sent with the model's prediction for the middle of each minute:

```
predicted_mps(i) = P(t_mid,i)          (Eq. 1, no Ghost lead)
MAPE             = mean |actual − predicted| ÷ actual × 100
```

No coordinates are sent. See `docs/STUDY_GUIDE.md`.

### 6.7 Run distance, time and pace

```
distance = sum of path segments, leaving out:
           vehicle-speed points (> 35 km/h, or > 25 km/h held for 20 s),
           stretches with too few steps (section 1.2), jumps over 100 m
           between fixes, and segments recorded while paused
time     = now − start − paused time   (read from the clock, not counted)
pace     = time / distance, shown as min:ss per km
           only for runs of 100 m or more, and only between 2:30 and 30:00 /km
```

---

## 7. Civic Contribution Score

**File:** `services/engines/CivicEngine.ts` → `calculateCivicScore()`

The primary thesis impact metric:
```
C = (XP_mission × S) + (V × CivicXP_base × B)
```

| Symbol | Meaning | Values |
|--------|---------|--------|
| `XP_mission` | distance-based XP (1 XP / 10 m) | — |
| `S` | streak multiplier | 1.0–3.0 |
| `V` | verification status | 0 / 0.5 / 1.0 |
| `CivicXP_base` | base per category | see below |
| `B` | Bayanihan buff | 1.0 / 1.5 (emergency) |

**CivicXP_base by category:**

| Category | Base |
|----------|------|
| trash | 100 |
| flooding | 150 |
| drain_blockage | 150 |
| damaged_infrastructure | 200 |
| unsafe_area | 175 |

**Design notes:**
- `V = 0.5` for partial (2/3 Vanguard) approval — partial credit, not zero.
- `XP_mission` is distance-only (not time) → slow walkers earn equal credit per meter.

### 7.1 Aggregate LGU Metrics

| Metric | Formula |
|--------|---------|
| Zone Civic Index (ZCI) | Σ C scores for all missions in a barangay zone |
| Disaster Response Velocity (DRV) | avg(time from Emergency activation → first verified Recovery Quest) |
| Community Coverage Rate (CCR) | % of zone users completing ≥1 Civic Quest during emergency |

---

## 8. Tuning Constants Reference

### GPS (`useLocationEngine.ts`)
| Constant | Value | Purpose |
|----------|-------|---------|
| `DISPLAY_ACCURACY_M` | 50 m | Max accuracy to show location on map |
| `ACCURACY_GATE_M` | 20 m | Max accuracy to record into run path |
| `JITTER_THRESHOLD` | 2.5 m | Min movement to register |
| `TELEPORT_THRESHOLD` | 100 m | Max plausible jump |
| `MAX_HUMAN_SPEED_MPS` | 12.5 m/s | Outlier speed rejection |
| `VELOCITY_CAP` | 35 km/h | Vehicle detection |
| `GPS_HEADING_MIN_SPEED` | 2 m/s | GPS course vs magnetometer |

### Running checks (`services/tracker/motionCheck.ts`)
| Constant | Value | Purpose |
|----------|-------|---------|
| `MOTION_WINDOW_MS` | 30 s | How far back the checks look |
| `MIN_STEPS_PER_M` | 0.25 | Fewer steps per metre is not running |
| `STEP_CHECK_MIN_M` / `STEP_CHECK_MIN_MS` | 40 m / 15 s | Least data before judging steps |
| `MAX_SUSTAINED_KMH` / `SUSTAINED_MIN_MS` | 25 km/h / 20 s | Sustained speed that is a vehicle |

### Adaptive Ghost (`AdaptiveGhostEngine.ts`)
| Constant | Value |
|----------|-------|
| `SEGMENT_DURATION_S` | 60 s |
| `MIN_RUNS_FOR_MODEL` | 3 |
| `ROLLING_WINDOW_DAYS` | 28 |
| `RECENCY_DECAY_ALPHA` | 0.15 |
| `LEARNING_RATE` | 0.1 |
| `MIN_LAMBDA` / `MAX_LAMBDA` | 0.001 / 0.05 |
| `DEFAULT_T_FATIGUE` | 600 s |
| `GHOST_AHEAD_FACTOR` | 0.02 |

### Civic (`CivicEngine.ts` / SQL)
| Constant | Value |
|----------|-------|
| `EPSILON_METERS` | 25 m |
| `MIN_REPORTS` | 3 |
| `TIME_WINDOW_HOURS` | 72 h |

### Resonance (`ResonanceSystem.ts`)
| Constant | Value |
|----------|-------|
| `SCOUT_THRESHOLD` | 0.6 |
| `VANGUARD_THRESHOLD` | 0.3 |
| `SUPPRESSION_THRESHOLD` | 0.2 |
| `COOLDOWN_SPEED_RATIO` | 0.5 |
| `COOLDOWN_MIN_DISTANCE` | 1000 m |

---

*This document should be updated whenever a formula or constant changes.
Since `supabase/15_server_rewards.sql`, XP, Gems, calories, streak and quest progress for a run are worked out on the server by `finish_run()`, using the numbers in `karela_reward_rules()`. The formulas above describe the app's own math (`services/runMath.ts`, `gemSystem.ts`, `QuestEngine.ts`); the server function must match them, and the SQL is the one that pays.
Last updated: October 15, 2026 (server-paid rewards noted).*
