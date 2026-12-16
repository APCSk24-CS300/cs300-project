-- Mirror db/migrations/027_ai_participated_categories.sql for hosted databases.
-- The categories a student has verified participation in, so the ranking of their activity search can treat
-- categories they keep joining as preferences. (Hosted "Participation" has no invalidated_at column yet: it comes
-- with the pending function7 migrations; every verified participation counts until then.)
DO $view$
BEGIN
  IF to_regclass('public.ai_my_participated_category_v') IS NOT NULL
     AND (
       SELECT count(*) = 3
       FROM pg_attribute
       WHERE attrelid=to_regclass('public.ai_my_participated_category_v')
         AND attname IN ('user_id', 'category_id', 'participations')
         AND NOT attisdropped
     ) THEN
    RAISE NOTICE 'AI participated category view is already current; skipping';
    RETURN;
  END IF;

  EXECUTE $ddl$
CREATE OR REPLACE VIEW public.ai_my_participated_category_v WITH (security_invoker = false) AS
SELECT r.user_id, a.category_id, count(*)::int AS participations
FROM public."Participation" p
JOIN public."Registration" r ON r.registration_id = p.registration_id
JOIN public."Activity" a ON a.activity_id = r.activity_id
GROUP BY r.user_id, a.category_id
  $ddl$;
END $view$;

REVOKE ALL ON public.ai_my_participated_category_v FROM anon, authenticated;
GRANT SELECT ON public.ai_my_participated_category_v TO ai_gateway;
