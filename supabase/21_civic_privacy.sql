-- ============================================================
-- KARELA SUPABASE - 21: Civic photos and reports are private
-- Run after 20_lock_missions.sql. Fixes QA H5 and H6.
--
-- H5: the civic-photos bucket was public, with no size or type limit, and
--     any logged-in user could upload anywhere in it. Now:
--       - the bucket is private (no public URLs)
--       - 5 MB limit, JPEG only (the app sends JPEG)
--       - users upload, list and delete only inside their own folder
--         civic-photos/<user id>/..., and can read only their own photos
--     The app stores the photo's path in civic_reports.photo_url, not a URL.
--     Nothing in the app shows report photos today. When an LGU view needs
--     them, give it signed URLs from a server function.
--
-- H6: every logged-in user could read every civic report (who, where, when),
--     and every node's created_by. Now:
--       - civic_reports: users read only their own rows
--       - civic_nodes: readable by logged-in users, every column except
--         created_by
--       - get_nearby_nodes returns NULL for created_by
--       - anon can read neither table
--       - civic_nodes leaves the realtime feed (the app doesn't subscribe to
--         it, and the feed would send whole rows)
--
-- Safe to run more than once.
-- ============================================================

-- ---------- H5: photo bucket ----------
UPDATE storage.buckets
   SET public = false,
       file_size_limit = 5242880,               -- 5 MB
       allowed_mime_types = ARRAY['image/jpeg']
 WHERE id = 'civic-photos';

DROP POLICY IF EXISTS "Civic photos are publicly readable" ON storage.objects;
DROP POLICY IF EXISTS "Users can read own civic photos"     ON storage.objects;
CREATE POLICY "Users can read own civic photos"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'civic-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Users can upload civic photos" ON storage.objects;
CREATE POLICY "Users can upload civic photos"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'civic-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
-- "Users can delete own civic photos" (04_) already checks the folder.

-- ---------- H6: reports ----------
DROP POLICY IF EXISTS "Users can read all reports" ON public.civic_reports;
DROP POLICY IF EXISTS "Users can read own reports" ON public.civic_reports;
CREATE POLICY "Users can read own reports"
  ON public.civic_reports FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

REVOKE ALL ON public.civic_reports FROM anon;

-- ---------- H6: nodes without created_by ----------
REVOKE ALL ON public.civic_nodes FROM anon;
REVOKE SELECT ON public.civic_nodes FROM authenticated;
GRANT SELECT (id, location, category, status, confidence, decay_rate,
              report_count, first_reported, verified_at, last_confirmed,
              zone_name)
  ON public.civic_nodes TO authenticated;

CREATE OR REPLACE FUNCTION public.get_nearby_nodes(
  p_latitude DOUBLE PRECISION,
  p_longitude DOUBLE PRECISION,
  p_radius_meters DOUBLE PRECISION DEFAULT 500.0,
  p_status TEXT DEFAULT NULL
)
RETURNS TABLE(id UUID, latitude DOUBLE PRECISION, longitude DOUBLE PRECISION,
              category TEXT, status TEXT, confidence DOUBLE PRECISION,
              decay_rate DOUBLE PRECISION, report_count INTEGER,
              first_reported TIMESTAMPTZ, verified_at TIMESTAMPTZ,
              last_confirmed TIMESTAMPTZ, created_by UUID, zone_name TEXT,
              distance_meters DOUBLE PRECISION)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_point GEOGRAPHY;
BEGIN
  v_point := ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::GEOGRAPHY;

  RETURN QUERY
  SELECT
    n.id,
    ST_Y(n.location::geometry) AS latitude,
    ST_X(n.location::geometry) AS longitude,
    n.category,
    n.status,
    n.confidence,
    n.decay_rate,
    n.report_count,
    n.first_reported,
    n.verified_at,
    n.last_confirmed,
    NULL::UUID AS created_by,          -- H6: never sent to the app
    n.zone_name,
    ST_Distance(n.location, v_point) AS distance_meters
  FROM public.civic_nodes n
  WHERE ST_DWithin(n.location, v_point, LEAST(p_radius_meters, 5000))
    AND (p_status IS NULL OR n.status = p_status)
    AND n.status != 'expired'
  ORDER BY ST_Distance(n.location, v_point);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_nearby_nodes(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_nearby_nodes(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TEXT) TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication_tables
              WHERE pubname = 'supabase_realtime'
                AND schemaname = 'public' AND tablename = 'civic_nodes') THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.civic_nodes;
  END IF;
END $$;

-- ---------- Checks (run after) ----------
-- 1. Bucket private, 5 MB, JPEG:      expect false | 5242880 | {image/jpeg}
-- SELECT public, file_size_limit, allowed_mime_types FROM storage.buckets WHERE id = 'civic-photos';
-- 2. Report read rule:                expect one row, "Users can read own reports"
-- SELECT policyname FROM pg_policies WHERE tablename = 'civic_reports' AND cmd = 'SELECT';
-- 3. created_by hidden:               expect false
-- SELECT has_column_privilege('authenticated', 'public.civic_nodes', 'created_by', 'SELECT');
-- 4. status still readable:           expect true
-- SELECT has_column_privilege('authenticated', 'public.civic_nodes', 'status', 'SELECT');
