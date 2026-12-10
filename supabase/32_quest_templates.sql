-- ============================================================
-- KARELA SUPABASE - 32: personal quests from templates (docs/MISSION_DESIGN.md)
-- Run after 31_leadership_cooldown.sql.
--
-- Replaces the daily Gemini quest. The server picks a written template and
-- sizes it for the user; no AI call, no cost per user per day.
--
--   Daily    simple, short, easy to finish: just get moving.
--   Weekly   picked by situation: coming back after 3+ quiet days, almost at a
--            streak milestone, or (otherwise) a push a little past their week.
--   Monthly  real improvement: distance (about +10% on last month), pace, or
--            consistency, from the user's own trend.
--
-- Sizing ("capacity"): the user's last 4 weeks of runs (km per session,
-- average speed, active days). With fewer than 3 runs, a gentle start from
-- age and BMI. Then the user's difficulty (profiles.settings.quest_difficulty:
-- easy 0.7, normal 1, hard 1.25, surprise random 0.7-1.25 with +10% XP), and
-- their health limits (health_limits), which always win:
--   walking_only, low_impact   no pace quests, speed capped at 6 km/h
--   short_sessions             a session-sized target fits in 15 minutes
--   heat_sensitive             cool-hours wording on daily quests
--   doctor_limit, see_doctor   difficulty at most Easy, no pace quests
-- Weekly targets grow at most about 10% over the user's own week.
--
-- Health limits are health data (RA 10173): own row only, no one else can read
-- them, deleted with the account. Only limits are kept, never conditions.
-- Safe to run more than once.
-- ============================================================

-- ---------- Health limits (own row only) ----------
CREATE TABLE IF NOT EXISTS public.health_limits (
  user_id        uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  walking_only   boolean NOT NULL DEFAULT false,
  low_impact     boolean NOT NULL DEFAULT false,
  short_sessions boolean NOT NULL DEFAULT false,
  heat_sensitive boolean NOT NULL DEFAULT false,
  doctor_limit   boolean NOT NULL DEFAULT false,
  -- "yes" to the readiness question: start gently and suggest a doctor.
  see_doctor     boolean NOT NULL DEFAULT false,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.health_limits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS health_limits_own ON public.health_limits;
CREATE POLICY health_limits_own ON public.health_limits
  FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
REVOKE ALL ON public.health_limits FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.health_limits TO authenticated;

-- ---------- Templates ----------
ALTER TABLE public.missions ADD COLUMN IF NOT EXISTS template_id text;

CREATE TABLE IF NOT EXISTS public.quest_templates (
  id        text PRIMARY KEY,
  period    text NOT NULL CHECK (period IN ('daily', 'weekly', 'monthly')),
  situation text NOT NULL DEFAULT 'any',   -- weekly: comeback | almost | push; monthly: distance | speed | consistency
  type      text NOT NULL CHECK (type IN ('distance', 'speed', 'streak', 'civic')),
  title     text NOT NULL,
  body      text NOT NULL,                 -- blanks: {km} {kmh} {n} {days}
  gentle_ok boolean NOT NULL DEFAULT true, -- allowed with walking-only, low-impact or doctor limits
  cool_hours boolean NOT NULL DEFAULT false, -- daily wording for heat-sensitive users
  active    boolean NOT NULL DEFAULT true
);
ALTER TABLE public.quest_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.quest_templates FROM anon, authenticated;

INSERT INTO public.quest_templates (id, period, situation, type, title, body, gentle_ok, cool_hours) VALUES
  -- Daily: small, any pace, walking counts.
  ('d_easy',      'daily', 'any', 'distance', 'Easy movement',      'Get {km} km in today. Walking counts.', true, false),
  ('d_errand',    'daily', 'any', 'distance', 'Make the trip count', 'Walk your next errand and log {km} km on the way.', true, false),
  ('d_steady',    'daily', 'any', 'distance', 'Steady does it',     '{km} km at whatever pace feels comfortable.', true, false),
  ('d_explore',   'daily', 'any', 'distance', 'New street',         '{km} km, and take one street you don''t usually use.', true, false),
  ('d_morning',   'daily', 'any', 'distance', 'Early start',        '{km} km before the day heats up. Before 8 AM is best.', true, true),
  ('d_evening',   'daily', 'any', 'distance', 'Cool evening walk',  '{km} km after 5 PM, when it''s cooler.', true, true),
  ('d_civic',     'daily', 'any', 'civic',    'Eyes on the street', 'Check or report one hazard on your way today.', true, false),
  ('d_show_up',   'daily', 'comeback', 'streak', 'Just show up',    'Any walk or run today. Short is fine.', true, false),
  -- Weekly, by situation.
  ('w_back_1',    'weekly', 'comeback', 'streak', 'Welcome back',    'Get out {n} times this week. Short ones count.', true, false),
  ('w_back_2',    'weekly', 'comeback', 'streak', 'Back on track',   '{n} walks or runs this week, any length.', true, false),
  ('w_almost',    'weekly', 'almost',   'streak', 'Almost there',    '{n} more active days and your streak reaches {days}.', true, false),
  ('w_push_1',    'weekly', 'push',     'distance', 'Go a little further', '{km} km this week, a bit more than your usual.', true, false),
  ('w_push_2',    'weekly', 'push',     'distance', 'Stretch week',  'Cover {km} km by Sunday.', true, false),
  ('w_push_pace', 'weekly', 'push',     'speed',  'Pick up the pace', '{km} km this week from runs at {kmh} km/h or faster.', false, false),
  -- Monthly, improvement.
  ('m_distance',  'monthly', 'distance',    'distance', 'This month''s distance', '{km} km this month, about 10% more than last month.', true, false),
  ('m_pace',      'monthly', 'speed',       'speed',    'Faster by month''s end', '{km} km this month from runs at {kmh} km/h or faster.', false, false),
  ('m_habit',     'monthly', 'consistency', 'streak',   'Make it a habit',       'Move on {n} occasions this month.', true, false)
ON CONFLICT (id) DO UPDATE SET
  period = EXCLUDED.period, situation = EXCLUDED.situation, type = EXCLUDED.type,
  title = EXCLUDED.title, body = EXCLUDED.body, gentle_ok = EXCLUDED.gentle_ok, cool_hours = EXCLUDED.cool_hours;

-- ---------- Picking one template ----------
-- Random among the eligible ones, avoiding any used in the last 7 days when
-- there is another choice.
CREATE OR REPLACE FUNCTION public.karela_pick_template(
  p_user uuid, p_period text, p_situation text, p_gentle boolean, p_cool boolean, p_types text[] DEFAULT NULL)
RETURNS public.quest_templates
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT t.* FROM public.quest_templates t
  WHERE t.active AND t.period = p_period
    AND (p_situation IS NULL OR t.situation = p_situation)
    AND (NOT p_gentle OR t.gentle_ok)
    AND (p_cool OR NOT t.cool_hours)
    AND (p_types IS NULL OR t.type = ANY (p_types))
  ORDER BY
    EXISTS (SELECT 1 FROM public.missions m WHERE m.user_id = p_user AND m.template_id = t.id
            AND m.created_at > now() - interval '7 days'),
    (p_cool AND t.cool_hours) DESC,
    random()
  LIMIT 1
$$;

-- ---------- The generator ----------
CREATE OR REPLACE FUNCTION public.generate_my_quests()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_uid     uuid := public.karela_require_user();
  v_rules   jsonb := public.karela_reward_rules();
  v_today   date := public.karela_today();
  v_stats   jsonb;
  v_set     jsonb;
  h         public.health_limits;
  v_level   int;
  v_age     numeric;
  v_bmi     numeric;
  -- the user's last 4 weeks
  v_runs    int;
  v_km_avg  numeric;   -- km per session
  v_km_28   numeric;   -- km in 28 days
  v_km_30   numeric;   -- km in the last 30 days
  v_days_30 int;       -- active days in the last 30 days
  v_kmh     numeric;
  v_quiet   int;       -- days since the last run (999 = never)
  v_streak  int;
  -- sizing
  v_diff    text;
  v_f       numeric;
  v_xp_bonus numeric := 1;
  v_gentle  boolean;
  v_cool    boolean;
  v_km_cap  numeric := NULL;
  -- per quest
  t         public.quest_templates;
  v_target  numeric;
  v_kmh_q   numeric;
  v_n       int;
  v_days    int;
  v_body    text;
  v_xp      int;
  v_made    jsonb := '[]'::jsonb;
  v_period  text;
  v_since   timestamptz;
  v_sit     text;
  v_mult    numeric;
BEGIN
  SELECT stats, settings INTO v_stats, v_set FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile not found'; END IF;
  -- First-week quests come first (15_); regular quests start after day 7.
  IF COALESCE((v_stats ->> 'onboarding_day_completed')::int, 0) < jsonb_array_length(v_rules -> 'onboarding') THEN
    RETURN jsonb_build_object('made', v_made, 'note', 'first_week');
  END IF;

  SELECT * INTO h FROM public.health_limits WHERE user_id = v_uid;
  v_level := COALESCE((v_stats ->> 'level')::int, 1);
  v_age := NULLIF(v_stats ->> 'age', '')::numeric;
  v_bmi := NULLIF(v_stats ->> 'bmi', '')::numeric;

  SELECT count(*), COALESCE(avg(distance_meters), 0) / 1000.0, COALESCE(sum(distance_meters), 0) / 1000.0,
         CASE WHEN sum(duration_seconds) > 0 THEN sum(distance_meters) / sum(duration_seconds) * 3.6 END
  INTO v_runs, v_km_avg, v_km_28, v_kmh
  FROM public.run_history
  WHERE user_id = v_uid AND completed_at > now() - interval '28 days' AND distance_meters >= 200;

  SELECT COALESCE(sum(distance_meters), 0) / 1000.0, count(DISTINCT (completed_at AT TIME ZONE 'Asia/Manila')::date)
  INTO v_km_30, v_days_30
  FROM public.run_history
  WHERE user_id = v_uid AND completed_at > now() - interval '30 days' AND distance_meters >= 200;

  SELECT COALESCE(v_today - max((completed_at AT TIME ZONE 'Asia/Manila')::date), 999)
  INTO v_quiet FROM public.run_history WHERE user_id = v_uid;
  v_streak := COALESCE(public.karela_current_streak(v_uid), 0);

  -- Gentle start before there is history (3 runs).
  IF v_runs < 3 THEN
    v_km_avg := CASE WHEN COALESCE(v_age, 0) >= 50 OR COALESCE(v_bmi, 0) >= 30 THEN 1.0 ELSE 1.5 END
                + least(v_level - 1, 10) * 0.1;
    v_kmh := 5;
  END IF;
  v_kmh := least(greatest(COALESCE(v_kmh, 5), 4), 20);

  -- Difficulty, then health limits (limits always win).
  v_diff := COALESCE(v_set ->> 'quest_difficulty', 'normal');
  v_f := CASE v_diff WHEN 'easy' THEN 0.7 WHEN 'hard' THEN 1.25
                     WHEN 'surprise' THEN 0.7 + random() * 0.55 ELSE 1 END;
  IF v_diff = 'surprise' THEN v_xp_bonus := 1.1; END IF;
  v_gentle := COALESCE(h.walking_only OR h.low_impact OR h.doctor_limit OR h.see_doctor, false);
  v_cool := COALESCE(h.heat_sensitive, false);
  IF COALESCE(h.walking_only OR h.low_impact, false) THEN v_kmh := least(v_kmh, 6); END IF;
  IF COALESCE(h.doctor_limit OR h.see_doctor, false) THEN v_f := least(v_f, 0.7); v_xp_bonus := 1; END IF;
  IF COALESCE(h.short_sessions, false) THEN v_km_cap := round(v_kmh * 15 / 60.0, 1); END IF;

  FOREACH v_period IN ARRAY ARRAY['daily', 'weekly', 'monthly'] LOOP
    v_since := (CASE v_period
      WHEN 'weekly'  THEN date_trunc('week', v_today::timestamp)
      WHEN 'monthly' THEN date_trunc('month', v_today::timestamp)
      ELSE v_today::timestamp END) AT TIME ZONE 'Asia/Manila';
    CONTINUE WHEN EXISTS (
      SELECT 1 FROM public.missions
      WHERE user_id = v_uid AND frequency = v_period AND onboarding_day IS NULL AND created_at >= v_since);

    v_n := NULL; v_days := NULL; v_kmh_q := NULL; v_target := NULL; t := NULL;

    IF v_period = 'daily' THEN
      v_sit := CASE WHEN v_quiet BETWEEN 2 AND 998 THEN 'comeback' ELSE 'any' END;
      t := public.karela_pick_template(v_uid, 'daily', v_sit, v_gentle, v_cool);
      IF t.id IS NULL THEN t := public.karela_pick_template(v_uid, 'daily', 'any', v_gentle, v_cool); END IF;
      IF t.type = 'distance' THEN
        v_target := greatest(0.5, round(v_km_avg * 0.6 * v_f, 1));
        IF v_km_cap IS NOT NULL THEN v_target := least(v_target, greatest(0.5, v_km_cap)); END IF;
      ELSE
        v_target := 1;
      END IF;

    ELSIF v_period = 'weekly' THEN
      -- Situation: coming back, almost at a milestone, or a push.
      v_days := (SELECT m FROM unnest(ARRAY[7, 14, 30, 60, 100]) m WHERE m > v_streak ORDER BY m LIMIT 1);
      v_sit := CASE
        WHEN v_quiet >= 3 THEN 'comeback'
        WHEN v_days IS NOT NULL AND v_days - v_streak BETWEEN 1 AND 3 THEN 'almost'
        ELSE 'push' END;
      t := public.karela_pick_template(v_uid, 'weekly', v_sit, v_gentle, false);
      IF t.id IS NULL THEN t := public.karela_pick_template(v_uid, 'weekly', 'push', v_gentle, false); END IF;
      IF v_sit = 'comeback' THEN
        v_target := CASE WHEN v_f < 1 THEN 2 ELSE 3 END;
        v_n := v_target;
      ELSIF v_sit = 'almost' THEN
        v_target := v_days - v_streak;
        v_n := v_target;
      ELSIF t.type = 'speed' THEN
        v_kmh_q := round(least(20, greatest(4, v_kmh * (0.97 + 0.06 * v_f))), 1);
        v_target := greatest(1, round(v_km_avg * 1.5 * v_f, 1));
      ELSE
        -- About the user's usual week, at most ~10% more than it.
        v_target := round(least(
          greatest(v_km_28 / 4.0, v_km_avg * 2) * 1.05 * v_f,
          greatest(v_km_28 / 4.0 * 1.10, v_km_avg * 3)), 1);
        v_target := greatest(v_target, 1);
      END IF;

    ELSE -- monthly
      v_sit := CASE
        WHEN v_runs < 3 THEN 'consistency'
        WHEN extract(month FROM v_today)::int % 3 = 0 THEN 'distance'
        WHEN extract(month FROM v_today)::int % 3 = 1 AND NOT v_gentle THEN 'speed'
        ELSE 'consistency' END;
      t := public.karela_pick_template(v_uid, 'monthly', v_sit, v_gentle, false);
      IF t.id IS NULL THEN t := public.karela_pick_template(v_uid, 'monthly', 'consistency', v_gentle, false); END IF;
      IF t.type = 'distance' THEN
        v_target := round(greatest(v_km_30 * 1.10, v_km_avg * 8) * least(v_f, 1.1), 1);
      ELSIF t.type = 'speed' THEN
        v_kmh_q := round(least(20, greatest(4, v_kmh * 1.03)), 1);
        v_target := round(least(15, greatest(3, v_km_avg * 4 * v_f)), 1);
      ELSE
        v_target := least(25, greatest(6, round((v_days_30 + 2) * v_f)));
        v_n := v_target;
      END IF;
    END IF;

    CONTINUE WHEN t.id IS NULL;

    v_body := replace(replace(replace(replace(t.body,
      '{km}', trim(to_char(v_target, 'FM999990.0'))),
      '{kmh}', COALESCE(trim(to_char(v_kmh_q, 'FM990.0')), '')),
      '{n}', COALESCE(v_n::text, '')),
      '{days}', COALESCE(v_days::text, ''));

    v_mult := CASE t.type WHEN 'speed' THEN 1.2 WHEN 'civic' THEN 1.3 ELSE 1 END;
    v_xp := least(
      floor((v_rules -> 'quest_base_xp' ->> v_period)::numeric
            * (1 + greatest(v_level - 1, 0) * (v_rules ->> 'quest_xp_per_level')::numeric)
            * v_mult * v_xp_bonus * CASE WHEN v_period = 'daily' THEN 0.6 ELSE 1 END)::int,
      public.karela_quest_xp_cap(v_period, v_level));

    INSERT INTO public.missions (user_id, title, description, target_value, current_value, xp_reward,
      status, category, frequency, type, created_at_key, created_at, target_speed_kmh, template_id)
    VALUES (v_uid, t.title, v_body, v_target, 0, v_xp, 'active', 'solo', v_period, t.type,
      to_char(v_today, 'YYYY-MM-DD'), now(), v_kmh_q, t.id);
    v_made := v_made || jsonb_build_object('period', v_period, 'template', t.id, 'target', v_target);
  END LOOP;

  RETURN jsonb_build_object('made', v_made, 'difficulty', v_diff);
END;
$$;

REVOKE ALL ON FUNCTION public.karela_pick_template(uuid, text, text, boolean, boolean, text[]),
  public.generate_my_quests() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.karela_pick_template(uuid, text, text, boolean, boolean, text[]) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.generate_my_quests() TO authenticated;
