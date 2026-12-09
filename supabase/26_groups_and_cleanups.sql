-- ============================================================
-- KARELA SUPABASE - 26: Discover a Group, and cleanup activities
-- Run after 25_offline_civic_reports.sql.
--
-- The paper: "The Discover a Group feature allows users to form running
-- groups and join community cleanup activities." Running groups are squads
-- (11_squads.sql). This adds:
--
--   Discover   a squad leader or co-leader can list the squad as open, with
--              an optional area ("Caritan Sur"). Anyone signed in can browse
--              open squads that aren't full and ask to join; the leader
--              still lets them in (the usual join request).
--   Cleanups   a squad leader or co-leader plans a cleanup at a verified
--              civic hazard (a date and time, a short note). Every signed-in
--              user nearby can see it and say they're going. Only the number
--              going is shown, never who.
--
-- Joining is elective (Self-Determination Theory: autonomy). Nothing here
-- pays XP or Gems.
-- Safe to run more than once.
-- ============================================================

-- ---------- Discover a Group ----------
ALTER TABLE public.squads ADD COLUMN IF NOT EXISTS is_open boolean NOT NULL DEFAULT false;
ALTER TABLE public.squads ADD COLUMN IF NOT EXISTS area text CHECK (area IS NULL OR char_length(area) BETWEEN 2 AND 40);

-- This squad's listing (for its own Settings).
CREATE OR REPLACE FUNCTION public.get_my_squad_listing()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  m public.squad_members := public.karela_member(public.karela_require_user());
BEGIN
  IF m.user_id IS NULL THEN RETURN NULL; END IF;
  RETURN (SELECT jsonb_build_object('is_open', is_open, 'area', area) FROM public.squads WHERE id = m.squad_id);
END;
$$;

-- Leader or co-leader: list the squad as open (or not), with an area.
CREATE OR REPLACE FUNCTION public.set_squad_listing(p_open boolean, p_area text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  m public.squad_members := public.karela_member(public.karela_require_user());
  v_area text := NULLIF(btrim(regexp_replace(COALESCE(p_area, ''), '\s+', ' ', 'g')), '');
BEGIN
  IF m.user_id IS NULL OR m.role NOT IN ('leader', 'co_leader') THEN
    RAISE EXCEPTION 'Only the leader or a co-leader can change this.';
  END IF;
  IF v_area IS NOT NULL AND char_length(v_area) NOT BETWEEN 2 AND 40 THEN
    RAISE EXCEPTION 'Keep the area between 2 and 40 characters.';
  END IF;
  UPDATE public.squads SET is_open = COALESCE(p_open, is_open), area = v_area WHERE id = m.squad_id;
  RETURN public.get_my_squad_listing();
END;
$$;

-- Open squads with room, biggest first. p_search matches the name or area.
CREATE OR REPLACE FUNCTION public.list_open_squads(p_search text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_max int := (public.karela_squad_rules() ->> 'max_members')::int;
  v_q   text := NULLIF(btrim(COALESCE(p_search, '')), '');
BEGIN
  PERFORM public.karela_require_user();
  RETURN COALESCE((
    SELECT jsonb_agg(x ORDER BY (x->>'members')::int DESC, x->>'name')
    FROM (
      SELECT jsonb_build_object(
        'id', s.id, 'name', s.name, 'area', s.area,
        'members', count(m.user_id), 'max_members', v_max, 'xp', public.karela_squad_xp(s.id)
      ) AS x
      FROM public.squads s JOIN public.squad_members m ON m.squad_id = s.id
      WHERE s.is_open
        AND (v_q IS NULL OR s.name ILIKE '%' || v_q || '%' OR s.area ILIKE '%' || v_q || '%')
      GROUP BY s.id
      HAVING count(m.user_id) < v_max
      LIMIT 30
    ) t
  ), '[]'::jsonb);
END;
$$;

-- Ask to join an open squad from Discover. Same request as joining with a
-- code (the leader still lets you in), but the code itself is never shown.
CREATE OR REPLACE FUNCTION public.request_join_open_squad(p_squad uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_code text;
BEGIN
  PERFORM public.karela_require_user();
  SELECT invite_code INTO v_code FROM public.squads WHERE id = p_squad AND is_open;
  IF v_code IS NULL THEN RAISE EXCEPTION 'This squad is not taking new members right now.'; END IF;
  RETURN public.request_join_squad(v_code);
END;
$$;

-- ---------- Cleanup activities ----------
CREATE TABLE IF NOT EXISTS public.cleanups (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id     uuid NOT NULL REFERENCES public.squads (id) ON DELETE CASCADE,
  created_by   uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  node_id      uuid REFERENCES public.civic_nodes (id) ON DELETE SET NULL,
  category     text NOT NULL,
  location     geography(Point, 4326) NOT NULL,
  meet_at      timestamptz NOT NULL,
  note         text CHECK (note IS NULL OR char_length(note) <= 280),
  cancelled_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cleanups_meet_at ON public.cleanups (meet_at);
CREATE INDEX IF NOT EXISTS cleanups_location ON public.cleanups USING gist (location);

CREATE TABLE IF NOT EXISTS public.cleanup_attendees (
  cleanup_id uuid NOT NULL REFERENCES public.cleanups (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  joined_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cleanup_id, user_id)
);

ALTER TABLE public.cleanups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cleanup_attendees ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cleanups, public.cleanup_attendees FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.karela_cleanup_rules()
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO 'public'
AS $$ SELECT jsonb_build_object(
  'min_hours_ahead', 1,     -- plan at least an hour ahead
  'max_days_ahead', 30,
  'open_per_squad', 3,      -- upcoming cleanups a squad can have at once
  'max_attendees', 50,
  'list_radius_m', 10000    -- shown to people within 10 km
) $$;

-- One cleanup as the app sees it (no names: only how many are going).
CREATE OR REPLACE FUNCTION public.karela_cleanup_json(c public.cleanups, p_user uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT jsonb_build_object(
    'id', c.id,
    'category', c.category,
    'latitude', ST_Y(c.location::geometry),
    'longitude', ST_X(c.location::geometry),
    'meet_at', c.meet_at,
    'note', c.note,
    'host', (SELECT name FROM public.squads WHERE id = c.squad_id),
    'going', (SELECT count(*) FROM public.cleanup_attendees a WHERE a.cleanup_id = c.id),
    'i_am_going', EXISTS (SELECT 1 FROM public.cleanup_attendees a WHERE a.cleanup_id = c.id AND a.user_id = p_user),
    'can_cancel', c.created_by = p_user OR EXISTS (
      SELECT 1 FROM public.squad_members m
      WHERE m.user_id = p_user AND m.squad_id = c.squad_id AND m.role IN ('leader', 'co_leader'))
  )
$$;

-- Leader or co-leader: plan a cleanup at a verified hazard.
CREATE OR REPLACE FUNCTION public.plan_cleanup(p_node uuid, p_meet_at timestamptz, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_uid   uuid := public.karela_require_user();
  m       public.squad_members := public.karela_member(v_uid);
  r       jsonb := public.karela_cleanup_rules();
  n       public.civic_nodes;
  c       public.cleanups;
  v_note  text := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  IF m.user_id IS NULL OR m.role NOT IN ('leader', 'co_leader') THEN
    RAISE EXCEPTION 'Only a squad leader or co-leader can plan a cleanup.';
  END IF;
  SELECT * INTO n FROM public.civic_nodes WHERE id = p_node;
  IF NOT FOUND OR n.status NOT IN ('verified', 'aging') THEN
    RAISE EXCEPTION 'Cleanups are planned at hazards neighbours have verified.';
  END IF;
  IF p_meet_at IS NULL OR p_meet_at < now() + make_interval(hours => (r ->> 'min_hours_ahead')::int)
     OR p_meet_at > now() + make_interval(days => (r ->> 'max_days_ahead')::int) THEN
    RAISE EXCEPTION 'Pick a time between 1 hour and 30 days from now.';
  END IF;
  IF char_length(v_note) > 280 THEN RAISE EXCEPTION 'Keep the note under 280 characters.'; END IF;
  IF (SELECT count(*) FROM public.cleanups
      WHERE squad_id = m.squad_id AND cancelled_at IS NULL AND meet_at > now()) >= (r ->> 'open_per_squad')::int THEN
    RAISE EXCEPTION 'Your squad already has % cleanups coming up.', r ->> 'open_per_squad';
  END IF;

  INSERT INTO public.cleanups (squad_id, created_by, node_id, category, location, meet_at, note)
  VALUES (m.squad_id, v_uid, n.id, n.category, n.location, p_meet_at, v_note)
  RETURNING * INTO c;
  INSERT INTO public.cleanup_attendees (cleanup_id, user_id) VALUES (c.id, v_uid);
  RETURN public.karela_cleanup_json(c, v_uid);
END;
$$;

-- Upcoming cleanups near a point (and any the user is going to), soonest first.
CREATE OR REPLACE FUNCTION public.list_cleanups(p_latitude double precision, p_longitude double precision)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := public.karela_require_user();
  v_pt  geography := ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::geography;
  v_r   float := (public.karela_cleanup_rules() ->> 'list_radius_m')::float;
BEGIN
  RETURN COALESCE((
    SELECT jsonb_agg(public.karela_cleanup_json(c, v_uid) ORDER BY c.meet_at)
    FROM public.cleanups c
    WHERE c.cancelled_at IS NULL
      AND c.meet_at > now() - interval '3 hours'
      AND (ST_DWithin(c.location, v_pt, v_r)
           OR EXISTS (SELECT 1 FROM public.cleanup_attendees a WHERE a.cleanup_id = c.id AND a.user_id = v_uid))
  ), '[]'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.join_cleanup(p_cleanup uuid, p_going boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := public.karela_require_user();
  c     public.cleanups;
BEGIN
  SELECT * INTO c FROM public.cleanups WHERE id = p_cleanup FOR UPDATE;
  IF NOT FOUND OR c.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'This cleanup was cancelled.'; END IF;
  IF p_going THEN
    IF c.meet_at < now() - interval '3 hours' THEN RAISE EXCEPTION 'This cleanup is over.'; END IF;
    IF (SELECT count(*) FROM public.cleanup_attendees WHERE cleanup_id = c.id)
       >= (public.karela_cleanup_rules() ->> 'max_attendees')::int THEN
      RAISE EXCEPTION 'This cleanup is full.';
    END IF;
    INSERT INTO public.cleanup_attendees (cleanup_id, user_id) VALUES (c.id, v_uid) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.cleanup_attendees WHERE cleanup_id = c.id AND user_id = v_uid;
  END IF;
  RETURN public.karela_cleanup_json(c, v_uid);
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_cleanup(p_cleanup uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := public.karela_require_user();
  c     public.cleanups;
BEGIN
  SELECT * INTO c FROM public.cleanups WHERE id = p_cleanup FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cleanup not found.'; END IF;
  IF NOT (public.karela_cleanup_json(c, v_uid) ->> 'can_cancel')::boolean THEN
    RAISE EXCEPTION 'Only the person who planned it, or their squad leader or co-leader, can cancel it.';
  END IF;
  UPDATE public.cleanups SET cancelled_at = now() WHERE id = c.id RETURNING * INTO c;
  RETURN public.karela_cleanup_json(c, v_uid);
END;
$$;

-- ---------- Who can call what ----------
REVOKE ALL ON FUNCTION public.get_my_squad_listing(), public.set_squad_listing(boolean, text),
  public.list_open_squads(text), public.request_join_open_squad(uuid),
  public.plan_cleanup(uuid, timestamptz, text),
  public.list_cleanups(double precision, double precision), public.join_cleanup(uuid, boolean),
  public.cancel_cleanup(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.karela_cleanup_json(public.cleanups, uuid), public.karela_cleanup_rules()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_squad_listing(), public.set_squad_listing(boolean, text),
  public.list_open_squads(text), public.request_join_open_squad(uuid),
  public.plan_cleanup(uuid, timestamptz, text),
  public.list_cleanups(double precision, double precision), public.join_cleanup(uuid, boolean),
  public.cancel_cleanup(uuid) TO authenticated;
