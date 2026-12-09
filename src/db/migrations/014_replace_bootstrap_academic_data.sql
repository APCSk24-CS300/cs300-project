-- Replace placeholder academic records with researched HCMUS faculty data and APCS major.
BEGIN;
DO $replace$
DECLARE v_faculty_id text; v_major_id text;
BEGIN
  SELECT f.faculty_id INTO STRICT v_faculty_id FROM "Faculty" f WHERE f.name='Khoa Công nghệ Thông tin';
  SELECT m.major_id INTO v_major_id FROM "Major" m WHERE m.name='Advanced Program in Computer Science';
  IF v_major_id IS NULL THEN
    v_major_id := 'HCMUS-MAJ-APCS';
    INSERT INTO "Major"(major_id,faculty_id,name) VALUES(v_major_id,v_faculty_id,'Advanced Program in Computer Science');
  ELSE
    UPDATE "Major" SET faculty_id=v_faculty_id WHERE major_id=v_major_id;
  END IF;
  UPDATE "Student" SET faculty_id=v_faculty_id,major_id=v_major_id;
  IF EXISTS(SELECT 1 FROM "Student" WHERE faculty_id ILIKE '%BOOTSTRAP%' OR major_id ILIKE '%BOOTSTRAP%') THEN
    RAISE EXCEPTION 'Student rows still reference BOOTSTRAP values';
  END IF;
  DELETE FROM "Major" WHERE major_id='BOOTSTRAP-MAJOR';
  DELETE FROM "Faculty" WHERE faculty_id='BOOTSTRAP-FACULTY';
END $replace$;
INSERT INTO schema_migrations(name) VALUES('014_replace_bootstrap_academic_data') ON CONFLICT DO NOTHING;
COMMIT;
