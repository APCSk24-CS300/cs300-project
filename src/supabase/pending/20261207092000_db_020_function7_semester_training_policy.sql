BEGIN;
CREATE TABLE IF NOT EXISTS "SemesterTrainingPolicy" (
  semester_id integer PRIMARY KEY REFERENCES "Semester"(semester_id),
  policy_key text NOT NULL REFERENCES "TrainingPolicy"(policy_key),
  interpretation_revision text NOT NULL CHECK (btrim(interpretation_revision) <> ''),
  approved_by_user_id text NOT NULL REFERENCES "User"(user_id),
  approval_ref text NOT NULL CHECK (btrim(approval_ref) <> ''),
  publication_ref text NOT NULL CHECK (btrim(publication_ref) <> ''),
  approved_at timestamptz NOT NULL CHECK (isfinite(approved_at)),
  published_at timestamptz NOT NULL CHECK (isfinite(published_at) AND approved_at <= published_at)
);

CREATE OR REPLACE FUNCTION function7_check_semester_training_policy() RETURNS trigger
LANGUAGE plpgsql SET search_path TO pg_catalog, public AS $$
DECLARE effective_at timestamptz;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Published semester training policy bindings are immutable';
  END IF;
  SELECT starts_at::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh' INTO effective_at
    FROM public."Semester" WHERE semester_id = NEW.semester_id FOR SHARE;
  IF effective_at IS NULL OR NEW.published_at >= effective_at THEN
    RAISE EXCEPTION 'Semester training policy publication must precede the effective semester';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE TRIGGER function7_check_semester_training_policy
BEFORE INSERT OR UPDATE OR DELETE ON "SemesterTrainingPolicy"
FOR EACH ROW EXECUTE FUNCTION function7_check_semester_training_policy();

INSERT INTO schema_migrations(name) VALUES ('020_function7_semester_training_policy') ON CONFLICT DO NOTHING;
COMMIT;
