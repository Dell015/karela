-- ============================================================
-- KARELA SUPABASE - 30: a civic report needs its own photo (QA C4)
-- Run after 29_speed_quests.sql.
--
-- The rest of C4 is already in place: the server sets the radius (15_), pays
-- only when neighbours confirm (18_), counts only independent reporters,
-- and limits paid reports a day. What was left: a report could be sent with
-- no photo, or with someone else's. Now every new report must point to a
-- photo that
--   - is in the civic-photos bucket (private, JPEG only, 5 MB, 21_),
--   - sits in the reporter's own folder (<user id>/<name>.jpg),
--   - hasn't been used by another report.
-- The app always uploads the photo first, so nothing changes for it.
-- A retry of a report already saved (25_) returns before this check.
-- Safe to run more than once.
-- ============================================================

CREATE OR REPLACE FUNCTION public.karela_check_report_photo()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.photo_url IS NULL OR NEW.photo_url !~ ('^' || NEW.user_id::text || '/[^/]+\.jpg$') THEN
    RAISE EXCEPTION 'Take a photo of the issue to report it.' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'civic-photos' AND name = NEW.photo_url) THEN
    RAISE EXCEPTION 'The photo didn''t finish uploading. Try again.' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.civic_reports WHERE photo_url = NEW.photo_url AND id <> NEW.id) THEN
    RAISE EXCEPTION 'Each report needs its own photo.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS karela_check_report_photo ON public.civic_reports;
CREATE TRIGGER karela_check_report_photo
  BEFORE INSERT ON public.civic_reports
  FOR EACH ROW EXECUTE FUNCTION public.karela_check_report_photo();

REVOKE ALL ON FUNCTION public.karela_check_report_photo() FROM PUBLIC, anon, authenticated;
