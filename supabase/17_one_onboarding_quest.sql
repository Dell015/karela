-- 17: only one open first-week quest per day number.
--
-- Why: three screens (Home, Quests, useQuestEngine) all call
-- QuestEngine.generateQuests with stats that can be a step behind, and an
-- unfinished "Day 1" was never expired, so a new "Day 1" was added each time.
--
-- Run on the APP Supabase project only (karela), after it is restored from pause.
-- Safe to run more than once.

-- 1. Keep the open copy with the most progress (oldest if tied); expire the rest.
WITH ranked AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY user_id, onboarding_day
           ORDER BY current_value DESC, created_at ASC
         ) AS rn
  FROM public.missions
  WHERE status = 'active' AND onboarding_day IS NOT NULL
)
UPDATE public.missions m
SET status = 'expired'
FROM ranked r
WHERE m.id = r.id AND r.rn > 1;

-- 2. From now on the database refuses a second open copy.
CREATE UNIQUE INDEX IF NOT EXISTS missions_one_open_onboarding_day
  ON public.missions (user_id, onboarding_day)
  WHERE status = 'active' AND onboarding_day IS NOT NULL;
