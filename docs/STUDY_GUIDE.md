# Running the RQ1 study

How the research team enrolls participants, checks the data, and pulls the
numbers the paper needs. Everything here runs in the Supabase dashboard of the
**karela** app project: SQL Editor, signed in as the project owner. The tables
are closed to app users, so only the team can read them.

What is stored (supabase/24_study_log.sql), with no GPS coordinates:

| Table | One row per | Holds |
| --- | --- | --- |
| `study_participants` | enrolled participant | arm (`adaptive` or `static`), start date (day 1 of week 1) |
| `study_runs` | run started | when it started, whether it was kept (a saved run), which Ghost it was run against |
| `run_segments` | minute of a saved run | actual pace, and the pace the AEDFM predicted (null before there is a model) |

Distance and duration of each saved run are in `run_history`. GPS routes stay
on the participants' phones and are never uploaded.

## 1. Before the study

1. Run migrations up to `24_study_log.sql` (check `supabase/APPLIED.md`).
2. Install the release build on each participant's phone (Android: EAS build;
   iPhone: TestFlight). Expo Go is not enough for six weeks.
3. Each participant makes an account in the app, then tells you the email
   they signed up with.

## 2. Enrolling a participant

Assign the arm from your computer-generated random sequence, then:

```sql
INSERT INTO public.study_participants (user_id, arm, start_date)
SELECT id, 'adaptive', DATE '2027-01-11'      -- arm and day 1 of week 1
FROM auth.users WHERE email = 'participant@example.com';
```

- `static` = control: static Ghost for all six weeks.
- `adaptive` = experimental: static Ghost for days 1 to 14, then the usual
  rules from day 15 (adaptive Ghost once they have 3 saved runs).
- The app checks this when it opens and when it comes back to the front. It
  never shows the arm; enrolled participants only see "You're taking part"
  in Settings.

Fix a mistake: `UPDATE public.study_participants SET arm = 'static' WHERE user_id = '...';`

List everyone: `SELECT p.*, u.email FROM public.study_participants p JOIN auth.users u ON u.id = p.user_id ORDER BY arm;`

## 3. While the study runs

Runs logged per participant so far (catch anyone who stopped early):

```sql
SELECT u.email, p.arm, count(sr.*) AS started, count(sr.kept_at) AS saved, max(sr.started_at) AS last_run
FROM public.study_participants p
JOIN auth.users u ON u.id = p.user_id
LEFT JOIN public.study_runs sr ON sr.user_id = p.user_id
GROUP BY 1, 2 ORDER BY last_run NULLS FIRST;
```

A phone that was offline sends its runs when it next opens Karela with a
connection, so counts can catch up a few days late.

## 4. The numbers for the paper

Study week = days since the participant's start date, in Manila time:
week 1 is days 1 to 7. Baseline = weeks 1 and 2; comparison = weeks 3 to 6.

### Weekly session frequency, started runs and route completion rate

```sql
WITH weeks AS (
  SELECT p.user_id, p.arm, w AS week
  FROM public.study_participants p, generate_series(1, 6) w
), runs AS (
  SELECT sr.*, p.arm,
         ((sr.started_at AT TIME ZONE 'Asia/Manila')::date - p.start_date) / 7 + 1 AS week
  FROM public.study_runs sr JOIN public.study_participants p ON p.user_id = sr.user_id
)
SELECT w.user_id, w.arm, w.week,
       count(r.run_id) FILTER (WHERE r.kept_at IS NOT NULL) AS saved_runs,     -- session frequency
       count(r.run_id) AS started_runs,
       round(count(r.run_id) FILTER (WHERE r.kept_at IS NOT NULL)::numeric
             / NULLIF(count(r.run_id), 0), 3) AS completion_rate
FROM weeks w
LEFT JOIN runs r ON r.user_id = w.user_id AND r.week = w.week
GROUP BY 1, 2, 3 ORDER BY 1, 3;
```

### Average session duration (minutes) per week

```sql
SELECT p.user_id, p.arm,
       ((sr.started_at AT TIME ZONE 'Asia/Manila')::date - p.start_date) / 7 + 1 AS week,
       round(avg(h.duration_seconds) / 60.0, 2) AS avg_minutes
FROM public.study_runs sr
JOIN public.study_participants p ON p.user_id = sr.user_id
JOIN public.run_history h ON h.id = sr.run_id
WHERE sr.kept_at IS NOT NULL
GROUP BY 1, 2, 3 ORDER BY 1, 3;
```

### Dropout (no saved run in weeks 5 and 6)

```sql
SELECT p.user_id, p.arm,
       NOT EXISTS (
         SELECT 1 FROM public.study_runs sr
         WHERE sr.user_id = p.user_id AND sr.kept_at IS NOT NULL
           AND (sr.started_at AT TIME ZONE 'Asia/Manila')::date - p.start_date BETWEEN 28 AND 41
       ) AS dropped_out
FROM public.study_participants p;
```

Add participants who withdrew by hand.

### Who got the adaptive Ghost, and from when

```sql
SELECT p.user_id, min(sr.started_at) AS first_adaptive_run,
       ((min(sr.started_at) AT TIME ZONE 'Asia/Manila')::date - p.start_date) / 7 + 1 AS from_week
FROM public.study_participants p
LEFT JOIN public.study_runs sr ON sr.user_id = p.user_id AND sr.ghost_type = 'adaptive'
WHERE p.arm = 'adaptive'
GROUP BY p.user_id, p.start_date;
```

A null `first_adaptive_run` means that participant never ran against the
adaptive Ghost (fewer than 3 saved runs, or the Ghost was off).

### MAPE of the AEDFM (experimental group)

MAPE = mean of |actual − predicted| ÷ actual over every one-minute segment,
×100. Segments with no prediction (no model yet) or no movement are left out.

```sql
SELECT p.user_id,
       count(*) AS segments,
       round(100 * avg(abs(s.actual_mps - s.predicted_mps) / s.actual_mps), 2) AS mape_percent
FROM public.run_segments s
JOIN public.study_runs sr ON sr.run_id = s.run_id
JOIN public.study_participants p ON p.user_id = sr.user_id
WHERE p.arm = 'adaptive' AND sr.ghost_type = 'adaptive'
  AND s.predicted_mps IS NOT NULL AND s.actual_mps > 0
GROUP BY p.user_id;
```

Remove the `GROUP BY` (and `p.user_id,`) for one MAPE for the whole group.

### MAPE by number of saved runs (is 3 runs enough?)

```sql
WITH kept AS (
  SELECT sr.run_id, sr.user_id,
         row_number() OVER (PARTITION BY sr.user_id ORDER BY sr.started_at) AS nth_saved_run
  FROM public.study_runs sr WHERE sr.kept_at IS NOT NULL
)
SELECT k.nth_saved_run,
       round(100 * avg(abs(s.actual_mps - s.predicted_mps) / s.actual_mps), 2) AS mape_percent,
       count(DISTINCT k.user_id) AS participants
FROM kept k
JOIN public.run_segments s ON s.run_id = k.run_id
JOIN public.study_participants p ON p.user_id = k.user_id AND p.arm = 'adaptive'
WHERE s.predicted_mps IS NOT NULL AND s.actual_mps > 0
GROUP BY 1 ORDER BY 1;
```

Export any result with the download button in the SQL Editor (CSV) for the
ANCOVA and other tests.

## 5. After the study

When the analysis is done and the results are approved (ethics section of the
paper), delete the study data:

```sql
DELETE FROM public.run_segments;
DELETE FROM public.study_runs;
DELETE FROM public.study_participants;
```

Participants' Ghost history on their phones is not affected.

## Limits to keep in mind

- A run's minutes are cut by the phone's clock, the same way the AEDFM cuts
  them, so a pause inside a minute is part of that minute.
- A new phone gets its Ghost history back from the server, but not the
  calibration the old phone learned; it rebuilds from the last 28 days.
- Runs finished before `24_study_log.sql` was run have no segments.
