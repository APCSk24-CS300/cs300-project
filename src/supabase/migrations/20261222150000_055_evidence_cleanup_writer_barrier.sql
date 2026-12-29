BEGIN;

-- The invoker writer barrier checks the runtime session's signed scope while
-- the SECURITY DEFINER cleanup runs as its dedicated NOLOGIN owner.
GRANT EXECUTE ON FUNCTION public.phase_d_scoring_claims() TO phase_c_evidence_cleanup;

INSERT INTO public.schema_migrations (name) VALUES ('055_evidence_cleanup_writer_barrier');
COMMIT;
