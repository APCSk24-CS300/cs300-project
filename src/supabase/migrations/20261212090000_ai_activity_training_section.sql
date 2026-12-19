-- Mirror db/migrations/026_ai_activity_training_section.sql for hosted databases.
-- search_activities ranks a student's open results by their interests (category_id) and by the score
-- categories they are missing points in (training_section_key). Append the columns to preserve the
-- existing view columns, owner, and least-privilege AI grants.
DO $view$
BEGIN
  IF to_regclass('public.ai_activity_public_v') IS NOT NULL
     AND (
       SELECT count(*) = 2
       FROM pg_attribute
       WHERE attrelid=to_regclass('public.ai_activity_public_v')
         AND attname IN ('category_id', 'training_section_key')
         AND NOT attisdropped
     ) THEN
    RAISE NOTICE 'AI activity training section view is already current; skipping';
    RETURN;
  END IF;

  EXECUTE $ddl$
CREATE OR REPLACE VIEW public.ai_activity_public_v WITH (security_invoker = false) AS
SELECT a.activity_id, a.title, a.description, a.eligibility_notes,
       c.name AS category, a.semester_id, o.name AS organization,
       a.capacity, a.registration_opens_at, a.registration_closes_at, a.status,
       (SELECT sum(s.base_points)
          FROM public."ActivityScore" s
         WHERE s.activity_id = a.activity_id) AS base_points,
       a.capacity - (SELECT count(*) FROM public."Registration" r
                     WHERE r.activity_id = a.activity_id
                       AND r.status IN ('pending_approval', 'confirmed')) AS seats_left,
       (SELECT array_agg(e.faculty_id)
          FROM public."ActivityEligibility" e
         WHERE e.activity_id = a.activity_id) AS faculty_ids,
       (SELECT json_agg(json_build_object('starts_at', s.starts_at, 'ends_at', s.ends_at, 'location', s.location)
                        ORDER BY s.starts_at)
          FROM public."ActivitySchedule" s
         WHERE s.activity_id = a.activity_id) AS schedule,
       a.category_id,
       a.training_section_key
FROM public."Activity" a
JOIN public."ActivityCategory" c ON c.category_id = a.category_id
JOIN public."Organization" o ON o.organization_id = a.organization_id
WHERE a.status IN ('published', 'ongoing')
  $ddl$;
END $view$;

REVOKE ALL ON public.ai_activity_public_v FROM anon, authenticated;
