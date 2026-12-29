-- Manual checks for migrations 047 to 051 (specs/011-admin-reference-data). NOT run by Docker init.
--   psql -h localhost -U <user> -d myHCMUS -v ON_ERROR_STOP=1 -f db/reference_data_test.sql
-- Every check raises an exception when it fails. The script changes nothing: it ends with ROLLBACK.
-- The calendar rules are deferred to COMMIT, so each case forces them with SET CONSTRAINTS ALL IMMEDIATE inside a
-- savepoint (pg_temp.rejects) and expects the SQLSTATE 23514 message code.

BEGIN;

CREATE FUNCTION pg_temp.rejects(statement TEXT, code TEXT) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    BEGIN
        EXECUTE statement;
        SET CONSTRAINTS ALL IMMEDIATE;
        SET CONSTRAINTS ALL DEFERRED;
    EXCEPTION WHEN check_violation OR unique_violation OR foreign_key_violation OR not_null_violation THEN
        IF code IS NOT NULL AND position(code IN SQLERRM) <> 1 AND SQLSTATE <> code THEN
            RAISE EXCEPTION 'Expected % for [%], got: % %', code, statement, SQLSTATE, SQLERRM;
        END IF;
        RETURN;
    END;
    RAISE EXCEPTION 'Expected % for [%], but it was accepted', code, statement;
END $$;

CREATE FUNCTION pg_temp.accepts(statement TEXT) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    EXECUTE statement;
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;
END $$;

CREATE FUNCTION pg_temp.calendar(code TEXT) RETURNS INT LANGUAGE sql AS $$
    SELECT calendar_id FROM "TermCalendar" WHERE "TermCalendar".code = $1
$$;

-- 1. Seed: 7 programs, 3 academic years, 8 calendars (one draft), the real terms, the mappings and both campuses.
DO $$
BEGIN
    IF (SELECT string_agg(code, ',' ORDER BY code) FROM "Program") <> 'CLC,DT,LK,TCTA,TN,TT,VP' THEN RAISE EXCEPTION 'Programs'; END IF;
    IF (SELECT string_agg(code, ',' ORDER BY code) FROM "AcademicYear") <> '2024-2025,2025-2026,2026-2027' THEN RAISE EXCEPTION 'Years'; END IF;
    IF (SELECT count(*) FROM "TermCalendar") <> 8 OR (SELECT string_agg(code, ',') FROM "TermCalendar" WHERE NOT is_active) <> 'DA_CNTT_2526' THEN
        RAISE EXCEPTION 'Calendars';
    END IF;
    -- 3 + 4 + 3 + 3 + 0 (draft) + 3 + 3 + 3 terms.
    IF (SELECT count(*) FROM "Term") <> 22 THEN RAISE EXCEPTION 'Terms: %', (SELECT count(*) FROM "Term"); END IF;
    IF EXISTS (SELECT FROM "Term" WHERE type = 'summer' AND conduct_evaluated) OR EXISTS (SELECT FROM "Term" WHERE type = 'regular' AND NOT conduct_evaluated) THEN
        RAISE EXCEPTION 'Conduct evaluation is for regular terms only';
    END IF;
    IF (SELECT string_agg(c.code || ':' || t.code, ',' ORDER BY c.code, t.code) FROM "Term" t JOIN "TermCalendar" c USING (calendar_id)
        WHERE 'HK3' = ANY(t.aliases)) <> 'DT_2425:HE,DT_2526:HE,DT_2627:HE' THEN RAISE EXCEPTION 'HK3 aliases of the đại trà summer terms'; END IF;
    IF NOT EXISTS (SELECT FROM "Term" t JOIN "TermCalendar" c USING (calendar_id)
        WHERE c.code = 'DA_CNTT_2627' AND t.code = 'HK3' AND t.end_date IS NULL AND NOT t.end_date_confirmed) THEN
        RAISE EXCEPTION 'DA_CNTT_2627 HK3 has an unknown, unconfirmed end date';
    END IF;
    IF (SELECT count(*) FROM "Term" t JOIN "TermCalendar" c USING (calendar_id) WHERE c.code = 'DA_CNTT_2627' AND NOT t.end_date_confirmed) <> 3 THEN
        RAISE EXCEPTION 'DA_CNTT_2627 end dates are all unconfirmed';
    END IF;
    -- 5 programs × 3 years generic + 4 programs × 2 years for Khoa CNTT (when the faculty exists); LK has none.
    IF (SELECT count(*) FROM "ProgramCalendar" WHERE faculty_id IS NULL) <> 15 THEN RAISE EXCEPTION 'Generic mappings'; END IF;
    IF EXISTS (SELECT FROM "Faculty" WHERE faculty_id = 'SEED-FAC-IT')
       AND (SELECT count(*) FROM "ProgramCalendar" WHERE faculty_id = 'SEED-FAC-IT') <> 8 THEN RAISE EXCEPTION 'Khoa CNTT mappings'; END IF;
    IF EXISTS (SELECT FROM "ProgramCalendar" pc JOIN "Program" p USING (program_id) WHERE p.code = 'LK') THEN RAISE EXCEPTION 'LK has no mapping'; END IF;
    IF EXISTS (SELECT FROM "ProgramCalendar" pc JOIN "Program" p USING (program_id) WHERE p.code = 'VP' AND pc.faculty_id IS NULL) THEN
        RAISE EXCEPTION 'VP is offered only by Khoa CNTT';
    END IF;
    IF (SELECT string_agg(code || ' ' || latitude || ' ' || longitude, ',' ORDER BY code) FROM "Campus")
        <> 'LT 10.875470 106.797890,NVC 10.762780 106.681390' THEN RAISE EXCEPTION 'Campuses'; END IF;
    IF (SELECT count(*) FROM "Room") <> 2 OR (SELECT count(*) FROM "Building") <> 3 THEN RAISE EXCEPTION 'Buildings and rooms'; END IF;
END $$;

-- 2. Calendar rules.
-- Regular-term overlap is rejected; a summer term over HK3 is accepted (DA_2425 is seeded that way).
SELECT pg_temp.rejects($$UPDATE "Term" SET start_date = '2026-01-01' WHERE calendar_id = pg_temp.calendar('DA_2526') AND code = 'HK2'$$, 'TERM_OVERLAP');
SELECT pg_temp.accepts($$UPDATE "Term" SET start_date = '2025-07-01' WHERE calendar_id = pg_temp.calendar('DA_2425') AND code = 'HE'$$);
-- Calendars without a summer term are valid (DA_2526, DA_2627 have none).
DO $$ BEGIN
    IF EXISTS (SELECT FROM "Term" t WHERE t.type = 'summer' AND t.calendar_id IN (pg_temp.calendar('DA_2526'), pg_temp.calendar('DA_2627'))) THEN
        RAISE EXCEPTION 'DA_2526 and DA_2627 have no summer term';
    END IF;
END $$;
-- A term outside the academic year is rejected; a calendar without a summer term may get one (inside its year).
SELECT pg_temp.rejects($$INSERT INTO "Term" (calendar_id, code, term_order, type, name_vi, name_en, start_date, end_date, conduct_evaluated)
    SELECT pg_temp.calendar('DA_2627'), 'HE', 4, 'summer', 'Học kỳ hè', 'Summer term', '2027-08-23', '2027-09-30', FALSE$$, 'TERM_OUTSIDE_YEAR');
SELECT pg_temp.accepts($$INSERT INTO "Term" (calendar_id, code, term_order, type, name_vi, name_en, start_date, end_date, conduct_evaluated)
    SELECT pg_temp.calendar('DA_2627'), 'HE', 4, 'summer', 'Học kỳ hè', 'Summer term', '2027-07-01', '2027-08-31', FALSE$$);
-- A summer term never carries the conduct evaluation.
SELECT pg_temp.rejects($$UPDATE "Term" SET conduct_evaluated = TRUE WHERE calendar_id = pg_temp.calendar('DA_2627') AND code = 'HE'$$, '23514');
-- A second summer term needs the code HE a second time: a duplicate code. A duplicate order is rejected too.
SELECT pg_temp.rejects($$INSERT INTO "Term" (calendar_id, code, term_order, type, name_vi, name_en, start_date, end_date, conduct_evaluated)
    SELECT pg_temp.calendar('DT_2526'), 'HE', 8, 'summer', 'Học kỳ hè', 'Summer term', '2026-08-01', '2026-08-02', FALSE$$, '23505');
SELECT pg_temp.rejects($$UPDATE "Term" SET term_order = 1 WHERE calendar_id = pg_temp.calendar('DT_2526') AND code = 'HK2'$$, '23505');
-- Four regular terms in one calendar: the count rule (a calendar built from scratch, no overlap).
SELECT pg_temp.accepts($$INSERT INTO "TermCalendar" (academic_year_id, code, name_vi, name_en)
    SELECT academic_year_id, 'TEST_4', 'Thử', 'Test' FROM "AcademicYear" WHERE code = '2026-2027'$$);
SELECT pg_temp.accepts($$INSERT INTO "Term" (calendar_id, code, term_order, type, name_vi, name_en, start_date, end_date, conduct_evaluated)
    SELECT pg_temp.calendar('TEST_4'), c, o, 'regular', c, c, s::date, e::date, TRUE
    FROM (VALUES ('HK1', 1, '2026-09-01', '2026-10-01'), ('HK2', 2, '2026-10-02', '2026-11-01'), ('HK3', 3, '2026-11-02', '2026-12-01')) v(c, o, s, e)$$);
DO $$ BEGIN
    -- The code list allows only HK1–HK3 for regular terms, so a 4th regular term needs another code: the CHECK and the
    -- summer/HE pairing reject it before the count rule (both are reported to the user as a rejected term).
    PERFORM pg_temp.rejects($s$INSERT INTO "Term" (calendar_id, code, term_order, type, name_vi, name_en, start_date, end_date, conduct_evaluated)
        SELECT pg_temp.calendar('TEST_4'), 'HE', 4, 'regular', 'x', 'x', '2026-12-02', '2026-12-30', TRUE$s$, '23514');
END $$;
-- A missing end date is allowed only while unconfirmed; start < end.
SELECT pg_temp.rejects($$UPDATE "Term" SET end_date = NULL, end_date_confirmed = TRUE WHERE calendar_id = pg_temp.calendar('DT_2627') AND code = 'HE'$$, '23514');
SELECT pg_temp.rejects($$UPDATE "Term" SET end_date = start_date WHERE calendar_id = pg_temp.calendar('DT_2627') AND code = 'HE'$$, '23514');
-- An academic year cannot shrink past its terms; years may overlap at the edges (seeded: 2025-2026 ends 06/09/2026,
-- 2026-2027 starts 17/08/2026).
SELECT pg_temp.rejects($$UPDATE "AcademicYear" SET end_date = '2026-08-01' WHERE code = '2025-2026'$$, 'TERM_OUTSIDE_YEAR');

-- 3. Program ↔ calendar mappings: one per (program, year, faculty or none), a calendar of the same year only.
SELECT pg_temp.rejects($$INSERT INTO "ProgramCalendar" (program_id, academic_year_id, faculty_id, calendar_id)
    SELECT p.program_id, c.academic_year_id, NULL, c.calendar_id FROM "Program" p, "TermCalendar" c WHERE p.code = 'DT' AND c.code = 'DT_2627'$$, '23505');
SELECT pg_temp.rejects($$INSERT INTO "ProgramCalendar" (program_id, academic_year_id, faculty_id, calendar_id)
    SELECT p.program_id, y.academic_year_id, NULL, c.calendar_id FROM "Program" p, "AcademicYear" y, "TermCalendar" c
    WHERE p.code = 'LK' AND y.code = '2025-2026' AND c.code = 'DT_2627'$$, '23503');

-- 4. Organizations: widened types, faculty link only on a faculty, no cycle, at most 4 levels.
SELECT pg_temp.rejects($$INSERT INTO "Organization" (name, type) VALUES ('Bad type', 'university')$$, '23514');
SELECT pg_temp.accepts($$INSERT INTO "Organization" (name, type, code) VALUES ('Test L1', 'office', 'TEST-L1')$$);
SELECT pg_temp.rejects($$INSERT INTO "Organization" (name, type, faculty_id) VALUES ('Not a faculty', 'club', 'SEED-FAC-MCS')$$, '23514');
SELECT pg_temp.accepts($$INSERT INTO "Organization" (name, type, code, parent_organization_id)
    SELECT 'Test L2', 'union', 'TEST-L2', organization_id FROM "Organization" WHERE code = 'TEST-L1'$$);
SELECT pg_temp.accepts($$INSERT INTO "Organization" (name, type, code, parent_organization_id)
    SELECT 'Test L3', 'association', 'TEST-L3', organization_id FROM "Organization" WHERE code = 'TEST-L2'$$);
SELECT pg_temp.accepts($$INSERT INTO "Organization" (name, type, code, parent_organization_id)
    SELECT 'Test L4', 'club', 'TEST-L4', organization_id FROM "Organization" WHERE code = 'TEST-L3'$$);
SELECT pg_temp.rejects($$INSERT INTO "Organization" (name, type, code, parent_organization_id)
    SELECT 'Test L5', 'club', 'TEST-L5', organization_id FROM "Organization" WHERE code = 'TEST-L4'$$, 'ORGANIZATION_TOO_DEEP');
SELECT pg_temp.rejects($$UPDATE "Organization" SET parent_organization_id = (SELECT organization_id FROM "Organization" WHERE code = 'TEST-L3')
    WHERE code = 'TEST-L1'$$, 'ORGANIZATION_CYCLE');
-- Moving a subtree under a deeper node is checked against its height too.
SELECT pg_temp.accepts($$INSERT INTO "Organization" (name, type, code) VALUES ('Test other root', 'office', 'TEST-R')$$);
SELECT pg_temp.rejects($$UPDATE "Organization" SET parent_organization_id = (SELECT organization_id FROM "Organization" WHERE code = 'TEST-R')
    WHERE code = 'TEST-L1'$$, 'ORGANIZATION_TOO_DEEP');
SELECT pg_temp.rejects($$INSERT INTO "Organization" (name, type, code) VALUES ('Duplicate code', 'office', 'TEST-L1')$$, '23505');

-- 5. Location matching: the four values found in the hosted data, the timetable style and the failure cases.
SELECT pg_temp.accepts($$INSERT INTO "Building" (campus_id, code, name_vi, name_en) SELECT campus_id, 'F', 'Tòa nhà F', 'Building F' FROM "Campus" WHERE code = 'LT'$$);
SELECT pg_temp.accepts($$INSERT INTO "Room" (building_id, code, name_vi, name_en, type)
    SELECT b.building_id, 'F106', 'Phòng F106', 'Room F106', 'classroom' FROM "Building" b JOIN "Campus" c USING (campus_id) WHERE c.code = 'LT' AND b.code = 'F'$$);
DO $$
DECLARE
    item RECORD;
    found RECORD;
    label TEXT;
BEGIN
    FOR item IN SELECT * FROM (VALUES
        ('Room A01, HCMUS Nguyễn Văn Cừ Campus, 227 Nguyễn Văn Cừ', 'mapped', 'NVC A A01'),
        ('Room B02, HCMUS Linh Trung Campus, Khu đô thị ĐHQG-HCM', 'mapped', 'LT B B02'),
        ('HCMUS Nguyễn Văn Cừ Campus, workshop room A01', 'mapped', 'NVC A A01'),
        ('HCMUS workshop room A01', 'mapped', 'NVC A A01'),
        ('cs2:F106', 'mapped', 'LT F F106'),
        ('CS2 : f106', 'mapped', 'LT F F106'),
        ('cs1:F106', 'unmapped', NULL),
        ('Room A01, Cơ sở 2', 'unmapped', NULL),
        ('Phòng B02, Linh Trung', 'mapped', 'LT B B02'),
        ('Room A01, Quận 5 and Linh Trung', 'ambiguous', NULL),
        ('Hội trường lớn', 'unmapped', NULL),
        ('Online', 'unmapped', NULL)
    ) v(location, outcome, target) LOOP
        SELECT * INTO found FROM public.reference_match_room(item.location);
        SELECT c.code || ' ' || b.code || ' ' || r.code INTO label FROM "Room" r JOIN "Building" b USING (building_id)
        JOIN "Campus" c ON c.campus_id = b.campus_id WHERE r.room_id = found.room_id;
        IF found.outcome IS DISTINCT FROM item.outcome OR label IS DISTINCT FROM item.target THEN
            RAISE EXCEPTION 'reference_match_room(%) = % % (%), expected % %', item.location, found.outcome, label, found.note, item.outcome, item.target;
        END IF;
    END LOOP;
    -- The alias match is a whole-word match: "q5" must not match inside another word.
    IF public.reference_fold('Đông Hòa, Thủ Đức') <> 'dong hoa, thu duc' THEN RAISE EXCEPTION 'reference_fold'; END IF;
    IF (SELECT outcome FROM public.reference_match_room('Room A01, toaq5x')) <> 'mapped' THEN RAISE EXCEPTION 'whole-word alias match'; END IF;
END $$;

-- 6. Backfill: report rows, session rooms, demo students, organizations (whichever of them this database has).
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM "ReferenceMigrationReport" WHERE migration = '051_reference_backfill') THEN RAISE EXCEPTION 'No backfill report'; END IF;
    IF EXISTS (SELECT FROM "ActivitySchedule" s JOIN "ReferenceMigrationReport" r ON r.kind = 'location' AND r.source = s.location
               WHERE r.outcome = 'mapped' AND s.room_id IS NULL) THEN RAISE EXCEPTION 'A mapped location has no room'; END IF;
    IF EXISTS (SELECT FROM "Student" s JOIN "Program" p USING (program_id)
               WHERE p.code <> 'TT' OR NOT (s.user_id LIKE 'SEED-STUDENT-%' OR s.user_id LIKE 'DEMO-%')) THEN
        RAISE EXCEPTION 'Only seed and demo students get a program';
    END IF;
    IF EXISTS (SELECT FROM "Organization" WHERE name = 'Student Affairs Office')
       AND NOT EXISTS (SELECT FROM "Organization" WHERE name = 'Student Affairs Office' AND type = 'student_affairs_office'
                       AND name_vi = 'Phòng Công tác Sinh viên' AND name_en = 'Student Affairs Office') THEN
        RAISE EXCEPTION 'Org "Student Affairs Office" keeps its type and gets its names';
    END IF;
    IF (SELECT count(*) FROM "Organization" WHERE faculty_id IS NOT NULL) <> (SELECT count(*) FROM "Faculty") THEN
        RAISE EXCEPTION 'Every faculty has exactly one organization';
    END IF;
    IF EXISTS (SELECT FROM "Department" d WHERE d.department_id = 'SEED-DEP-AFFAIRS') AND NOT EXISTS (
        SELECT FROM "ReferenceMigrationReport" WHERE kind = 'organization' AND source LIKE 'Department SEED-DEP-AFFAIRS%') THEN
        RAISE EXCEPTION 'The department correspondence is reported';
    END IF;
END $$;

-- 7. Runtime access: app_runtime reads and writes the new tables under RLS, not the report.
DO $$
DECLARE relation TEXT;
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_runtime') THEN RETURN; END IF;
    FOREACH relation IN ARRAY ARRAY['Program', 'AcademicYear', 'TermCalendar', 'Term', 'ProgramCalendar', 'ActivityEligibleProgram', 'Campus', 'Building', 'Room'] LOOP
        IF NOT has_table_privilege('app_runtime', format('public.%I', relation), 'SELECT,INSERT,UPDATE,DELETE') THEN
            RAISE EXCEPTION 'app_runtime cannot use %', relation;
        END IF;
    END LOOP;
    IF has_table_privilege('app_runtime', 'public."ReferenceMigrationReport"', 'SELECT') THEN RAISE EXCEPTION 'The report is owner-only'; END IF;
    IF NOT has_column_privilege('app_runtime', 'public."ActivitySchedule"', 'room_id', 'UPDATE') THEN RAISE EXCEPTION 'ActivitySchedule.room_id'; END IF;
END $$;
SET LOCAL ROLE app_runtime;
SELECT count(*) AS runtime_reads_terms FROM "Term";
RESET ROLE;

ROLLBACK;
