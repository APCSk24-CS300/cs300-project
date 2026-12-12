BEGIN;

CREATE OR REPLACE FUNCTION public.phase_d_allow_first_occurrence() RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='phase_c_requests') THEN
    ALTER POLICY phase_d_requests_state_insert ON public."TrainingEvidenceState"
      WITH CHECK (activity_id IS NULL);
  END IF;
END
$$;
REVOKE ALL ON FUNCTION public.phase_d_allow_first_occurrence() FROM PUBLIC;
-- The existing deferred Request evidence trigger still requires an approved
-- UC-33 decision and its receipt for every event written by phase_c_requests.
SELECT public.phase_d_allow_first_occurrence();

INSERT INTO public.schema_migrations(name) VALUES ('032_request_reviewed_occurrences') ON CONFLICT DO NOTHING;
COMMIT;
