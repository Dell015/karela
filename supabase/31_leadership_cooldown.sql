-- ============================================================
-- KARELA SUPABASE - 31: leadership changes hands at most once a week (QA N2)
-- Run after 30_civic_photo_required.sql.
--
-- The spec asked for a limit and left the number open. Decided 2026-12-10:
-- a leader can hand over leadership once every 7 days, the same as renaming,
-- so a squad can't be passed around to dodge the other rules. When a leader
-- leaves the squad, the automatic handover (11_) still always happens, and
-- it starts the 7 days too.
-- Safe to run more than once.
-- ============================================================

ALTER TABLE public.squads ADD COLUMN IF NOT EXISTS leader_changed_at timestamptz;

CREATE OR REPLACE FUNCTION public.karela_squad_rules()
RETURNS jsonb
LANGUAGE sql IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'min_level', 3,
    'min_members', 3,
    'max_members', 12,
    'max_pending', 10,
    'rename_days', 7,
    'handover_days', 7,
    'rejoin_hours', 24,
    'shield_cost', 200,
    'shield_opens', '18:00'
  )
$$;

-- Any change of leader (handover or automatic) records the time.
CREATE OR REPLACE FUNCTION public.karela_note_leader_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.role = 'leader' AND OLD.role IS DISTINCT FROM 'leader' THEN
    UPDATE public.squads SET leader_changed_at = now() WHERE id = NEW.squad_id;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS karela_note_leader_change ON public.squad_members;
CREATE TRIGGER karela_note_leader_change
  AFTER UPDATE OF role ON public.squad_members
  FOR EACH ROW EXECUTE FUNCTION public.karela_note_leader_change();
REVOKE ALL ON FUNCTION public.karela_note_leader_change() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.set_squad_role(p_user uuid, p_role text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_uid    uuid := public.karela_require_user();
  v_me     public.squad_members := public.karela_member(v_uid);
  v_target public.squad_members := public.karela_member(p_user);
  v_days   int := (public.karela_squad_rules() ->> 'handover_days')::int;
  v_last   timestamptz;
BEGIN
  IF v_me.user_id IS NULL OR v_me.role <> 'leader' THEN
    RAISE EXCEPTION 'Only the leader can change roles.';
  END IF;
  IF v_target.user_id IS NULL OR v_target.squad_id <> v_me.squad_id OR p_user = v_uid THEN
    RAISE EXCEPTION 'Pick someone else in your squad.';
  END IF;
  IF p_role = 'leader' THEN
    SELECT leader_changed_at INTO v_last FROM public.squads WHERE id = v_me.squad_id;
    IF v_last IS NOT NULL AND v_last > now() - make_interval(days => v_days) THEN
      RAISE EXCEPTION 'Leadership changed hands recently. You can hand it over again on %.',
        to_char((v_last + make_interval(days => v_days)) AT TIME ZONE 'Asia/Manila', 'FMMonth FMDD');
    END IF;
    UPDATE public.squad_members SET role = 'co_leader' WHERE user_id = v_uid;
    UPDATE public.squad_members SET role = 'leader' WHERE user_id = p_user;
  ELSIF p_role IN ('co_leader', 'member') THEN
    UPDATE public.squad_members SET role = p_role WHERE user_id = p_user;
  ELSE
    RAISE EXCEPTION 'Unknown role.';
  END IF;
  RETURN public.get_my_squad();
END;
$$;
