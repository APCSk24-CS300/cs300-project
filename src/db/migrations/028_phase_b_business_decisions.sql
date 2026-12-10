BEGIN;

-- NULL preserves schedules whose obligations were never recorded.
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS is_mandatory boolean;
ALTER TABLE "SemesterTrainingPolicy" ADD COLUMN IF NOT EXISTS initialized_current boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION function7_check_semester_training_policy() RETURNS trigger
LANGUAGE plpgsql SET search_path TO pg_catalog, public AS $$
DECLARE term_start date;
DECLARE term_end date;
DECLARE actual_publication timestamptz;
DECLARE local_day date;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Published semester training policy bindings are immutable';
  END IF;
  SELECT starts_at, ends_at INTO term_start, term_end
    FROM public."Semester" WHERE semester_id = NEW.semester_id FOR SHARE;
  IF term_start IS NULL OR NOT isfinite(term_start) OR NOT isfinite(term_end) THEN
    RAISE EXCEPTION 'Semester training policy requires a finite academic term';
  END IF;
  IF NEW.initialized_current THEN
    actual_publication := clock_timestamp();
    local_day := (actual_publication AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
    IF local_day NOT BETWEEN term_start AND term_end OR
       (SELECT count(*) FROM public."Semester" WHERE local_day BETWEEN starts_at AND ends_at) <> 1 THEN
      RAISE EXCEPTION 'Current-semester initialization requires a unique current academic term';
    END IF;
    NEW.published_at := actual_publication;
  ELSIF NEW.published_at >= (term_start::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') THEN
    RAISE EXCEPTION 'Prospective semester training policy publication must precede the effective semester';
  END IF;
  RETURN NEW;
END
$$;

INSERT INTO schema_migrations(name) VALUES ('028_phase_b_business_decisions') ON CONFLICT DO NOTHING;
COMMIT;
