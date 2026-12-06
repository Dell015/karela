-- 20_lock_missions.sql  (QA M-12)
--
-- Quests are created through the insert trigger (15_server_rewards.sql) and
-- finished by claim_mission / finish_run. The app never deletes a quest. If a
-- client could delete rows, it could remove today's quests and insert fresh
-- ones past the daily limit the insert trigger counts.
--
-- Account deletion (delete_my_account) and reset (reset_my_progress) are
-- SECURITY DEFINER and are not affected.

REVOKE DELETE, TRUNCATE, TRIGGER, REFERENCES ON public.missions FROM anon, authenticated;

-- What stays: SELECT and INSERT (own rows, through RLS and the insert
-- trigger), and UPDATE (status) so the app can expire an active quest.
