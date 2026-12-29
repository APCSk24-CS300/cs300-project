-- Migration 047: programs, academic years, term calendars, terms and program ↔ calendar mappings
-- (specs/011-admin-reference-data, Phase 1). Additive: no existing table, column or row is changed except the new
-- nullable "Student".program_id column. "Semester" and every semester_id stay as they are (decision D-3).
-- Rules that SQL can check reliably are enforced here; the server repeats them as field errors and adds the warnings
-- (gaps, missing regular term, unconfirmed end dates). Seed data is in migration 050.
BEGIN;
SET LOCAL search_path = pg_catalog, public;

-- ---------------------------------------------------------------------------------------------------------------
-- Programs: the study program of a student (Chương trình chuẩn, Tiên tiến, …).
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE public."Program" (
    program_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_-]{1,20}$'),
    name_vi TEXT NOT NULL CHECK (btrim(name_vi) <> ''),
    name_en TEXT NOT NULL CHECK (btrim(name_en) <> ''),
    program_group TEXT NOT NULL CHECK (program_group IN ('dai_tra', 'de_an', 'other')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    version INT NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_by TEXT NULL REFERENCES public."User"(user_id) ON DELETE SET NULL
);

-- ---------------------------------------------------------------------------------------------------------------
-- Academic years. Years may overlap at the edges (summer 2025-2026 ends after enrollment 2026-2027 starts); the terms
-- decide which year a date belongs to.
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE public."AcademicYear" (
    academic_year_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code TEXT NOT NULL UNIQUE CHECK (code ~ '^[0-9]{4}-[0-9]{4}$'),
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    version INT NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_by TEXT NULL REFERENCES public."User"(user_id) ON DELETE SET NULL,
    CONSTRAINT academic_year_dates CHECK (start_date < end_date),
    CONSTRAINT academic_year_code_years CHECK (substr(code, 6, 4)::int = substr(code, 1, 4)::int + 1)
);

-- ---------------------------------------------------------------------------------------------------------------
-- Term calendars: one academic plan of one year ("Đại trà 2025-2026", "Đề án - Khoa CNTT 2026-2027", …).
-- An inactive calendar is a draft: it is shown in the admin UI but never used to resolve a term.
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE public."TermCalendar" (
    calendar_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    academic_year_id INT NOT NULL REFERENCES public."AcademicYear"(academic_year_id),
    code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_-]{1,40}$'),
    name_vi TEXT NOT NULL CHECK (btrim(name_vi) <> ''),
    name_en TEXT NOT NULL CHECK (btrim(name_en) <> ''),
    source_note TEXT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    version INT NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_by TEXT NULL REFERENCES public."User"(user_id) ON DELETE SET NULL,
    -- Target of the ProgramCalendar composite key: a mapping only uses a calendar of its own academic year.
    CONSTRAINT term_calendar_year_key UNIQUE (calendar_id, academic_year_id)
);

-- ---------------------------------------------------------------------------------------------------------------
-- Terms. Regular terms (HK1–HK3) carry the conduct evaluation; the summer term (HE, called "HK3" by the đại trà
-- registration, hence aliases) never does. One range per term covers every cohort (earliest start → last exam day);
-- per-cohort dates are Phase 2. A missing end date is allowed only while it is unconfirmed.
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE public."Term" (
    term_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    calendar_id INT NOT NULL REFERENCES public."TermCalendar"(calendar_id) ON DELETE CASCADE,
    code TEXT NOT NULL CHECK (code IN ('HK1', 'HK2', 'HK3', 'HE')),
    term_order INT NOT NULL CHECK (term_order BETWEEN 1 AND 9),
    type TEXT NOT NULL CHECK (type IN ('regular', 'summer')),
    name_vi TEXT NOT NULL CHECK (btrim(name_vi) <> ''),
    name_en TEXT NOT NULL CHECK (btrim(name_en) <> ''),
    aliases TEXT[] NOT NULL DEFAULT '{}',
    start_date DATE NOT NULL,
    end_date DATE NULL,
    end_date_confirmed BOOLEAN NOT NULL DEFAULT TRUE,
    conduct_evaluated BOOLEAN NOT NULL,
    version INT NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_by TEXT NULL REFERENCES public."User"(user_id) ON DELETE SET NULL,
    CONSTRAINT term_code_per_calendar UNIQUE (calendar_id, code),
    CONSTRAINT term_order_per_calendar UNIQUE (calendar_id, term_order),
    CONSTRAINT term_dates CHECK (end_date IS NULL OR start_date < end_date),
    CONSTRAINT term_end_unconfirmed_when_missing CHECK (end_date IS NOT NULL OR NOT end_date_confirmed),
    CONSTRAINT term_summer_code CHECK ((type = 'summer') = (code = 'HE')),
    CONSTRAINT term_conduct_regular_only CHECK (type = 'regular' OR NOT conduct_evaluated),
    CONSTRAINT term_aliases_clean CHECK (array_position(aliases, NULL) IS NULL AND array_position(aliases, '') IS NULL)
);
CREATE INDEX term_calendar_dates ON public."Term" (calendar_id, start_date);

-- ---------------------------------------------------------------------------------------------------------------
-- Program ↔ calendar per academic year, optionally for one faculty. Resolution (server): the row with the student's
-- faculty wins over the row without a faculty; an inactive faculty-specific calendar resolves to no calendar.
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE public."ProgramCalendar" (
    program_calendar_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    program_id INT NOT NULL REFERENCES public."Program"(program_id),
    academic_year_id INT NOT NULL REFERENCES public."AcademicYear"(academic_year_id),
    faculty_id TEXT NULL REFERENCES public."Faculty"(faculty_id),
    calendar_id INT NOT NULL,
    version INT NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_by TEXT NULL REFERENCES public."User"(user_id) ON DELETE SET NULL,
    CONSTRAINT program_calendar_same_year FOREIGN KEY (calendar_id, academic_year_id)
        REFERENCES public."TermCalendar"(calendar_id, academic_year_id)
);
-- One mapping per (program, year, faculty), the "all faculties" row (faculty_id NULL) included.
CREATE UNIQUE INDEX program_calendar_unique ON public."ProgramCalendar" (program_id, academic_year_id, (COALESCE(faculty_id, '')));
CREATE INDEX program_calendar_calendar ON public."ProgramCalendar" (calendar_id);

-- ---------------------------------------------------------------------------------------------------------------
-- Eligibility by program (empty = every program), next to ActivityEligibility (faculty) and ActivityEligibleYear.
-- Students: the program is optional; real students have none until the team imports it (decision D-7).
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE public."ActivityEligibleProgram" (
    activity_id TEXT NOT NULL REFERENCES public."Activity"(activity_id) ON DELETE CASCADE,
    program_id INT NOT NULL REFERENCES public."Program"(program_id),
    PRIMARY KEY (activity_id, program_id)
);
CREATE INDEX activity_eligible_program_program ON public."ActivityEligibleProgram" (program_id);

ALTER TABLE public."Student" ADD COLUMN program_id INT NULL REFERENCES public."Program"(program_id);
CREATE INDEX student_program ON public."Student" (program_id) WHERE program_id IS NOT NULL;

-- ---------------------------------------------------------------------------------------------------------------
-- Calendar rules, checked at commit (deferred), so a whole calendar can be written in one transaction:
--  * every term lies inside the academic year of its calendar (a missing end date is checked by its start only);
--  * regular terms of one calendar never overlap; a summer term may overlap them (2024-2025: HE over HK3);
--  * at most 3 regular terms and at most 1 summer term per calendar.
-- Errors use SQLSTATE 23514 and a message that starts with a stable code for the server to map.
-- ---------------------------------------------------------------------------------------------------------------
CREATE FUNCTION public.reference_check_calendar(target INT) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog AS $rules$
DECLARE
    year_start DATE;
    year_end DATE;
    bad TEXT;
BEGIN
    SELECT y.start_date, y.end_date INTO year_start, year_end
    FROM public."TermCalendar" c JOIN public."AcademicYear" y USING (academic_year_id) WHERE c.calendar_id = target;
    IF NOT FOUND THEN RETURN; END IF;

    SELECT t.code INTO bad FROM public."Term" t
    WHERE t.calendar_id = target AND (t.start_date < year_start OR t.start_date > year_end OR t.end_date > year_end)
    ORDER BY t.term_order LIMIT 1;
    IF bad IS NOT NULL THEN
        RAISE EXCEPTION 'TERM_OUTSIDE_YEAR: term % is outside its academic year', bad USING ERRCODE = '23514';
    END IF;

    SELECT a.code || '/' || b.code INTO bad FROM public."Term" a JOIN public."Term" b
      ON b.calendar_id = a.calendar_id AND a.term_id < b.term_id
    WHERE a.calendar_id = target AND a.type = 'regular' AND b.type = 'regular'
      AND daterange(a.start_date, a.end_date, '[]') && daterange(b.start_date, b.end_date, '[]')
    LIMIT 1;
    IF bad IS NOT NULL THEN
        RAISE EXCEPTION 'TERM_OVERLAP: regular terms % overlap', bad USING ERRCODE = '23514';
    END IF;

    IF (SELECT count(*) FROM public."Term" WHERE calendar_id = target AND type = 'regular') > 3 THEN
        RAISE EXCEPTION 'TOO_MANY_REGULAR_TERMS: a calendar has at most 3 regular terms' USING ERRCODE = '23514';
    END IF;
    IF (SELECT count(*) FROM public."Term" WHERE calendar_id = target AND type = 'summer') > 1 THEN
        RAISE EXCEPTION 'TOO_MANY_SUMMER_TERMS: a calendar has at most 1 summer term' USING ERRCODE = '23514';
    END IF;
END;
$rules$;

CREATE FUNCTION public.reference_term_rules() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $trigger$
BEGIN
    IF TG_TABLE_NAME = 'Term' THEN
        IF TG_OP IN ('INSERT', 'UPDATE') THEN PERFORM public.reference_check_calendar(NEW.calendar_id); END IF;
        IF TG_OP = 'UPDATE' AND OLD.calendar_id <> NEW.calendar_id THEN PERFORM public.reference_check_calendar(OLD.calendar_id); END IF;
    ELSIF TG_TABLE_NAME = 'TermCalendar' THEN
        PERFORM public.reference_check_calendar(NEW.calendar_id);
    ELSE -- AcademicYear: its new dates must still contain every term of its calendars.
        PERFORM public.reference_check_calendar(c.calendar_id)
        FROM public."TermCalendar" c WHERE c.academic_year_id = NEW.academic_year_id;
    END IF;
    RETURN NULL;
END;
$trigger$;
REVOKE ALL ON FUNCTION public.reference_check_calendar(INT), public.reference_term_rules() FROM PUBLIC;

CREATE CONSTRAINT TRIGGER term_rules AFTER INSERT OR UPDATE ON public."Term"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.reference_term_rules();
CREATE CONSTRAINT TRIGGER term_calendar_rules AFTER UPDATE OF academic_year_id ON public."TermCalendar"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.reference_term_rules();
CREATE CONSTRAINT TRIGGER academic_year_rules AFTER UPDATE OF start_date, end_date ON public."AcademicYear"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.reference_term_rules();

-- ---------------------------------------------------------------------------------------------------------------
-- Permission reference.manage: administrators manage programs, calendars, locations and organizations. Allowed for
-- the administrator role, part of its default set, and granted to the administrators that exist now (spec 008 keeps
-- per-account sets: the role default never grants anything by itself).
-- ---------------------------------------------------------------------------------------------------------------
LOCK TABLE public."Permission" IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO public."Permission" (permission_id, code, description)
SELECT max(permission_id) + 1, 'reference.manage', 'Manage programs, academic calendars, locations and organizations'
FROM public."Permission" WHERE NOT EXISTS (SELECT FROM public."Permission" WHERE code = 'reference.manage');
INSERT INTO public."RoleAllowedPermission" (role_id, permission_code)
SELECT role_id, 'reference.manage' FROM public."Role" WHERE code = 'administrator' ON CONFLICT DO NOTHING;
INSERT INTO public."RolePermission" (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM public."Role" r, public."Permission" p
WHERE r.code = 'administrator' AND p.code = 'reference.manage' ON CONFLICT DO NOTHING;
INSERT INTO public."UserPermission" (user_id, permission_id, granted_by_user_id)
SELECT ur.user_id, p.permission_id, NULL FROM public."UserRole" ur
JOIN public."Role" r ON r.role_id = ur.role_id AND r.code = 'administrator'
CROSS JOIN public."Permission" p WHERE p.code = 'reference.manage'
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------------------------------------------
-- Runtime access. The same file runs locally and on Supabase (the hosted database enables RLS on every new table),
-- so every new table gets the grants, RLS and the app_runtime policy here. ai_gateway gets nothing in Phase 1.
-- ---------------------------------------------------------------------------------------------------------------
DO $runtime$
DECLARE relation TEXT;
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_runtime') THEN RETURN; END IF;
    FOREACH relation IN ARRAY ARRAY['Program', 'AcademicYear', 'TermCalendar', 'Term', 'ProgramCalendar', 'ActivityEligibleProgram'] LOOP
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO app_runtime', relation);
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', relation);
        EXECUTE format('CREATE POLICY app_runtime_full_access ON public.%I FOR ALL TO app_runtime USING (true) WITH CHECK (true)', relation);
    END LOOP;
    GRANT UPDATE (program_id) ON public."Student" TO app_runtime;
    -- The deferred calendar rules call this function in the session that writes the terms.
    GRANT EXECUTE ON FUNCTION public.reference_check_calendar(INT) TO app_runtime;
    GRANT USAGE ON SEQUENCE public."Program_program_id_seq", public."AcademicYear_academic_year_id_seq",
        public."TermCalendar_calendar_id_seq", public."Term_term_id_seq", public."ProgramCalendar_program_calendar_id_seq" TO app_runtime;
END;
$runtime$;

-- Supabase: the browser roles get default privileges on new objects. They never reach reference data directly.
DO $browser_roles$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') AND EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON public."Program", public."AcademicYear", public."TermCalendar", public."Term", public."ProgramCalendar", public."ActivityEligibleProgram" FROM anon, authenticated;
        REVOKE ALL ON FUNCTION public.reference_check_calendar(INT), public.reference_term_rules() FROM anon, authenticated;
    END IF;
END;
$browser_roles$;

INSERT INTO public.schema_migrations (name) VALUES ('047_reference_programs_calendars');
COMMIT;
