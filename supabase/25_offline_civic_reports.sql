-- ============================================================
-- KARELA SUPABASE - 25: Civic reports sent later (offline)
-- Run after 24_study_log.sql.
--
-- The paper: the app keeps working without a connection by storing runs
-- and reports locally. A report made offline waits on the phone and is
-- sent later (services/civicOutbox.ts). submit_civic_report now takes:
--
--   p_reported_at  when the photo was taken. The report keeps that time,
--                  so the 72-hour window, the 15-minute "together" rule and
--                  "once a day" use when it happened, not when it arrived.
--                  Never later than now; more than 72 hours old is refused
--                  ('too_old'): it can't join consensus any more.
--   p_report_id    an id made on the phone. Sending the same report again
--                  (a retry after a dropped connection) returns the first
--                  result and changes nothing.
--
-- "Once a day" is now a Manila day (it was the server's UTC day).
-- Everything else is as in 18_civic_anti_farming.sql / 21_civic_privacy.sql.
-- Both new arguments are optional, so older app builds keep working.
-- Safe to run more than once.
-- ============================================================

DROP FUNCTION IF EXISTS public.submit_civic_report(uuid, double precision, double precision, text, text, double precision, double precision);

CREATE OR REPLACE FUNCTION public.submit_civic_report(
  p_user_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_category text,
  p_photo_url text DEFAULT NULL::text,
  p_device_heading double precision DEFAULT NULL::double precision,
  p_epsilon_meters double precision DEFAULT 25.0,
  p_reported_at timestamptz DEFAULT NULL,
  p_report_id uuid DEFAULT NULL
)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_radius FLOAT := (public.karela_reward_rules() ->> 'civic_radius_m')::float;
  v_window interval := (((public.karela_civic_rules()) ->> 'window_hours') || ' hours')::interval;
  v_at timestamptz := least(COALESCE(p_reported_at, now()), now());
  v_day date := (least(COALESCE(p_reported_at, now()), now()) AT TIME ZONE 'Asia/Manila')::date;
  v_point GEOGRAPHY;
  v_existing_node_id UUID;
  v_new_node_id UUID;
  v_report_id UUID;
  v_consensus BOOLEAN;
  v_decay FLOAT;
  v_reward JSONB := jsonb_build_object('xp', 0, 'gems', 0, 'note', 'pending');
  v_counted boolean;
  v_reporter uuid;
  v_paid jsonb;
  v_prev public.civic_reports;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  -- A retry of a report that already arrived: answer as before, add nothing.
  IF p_report_id IS NOT NULL THEN
    SELECT * INTO v_prev FROM public.civic_reports WHERE id = p_report_id;
    IF FOUND THEN
      IF v_prev.user_id IS DISTINCT FROM p_user_id THEN RAISE EXCEPTION 'Not authorized'; END IF;
      RETURN json_build_object(
        'success', true,
        'report_id', v_prev.id,
        'node_id', v_prev.node_id,
        'consensus_reached', (SELECT status = 'verified' FROM public.civic_nodes WHERE id = v_prev.node_id),
        'node_status', (SELECT status FROM public.civic_nodes WHERE id = v_prev.node_id),
        'counted', p_user_id IN (SELECT public.karela_counted_reporters(v_prev.node_id)),
        'reward', jsonb_build_object('xp', 0, 'gems', 0, 'note', 'already_sent')
      );
    END IF;
  END IF;

  IF v_at < now() - v_window THEN
    RETURN json_build_object('error', 'too_old',
      'message', 'This report is more than 3 days old, so it can no longer help verify the issue.');
  END IF;

  v_point := ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::GEOGRAPHY;

  IF EXISTS (
    SELECT 1 FROM public.civic_reports
    WHERE user_id = p_user_id
      AND category = p_category
      AND ST_DWithin(location, v_point, v_radius)
      AND (created_at AT TIME ZONE 'Asia/Manila')::date = v_day
  ) THEN
    RETURN json_build_object('error', 'duplicate_report', 'message', 'You already reported this area today.');
  END IF;

  SELECT id INTO v_existing_node_id
  FROM public.civic_nodes
  WHERE category = p_category
    AND status IN ('pending', 'verified')
    AND ST_DWithin(location, v_point, v_radius)
  ORDER BY ST_Distance(location, v_point)
  LIMIT 1;

  v_decay := CASE p_category
    WHEN 'trash' THEN 0.15
    WHEN 'flooding' THEN 0.08
    WHEN 'drain_blockage' THEN 0.08
    WHEN 'damaged_infrastructure' THEN 0.03
    WHEN 'unsafe_area' THEN 0.05
    ELSE 0.1
  END;

  IF v_existing_node_id IS NOT NULL THEN
    v_new_node_id := v_existing_node_id;
    UPDATE public.civic_nodes
    SET last_confirmed = greatest(COALESCE(last_confirmed, v_at), v_at), confidence = 1.0
    WHERE id = v_existing_node_id AND status = 'verified';
  ELSE
    INSERT INTO public.civic_nodes (location, category, status, decay_rate, created_by, first_reported)
    VALUES (v_point, p_category, 'pending', v_decay, p_user_id, v_at)
    RETURNING id INTO v_new_node_id;
  END IF;

  INSERT INTO public.civic_reports (id, user_id, node_id, location, category, photo_url, device_heading, created_at)
  VALUES (COALESCE(p_report_id, gen_random_uuid()), p_user_id, v_new_node_id, v_point, p_category, p_photo_url, p_device_heading, v_at)
  RETURNING id INTO v_report_id;

  v_consensus := check_spatial_consensus(v_new_node_id, v_radius);
  v_counted := p_user_id IN (SELECT public.karela_counted_reporters(v_new_node_id));

  IF COALESCE(v_consensus, false) THEN
    FOR v_reporter IN SELECT public.karela_counted_reporters(v_new_node_id) LOOP
      v_paid := public.karela_civic_pay(v_reporter, v_new_node_id);
      IF v_reporter = p_user_id THEN v_reward := v_paid; END IF;
    END LOOP;
    IF NOT v_counted THEN
      v_reward := jsonb_build_object('xp', 0, 'gems', 0, 'note', 'not_independent');
    END IF;
  ELSIF NOT v_counted THEN
    v_reward := jsonb_build_object('xp', 0, 'gems', 0, 'note', 'not_independent');
  END IF;

  RETURN json_build_object(
    'success', true,
    'report_id', v_report_id,
    'node_id', v_new_node_id,
    'consensus_reached', v_consensus,
    'node_status', (SELECT status FROM public.civic_nodes WHERE id = v_new_node_id),
    'counted', v_counted,
    'reward', v_reward
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_civic_report(uuid, double precision, double precision, text, text, double precision, double precision, timestamptz, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_civic_report(uuid, double precision, double precision, text, text, double precision, double precision, timestamptz, uuid) TO authenticated;

-- ---------- Checks (run after) ----------
-- 1. One submit_civic_report, with the new arguments:
-- SELECT pg_get_function_arguments(oid) FROM pg_proc WHERE proname = 'submit_civic_report';
