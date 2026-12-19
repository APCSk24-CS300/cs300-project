-- Replace placeholder academic records with researched HCMUS faculty data and APCS major.
BEGIN;
DO $replace$
DECLARE v_faculty_id text; v_major_id text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public."Faculty" WHERE faculty_id='BOOTSTRAP-FACULTY'
  ) AND NOT EXISTS (
    SELECT 1 FROM public."Major" WHERE major_id='BOOTSTRAP-MAJOR'
  ) AND NOT EXISTS (
    SELECT 1 FROM public."Student"
    WHERE faculty_id='BOOTSTRAP-FACULTY' OR major_id='BOOTSTRAP-MAJOR'
  ) THEN
    RAISE NOTICE 'Bootstrap academic data is already removed; skipping';
    RETURN;
  END IF;

  SELECT f.faculty_id INTO STRICT v_faculty_id FROM public."Faculty" f WHERE f.name='Khoa Công nghệ Thông tin';
  SELECT m.major_id INTO v_major_id FROM public."Major" m WHERE m.name='Advanced Program in Computer Science';
  IF v_major_id IS NULL THEN
    v_major_id := 'HCMUS-MAJ-APCS';
    INSERT INTO public."Major"(major_id,faculty_id,name) VALUES(v_major_id,v_faculty_id,'Advanced Program in Computer Science');
  ELSE
    UPDATE public."Major" SET faculty_id=v_faculty_id WHERE major_id=v_major_id;
  END IF;
  UPDATE public."Student" SET faculty_id=v_faculty_id,major_id=v_major_id
  WHERE faculty_id='BOOTSTRAP-FACULTY' OR major_id='BOOTSTRAP-MAJOR';
  IF EXISTS(SELECT 1 FROM public."Student" WHERE faculty_id ILIKE '%BOOTSTRAP%' OR major_id ILIKE '%BOOTSTRAP%') THEN
    RAISE EXCEPTION 'Student rows still reference BOOTSTRAP values';
  END IF;
  DELETE FROM public."Major" WHERE major_id='BOOTSTRAP-MAJOR';
  DELETE FROM public."Faculty" WHERE faculty_id='BOOTSTRAP-FACULTY';
END $replace$;
COMMIT;
