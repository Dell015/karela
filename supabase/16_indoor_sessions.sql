-- ============================================================
-- KARELA SUPABASE - 16: Indoor workouts, paid by the server
-- DRAFT. Not run anywhere yet. Run it in the Supabase SQL Editor of the
-- APP project (never the website project), AFTER 15_server_rewards.sql.
--
-- The app records an indoor workout (gym, treadmill, home) on the phone
-- and sends it here when it is done. As with runs (14 and 15), the phone
-- never says how much XP it earned: the server works it out from the
-- type, the time and how hard it felt, so a modified app can't pay itself.
--
--   one UUID per workout   a retry is saved once and paid once
--   XP                     3 per minute, at most 60 minutes counted,
--                          scaled by effort (1 = x0.8 ... 5 = x1.2,
--                          3 = x1.0). Under 5 minutes is saved, not paid.
--   daily limit            at most 200 XP a day from indoor workouts
--   no Gems, no streak     indoor time pays XP only. It doesn't move the
--                          streak or quests until the owner decides it should.
--   distance               saved as typed by the user. It never earns anything.
--
-- Every number is in karela_indoor_rules(). Change them there.
-- Turn the feature on in the app by setting INDOOR_REWARDS = true in
-- services/indoorSession.ts once this has been run and checked.
--
-- Safe to run more than once.
-- ============================================================

CREATE OR REPLACE FUNCTION public.karela_indoor_rules()
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'xp_per_minute', 3,
    'max_minutes', 60,
    'min_minutes', 5,
    'daily_xp_cap', 200,
    'max_session_hours', 6,         -- longer than this is not believed
    'max_age_days', 7,              -- a session older than this is saved, not paid
    'types', jsonb_build_array('treadmill', 'strength', 'cardio', 'class')
  )
$$;

CREATE TABLE IF NOT EXISTS public.indoor_sessions (
  id          uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type        text NOT NULL CHECK (type IN ('treadmill', 'strength', 'cardio', 'class')),
  seconds     integer NOT NULL CHECK (seconds >= 0),
  effort      smallint CHECK (effort BETWEEN 1 AND 5),
  distance_m  integer CHECK (distance_m BETWEEN 0 AND 100000),
  xp_earned   integer NOT NULL DEFAULT 0,
  started_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS indoor_sessions_user_created ON public.indoor_sessions (user_id, created_at DESC);

ALTER TABLE public.indoor_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "indoor_sessions_select_own" ON public.indoor_sessions;
CREATE POLICY "indoor_sessions_select_own" ON public.indoor_sessions
  FOR SELECT TO authenticated USING (user_id = auth.uid());
-- No insert, update or delete policy: only finish_indoor_session() writes.
REVOKE INSERT, UPDATE, DELETE ON public.indoor_sessions FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.finish_indoor_session(
  p_id         uuid,
  p_type       text,
  p_seconds    numeric,
  p_effort     integer DEFAULT NULL,
  p_distance_m numeric DEFAULT NULL,
  p_started_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_rules   jsonb := public.karela_indoor_rules();
  v_started timestamptz := least(COALESCE(p_started_at, now()), now());
  v_seconds integer;
  v_effort  smallint;
  v_dist    integer;
  v_minutes numeric;
  v_xp      integer := 0;
  v_today   integer;
  v_room    integer;
  inserted  int;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in to save your workout.'; END IF;
  IF p_id IS NULL THEN RAISE EXCEPTION 'This workout has no id. Update the app and try again.'; END IF;
  IF p_type IS NULL OR NOT (v_rules -> 'types') ? p_type THEN
    RAISE EXCEPTION 'Unknown workout type.';
  END IF;
  IF p_seconds IS NULL OR p_seconds < 0 THEN
    RAISE EXCEPTION 'This workout has impossible numbers, so it wasn''t saved.';
  END IF;

  v_seconds := least(floor(p_seconds), (v_rules ->> 'max_session_hours')::int * 3600);
  -- The workout can't have lasted longer than the time since it started (a minute of slack).
  IF p_started_at IS NOT NULL THEN
    v_seconds := least(v_seconds, GREATEST(0, floor(extract(epoch FROM (now() - v_started))) + 60)::integer);
  END IF;
  v_effort := CASE WHEN p_effort BETWEEN 1 AND 5 THEN p_effort::smallint ELSE NULL END;
  v_dist := CASE WHEN p_distance_m IS NULL OR p_distance_m < 0 THEN NULL
                 ELSE least(floor(p_distance_m), 100000)::integer END;

  PERFORM 1 FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile not found'; END IF;

  v_minutes := least(v_seconds / 60.0, (v_rules ->> 'max_minutes')::numeric);
  IF v_minutes >= (v_rules ->> 'min_minutes')::numeric
     AND v_started > now() - make_interval(days => (v_rules ->> 'max_age_days')::int) THEN
    v_xp := floor(v_minutes * (v_rules ->> 'xp_per_minute')::numeric
                  * (0.7 + 0.1 * COALESCE(v_effort, 3)))::int;
    SELECT COALESCE(sum(xp_earned), 0) INTO v_today
    FROM public.indoor_sessions
    WHERE user_id = v_uid AND (created_at AT TIME ZONE 'Asia/Manila')::date = (now() AT TIME ZONE 'Asia/Manila')::date;
    v_room := GREATEST(0, (v_rules ->> 'daily_xp_cap')::int - v_today);
    v_xp := least(v_xp, v_room);
  END IF;

  INSERT INTO public.indoor_sessions (id, user_id, type, seconds, effort, distance_m, xp_earned, started_at)
  VALUES (p_id, v_uid, p_type, v_seconds, v_effort, v_dist, v_xp, v_started)
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS inserted = ROW_COUNT;
  IF inserted = 0 THEN
    RETURN jsonb_build_object('saved', false);
  END IF;

  IF v_xp > 0 THEN PERFORM public.karela_award(v_uid, v_xp, 0); END IF;

  RETURN jsonb_build_object('saved', true, 'seconds', v_seconds, 'xp', v_xp);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.finish_indoor_session(uuid, text, numeric, integer, numeric, timestamptz) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.finish_indoor_session(uuid, text, numeric, integer, numeric, timestamptz) TO authenticated;

-- ---------- Checks (run after the file) ----------
-- Should be true, false:
--   SELECT has_function_privilege('authenticated', 'public.finish_indoor_session(uuid,text,numeric,integer,numeric,timestamptz)', 'EXECUTE'),
--          has_function_privilege('anon', 'public.finish_indoor_session(uuid,text,numeric,integer,numeric,timestamptz)', 'EXECUTE');
