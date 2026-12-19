-- Grant the Express runtime its app-managed access to the table introduced by Discovery alignment.
-- The deploy baseline enables RLS and grants core tables before the activity feature migrations run.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
        RAISE EXCEPTION 'Run 20261201000000_app_runtime_access.sql first: role app_runtime is missing';
    END IF;
END;
$$;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."ActivityEligibleYear" TO app_runtime;
ALTER TABLE public."ActivityEligibleYear" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname='public' AND tablename='ActivityEligibleYear' AND policyname='app_runtime_full_access'
    ) THEN
        CREATE POLICY app_runtime_full_access ON public."ActivityEligibleYear"
            FOR ALL TO app_runtime USING (true) WITH CHECK (true);
    END IF;
END;
$$;

COMMIT;
