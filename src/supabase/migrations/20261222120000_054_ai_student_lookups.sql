-- Mirror db/migrations/054_ai_student_lookups.sql for hosted databases (specs/003 FR-010, FR-013).
-- Narrow read-only views for the student assistant: the student's own participation results and request statuses.
-- No free text (claims, reasons, evidence) and no other person's ids or names. Each view is created only when its
-- source tables exist on the hosted database.
DO $ai_student_lookups$
BEGIN
  IF to_regrole('ai_gateway') IS NULL THEN
    RETURN;
  END IF;
  IF to_regclass('public."Participation"') IS NOT NULL THEN
    EXECUTE $ddl$
      CREATE OR REPLACE VIEW public.ai_my_participation_v WITH (security_invoker = false) AS
      SELECT r.user_id, r.activity_id, a.title AS activity_title, c.name AS category,
             CASE WHEN p.invalidated_at IS NULL THEN 'verified' ELSE 'invalidated' END AS result,
             p.verified_at, p.invalidated_at
      FROM public."Participation" p
      JOIN public."Registration" r ON r.registration_id = p.registration_id
      JOIN public."Activity" a ON a.activity_id = r.activity_id
      LEFT JOIN public."ActivityCategory" c ON c.category_id = a.category_id
    $ddl$;
    REVOKE ALL ON public.ai_my_participation_v FROM anon, authenticated;
    GRANT SELECT ON public.ai_my_participation_v TO ai_gateway;
  END IF;
  IF to_regclass('public."ManagedRequest"') IS NOT NULL THEN
    EXECUTE $ddl$
      CREATE OR REPLACE VIEW public.ai_my_request_v WITH (security_invoker = false) AS
      SELECT m.owner_id AS user_id, m.kind, m.status, m.semester_id, m.activity_id, a.title AS activity_title,
             m.submitted_at, m.withdrawn_at
      FROM public."ManagedRequest" m
      LEFT JOIN public."Activity" a ON a.activity_id = m.activity_id
    $ddl$;
    REVOKE ALL ON public.ai_my_request_v FROM anon, authenticated;
    GRANT SELECT ON public.ai_my_request_v TO ai_gateway;
  END IF;
END
$ai_student_lookups$;
