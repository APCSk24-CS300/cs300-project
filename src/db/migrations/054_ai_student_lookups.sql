-- 054: read-only lookups for the student assistant (specs/003 FR-010, FR-013; design 6.2): the student's own
-- participation verification results and the status of their own requests (appeals, recognition).
-- Narrow views for ai_gateway: no free text (claims, reasons, evidence), no ids or names of other people.
-- The repository always filters by the verified user id. A database without the AI schema, or without the request
-- tables, records the migration and changes nothing for the missing part. Safe to run more than once.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
DO $ai_student_lookups$
BEGIN
  IF to_regrole('ai_gateway') IS NULL THEN
    RETURN;
  END IF;
  IF to_regclass('public."Participation"') IS NOT NULL THEN
    -- One row per verified participation: verified, or invalidated afterwards (migration 011).
    EXECUTE $ddl$
      CREATE OR REPLACE VIEW public.ai_my_participation_v AS
      SELECT r.user_id, r.activity_id, a.title AS activity_title, c.name AS category,
             CASE WHEN p.invalidated_at IS NULL THEN 'verified' ELSE 'invalidated' END AS result,
             p.verified_at, p.invalidated_at
      FROM public."Participation" p
      JOIN public."Registration" r ON r.registration_id = p.registration_id
      JOIN public."Activity" a ON a.activity_id = r.activity_id
      LEFT JOIN public."ActivityCategory" c ON c.category_id = a.category_id
    $ddl$;
    GRANT SELECT ON public.ai_my_participation_v TO ai_gateway;
  END IF;
  IF to_regclass('public."ManagedRequest"') IS NOT NULL THEN
    -- Kind, status and dates of the student's own requests; the claim and subject texts stay out.
    EXECUTE $ddl$
      CREATE OR REPLACE VIEW public.ai_my_request_v AS
      SELECT m.owner_id AS user_id, m.kind, m.status, m.semester_id, m.activity_id, a.title AS activity_title,
             m.submitted_at, m.withdrawn_at
      FROM public."ManagedRequest" m
      LEFT JOIN public."Activity" a ON a.activity_id = m.activity_id
    $ddl$;
    GRANT SELECT ON public.ai_my_request_v TO ai_gateway;
  END IF;
END
$ai_student_lookups$;
INSERT INTO public.schema_migrations (name) VALUES ('054_ai_student_lookups') ON CONFLICT (name) DO NOTHING;
COMMIT;
