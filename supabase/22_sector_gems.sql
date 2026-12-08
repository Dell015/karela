-- ============================================================
-- KARELA SUPABASE - 22: Sector Gems only for sectors won
-- Run after 21_civic_privacy.sql. Fixes the Gems part of QA H4.
--
-- Before: finish_run paid 5 Gems for every 500 m, ghost or no ghost.
-- Now: a sector pays only when the runner crossed its line ahead of the
-- ghost (the spec: "Beating the Ghost in a sector awards 5 Gems").
--
-- The phone counts the sectors won (services/gemSystem.ts crossSectors)
-- and sends p_sectors_won. The server can't see the ghost, so it trusts
-- that count only up to what it can check: never more than one sector per
-- 500 m of paid distance. An app that doesn't send it (older builds) gets
-- no sector Gems; XP is unchanged.
--
-- Everything else in finish_run is exactly as in 19_lock_runs.sql.
-- Safe to run more than once.
-- ============================================================

DROP FUNCTION IF EXISTS public.finish_run(uuid, numeric, numeric, numeric, integer, timestamptz);

CREATE OR REPLACE FUNCTION public.finish_run(
  p_id uuid,
  p_meters numeric,
  p_seconds numeric,
  p_calories numeric DEFAULT NULL::numeric,
  p_xp integer DEFAULT NULL::integer,
  p_finished_at timestamp with time zone DEFAULT NULL::timestamp with time zone,
  p_sectors_won integer DEFAULT NULL::integer
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  -- Already saved? Answer the same as before, so a retry is harmless.
  IF EXISTS (SELECT 1 FROM public.run_history WHERE id = p_id) THEN
    RETURN jsonb_build_object('saved', false);
  END IF;

  -- Runs that can't be real are not saved. Returning (not raising) stops
  -- the phone's outbox from retrying them forever.
  IF p_seconds > (v_lim ->> 'max_seconds')::numeric OR p_meters > (v_lim ->> 'max_meters')::numeric THEN
    RETURN jsonb_build_object('saved', false, 'reason', 'too_long');
  END IF;
  IF v_at < now() - make_interval(days => (v_lim ->> 'max_age_days')::int) THEN
    RETURN jsonb_build_object('saved', false, 'reason', 'too_old');
  END IF;

  v_seconds := floor(p_seconds);
  v_meters := floor(least(p_meters, v_seconds * (v_rules ->> 'max_run_kmh')::numeric / 3.6));
  v_km := round(v_meters / 1000.0, 2);
  v_day := (v_at AT TIME ZONE 'Asia/Manila')::date;

  SELECT stats INTO v_stats FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile not found'; END IF;

  -- What this person already ran that Manila day (counted after the profile
  -- lock, so two runs sent at once can't both slip under the limits).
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
    -- 22: only sectors won against the ghost, and never more than the paid
    -- distance holds.
    v_sectors := least(
      greatest(COALESCE(p_sectors_won, 0), 0),
      floor(v_paid_m / (v_rules ->> 'sector_meters')::numeric)::int);
    v_gems := public.karela_boosted_gems(v_sectors * (v_rules ->> 'sector_gems')::numeric);
    PERFORM public.karela_award(v_uid, v_xp, v_gems);
    UPDATE public.run_history SET xp_earned = v_xp WHERE id = p_id;

    UPDATE public.missions
    SET current_value = round(COALESCE(current_value, 0)
          + CASE WHEN type = 'streak' THEN 1 ELSE v_paid_km END, 2)
    WHERE user_id = v_uid AND status = 'active' AND type IN ('distance', 'speed', 'streak');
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
$function$;

REVOKE ALL ON FUNCTION public.finish_run(uuid, numeric, numeric, numeric, integer, timestamptz, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finish_run(uuid, numeric, numeric, numeric, integer, timestamptz, integer) TO authenticated;

-- ---------- Checks (run after) ----------
-- 1. One finish_run, with p_sectors_won:   expect 1 row ending in "p_sectors_won integer"
-- SELECT pg_get_function_arguments(oid) FROM pg_proc WHERE proname = 'finish_run';
-- 2. Not callable logged out:              expect false
-- SELECT has_function_privilege('anon', 'public.finish_run(uuid,numeric,numeric,numeric,integer,timestamptz,integer)', 'execute');
