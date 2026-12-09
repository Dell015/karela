-- ============================================================
-- KARELA SUPABASE - 27: limits on "Still there" (QA M14)
-- Run after 26_groups_and_cleanups.sql.
--
-- Before: anyone, from anywhere, could reconfirm any verified hazard as
-- often as they liked, so one person could keep a cleared hazard on the map
-- forever. Now a reconfirm counts only when:
--   - the user is within 50 m of the hazard (the phone sends where it is;
--     only the yes/no is kept, never the location);
--   - they haven't reconfirmed this hazard today (Philippine time);
--   - they've made fewer than 20 reconfirms today.
-- The old two-argument call (older app builds) now does nothing.
-- Safe to run more than once.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.civic_reconfirms (
  node_id uuid NOT NULL REFERENCES public.civic_nodes (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  day     date NOT NULL,
  at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (node_id, user_id, day)
);
CREATE INDEX IF NOT EXISTS civic_reconfirms_user_day ON public.civic_reconfirms (user_id, day);
ALTER TABLE public.civic_reconfirms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.civic_reconfirms FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.reconfirm_civic_node(
  p_node_id uuid, p_user_id uuid, p_latitude double precision, p_longitude double precision)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_day   date := (now() AT TIME ZONE 'Asia/Manila')::date;
  n       public.civic_nodes;
  v_reach constant float := 50;   -- metres
  v_cap   constant int := 20;     -- reconfirms per user per day
BEGIN
  IF v_uid IS NULL OR v_uid <> p_user_id THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT * INTO n FROM public.civic_nodes WHERE id = p_node_id FOR UPDATE;
  IF NOT FOUND OR n.status NOT IN ('verified', 'aging') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_active');
  END IF;
  IF p_latitude IS NULL OR p_longitude IS NULL
     OR NOT ST_DWithin(n.location, ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::geography, v_reach) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'too_far', 'meters', v_reach);
  END IF;
  IF EXISTS (SELECT 1 FROM public.civic_reconfirms WHERE node_id = n.id AND user_id = v_uid AND day = v_day) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_today');
  END IF;
  IF (SELECT count(*) FROM public.civic_reconfirms WHERE user_id = v_uid AND day = v_day) >= v_cap THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'daily_limit', 'limit', v_cap);
  END IF;

  INSERT INTO public.civic_reconfirms (node_id, user_id, day) VALUES (n.id, v_uid, v_day);
  UPDATE public.civic_nodes
  SET last_confirmed = now(), confidence = 1.0, status = 'verified'
  WHERE id = n.id;
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- Older app builds: accepted, but changes nothing.
CREATE OR REPLACE FUNCTION public.reconfirm_civic_node(p_node_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SET search_path TO 'public'
AS $$ SELECT false $$;

-- Rows older than 7 days aren't needed: clear them nightly (3 AM Manila).
CREATE OR REPLACE FUNCTION public.karela_prune_reconfirms()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
AS $$ DELETE FROM public.civic_reconfirms WHERE day < (now() AT TIME ZONE 'Asia/Manila')::date - 7 $$;
SELECT cron.schedule('karela-prune-reconfirms', '0 19 * * *', $$SELECT public.karela_prune_reconfirms();$$);

REVOKE ALL ON FUNCTION public.reconfirm_civic_node(uuid, uuid, double precision, double precision),
  public.reconfirm_civic_node(uuid, uuid), public.karela_prune_reconfirms() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.karela_prune_reconfirms() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.reconfirm_civic_node(uuid, uuid, double precision, double precision),
  public.reconfirm_civic_node(uuid, uuid) TO authenticated;
