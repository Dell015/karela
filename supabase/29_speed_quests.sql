-- ============================================================
-- KARELA SUPABASE - 29: speed quests count only fast-enough runs (QA M4)
-- Run after 28_signup_consent.sql.
--
-- Before: a speed quest ("Keep 7 km/h over 2 km", 20% more XP) gained the km
-- of every run, so a slow walk finished it. Now each speed quest has a
-- target pace, and only runs at or above it add their km.
--   - missions.target_speed_kmh: set when the quest is made, kept between 4
--     and 20 km/h by the insert trigger (default 6). Other types: none.
--   - finish_run: a speed quest gains the run's km only if the run's average
--     speed (counted metres / seconds) reaches the target. Speed quests made
--     before this have no target and keep the old behaviour.
-- Everything else in finish_run is unchanged.
-- Safe to run more than once.
-- ============================================================

ALTER TABLE public.missions ADD COLUMN IF NOT EXISTS target_speed_kmh numeric
  CHECK (target_speed_kmh IS NULL OR target_speed_kmh BETWEEN 4 AND 20);

CREATE OR REPLACE FUNCTION public.karela_on_mission_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE
  v_rules jsonb := public.karela_reward_rules();
  v_stats jsonb;
  v_day   jsonb;
  v_since timestamptz;
  v_count integer;
  v_today date := public.karela_today();
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN RETURN NEW; END IF;

  SELECT stats INTO v_stats FROM public.profiles WHERE id = NEW.user_id;
  NEW.current_value := 0;
  NEW.status := 'active';
  NEW.created_at := now();
  NEW.frequency := COALESCE(NEW.frequency, 'daily');
  IF NEW.frequency NOT IN ('daily', 'weekly', 'monthly', 'limited') THEN NEW.frequency := 'daily'; END IF;

  IF NEW.onboarding_day IS NOT NULL THEN
    IF NEW.onboarding_day <> COALESCE((v_stats ->> 'onboarding_day_completed')::int, 0) + 1
       OR NEW.onboarding_day > jsonb_array_length(v_rules -> 'onboarding') THEN
      RAISE EXCEPTION 'That first-week quest isn''t next.';
    END IF;
    v_day := v_rules -> 'onboarding' -> (NEW.onboarding_day - 1);
    NEW.target_value := (v_day ->> 'target')::numeric;
    NEW.type := v_day ->> 'type';
    NEW.xp_reward := (v_day ->> 'xp')::int;
    NEW.frequency := 'daily';
  ELSE
    NEW.xp_reward := LEAST(GREATEST(COALESCE(NEW.xp_reward, 0), 0),
                           public.karela_quest_xp_cap(NEW.frequency, COALESCE((v_stats ->> 'level')::int, 1)));
    NEW.target_value := GREATEST(COALESCE(NEW.target_value, 0),
                                 COALESCE((v_rules -> 'quest_min_target' ->> NEW.type)::numeric, 1));
  END IF;

  -- Speed quests need a pace: 4 to 20 km/h, 6 if none was sent (29_).
  IF NEW.type = 'speed' THEN
    NEW.target_speed_kmh := round(LEAST(GREATEST(COALESCE(NEW.target_speed_kmh, 6), 4), 20), 1);
  ELSE
    NEW.target_speed_kmh := NULL;
  END IF;

  v_since := (CASE NEW.frequency
    WHEN 'weekly'  THEN date_trunc('week', v_today::timestamp)
    WHEN 'monthly' THEN date_trunc('month', v_today::timestamp)
    ELSE v_today::timestamp
  END) AT TIME ZONE 'Asia/Manila';
  SELECT count(*) INTO v_count FROM public.missions
  WHERE user_id = NEW.user_id AND frequency = NEW.frequency AND created_at >= v_since;
  IF v_count >= COALESCE((v_rules -> 'quest_max_new' ->> NEW.frequency)::int, 2) THEN
    RAISE EXCEPTION 'You already have enough % quests for now.', NEW.frequency;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.finish_run(p_id uuid, p_meters numeric, p_seconds numeric,
  p_calories numeric DEFAULT NULL::numeric, p_xp integer DEFAULT NULL::integer,
  p_finished_at timestamp with time zone DEFAULT NULL::timestamp with time zone,
  p_sectors_won integer DEFAULT NULL::integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_rules   jsonb := public.karela_reward_rules();
  v_lim     jsonb := public.karela_run_limits();
  v_at      timestamptz := least(COALESCE(p_finished_at, now()), now());
  v_day     date;
  v_seconds numeric;
  v_meters  numeric;
  v_paid_m  numeric;
  v_today_n integer;
  v_today_m numeric;
  v_km      numeric;
  v_paid_km numeric;
  v_kmh     numeric;
  v_weight  numeric;
  v_kcal    integer;
  v_xp      integer := 0;
  v_gems    integer := 0;
  v_sectors integer := 0;
  v_note    text := 'paid';
  v_stats   jsonb;
  inserted  int;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in to save your run.'; END IF;
  IF p_id IS NULL THEN RAISE EXCEPTION 'This run has no id. Update the app and try again.'; END IF;
  IF p_meters IS NULL OR p_meters < 0 OR p_seconds IS NULL OR p_seconds < 0 THEN
    RAISE EXCEPTION 'This run has impossible numbers, so it wasn''t saved.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.run_history WHERE id = p_id) THEN
    RETURN jsonb_build_object('saved', false);
  END IF;

  IF p_seconds > (v_lim ->> 'max_seconds')::numeric OR p_meters > (v_lim ->> 'max_meters')::numeric THEN
    RETURN jsonb_build_object('saved', false, 'reason', 'too_long');
  END IF;
  IF v_at < now() - make_interval(days => (v_lim ->> 'max_age_days')::int) THEN
    RETURN jsonb_build_object('saved', false, 'reason', 'too_old');
  END IF;

  v_seconds := floor(p_seconds);
  v_meters := floor(least(p_meters, v_seconds * (v_rules ->> 'max_run_kmh')::numeric / 3.6));
  v_km := round(v_meters / 1000.0, 2);
  v_kmh := CASE WHEN v_seconds > 0 THEN v_meters / v_seconds * 3.6 ELSE 0 END;
  v_day := (v_at AT TIME ZONE 'Asia/Manila')::date;

  SELECT stats INTO v_stats FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile not found'; END IF;

  SELECT count(*), COALESCE(sum(distance_meters), 0) INTO v_today_n, v_today_m
  FROM public.run_history
  WHERE user_id = v_uid AND (completed_at AT TIME ZONE 'Asia/Manila')::date = v_day;

  IF v_today_n >= (v_lim ->> 'paid_runs_per_day')::int THEN
    v_paid_m := 0;
    v_note := 'daily_run_limit';
  ELSE
    v_paid_m := greatest(0, least(v_meters, (v_lim ->> 'paid_meters_per_day')::numeric - v_today_m));
    IF v_paid_m < v_meters THEN v_note := 'daily_distance_limit'; END IF;
  END IF;
  v_paid_km := round(v_paid_m / 1000.0, 2);

  v_weight := (v_stats ->> 'weight')::numeric;
  IF v_weight IS NULL OR v_weight < 20 OR v_weight > 300 THEN
    v_weight := (v_rules ->> 'default_weight_kg')::numeric;
  END IF;
  v_kcal := round(v_meters / 1000.0 * v_weight);

  INSERT INTO public.run_history (id, user_id, distance_meters, duration_seconds, calories, xp_earned, completed_at)
  VALUES (p_id, v_uid, v_meters, v_seconds, v_kcal, 0, v_at)
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS inserted = ROW_COUNT;
  IF inserted = 0 THEN
    RETURN jsonb_build_object('saved', false);
  END IF;

  UPDATE public.profiles
  SET stats = stats || jsonb_build_object(
    'total_distance_km', COALESCE((stats ->> 'total_distance_km')::numeric, 0) + v_km,
    'total_calories_burned', COALESCE((stats ->> 'total_calories_burned')::numeric, 0) + v_kcal,
    'last_active_date', to_jsonb(GREATEST(
      COALESCE(public.karela_try_timestamptz(stats ->> 'last_active_date'), v_at), v_at))
  )
  WHERE id = v_uid;

  PERFORM public.settle_streak();

  IF v_paid_m > 0 THEN
    v_xp := public.karela_boosted_xp(v_uid, floor(v_paid_m / (v_rules ->> 'meters_per_xp')::numeric));
    v_sectors := least(
      greatest(COALESCE(p_sectors_won, 0), 0),
      floor(v_paid_m / (v_rules ->> 'sector_meters')::numeric)::int);
    v_gems := public.karela_boosted_gems(v_sectors * (v_rules ->> 'sector_gems')::numeric);
    PERFORM public.karela_award(v_uid, v_xp, v_gems);
    UPDATE public.run_history SET xp_earned = v_xp WHERE id = p_id;

    -- Speed quests gain km only from runs at or above their pace (29_).
    UPDATE public.missions
    SET current_value = round(COALESCE(current_value, 0)
          + CASE WHEN type = 'streak' THEN 1 ELSE v_paid_km END, 2)
    WHERE user_id = v_uid AND status = 'active' AND type IN ('distance', 'speed', 'streak')
      AND (type <> 'speed' OR target_speed_kmh IS NULL OR v_kmh >= target_speed_kmh);
  END IF;

  RETURN jsonb_build_object(
    'saved', true,
    'meters', v_meters,
    'calories', v_kcal,
    'xp', v_xp,
    'gems', v_gems,
    'sectors_won', v_sectors,
    'note', v_note,
    'streak', (SELECT (stats ->> 'streak')::int FROM public.profiles WHERE id = v_uid)
  );
END;
$$;
