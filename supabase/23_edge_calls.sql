-- ============================================================
-- KARELA SUPABASE - 23: Daily limits for the Edge Functions
-- Run after 22_sector_gems.sql. Part of QA C3.
--
-- The Gemini and weather keys moved out of the app into two Edge Functions
-- (supabase/functions/ani and supabase/functions/weather). Each call is
-- logged here so one account can't run up the bill. Only the functions
-- (service role) read or write this table: RLS is on with no policies, and
-- users have no grants.
--
-- Rows older than 2 days are deleted by the functions as they go; nothing
-- here is kept long. Deleting an account deletes its rows.
--
-- Safe to run more than once.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.edge_calls (
  id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  kind    text NOT NULL,            -- 'ani' or 'weather'
  at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS edge_calls_user_kind_at ON public.edge_calls (user_id, kind, at);

ALTER TABLE public.edge_calls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.edge_calls FROM anon, authenticated;

-- ---------- Checks (run after) ----------
-- 1. RLS on, no policies:      expect true | 0
-- SELECT relrowsecurity, (SELECT count(*) FROM pg_policies WHERE tablename = 'edge_calls') FROM pg_class WHERE relname = 'edge_calls';
-- 2. Users can't read it:      expect false
-- SELECT has_table_privilege('authenticated', 'public.edge_calls', 'SELECT');
