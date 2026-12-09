-- ============================================================
-- KARELA SUPABASE - 28: sign-up consent and age on the server (QA H9)
-- Run after 27_reconfirm_limits.sql.
--
-- Before: handle_new_user() dropped the "settings" sent at sign-up, so the
-- person's answer to "Let Ani use Google Gemini" was lost, and the app read a
-- missing answer as yes. It also accepted ages 10 to 17.
-- Now:
--   - ai_consent is saved, and is true only if the person ticked it;
--   - terms_accepted_at records when they agreed to the data notice;
--   - an age under 18 is refused (the form already says 18 and up; this
--     covers sign-ups that skip the app).
-- Safe to run more than once.
-- ============================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  m        jsonb := COALESCE(new.raw_user_meta_data -> 'stats', '{}'::jsonb);
  s        jsonb := COALESCE(new.raw_user_meta_data -> 'settings', '{}'::jsonb);
  v_weight numeric;
  v_height numeric;
  v_age    numeric;
  v_body   jsonb := '{}'::jsonb;
BEGIN
  -- Read numbers defensively: a non-numeric value becomes NULL, not an error.
  v_weight := CASE WHEN (m ->> 'weight') ~ '^[0-9]+(\.[0-9]+)?$' THEN (m ->> 'weight')::numeric END;
  v_height := CASE WHEN (m ->> 'height') ~ '^[0-9]+(\.[0-9]+)?$' THEN (m ->> 'height')::numeric END;
  v_age    := CASE WHEN (m ->> 'age')    ~ '^[0-9]+$'             THEN (m ->> 'age')::numeric    END;

  IF v_age IS NOT NULL AND v_age < 18 THEN
    RAISE EXCEPTION 'Karela is for ages 18 and up.';
  END IF;

  IF v_weight BETWEEN 20 AND 300 THEN
    v_body := v_body || jsonb_build_object('weight', v_weight, 'target_weight', v_weight);
  END IF;
  IF v_height BETWEEN 100 AND 250 THEN
    v_body := v_body || jsonb_build_object('height', v_height);
  END IF;
  IF v_age BETWEEN 18 AND 100 THEN
    v_body := v_body || jsonb_build_object('age', v_age);
  END IF;
  IF v_body ? 'weight' AND v_body ? 'height' THEN
    v_body := v_body || jsonb_build_object(
      'bmi', round(v_weight / ((v_height / 100) * (v_height / 100)), 2)
    );
  END IF;

  INSERT INTO public.profiles (id, email, display_name, username, stats, settings)
  VALUES (
    new.id,
    new.email,
    left(COALESCE(new.raw_user_meta_data ->> 'display_name', 'New Strider'), 60),
    left(COALESCE(new.raw_user_meta_data ->> 'username', 'Strider_' || substr(new.id::text, 1, 4)), 30),
    jsonb_build_object(
      'level', 1, 'xp', 0, 'gems', 0,
      'streak', 0, 'longest_streak', 0, 'streak_freeze_count', 0,
      'fitness_score', 1.0,
      'total_distance_km', 0, 'total_calories_burned', 0,
      'total_missions_completed', 0, 'avg_pace_mins_km', 0
    ) || v_body,
    jsonb_build_object(
      'units', 'metric',
      'notifications', true,
      -- Only an explicit true is consent.
      'ai_consent', COALESCE(s ->> 'ai_consent', '') = 'true'
    ) || CASE WHEN COALESCE(s ->> 'terms_accepted', '') = 'true'
              THEN jsonb_build_object('terms_accepted_at', now()) ELSE '{}'::jsonb END
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN new;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
