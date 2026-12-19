-- Activity Registration created this table and sequence after the baseline runtime grants.
BEGIN;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."RegistrationSession" TO app_runtime;
ALTER TABLE public."RegistrationSession" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname='public' AND tablename='RegistrationSession' AND policyname='app_runtime_full_access'
    ) THEN
        CREATE POLICY app_runtime_full_access ON public."RegistrationSession"
            FOR ALL TO app_runtime USING (true) WITH CHECK (true);
    END IF;
END;
$$;
GRANT USAGE, SELECT ON SEQUENCE public.registration_queue_seq TO app_runtime;
COMMIT;
