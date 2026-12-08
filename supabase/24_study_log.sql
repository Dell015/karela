-- ============================================================
-- KARELA SUPABASE - 24: Study log for the RQ1 experiment
-- Run after 23_edge_calls.sql.
--
-- What the paper's analysis needs, with no GPS coordinates anywhere:
--
--   study_participants  each enrolled participant's arm and start date, set
--                       by the research team (docs/STUDY_GUIDE.md). Users
--                       can't read or change it; the app only learns which
--                       Ghost to use (get_my_study), never the arm.
--   study_runs          every run started, and whether it was kept as a
--                       saved run, with the Ghost type it was run against.
--                       Route completion rate = kept / started.
--   run_segments        each saved run's one-minute segments: actual pace,
--                       and the pace the AEDFM predicted. MAPE comes from
--                       these. They also back up the Ghost history, so a
--                       new phone can rebuild the model (get_my_ghost_history).
--
-- Arms: 'static' keeps the static Ghost for the whole study (control).
-- 'adaptive' keeps the static Ghost for the first adaptive_after_days (14,
-- weeks 1 and 2), then the normal rules (adaptive from 3 saved runs).
-- Accounts that aren't enrolled always get the normal rules.
--
-- Deleting an account deletes its rows (ON DELETE CASCADE).
-- Safe to run more than once.
-- ============================================================

-- ---------- Tables ----------
CREATE TABLE IF NOT EXISTS public.study_participants (
  user_id             uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  arm                 text NOT NULL CHECK (arm IN ('adaptive', 'static')),
  start_date          date NOT NULL,            -- day 1 of week 1, Manila
  adaptive_after_days int  NOT NULL DEFAULT 14 CHECK (adaptive_after_days >= 0),
  note                text,
  enrolled_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.study_runs (
  run_id     uuid PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL,
  kept_at    timestamptz,                       -- null: started, not (yet) kept
  ghost_type text CHECK (ghost_type IN ('adaptive', 'personal_best', 'ani_pacer'))  -- null: Ghost off
);
CREATE INDEX IF NOT EXISTS study_runs_user_started ON public.study_runs (user_id, started_at);

CREATE TABLE IF NOT EXISTS public.run_segments (
  run_id        uuid NOT NULL REFERENCES public.study_runs (run_id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  idx           int  NOT NULL CHECK (idx >= 0),
  start_s       numeric NOT NULL,
  end_s         numeric NOT NULL,
  meters        numeric NOT NULL,
  actual_mps    numeric NOT NULL,
  predicted_mps numeric,                        -- null: no AEDFM model yet
  PRIMARY KEY (run_id, idx)
);
CREATE INDEX IF NOT EXISTS run_segments_user ON public.run_segments (user_id);

-- Only the functions below touch these tables.
ALTER TABLE public.study_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.run_segments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.study_participants, public.study_runs, public.run_segments FROM anon, authenticated;

-- ---------- Which Ghost this user gets ----------
-- Returns { enrolled, ghost_mode }: ghost_mode is 'static' (static Ghost
-- only) or 'normal' (the usual rules). The arm itself is never returned.
CREATE OR REPLACE FUNCTION public.get_my_study()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  p public.study_participants;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first.'; END IF;
  SELECT * INTO p FROM public.study_participants WHERE user_id = auth.uid();
  IF NOT FOUND THEN
    RETURN jsonb_build_object('enrolled', false, 'ghost_mode', 'normal');
  END IF;
  RETURN jsonb_build_object(
    'enrolled', true,
    'ghost_mode', CASE
      WHEN p.arm = 'static' THEN 'static'
      WHEN public.karela_today() < p.start_date + p.adaptive_after_days THEN 'static'
      ELSE 'normal'
    END
  );
END;
$function$;

-- ---------- A run was started ----------
-- The phone queues this when Start is tapped and sends it when online.
CREATE OR REPLACE FUNCTION public.log_run_start(p_id uuid, p_started_at timestamptz)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first.'; END IF;
  IF p_id IS NULL THEN RAISE EXCEPTION 'This run has no id.'; END IF;
  INSERT INTO public.study_runs (run_id, user_id, started_at)
  VALUES (p_id, auth.uid(),
          greatest(least(COALESCE(p_started_at, now()), now()), now() - interval '7 days'))
  ON CONFLICT (run_id) DO NOTHING;
  RETURN true;
END;
$function$;

-- ---------- A run was kept: Ghost type and its one-minute segments ----------
-- Sent after finish_run has saved the run. p_segments is a JSON array of
-- { idx, start_s, end_s, meters, actual_mps, predicted_mps }.
CREATE OR REPLACE FUNCTION public.log_run_kept(p_id uuid, p_ghost_type text, p_segments jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  r     public.run_history;
  n     integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first.'; END IF;
  SELECT * INTO r FROM public.run_history WHERE id = p_id AND user_id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'run_not_saved'; END IF;
  IF p_ghost_type IS NOT NULL AND p_ghost_type NOT IN ('adaptive', 'personal_best', 'ani_pacer') THEN
    p_ghost_type := NULL;
  END IF;

  -- The start may not have arrived (old app, lost queue): work it out.
  INSERT INTO public.study_runs (run_id, user_id, started_at, kept_at, ghost_type)
  VALUES (p_id, v_uid, r.completed_at - make_interval(secs => COALESCE(r.duration_seconds, 0)::double precision), now(), p_ghost_type)
  ON CONFLICT (run_id) DO UPDATE
    SET kept_at = COALESCE(public.study_runs.kept_at, now()),
        ghost_type = EXCLUDED.ghost_type
    WHERE public.study_runs.user_id = v_uid;

  INSERT INTO public.run_segments (run_id, user_id, idx, start_s, end_s, meters, actual_mps, predicted_mps)
  SELECT p_id, v_uid, s.idx, s.start_s, s.end_s, s.meters, s.actual_mps, s.predicted_mps
  FROM jsonb_to_recordset(CASE WHEN jsonb_typeof(p_segments) = 'array' THEN p_segments ELSE '[]'::jsonb END)
       AS s(idx int, start_s numeric, end_s numeric, meters numeric, actual_mps numeric, predicted_mps numeric)
  WHERE s.idx BETWEEN 0 AND 600                      -- 10 hours of minutes at most
    AND s.start_s >= 0 AND s.end_s > s.start_s AND s.end_s <= 36000
    AND s.meters >= 0 AND s.meters <= 3000            -- 3 km in a minute is not a run
    AND s.actual_mps >= 0 AND s.actual_mps <= 15
    AND (s.predicted_mps IS NULL OR (s.predicted_mps >= 0 AND s.predicted_mps <= 15))
  ON CONFLICT (run_id, idx) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$function$;

-- ---------- Ghost backup: the last p_days of saved runs, as segments ----------
CREATE OR REPLACE FUNCTION public.get_my_ghost_history(p_days integer DEFAULT 28)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(jsonb_agg(x ORDER BY x->>'date'), '[]'::jsonb)
  FROM (
    SELECT jsonb_build_object(
      'run_id', h.id,
      'date', h.completed_at,
      'distance', h.distance_meters,
      'duration', h.duration_seconds,
      'segments', (
        SELECT jsonb_agg(jsonb_build_object('idx', s.idx, 'start_s', s.start_s, 'end_s', s.end_s, 'meters', s.meters) ORDER BY s.idx)
        FROM public.run_segments s WHERE s.run_id = h.id
      )
    ) AS x
    FROM public.run_history h
    JOIN public.study_runs sr ON sr.run_id = h.id AND sr.kept_at IS NOT NULL
    WHERE h.user_id = auth.uid()
      AND h.completed_at >= now() - make_interval(days => least(greatest(COALESCE(p_days, 28), 1), 90))
      AND EXISTS (SELECT 1 FROM public.run_segments s WHERE s.run_id = h.id)
  ) t;
$function$;

REVOKE ALL ON FUNCTION public.get_my_study() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.log_run_start(uuid, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.log_run_kept(uuid, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_ghost_history(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_study() TO authenticated;
GRANT EXECUTE ON FUNCTION public.log_run_start(uuid, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.log_run_kept(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_ghost_history(integer) TO authenticated;

-- ---------- Checks (run after) ----------
-- 1. Users can't read the tables:      expect false, false, false
-- SELECT has_table_privilege('authenticated', 'public.study_participants', 'SELECT'),
--        has_table_privilege('authenticated', 'public.study_runs', 'SELECT'),
--        has_table_privilege('authenticated', 'public.run_segments', 'SELECT');
-- 2. No coordinates anywhere:          expect 0 rows
-- SELECT table_name, column_name FROM information_schema.columns
--  WHERE table_name IN ('study_participants', 'study_runs', 'run_segments')
--    AND (column_name ILIKE '%lat%' OR column_name ILIKE '%lon%' OR column_name ILIKE '%location%');
