-- Policy-only counterpart of hosted 20261205180400. Reference objects are transactional.
BEGIN;
SET LOCAL search_path TO public;
CREATE SCHEMA function7_policy_expected;
DO $prepare$
DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['function7_policy_expected','public'] LOOP
    PERFORM set_config('search_path', target || ', public', true);
    EXECUTE $tables$
CREATE TABLE IF NOT EXISTS "TrainingPolicy" (
 policy_key text PRIMARY KEY CHECK (btrim(policy_key) <> ''),
 definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS "TrainingPolicySection" (
 policy_key text NOT NULL REFERENCES "TrainingPolicy"(policy_key),
 section_key text NOT NULL CHECK (section_key ~ '^[1-6][.][0-9]+([.][0-9]+)?$'),
 category smallint NOT NULL CHECK (category BETWEEN 1 AND 6),
 PRIMARY KEY(policy_key,section_key),
 CHECK (split_part(section_key,'.',1)::smallint = category)
);
CREATE TABLE IF NOT EXISTS "TrainingPolicyRule" (
 policy_key text NOT NULL,
 rule_key text NOT NULL,
 section_key text NOT NULL,
 metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata) = 'object'),
 PRIMARY KEY(policy_key,rule_key),
 FOREIGN KEY(policy_key,section_key) REFERENCES "TrainingPolicySection"(policy_key,section_key),
 CHECK (metadata->>'id' IS NOT NULL AND metadata->>'id' = rule_key),
 CHECK (metadata->>'section' IS NOT NULL AND metadata->>'section' = section_key)
);
CREATE TABLE IF NOT EXISTS "TrainingPolicyEvidence" (
 evidence_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 student_user_id text NOT NULL REFERENCES "Student"(user_id),
 semester_id integer NOT NULL REFERENCES "Semester"(semester_id),
 policy_key text NOT NULL,
 rule_key text NOT NULL,
 activity_id text REFERENCES "Activity"(activity_id),
 occurrence_key text NOT NULL CHECK (btrim(occurrence_key)<>''),
 evidence_ref text NOT NULL CHECK (btrim(evidence_ref)<>''),
 measurement numeric,
 reviewed_points numeric,
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected')),
 verified_by_user_id text REFERENCES "User"(user_id),
 verified_at timestamptz,
 FOREIGN KEY(policy_key,rule_key) REFERENCES "TrainingPolicyRule"(policy_key,rule_key),
 UNIQUE(student_user_id,semester_id,policy_key,rule_key,occurrence_key),
 CHECK ((status='verified' AND verified_by_user_id IS NOT NULL AND verified_at IS NOT NULL) OR (status<>'verified' AND verified_by_user_id IS NULL AND verified_at IS NULL))
);
CREATE TABLE IF NOT EXISTS "TrainingAssessmentContext" (
 student_user_id text NOT NULL REFERENCES "Student"(user_id),
 semester_id integer NOT NULL REFERENCES "Semester"(semester_id),
 discipline text NOT NULL CHECK (discipline IN ('none','reprimand','warning')),
 disability boolean NOT NULL, suspended boolean NOT NULL, expelled boolean NOT NULL,
 evidence_ref text NOT NULL CHECK (btrim(evidence_ref)<>''),
 verified_by_user_id text NOT NULL REFERENCES "User"(user_id),
 verified_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(student_user_id,semester_id)
);
$tables$;
  END LOOP;
END
$prepare$;
SET LOCAL search_path TO public;

-- Catalog comparison ignores constraint names and hosted reader security policy.
DO $verify$
DECLARE
  table_name text;
  actual regclass;
  expected regclass;
  actual_signature jsonb;
  expected_signature jsonb;
  column_signature constant text := $query$
    SELECT jsonb_agg(jsonb_build_array(attname, atttypid, atttypmod, attnotnull, attidentity,
      attgenerated, attcollation, pg_get_expr(adbin, adrelid)) ORDER BY attnum)
    FROM pg_attribute LEFT JOIN pg_attrdef ON adrelid = attrelid AND adnum = attnum
    WHERE attrelid = $1 AND attnum > 0 AND NOT attisdropped
  $query$;
  constraint_signature constant text := $query$
    SELECT jsonb_agg(def ORDER BY def) FROM (
      SELECT jsonb_build_array(contype, convalidated,
        replace(pg_get_constraintdef(oid), 'function7_policy_expected.', '')) AS def
      FROM pg_constraint WHERE conrelid = $1
    ) constraints
  $query$;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['TrainingPolicy','TrainingPolicySection','TrainingPolicyRule',
      'TrainingPolicyEvidence','TrainingAssessmentContext'] LOOP
    actual := format('public.%I', table_name)::regclass;
    expected := format('function7_policy_expected.%I', table_name)::regclass;
    IF (SELECT relkind <> 'r' FROM pg_class WHERE oid = actual) THEN
      RAISE EXCEPTION 'Function 7 incompatible policy object %', table_name;
    END IF;
    EXECUTE column_signature INTO actual_signature USING actual;
    EXECUTE column_signature INTO expected_signature USING expected;
    IF actual_signature IS DISTINCT FROM expected_signature THEN
      RAISE EXCEPTION 'Function 7 incompatible policy columns for %', table_name;
    END IF;
    EXECUTE constraint_signature INTO actual_signature USING actual;
    EXECUTE constraint_signature INTO expected_signature USING expected;
    IF actual_signature IS DISTINCT FROM expected_signature THEN
      RAISE EXCEPTION 'Function 7 incompatible policy constraints for %', table_name;
    END IF;
  END LOOP;
END
$verify$;

SET LOCAL search_path TO function7_policy_expected, public;
INSERT INTO "TrainingPolicy"(policy_key,definition) VALUES ('hcmus-1028-2020-v1','{"id": "hcmus-1028-2020-v1", "source": "docs/assets/training-score-policy.md sections 1–9; Decision 1028/QĐ-KHTN 04/09/2020 as transcribed in that guide", "categoryCaps": [20, 25, 20, 25, 10, 20], "ambiguities": ["Incentives are reported separately; their incorporation into semester total is unspecified.", "No frequency unit means one reviewed assessment until clarified, not an invented per-activity rate.", "Unspecified cumulative outcomes require selection of one reviewed outcome; combinations are rejected.", "Survey rate is unspecified: only a reviewed semester total up to 10 can be entered.", "Fractional classification boundaries, rounding, overlapping disability and discipline restrictions require review.", "Civic orientation 2026–2027 deduction amounts require applicable official assessment; no automatic deduction from topic status."], "assessmentRules": {"semesterTotal": "sum of core categories 1–5; incentives separate pending clarification", "yearTotal": "arithmetic mean of assessed semester scores in the year", "degreeTotal": "arithmetic mean of all assessed semester scores", "classificationRanges": [[90, 100, "Excellent"], [80, 89, "Good"], [65, 79, "Fairly good"], [50, 64, "Average"], [35, 49, "Weak"], [0, 34, "Poor"]], "disciplineCeilings": {"reprimand": "Fairly good", "warning": "Average"}, "disabilityFloor": "Fairly good", "unassessed": ["suspended", "expelled"], "administrativeRules": ["Late graduates assessed while enrolled", "Leave resumes assessment on return", "First program manages dual-program assessment until first-program graduation", "Approved transfers retain prior results"], "rounding": null}}'::jsonb);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','1.1',1);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','1.2',1);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','1.3.1',1);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','1.3.2',1);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','1.3.3',1);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','1.3.4',1);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','1.3.5',1);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','2.1',2);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','2.2',2);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','2.3',2);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','2.4',2);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','2.5',2);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','3.1',3);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','3.2',3);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','3.3',3);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','3.4',3);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','3.5',3);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','3.6',3);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','4.1',4);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','4.2',4);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','4.3',4);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','4.4',4);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','4.5',4);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','4.6',4);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','5.1',5);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','5.2',5);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','6.1',6);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','6.2',6);
INSERT INTO "TrainingPolicySection"(policy_key,section_key,category) VALUES ('hcmus-1028-2020-v1','6.3',6);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.1.compliance','1.1','{"id": "1.1.compliance", "section": "1.1", "points": 5, "description": "No academic regulation breaches", "unit": "assessment", "group": "academic-conduct", "scope": "semester"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.1.violation','1.1','{"id": "1.1.violation", "section": "1.1", "points": -10, "description": "Recorded academic breach", "unit": "violation", "group": "academic-conduct", "scope": "semester"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.2.gpa-pass','1.2','{"id": "1.2.gpa-pass", "section": "1.2", "points": 5, "description": "Semester GPA on ten-point scale", "unit": "assessment", "group": "gpa", "scope": "semester", "measurement": "gpa", "minimum": 5, "maximumExclusive": 6.5}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.2.gpa-good','1.2','{"id": "1.2.gpa-good", "section": "1.2", "points": 7, "description": "Semester GPA on ten-point scale", "unit": "assessment", "group": "gpa", "scope": "semester", "measurement": "gpa", "minimum": 6.5, "maximumExclusive": 8}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.2.gpa-excellent','1.2','{"id": "1.2.gpa-excellent", "section": "1.2", "points": 10, "description": "Semester GPA on ten-point scale", "unit": "assessment", "group": "gpa", "scope": "semester", "measurement": "gpa", "minimum": 8, "maximumExclusive": 10.000001}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.2.improvement-0','1.2','{"id": "1.2.improvement-0", "section": "1.2", "points": 2, "description": "Positive GPA increase", "unit": "assessment", "group": "gpa-improvement", "scope": "semester", "measurement": "gpaIncrease", "minimum": 0, "maximumExclusive": 0.2, "strictMinimum": true}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.2.improvement-1','1.2','{"id": "1.2.improvement-1", "section": "1.2", "points": 4, "description": "Positive GPA increase", "unit": "assessment", "group": "gpa-improvement", "scope": "semester", "measurement": "gpaIncrease", "minimum": 0.2, "maximumExclusive": 0.4, "strictMinimum": false}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.2.improvement-2','1.2','{"id": "1.2.improvement-2", "section": "1.2", "points": 6, "description": "Positive GPA increase", "unit": "assessment", "group": "gpa-improvement", "scope": "semester", "measurement": "gpaIncrease", "minimum": 0.4, "maximumExclusive": 0.6, "strictMinimum": false}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.2.improvement-3','1.2','{"id": "1.2.improvement-3", "section": "1.2", "points": 8, "description": "Positive GPA increase", "unit": "assessment", "group": "gpa-improvement", "scope": "semester", "measurement": "gpaIncrease", "minimum": 0.6, "maximumExclusive": 0.8, "strictMinimum": false}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.2.improvement-4','1.2','{"id": "1.2.improvement-4", "section": "1.2", "points": 10, "description": "Positive GPA increase", "unit": "assessment", "group": "gpa-improvement", "scope": "semester", "measurement": "gpaIncrease", "minimum": 0.8, "maximumExclusive": 10.000001, "strictMinimum": false}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.3.1.participation','1.3.1','{"id": "1.3.1.participation", "section": "1.3.1", "points": 5, "description": "Qualifying participation; all required competition sessions attended", "unit": "program", "group": "1.3.1-outcome", "scope": "occurrence", "ambiguity": true}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.3.1.first','1.3.1','{"id": "1.3.1.first", "section": "1.3.1", "points": 10, "description": "University-level first prize", "unit": "program", "group": "1.3.1-outcome", "scope": "occurrence", "ambiguity": true}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.3.1.second','1.3.1','{"id": "1.3.1.second", "section": "1.3.1", "points": 9, "description": "University-level second prize", "unit": "program", "group": "1.3.1-outcome", "scope": "occurrence", "ambiguity": true}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.3.1.third','1.3.1','{"id": "1.3.1.third", "section": "1.3.1", "points": 8, "description": "University-level third prize", "unit": "program", "group": "1.3.1-outcome", "scope": "occurrence", "ambiguity": true}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.3.1.consolation','1.3.1','{"id": "1.3.1.consolation", "section": "1.3.1", "points": 7, "description": "University-level consolation prize", "unit": "program", "group": "1.3.1-outcome", "scope": "occurrence", "ambiguity": true}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.3.1.higher-prize','1.3.1','{"id": "1.3.1.higher-prize", "section": "1.3.1", "points": 15, "description": "City/VNU-HCM or higher prize", "unit": "assessment", "group": "1.3.1-outcome", "scope": "occurrence", "ambiguity": true}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.3.2.participation','1.3.2','{"id": "1.3.2.participation", "section": "1.3.2", "points": 5, "description": "Qualifying participation; all required competition sessions attended", "unit": "program", "group": "1.3.2-outcome", "scope": "occurrence", "ambiguity": false}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.3.2.first','1.3.2','{"id": "1.3.2.first", "section": "1.3.2", "points": 10, "description": "University-level first prize", "unit": "program", "group": "1.3.2-outcome", "scope": "occurrence", "ambiguity": false}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.3.2.second','1.3.2','{"id": "1.3.2.second", "section": "1.3.2", "points": 9, "description": "University-level second prize", "unit": "program", "group": "1.3.2-outcome", "scope": "occurrence", "ambiguity": false}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.3.2.third','1.3.2','{"id": "1.3.2.third", "section": "1.3.2", "points": 8, "description": "University-level third prize", "unit": "program", "group": "1.3.2-outcome", "scope": "occurrence", "ambiguity": false}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.3.2.consolation','1.3.2','{"id": "1.3.2.consolation", "section": "1.3.2", "points": 7, "description": "University-level consolation prize", "unit": "program", "group": "1.3.2-outcome", "scope": "occurrence", "ambiguity": false}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.3.2.higher-prize','1.3.2','{"id": "1.3.2.higher-prize", "section": "1.3.2", "points": 15, "description": "City/VNU-HCM or higher prize", "unit": "assessment", "group": "1.3.2-outcome", "scope": "occurrence", "ambiguity": false}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.3.2.organizer','1.3.2','{"id": "1.3.2.organizer", "section": "1.3.2", "points": 10, "description": "Organizing committee duties performed well", "unit": "assessment", "group": "1.3.2-outcome", "scope": "occurrence"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.3.2.collaborator','1.3.2','{"id": "1.3.2.collaborator", "section": "1.3.2", "points": 5, "description": "Organizing committee collaborator", "unit": "assessment", "group": "1.3.2-outcome", "scope": "occurrence"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','3.1.participation','3.1','{"id": "3.1.participation", "section": "3.1", "points": 3, "description": "Qualifying participation; all required competition sessions attended", "unit": "program", "group": "3.1-outcome", "scope": "occurrence", "ambiguity": false}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','3.1.semifinal','3.1','{"id": "3.1.semifinal", "section": "3.1", "points": 5, "description": "Reach semifinals", "unit": "competition", "group": "3.1-outcome", "scope": "occurrence"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','3.1.first','3.1','{"id": "3.1.first", "section": "3.1", "points": 10, "description": "University-level first prize", "unit": "program", "group": "3.1-outcome", "scope": "occurrence", "ambiguity": false}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','3.1.second','3.1','{"id": "3.1.second", "section": "3.1", "points": 9, "description": "University-level second prize", "unit": "program", "group": "3.1-outcome", "scope": "occurrence", "ambiguity": false}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','3.1.third','3.1','{"id": "3.1.third", "section": "3.1", "points": 8, "description": "University-level third prize", "unit": "program", "group": "3.1-outcome", "scope": "occurrence", "ambiguity": false}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','3.1.consolation','3.1','{"id": "3.1.consolation", "section": "3.1", "points": 7, "description": "University-level consolation prize", "unit": "program", "group": "3.1-outcome", "scope": "occurrence", "ambiguity": false}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','3.1.organizer','3.1','{"id": "3.1.organizer", "section": "3.1", "points": 5, "description": "Organizing committee duties performed well", "unit": "assessment", "group": "3.1-outcome", "scope": "occurrence"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','3.1.collaborator','3.1','{"id": "3.1.collaborator", "section": "3.1", "points": 3, "description": "Organizing committee collaborator", "unit": "assessment", "group": "3.1-outcome", "scope": "occurrence"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.3.3.club','1.3.3','{"id": "1.3.3.club", "section": "1.3.3", "points": 5, "description": "Regular academic club/laboratory involvement", "unit": "semester"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.3.4.seminar','1.3.4','{"id": "1.3.4.seminar", "section": "1.3.4", "points": 5, "description": "Attend/organize university-unit research meeting, seminar or specialist session", "unit": "activity", "maxOccurrences": 2}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','1.3.5.paper','1.3.5','{"id": "1.3.5.paper", "section": "1.3.5", "points": 10, "description": "Author peer-reviewed proceedings or journal paper", "unit": "paper"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','2.1.compliance','2.1','{"id": "2.1.compliance", "section": "2.1", "points": 15, "description": "No university regulation violations", "unit": "assessment", "group": "university-conduct", "scope": "semester"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','2.1.reprimand','2.1','{"id": "2.1.reprimand", "section": "2.1", "points": -5, "description": "University violation resulting in reprimand", "unit": "occurrence", "group": "university-violations", "scope": "semester"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','2.1.warning','2.1','{"id": "2.1.warning", "section": "2.1", "points": -15, "description": "Repeated violations or warning-level discipline or higher", "unit": "occurrence", "group": "university-violations", "scope": "semester"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','2.2.promotion','2.2','{"id": "2.2.promotion", "section": "2.2", "points": 5, "description": "Promote campus rules, environment, property or conservation", "unit": "occurrence", "evidence": "Organizer certificate to Student Affairs"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','2.2.award','2.2','{"id": "2.2.award", "section": "2.2", "points": 5, "description": "Additional award for preceding promotion", "unit": "assessment", "requires": "2.2.promotion", "evidence": "Organizer certificate to Student Affairs"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','2.3.security','2.3','{"id": "2.3.security", "section": "2.3", "points": 5, "description": "Contribute to campus security/public order/safety", "unit": "assessment", "evidence": "Organizer certificate to Student Affairs"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','2.3.security-award','2.3','{"id": "2.3.security-award", "section": "2.3", "points": 10, "description": "Additional security/safety award", "unit": "assessment", "requires": "2.3.security"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','2.3.team','2.3','{"id": "2.3.team", "section": "2.3", "points": 5, "description": "Effective campus civility/self-management team participation", "unit": "assessment"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','2.3.leader','2.3','{"id": "2.3.leader", "section": "2.3", "points": 10, "description": "Additional team leader commendation", "unit": "assessment", "requires": "2.3.team", "evidence": "Commendation certificate"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','2.4.survey','2.4','{"id": "2.4.survey", "section": "2.4", "points": null, "description": "Student course/program feedback surveys: individual rate unspecified", "unit": "semester", "maxPoints": 10, "manual": true}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','2.5.absence','2.5','{"id": "2.5.absence", "section": "2.5", "points": 0, "description": "Failure to attend required civic orientation", "unit": "assessment", "zeroCategory": true}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','3.2.healthy','3.2','{"id": "3.2.healthy", "section": "3.2", "points": 3, "description": "Healthy Youth certification", "unit": "occurrence"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','3.3.education','3.3','{"id": "3.3.education", "section": "3.3", "points": 5, "description": "Political/social/cultural/artistic/sport educational activity by eligible university/faculty/dormitory/Union organizer", "unit": "occurrence", "maxOccurrences": 2}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','3.4.participation','3.4','{"id": "3.4.participation", "section": "3.4", "points": 7, "description": "Major volunteer campaign participation", "unit": "activity", "group": "volunteer-campaign", "scope": "occurrence", "ambiguity": true}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','3.4.leader','3.4','{"id": "3.4.leader", "section": "3.4", "points": 10, "description": "Major volunteer campaign leader", "unit": "assessment", "group": "volunteer-campaign", "scope": "occurrence", "ambiguity": true}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','3.4.distinguished','3.4','{"id": "3.4.distinguished", "section": "3.4", "points": 9, "description": "Major volunteer campaign distinguished", "unit": "assessment", "group": "volunteer-campaign", "scope": "occurrence", "ambiguity": true}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','3.5.mobilization','3.5','{"id": "3.5.mobilization", "section": "3.5", "points": 3, "description": "Faculty-level or higher organized activity/mobilization", "unit": "occurrence", "maxOccurrences": 4}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','3.6.club','3.6','{"id": "3.6.club", "section": "3.6", "points": 5, "description": "Hobby/interest club membership", "unit": "semester"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','4.1.blood','4.1','{"id": "4.1.blood", "section": "4.1", "points": 5, "description": "Voluntary blood donation", "unit": "donation"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','4.2.volunteer','4.2','{"id": "4.2.volunteer", "section": "4.2", "points": 5, "description": "Volunteer activity participation", "unit": "occurrence", "group": "volunteer-role", "scope": "occurrence", "ambiguity": true}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','4.2.organizer','4.2','{"id": "4.2.organizer", "section": "4.2", "points": 2, "description": "Active volunteer organizing committee service", "unit": "occurrence", "group": "volunteer-role", "scope": "occurrence", "ambiguity": true}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','4.3.community','4.3','{"id": "4.3.community", "section": "4.3", "points": 5, "description": "Lawful local/social-organization community activity", "unit": "occurrence", "evidence": "Participation certificate to Student Affairs", "group": "community-outcome", "scope": "occurrence", "ambiguity": true}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','4.3.recognition','4.3','{"id": "4.3.recognition", "section": "4.3", "points": 5, "description": "Recognition for local community activity", "unit": "assessment", "evidence": "Commendation certificate to Student Affairs", "group": "community-outcome", "scope": "occurrence", "ambiguity": true}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','4.4.community','4.4','{"id": "4.4.community", "section": "4.4", "points": 5, "description": "Community/social activity by faculty/Union/Association or faculty-level unit", "unit": "occurrence", "maxOccurrences": 2}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','4.5.security','4.5','{"id": "4.5.security", "section": "4.5", "points": 5, "description": "Residential community security/public order/safety", "unit": "assessment"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','4.5.award','4.5','{"id": "4.5.award", "section": "4.5", "points": 10, "description": "Additional residential security award", "unit": "assessment", "requires": "4.5.security"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','4.6.compliance','4.6','{"id": "4.6.compliance", "section": "4.6", "points": 10, "description": "No violation of Party guidelines/state policy/law", "unit": "assessment", "group": "law-conduct", "scope": "semester"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','4.6.violation','4.6','{"id": "4.6.violation", "section": "4.6", "points": -15, "description": "Violation of Party guidelines/state policy/law: frequency unspecified", "unit": "assessment", "group": "law-conduct", "scope": "semester"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','5.1.outstanding','5.1','{"id": "5.1.outstanding", "section": "5.1", "points": 5, "description": "Officer performance: outstanding", "unit": "assessment", "group": "officer-performance", "scope": "semester", "evidence": "Class secret-ballot record; commendation for outstanding"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','5.1.good','5.1','{"id": "5.1.good", "section": "5.1", "points": 4, "description": "Officer performance: good", "unit": "assessment", "group": "officer-performance", "scope": "semester", "evidence": "Class secret-ballot record; commendation for outstanding"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','5.1.satisfactory','5.1','{"id": "5.1.satisfactory", "section": "5.1", "points": 2, "description": "Officer performance: satisfactory", "unit": "assessment", "group": "officer-performance", "scope": "semester", "evidence": "Class secret-ballot record; commendation for outstanding"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','5.1.failure','5.1','{"id": "5.1.failure", "section": "5.1", "points": -2, "description": "Officer performance: failure", "unit": "assessment", "group": "officer-performance", "scope": "semester", "evidence": "Class secret-ballot record; commendation for outstanding"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','5.2.attendance','5.2','{"id": "5.2.attendance", "section": "5.2", "points": 5, "description": "Attend all class/Union/Association branch activities", "unit": "assessment", "evidence": "Class voting record"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','5.2.contribution','5.2','{"id": "5.2.contribution", "section": "5.2", "points": 5, "description": "Active class contributor excluding officers under 5.1", "unit": "assessment", "excludesSection": "5.1", "evidence": "Class voting record"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','5.2.peer','5.2','{"id": "5.2.peer", "section": "5.2", "points": 1, "description": "Peer student assistance", "unit": "assessment", "evidence": "Class voting record"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','6.1.university','6.1','{"id": "6.1.university", "section": "6.1", "points": 5, "description": "University exceptional achievement commendation", "unit": "assessment", "group": "incentive-level", "scope": "occurrence"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','6.1.higher','6.1','{"id": "6.1.higher", "section": "6.1", "points": 10, "description": "City/VNU-HCM or higher commendation", "unit": "assessment", "group": "incentive-level", "scope": "occurrence"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','6.2.orphan','6.2','{"id": "6.2.orphan", "section": "6.2", "points": 20, "description": "Lost both parents with certification", "unit": "semester", "evidence": "Supporting certification"}'::jsonb);
INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ('hcmus-1028-2020-v1','6.3.hardship','6.3','{"id": "6.3.hardship", "section": "6.3", "points": 20, "description": "Exceptional hardship: certified poor/near-poor household", "unit": "semester", "evidence": "Poor/near-poor household certification"}'::jsonb);
SET LOCAL search_path TO public;
DO $seed$
DECLARE
  policy constant text := 'hcmus-1028-2020-v1';
  target record;
  published boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM "TrainingPolicy" WHERE policy_key = policy) INTO published;
  IF published THEN
    IF (SELECT definition FROM "TrainingPolicy" WHERE policy_key = policy) IS DISTINCT FROM
       (SELECT definition FROM function7_policy_expected."TrainingPolicy" WHERE policy_key = policy)
       OR EXISTS (
         (SELECT * FROM "TrainingPolicySection" WHERE policy_key = policy
          EXCEPT SELECT * FROM function7_policy_expected."TrainingPolicySection")
         UNION ALL
         (SELECT * FROM function7_policy_expected."TrainingPolicySection"
          EXCEPT SELECT * FROM "TrainingPolicySection" WHERE policy_key = policy)
       ) OR EXISTS (
         (SELECT * FROM "TrainingPolicyRule" WHERE policy_key = policy
          EXCEPT SELECT * FROM function7_policy_expected."TrainingPolicyRule")
         UNION ALL
         (SELECT * FROM function7_policy_expected."TrainingPolicyRule"
          EXCEPT SELECT * FROM "TrainingPolicyRule" WHERE policy_key = policy)
       ) THEN
      RAISE EXCEPTION 'Function 7 incompatible published policy seed %', policy;
    END IF;
  END IF;

  IF to_regprocedure('public.training_policy_immutable()') IS NULL THEN
    IF published THEN
      RAISE EXCEPTION 'Function 7 published policy is missing its immutability function';
    END IF;
    CREATE FUNCTION public.training_policy_immutable() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN RAISE EXCEPTION 'Published policy metadata is immutable; append a new policy version'; END
$fn$;
  END IF;
  IF NOT EXISTS (
    SELECT FROM pg_proc p JOIN pg_language l ON p.prolang = l.oid
    WHERE p.oid = 'public.training_policy_immutable()'::regprocedure
      AND l.lanname = 'plpgsql' AND p.prorettype = 'trigger'::regtype AND NOT p.prosecdef
      AND p.proconfig IS NULL AND btrim(p.prosrc, E' \n\r\t') =
        $expected$BEGIN RAISE EXCEPTION 'Published policy metadata is immutable; append a new policy version'; END$expected$
  ) THEN
    RAISE EXCEPTION 'Function 7 incompatible policy immutability function';
  END IF;
  FOR target IN SELECT * FROM (VALUES
      ('TrainingPolicy', 'training_policy_immutable'),
      ('TrainingPolicySection', 'training_section_immutable'),
      ('TrainingPolicyRule', 'training_rule_immutable')) AS t(table_name, trigger_name)
  LOOP
    IF NOT EXISTS (
      SELECT FROM pg_trigger
      WHERE tgrelid = format('public.%I', target.table_name)::regclass
        AND tgname = target.trigger_name AND tgtype = 27 AND tgenabled IN ('O','A')
        AND tgfoid = 'public.training_policy_immutable()'::regprocedure
        AND tgqual IS NULL AND tgnargs = 0
    ) THEN
      IF published THEN
        RAISE EXCEPTION 'Function 7 incompatible immutable policy trigger on %', target.table_name;
      END IF;
      EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON public.%I
        FOR EACH ROW EXECUTE FUNCTION public.training_policy_immutable()', target.trigger_name, target.table_name);
    END IF;
  END LOOP;

  IF NOT published THEN
    INSERT INTO "TrainingPolicy" (policy_key, definition)
      SELECT policy_key, definition FROM function7_policy_expected."TrainingPolicy";
    INSERT INTO "TrainingPolicySection" SELECT * FROM function7_policy_expected."TrainingPolicySection";
    INSERT INTO "TrainingPolicyRule" SELECT * FROM function7_policy_expected."TrainingPolicyRule";
  END IF;
END
$seed$;
DROP TABLE function7_policy_expected."TrainingAssessmentContext",
  function7_policy_expected."TrainingPolicyEvidence", function7_policy_expected."TrainingPolicyRule",
  function7_policy_expected."TrainingPolicySection", function7_policy_expected."TrainingPolicy";
DROP SCHEMA function7_policy_expected;
INSERT INTO schema_migrations(name) VALUES ('019_function7_training_policy') ON CONFLICT DO NOTHING;
COMMIT;
