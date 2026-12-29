-- Migration 051 (data): organizations, the existing data mapped onto the new reference data, and a report
-- (specs/011-admin-reference-data, decisions D-2, D-5, D-5a, D-7, D-8, D-9). Nothing fails on unmatched data: every
-- outcome is written to "ReferenceMigrationReport" and summarised with NOTICE lines. Only empty fields are filled,
-- so a later change made by an administrator is never overwritten by a second run.
BEGIN;
SET LOCAL search_path = pg_catalog, public;

CREATE TABLE public."ReferenceMigrationReport" (
    report_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    migration TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('organization', 'location', 'activity_term', 'student_program')),
    source TEXT NOT NULL,
    outcome TEXT NOT NULL CHECK (outcome IN ('linked', 'created', 'named', 'mapped', 'ambiguous', 'unmapped', 'note')),
    target TEXT NULL,
    note TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- Read by the database owner and the team; no runtime access (RLS on, no policy).
ALTER TABLE public."ReferenceMigrationReport" ENABLE ROW LEVEL SECURITY;

CREATE TEMP TABLE report_row (kind TEXT, source TEXT, outcome TEXT, target TEXT, note TEXT) ON COMMIT DROP;

-- ---------------------------------------------------------------------------------------------------------------
-- Organizations. Existing rows: Vietnamese and English names, codes and faculty links (D-2, D-5). Org 17 keeps its id,
-- its activities and its type 'student_affairs_office' (D-5a). The "Department" and "Club" rows are not changed (D-8).
-- ---------------------------------------------------------------------------------------------------------------
-- Matched by the current name, which is the same on every installation (the ids differ between the hosted and a fresh
-- local database: hosted 17, 4, 11, 3, 16). A faculty is matched again by its link once migration 051 created it.
CREATE TEMP TABLE known_org (name TEXT, code TEXT, name_vi TEXT, name_en TEXT, faculty_id TEXT, note TEXT) ON COMMIT DROP;
INSERT INTO known_org VALUES
    ('Student Affairs Office', 'CTSV', 'Phòng Công tác Sinh viên', 'Student Affairs Office', NULL,
        'Same unit as "Department" SEED-DEP-AFFAIRS (Phòng Công tác Sinh viên); the department row is kept (D-5, D-8).'),
    ('Student Union', 'HSV', 'Hội Sinh viên trường', 'Student Union', NULL, 'Hội Sinh viên trường; kept separate from the Youth Union.'),
    ('HCMUS Youth Union', 'DOAN', 'Đoàn trường', 'HCMUS Youth Union', NULL, 'Đoàn trường; kept separate from the Student Union.'),
    ('Faculty of Information Technology', 'IT', 'Khoa Công nghệ Thông tin', 'Faculty of Information Technology', 'SEED-FAC-IT', NULL),
    ('Faculty of Mathematics and Computer Science', 'MCS', 'Khoa Toán – Tin học', 'Faculty of Mathematics and Computer Science', 'SEED-FAC-MCS', NULL);
CREATE TEMP TABLE known_match ON COMMIT DROP AS
SELECT k.*, (SELECT o.organization_id FROM public."Organization" o WHERE o.name = k.name
             AND (k.faculty_id IS NULL OR o.type = 'faculty')
             AND (SELECT count(*) FROM public."Organization" y WHERE y.name = k.name) = 1) AS organization_id
FROM known_org k;
-- Faculty links first (only to an existing faculty that no organization links to yet).
UPDATE public."Organization" o SET faculty_id = k.faculty_id
FROM known_match k
WHERE o.organization_id = k.organization_id AND o.faculty_id IS NULL AND k.faculty_id IS NOT NULL
  AND EXISTS (SELECT FROM public."Faculty" f WHERE f.faculty_id = k.faculty_id)
  AND NOT EXISTS (SELECT FROM public."Organization" x WHERE x.faculty_id = k.faculty_id);

UPDATE public."Organization" o SET
    code = COALESCE(o.code, CASE WHEN NOT EXISTS (SELECT FROM public."Organization" x WHERE x.code = k.code) THEN k.code END),
    name_vi = COALESCE(o.name_vi, k.name_vi),
    name_en = COALESCE(o.name_en, k.name_en)
FROM known_match k
WHERE o.organization_id = k.organization_id OR (k.faculty_id IS NOT NULL AND o.faculty_id = k.faculty_id);

-- The other existing rows: English name = name; code from the club or department row with the same name.
UPDATE public."Organization" o SET name_en = COALESCE(o.name_en, o.name),
    code = COALESCE(o.code, (SELECT c.code FROM public."Club" c WHERE c.name = o.name
                              AND NOT EXISTS (SELECT FROM public."Organization" x WHERE x.code = c.code) LIMIT 1),
                            (SELECT d.code FROM public."Department" d WHERE d.name = o.name
                              AND NOT EXISTS (SELECT FROM public."Organization" x WHERE x.code = d.code) LIMIT 1))
WHERE o.name_en IS NULL AND NOT EXISTS (SELECT FROM known_match k WHERE k.organization_id = o.organization_id);

-- A faculty organization for every faculty that has none (its Vietnamese name from "Faculty" where it is Vietnamese).
INSERT INTO public."Organization" (name, type, code, name_vi, name_en, faculty_id)
SELECT f.name, 'faculty', CASE WHEN NOT EXISTS (SELECT FROM public."Organization" x WHERE x.code = upper(f.code)) THEN upper(f.code) END,
       CASE WHEN f.name LIKE 'Khoa %' THEN f.name END, CASE WHEN f.name LIKE 'Faculty %' THEN f.name END, f.faculty_id
FROM public."Faculty" f
WHERE NOT EXISTS (SELECT FROM public."Organization" o WHERE o.faculty_id = f.faculty_id)
  AND upper(f.code) ~ '^[A-Z0-9_-]{1,30}$'
ORDER BY f.code;
INSERT INTO report_row
SELECT 'organization', 'Faculty ' || o.faculty_id, 'created', o.organization_id || ' ' || o.name, NULL
FROM public."Organization" o WHERE o.faculty_id IS NOT NULL AND o.created_at = now()
  AND NOT EXISTS (SELECT FROM known_match k WHERE k.organization_id = o.organization_id);

-- Second pass: names and codes of the known rows, including a faculty organization created just above.
UPDATE public."Organization" o SET
    code = COALESCE(o.code, CASE WHEN NOT EXISTS (SELECT FROM public."Organization" x WHERE x.code = k.code) THEN k.code END),
    name_vi = COALESCE(o.name_vi, k.name_vi),
    name_en = COALESCE(o.name_en, k.name_en)
FROM known_match k
WHERE o.organization_id = k.organization_id OR (k.faculty_id IS NOT NULL AND o.faculty_id = k.faculty_id);
INSERT INTO report_row
SELECT 'organization', k.name, CASE WHEN o.faculty_id IS NOT NULL THEN 'linked' ELSE 'named' END,
       o.organization_id || ' · ' || concat_ws(' · ', o.code, o.name_vi, o.faculty_id), k.note
FROM known_org k JOIN public."Organization" o
  ON o.organization_id = (SELECT m.organization_id FROM known_match m WHERE m.name = k.name)
  OR (k.faculty_id IS NOT NULL AND o.faculty_id = k.faculty_id);
INSERT INTO report_row
SELECT 'organization', k.name, 'unmapped', NULL, 'No single organization with this name; nothing changed.'
FROM known_org k WHERE NOT EXISTS (SELECT FROM public."Organization" o WHERE o.name = k.name)
  AND NOT EXISTS (SELECT FROM public."Organization" o WHERE k.faculty_id IS NOT NULL AND o.faculty_id = k.faculty_id);

-- Offices and centres from the brief (by Vietnamese name; skipped when it exists). Văn phòng các Chương trình Đề án is
-- under Khoa CNTT. Trung tâm GDQP-AN is an external unit.
CREATE TEMP TABLE new_org (code TEXT, name_vi TEXT, name_en TEXT, type TEXT, parent_faculty TEXT) ON COMMIT DROP;
INSERT INTO new_org VALUES
    ('PDT', 'Phòng Đào tạo', 'Academic Affairs Office', 'office', NULL),
    ('KTDBCL', 'Phòng Khảo thí và Đảm bảo chất lượng', 'Office of Testing and Quality Assurance', 'office', NULL),
    ('QTTB', 'Phòng Quản trị thiết bị', 'Facilities Management Office', 'office', NULL),
    ('TTNN', 'Trung tâm Ngoại ngữ', 'Foreign Language Center', 'center', NULL),
    ('GDQPAN', 'Trung tâm Giáo dục Quốc phòng và An ninh', 'Center for National Defence and Security Education', 'external', NULL),
    ('VPCTDA', 'Văn phòng các Chương trình Đề án', 'Office of Special Programs', 'office', 'SEED-FAC-IT');
INSERT INTO public."Organization" (name, type, code, name_vi, name_en, parent_organization_id)
SELECT n.name_vi, n.type, n.code, n.name_vi, n.name_en,
       (SELECT o.organization_id FROM public."Organization" o WHERE o.faculty_id = n.parent_faculty)
FROM new_org n
WHERE NOT EXISTS (SELECT FROM public."Organization" o WHERE o.name_vi = n.name_vi OR o.name = n.name_vi OR o.code = n.code)
  AND (n.parent_faculty IS NULL OR EXISTS (SELECT FROM public."Organization" o WHERE o.faculty_id = n.parent_faculty));
INSERT INTO report_row
SELECT 'organization', n.name_vi,
       CASE WHEN o.created_at = now() THEN 'created' ELSE 'note' END,
       o.organization_id || ' ' || o.code,
       CASE WHEN o.created_at = now() THEN NULL ELSE 'Already present; left unchanged.' END
FROM new_org n JOIN public."Organization" o ON o.code = n.code OR o.name_vi = n.name_vi;
INSERT INTO report_row
SELECT 'organization', 'Department ' || d.department_id || ' ' || d.name, 'note', NULL,
       'Department rows are not linked to organizations in Phase 1 (D-8).'
FROM public."Department" d ORDER BY d.code;

-- ---------------------------------------------------------------------------------------------------------------
-- Session locations → rooms. Text is folded (lower case, no Vietnamese marks) and matched against the campus names
-- and aliases as whole words. Patterns:
--   "cs1:<room>" / "cs2:<room>"            → that campus, building = letters of the room code, the room;
--   "... room <code> ... <campus alias> ..." → that campus, the room with that code;
--   "... room <code> ..." without a campus   → the only active room with that code, if there is exactly one.
-- A room is only used when it exists: nothing is created here. The location text is left as it is.
-- ---------------------------------------------------------------------------------------------------------------
CREATE FUNCTION public.reference_fold(value TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $fold$
    SELECT translate(lower(value),
        'àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ',
        'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd')
$fold$;

CREATE FUNCTION public.reference_match_room(location TEXT, OUT room_id INT, OUT outcome TEXT, OUT note TEXT)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog AS $match$
DECLARE
    folded TEXT := public.reference_fold(btrim(location));
    campus_ids INT[];
    prefix TEXT[];
    room_code TEXT;
    candidates INT[];
BEGIN
    prefix := regexp_match(folded, '^cs\s*([12])\s*:\s*([a-z]+)([0-9][a-z0-9.]*)$');
    IF prefix IS NOT NULL THEN
        SELECT array_agg(r.room_id) INTO candidates FROM public."Room" r
        JOIN public."Building" b ON b.building_id = r.building_id
        JOIN public."Campus" c ON c.campus_id = b.campus_id
        WHERE c.code = CASE prefix[1] WHEN '1' THEN 'NVC' ELSE 'LT' END
          AND upper(b.code) = upper(prefix[2]) AND upper(r.code) = upper(prefix[2] || prefix[3]) AND r.is_active;
        IF cardinality(candidates) = 1 THEN room_id := candidates[1]; outcome := 'mapped'; RETURN; END IF;
        outcome := 'unmapped'; note := 'Timetable code ' || upper(prefix[2] || prefix[3]) || ': no such room on the campus yet.'; RETURN;
    END IF;

    SELECT array_agg(DISTINCT c.campus_id) INTO campus_ids FROM public."Campus" c
    CROSS JOIN LATERAL unnest(c.aliases || ARRAY[c.name_vi, c.name_en]) AS alias(value)
    WHERE c.is_active AND folded ~ ('(^|[^a-z0-9])' || regexp_replace(public.reference_fold(alias.value), '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g') || '([^a-z0-9]|$)');
    room_code := upper((regexp_match(folded, '(?:^|[^a-z0-9])(?:room|phong)\s+([a-z]+[0-9][a-z0-9.]*)'))[1]);
    IF room_code IS NULL THEN
        outcome := 'unmapped'; note := 'No room code in the text.'; RETURN;
    END IF;
    IF cardinality(campus_ids) > 1 THEN
        outcome := 'ambiguous'; note := 'The text names more than one campus.'; RETURN;
    END IF;
    SELECT array_agg(r.room_id) INTO candidates FROM public."Room" r
    JOIN public."Building" b ON b.building_id = r.building_id
    WHERE upper(r.code) = room_code AND r.is_active AND (campus_ids IS NULL OR b.campus_id = campus_ids[1]);
    IF cardinality(candidates) = 1 THEN
        room_id := candidates[1]; outcome := 'mapped';
        IF campus_ids IS NULL THEN note := 'No campus in the text; the only room ' || room_code || ' was used.'; END IF;
    ELSIF cardinality(candidates) > 1 THEN
        outcome := 'ambiguous'; note := 'More than one room ' || room_code || '.';
    ELSE
        outcome := 'unmapped'; note := 'No room ' || room_code || CASE WHEN campus_ids IS NULL THEN '.' ELSE ' on that campus.' END;
    END IF;
END;
$match$;
REVOKE ALL ON FUNCTION public.reference_fold(TEXT), public.reference_match_room(TEXT) FROM PUBLIC;
-- The room search of the admin screens folds accents with reference_fold (ReferenceDataRepository).
DO $runtime$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_runtime') THEN
        GRANT EXECUTE ON FUNCTION public.reference_fold(TEXT) TO app_runtime;
    END IF;
END;
$runtime$;

CREATE TEMP TABLE location_match ON COMMIT DROP AS
SELECT d.location, m.room_id, m.outcome, m.note, d.sessions
FROM (SELECT s.location, count(*) AS sessions FROM public."ActivitySchedule" s WHERE s.room_id IS NULL GROUP BY s.location) d
CROSS JOIN LATERAL public.reference_match_room(d.location) m;
UPDATE public."ActivitySchedule" s SET room_id = l.room_id
FROM location_match l WHERE s.room_id IS NULL AND s.location = l.location AND l.outcome = 'mapped';
INSERT INTO report_row
SELECT 'location', l.location, l.outcome,
       (SELECT concat_ws(' · ', r.code, b.code, c.code) FROM public."Room" r JOIN public."Building" b USING (building_id)
        JOIN public."Campus" c ON c.campus_id = b.campus_id WHERE r.room_id = l.room_id),
       concat_ws(' ', l.sessions || ' session(s).', l.note)
FROM location_match l ORDER BY l.outcome, l.location;

-- ---------------------------------------------------------------------------------------------------------------
-- Activities → terms (report only: the scoring term is resolved per student from the session date, D-3). For each
-- activity: the regular terms of the active calendars that contain its session dates (Vietnam time). Ambiguous: its
-- sessions fall into different regular terms of one calendar. Unmapped: a session date is in no regular term.
-- ---------------------------------------------------------------------------------------------------------------
CREATE TEMP TABLE session_term ON COMMIT DROP AS
SELECT s.activity_id, s.schedule_id, d.day, x.calendar, x.term
FROM public."ActivitySchedule" s
CROSS JOIN LATERAL (SELECT (s.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day) d
LEFT JOIN LATERAL (
    SELECT c.code AS calendar, t.code AS term FROM public."Term" t
    JOIN public."TermCalendar" c ON c.calendar_id = t.calendar_id AND c.is_active
    WHERE t.type = 'regular' AND d.day BETWEEN t.start_date AND COALESCE(t.end_date, 'infinity'::date)
) x ON TRUE;
INSERT INTO report_row
SELECT 'activity_term', a.activity_id || ' (' || COALESCE(btrim(sem.quarter_academic_year), '?') || ')',
       CASE WHEN bool_or(st.term IS NULL) THEN 'unmapped'
            WHEN EXISTS (SELECT FROM session_term x WHERE x.activity_id = a.activity_id AND x.term IS NOT NULL
                         GROUP BY x.calendar HAVING count(DISTINCT x.term) > 1) THEN 'ambiguous'
            ELSE 'mapped' END,
       string_agg(DISTINCT st.calendar || '/' || st.term, ', ' ORDER BY st.calendar || '/' || st.term),
       CASE WHEN bool_or(st.term IS NULL) THEN 'Session date(s) in no regular term: '
            || string_agg(DISTINCT st.day::text, ', ') FILTER (WHERE st.term IS NULL) END
FROM public."Activity" a
JOIN session_term st ON st.activity_id = a.activity_id
LEFT JOIN public."Semester" sem ON sem.semester_id = a.semester_id
GROUP BY a.activity_id, sem.quarter_academic_year ORDER BY a.activity_id;

-- ---------------------------------------------------------------------------------------------------------------
-- Programs of the seed and demo students only (D-7): Tiên tiến, so the feature is testable. Real students keep none.
-- ---------------------------------------------------------------------------------------------------------------
WITH updated AS (
    UPDATE public."Student" s SET program_id = p.program_id
    FROM public."Program" p
    WHERE p.code = 'TT' AND s.program_id IS NULL AND (s.user_id LIKE 'SEED-STUDENT-%' OR s.user_id LIKE 'DEMO-%')
    RETURNING s.user_id, s.faculty_id
)
INSERT INTO report_row SELECT 'student_program', user_id, 'mapped', 'TT', 'Faculty ' || faculty_id FROM updated;
INSERT INTO report_row
SELECT 'student_program', count(*) || ' other student(s)', 'note', NULL, 'No program set: their scoring term resolves to null (D-7).'
FROM public."Student" WHERE program_id IS NULL;

INSERT INTO public."ReferenceMigrationReport" (migration, kind, source, outcome, target, note)
SELECT '051_reference_backfill', kind, source, outcome, target, note FROM report_row;

DO $summary$
DECLARE line RECORD;
BEGIN
    FOR line IN SELECT kind, outcome, count(*) AS n FROM report_row GROUP BY kind, outcome ORDER BY kind, outcome LOOP
        RAISE NOTICE '051 report: % %: %', line.kind, line.outcome, line.n;
    END LOOP;
    FOR line IN SELECT kind, source, note FROM report_row WHERE outcome IN ('unmapped', 'ambiguous') ORDER BY kind, source LOOP
        RAISE NOTICE '051 %: % (%)', line.kind, line.source, COALESCE(line.note, '');
    END LOOP;
END;
$summary$;

-- Supabase: the browser roles get default privileges on new objects. They never reach reference data directly.
DO $browser_roles$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') AND EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON public."ReferenceMigrationReport" FROM anon, authenticated;
        REVOKE ALL ON FUNCTION public.reference_fold(TEXT), public.reference_match_room(TEXT) FROM anon, authenticated;
    END IF;
END;
$browser_roles$;

INSERT INTO public.schema_migrations (name) VALUES ('051_reference_backfill');
COMMIT;
