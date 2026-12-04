-- Grant the Express database role access to tables and the identity sequence
-- introduced by numbered migrations 002-007.
DO $$
DECLARE table_name text;
DECLARE sequence_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['ImportSession', 'ActivityEligibleYear', 'ActivityAttachment'] LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO app_runtime', table_name);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=table_name AND policyname='app_runtime_full_access') THEN
      EXECUTE format('CREATE POLICY app_runtime_full_access ON public.%I FOR ALL TO app_runtime USING (true) WITH CHECK (true)', table_name);
    END IF;
  END LOOP;

  sequence_name := pg_get_serial_sequence('public."ActivityCategory"', 'category_id');
  IF sequence_name IS NOT NULL THEN
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO app_runtime', sequence_name);
  END IF;
  sequence_name := pg_get_serial_sequence('public."ActivityAttachment"', 'attachment_id');
  IF sequence_name IS NOT NULL THEN
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO app_runtime', sequence_name);
  END IF;
END $$;
