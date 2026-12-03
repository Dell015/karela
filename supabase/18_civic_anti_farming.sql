-- ============================================================
-- KARELA SUPABASE - 18: Civic reports can't be farmed
-- Run after 15_server_rewards.sql.
--
-- The worry: friends drop litter on purpose, photograph it and report it
-- for points. No app can stop someone littering, so the aim is that doing
-- it never pays and never becomes verified data by itself:
--
--   1. Nothing is paid when a report is sent. Reporters are paid when the
--      node is verified, once per node.
--   2. Only independent reports count toward the 3 needed. A report does
--      not count when its sender is in the same squad or guild as someone
--      already counted, sent it within 15 minutes of a counted report (people
--      together), or has an account younger than 3 days.
--   3. Trash reports earn no XP, Gems or quest progress. Trash is the one
--      problem anyone can create in seconds. Trash still gets reported,
--      verified and shown, it just isn't worth making.
--   4. At most 3 paid reports per person per day (Manila time). Reports
--      after that still count toward verification.
--
-- The rules live in karela_civic_rules() so they can be tuned in one place.
-- Safe to run more than once.
-- ============================================================

-- ---------- 1. Rules ----------
CREATE OR REPLACE FUNCTION public.karela_civic_rules()
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT jsonb_build_object(
    'min_reporters', 3,
    'window_hours', 72,
    'together_minutes', 15,
    'min_account_days', 3,
    'paid_per_day', 3,
    'unpaid_categories', jsonb_build_array('trash')
  );
$$;

-- ---------- 2. Payouts (one per person per node) ----------
CREATE TABLE IF NOT EXISTS public.civic_payouts (
  user_id  uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  node_id  uuid NOT NULL REFERENCES public.civic_nodes (id) ON DELETE CASCADE,
  xp       integer NOT NULL DEFAULT 0,
  gems     integer NOT NULL DEFAULT 0,
  paid_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, node_id)
);
CREATE INDEX IF NOT EXISTS civic_payouts_user_day_idx ON public.civic_payouts (user_id, paid_at);
ALTER TABLE public.civic_payouts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Read own civic payouts" ON public.civic_payouts;
CREATE POLICY "Read own civic payouts" ON public.civic_payouts
  FOR SELECT USING (auth.uid() = user_id);
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.civic_payouts FROM anon, authenticated;

-- Reports on nodes verified before this migration were already paid by 15.
-- Record them (at the report's own time, so they don't use today's limit)
-- so nobody is paid twice when one of those nodes gets a new report.
INSERT INTO public.civic_payouts (user_id, node_id, paid_at)
SELECT r.user_id, r.node_id, min(r.created_at)
FROM public.civic_reports r
JOIN public.civic_nodes n ON n.id = r.node_id
WHERE n.status IN ('verified', 'aging', 'expired')
GROUP BY r.user_id, r.node_id
ON CONFLICT DO NOTHING;

-- ---------- 3. Same group? ----------
/** True when two people share a squad, or their squads share a guild. */
CREATE OR REPLACE FUNCTION public.karela_same_group(p_a uuid, p_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.squad_members ma
    JOIN public.squads sa ON sa.id = ma.squad_id
    JOIN public.squad_members mb ON mb.user_id = p_b
    JOIN public.squads sb ON sb.id = mb.squad_id
    WHERE ma.user_id = p_a
      AND (sa.id = sb.id OR (sa.guild_id IS NOT NULL AND sa.guild_id = sb.guild_id))
  );
$$;

-- ---------- 4. Who counts toward a node ----------
/**
 * The reporters who count toward a node, oldest report first. Same area,
 * category and time window as before (Eq. 18), plus the independence rule.
 */
CREATE OR REPLACE FUNCTION public.karela_counted_reporters(p_node_id uuid)
RETURNS SETOF uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_rules   jsonb := public.karela_civic_rules();
  v_radius  float := (public.karela_reward_rules() ->> 'civic_radius_m')::float;
  v_window  interval := ((v_rules ->> 'window_hours') || ' hours')::interval;
  v_gap     interval := ((v_rules ->> 'together_minutes') || ' minutes')::interval;
  v_age     interval := ((v_rules ->> 'min_account_days') || ' days')::interval;
  v_node    record;
  r         record;
  v_users   uuid[] := '{}';
  v_times   timestamptz[] := '{}';
  i         integer;
  v_ok      boolean;
BEGIN
  SELECT location, category, first_reported INTO v_node
  FROM public.civic_nodes WHERE id = p_node_id;
  IF v_node.location IS NULL THEN RETURN; END IF;

  FOR r IN
    SELECT cr.user_id, min(cr.created_at) AS at, min(u.created_at) AS joined
    FROM public.civic_reports cr
    JOIN auth.users u ON u.id = cr.user_id
    WHERE cr.category = v_node.category
      AND ST_DWithin(cr.location, v_node.location, v_radius)
      AND cr.created_at BETWEEN v_node.first_reported - v_window AND v_node.first_reported + v_window
    GROUP BY cr.user_id
    ORDER BY min(cr.created_at)
  LOOP
    -- New accounts don't count.
    IF r.at - r.joined < v_age THEN CONTINUE; END IF;
    v_ok := true;
    FOR i IN 1 .. coalesce(array_length(v_users, 1), 0) LOOP
      IF abs(extract(epoch FROM (r.at - v_times[i]))) < extract(epoch FROM v_gap)
         OR public.karela_same_group(r.user_id, v_users[i]) THEN
        v_ok := false;
        EXIT;
      END IF;
    END LOOP;
    IF v_ok THEN
      v_users := v_users || r.user_id;
      v_times := v_times || r.at;
      RETURN NEXT r.user_id;
    END IF;
  END LOOP;
END;
$$;

-- ---------- 5. Consensus with the independence rule ----------
-- Same signature as 03, so existing grants and callers keep working.
-- p_epsilon_meters, p_min_reports and p_time_window_hours are ignored:
-- the server's rules decide.
CREATE OR REPLACE FUNCTION public.check_spatial_consensus(
  p_node_id UUID,
  p_epsilon_meters FLOAT DEFAULT 25.0,
  p_min_reports INTEGER DEFAULT 3,
  p_time_window_hours INTEGER DEFAULT 72
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_count integer;
  v_min   integer := (public.karela_civic_rules() ->> 'min_reporters')::int;
BEGIN
  SELECT count(*) INTO v_count FROM public.karela_counted_reporters(p_node_id);

  UPDATE public.civic_nodes SET report_count = v_count WHERE id = p_node_id;

  IF v_count >= v_min THEN
    UPDATE public.civic_nodes
    SET status = 'verified', verified_at = now(), last_confirmed = now(), confidence = 1.0
    WHERE id = p_node_id AND status = 'pending';
    RETURN TRUE;
  END IF;
  RETURN FALSE;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.check_spatial_consensus(UUID, FLOAT, INTEGER, INTEGER)
  FROM PUBLIC, anon, authenticated;

-- ---------- 6. Pay one person for one verified node ----------
/**
 * Returns {xp, gems, note}. note: 'paid', 'already_paid', 'unpaid_category'
 * or 'daily_limit'. Buffs only apply to the person calling (the Bayanihan
 * Boost is read from the caller's own buffs).
 */
CREATE OR REPLACE FUNCTION public.karela_civic_pay(p_user uuid, p_node_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_rules jsonb := public.karela_civic_rules();
  v_base  jsonb := public.karela_reward_rules() -> 'civic_verified';
  v_cat   text;
  v_today integer;
  v_raw   numeric;
  v_xp    integer;
  v_gems  integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.civic_payouts WHERE user_id = p_user AND node_id = p_node_id) THEN
    RETURN jsonb_build_object('xp', 0, 'gems', 0, 'note', 'already_paid');
  END IF;

  SELECT category INTO v_cat FROM public.civic_nodes WHERE id = p_node_id;
  IF (v_rules -> 'unpaid_categories') ? v_cat THEN
    RETURN jsonb_build_object('xp', 0, 'gems', 0, 'note', 'unpaid_category');
  END IF;

  SELECT count(*) INTO v_today FROM public.civic_payouts
  WHERE user_id = p_user
    AND (paid_at AT TIME ZONE 'Asia/Manila')::date = (now() AT TIME ZONE 'Asia/Manila')::date;
  IF v_today >= (v_rules ->> 'paid_per_day')::int THEN
    RETURN jsonb_build_object('xp', 0, 'gems', 0, 'note', 'daily_limit');
  END IF;

  v_raw := (v_base ->> 'xp')::numeric;
  IF p_user = auth.uid() THEN
    v_raw := round(v_raw * COALESCE((public.get_my_buffs() ->> 'civic_xp_multiplier')::numeric, 1));
  END IF;
  v_xp := public.karela_boosted_xp(p_user, v_raw);
  v_gems := public.karela_boosted_gems((v_base ->> 'gems')::numeric);

  INSERT INTO public.civic_payouts (user_id, node_id, xp, gems) VALUES (p_user, p_node_id, v_xp, v_gems);
  PERFORM public.karela_award(p_user, v_xp, v_gems);
  UPDATE public.missions SET current_value = COALESCE(current_value, 0) + 1
  WHERE user_id = p_user AND status = 'active' AND type = 'civic';

  RETURN jsonb_build_object('xp', v_xp, 'gems', v_gems, 'note', 'paid');
END;
$$;
REVOKE EXECUTE ON FUNCTION public.karela_civic_pay(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.karela_counted_reporters(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.karela_same_group(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- ---------- 7. Submit: nothing paid until verified ----------
-- Same as 15 up to the consensus check. After it: when the node is
-- verified, every counted reporter is paid once (subject to the rules);
-- the caller gets their own result back. 'reward' is always present so
-- older app builds never pay on the phone instead.
CREATE OR REPLACE FUNCTION public.submit_civic_report(
  p_user_id UUID,
  p_latitude FLOAT,
  p_longitude FLOAT,
  p_category TEXT,
  p_photo_url TEXT DEFAULT NULL,
  p_device_heading FLOAT DEFAULT NULL,
  p_epsilon_meters FLOAT DEFAULT 25.0
)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_radius FLOAT := (public.karela_reward_rules() ->> 'civic_radius_m')::float;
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
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  v_point := ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::GEOGRAPHY;

  IF EXISTS (
    SELECT 1 FROM public.civic_reports
    WHERE user_id = p_user_id
      AND category = p_category
      AND ST_DWithin(location, v_point, v_radius)
      AND created_at::DATE = CURRENT_DATE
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
    SET last_confirmed = now(), confidence = 1.0
    WHERE id = v_existing_node_id AND status = 'verified';
  ELSE
    INSERT INTO public.civic_nodes (location, category, status, decay_rate, created_by)
    VALUES (v_point, p_category, 'pending', v_decay, p_user_id)
    RETURNING id INTO v_new_node_id;
  END IF;

  INSERT INTO public.civic_reports (user_id, node_id, location, category, photo_url, device_heading)
  VALUES (p_user_id, v_new_node_id, v_point, p_category, p_photo_url, p_device_heading)
  RETURNING id INTO v_report_id;

  v_consensus := check_spatial_consensus(v_new_node_id, v_radius);
  v_counted := p_user_id IN (SELECT public.karela_counted_reporters(v_new_node_id));

  IF COALESCE(v_consensus, false) THEN
    -- Pay every counted reporter of this node once (the earlier ones too).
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
$$;
REVOKE EXECUTE ON FUNCTION public.submit_civic_report(UUID, FLOAT, FLOAT, TEXT, TEXT, FLOAT, FLOAT)
  FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.submit_civic_report(UUID, FLOAT, FLOAT, TEXT, TEXT, FLOAT, FLOAT)
  TO authenticated;

-- ============================================================
-- CHECKS (run one at a time)
-- A. Rules:            SELECT public.karela_civic_rules();
-- B. A node's count:   SELECT * FROM public.karela_counted_reporters('<node id>');
-- C. Today's payouts:  SELECT * FROM public.civic_payouts ORDER BY paid_at DESC LIMIT 20;
-- ============================================================
