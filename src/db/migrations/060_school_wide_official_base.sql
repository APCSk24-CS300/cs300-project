BEGIN;
SET LOCAL search_path = pg_catalog, public;

-- Match Official Base only as an exact key/digest pair. Keep the existing
-- deferred triggers, function OIDs, owners, grants and all evidence checks.
DO $successor$
DECLARE
  target regprocedure;
  ddl text;
  approved CONSTANT text := $match$policy.policy_key='hcmus-1028-2020-handbook-b1' AND policy.publication_receipt->>'packageDigest'='c76dd068fa317c38808f6579eca2096884304abaddcb66d32333cf76f9180ae1'$match$;
  successor CONSTANT text := $match$policy.policy_key='hcmus-1028-2020-handbook-b1-school-wide' AND policy.publication_receipt->>'packageDigest'='8a5b38f8356ca9e8b29e4bfd7b4e44dc9138741fc674b7aa8c2320708c3e91e0'$match$;
  legacy text;
  occurrences integer;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'public.check_declarative_native_award()'::regprocedure,
    'public.check_declarative_request_effect()'::regprocedure
  ] LOOP
    ddl := pg_get_functiondef(target);
    legacy := CASE WHEN target='public.check_declarative_native_award()'::regprocedure
      THEN 'policy.policy_key' ELSE 'm.policy_key' END;
    occurrences := CASE WHEN legacy='policy.policy_key' THEN 1 ELSE 2 END;
    IF length(ddl)-length(replace(ddl,approved,'')) <> occurrences*length(approved)
      OR strpos(ddl,legacy || '<>''hcmus-1028-2020-handbook-b1''')=0 OR strpos(ddl,'hcmus-1028-2020-handbook-b1-school-wide')>0 THEN
      RAISE EXCEPTION 'Unexpected Official Base lineage guard: %',target;
    END IF;
    ddl := replace(ddl,approved,'((' || approved || ') OR (' || successor || '))');
    ddl := replace(ddl,legacy || '<>''hcmus-1028-2020-handbook-b1''',
      legacy || ' NOT IN (''hcmus-1028-2020-handbook-b1'',''hcmus-1028-2020-handbook-b1-school-wide'')');
    EXECUTE ddl;
  END LOOP;
END
$successor$;

INSERT INTO public.schema_migrations(name) VALUES ('060_school_wide_official_base');
COMMIT;
