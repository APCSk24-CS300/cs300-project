-- Migration 050 (data): programs, academic years, term calendars, terms, program ↔ calendar mappings, campuses,
-- buildings and rooms (specs/011-admin-reference-data). Reference data must also reach the hosted database, which never
-- runs the seed files, so it is a migration. Every university plan is "dự kiến" (tentative): every date stays editable.
-- Insert-only and keyed by code: a row that already exists is left as an administrator may have changed it.
--
-- Term range rule: start = first day of the earliest "Bắt đầu HK" week across cohorts; end = last day of the latest exam
-- week across cohorts. Only the start known: end = day before the next term and end_date_confirmed = false.
-- Sources: Sổ tay sinh viên 2024 (2024-2025), Sổ tay sinh viên 2025-2026 (2025-2026), CV 821/KHTN-ĐT 24/06/2026
-- (2026-2027), "[CTĐA] Kế hoạch năm học 2026-2027 (dự kiến)", ctda.hcmus.edu.vn, 29/07/2026 (Khoa CNTT đề án),
-- Khoa CNTT registration notice HK1/2026-2027 (17/08/2026).
BEGIN;
SET LOCAL search_path = pg_catalog, public;

-- Programs. VP is offered only by Khoa CNTT. LK has no calendar mapping yet (TODO): its students resolve to no term.
INSERT INTO public."Program" (code, name_vi, name_en, program_group) VALUES
    ('DT', 'Chương trình chuẩn (đại trà)', 'Standard Program', 'dai_tra'),
    ('TN', 'Chương trình Cử nhân tài năng', 'Honors Program', 'dai_tra'),
    ('CLC', 'Chương trình Chất lượng cao', 'High-Quality Program', 'de_an'),
    ('TT', 'Chương trình Tiên tiến', 'Advanced Program', 'de_an'),
    ('TCTA', 'Chương trình Tăng cường tiếng Anh', 'English-Enhanced Program', 'de_an'),
    ('VP', 'Chương trình Việt-Pháp (Cử nhân CNTT liên kết ĐH Claude Bernard Lyon 1)', 'Vietnam-France Program (UCBL double degree)', 'de_an'),
    ('LK', 'Chương trình Liên kết (khác)', 'Other Joint Programs', 'other')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public."AcademicYear" (code, start_date, end_date) VALUES
    ('2024-2025', '2024-09-01', '2025-08-31'),
    ('2025-2026', '2025-09-04', '2026-09-06'),
    ('2026-2027', '2026-08-17', '2027-09-05')
ON CONFLICT (code) DO NOTHING;

-- calendar code | year | name_vi | name_en | source | active
CREATE TEMP TABLE seed_calendar (code TEXT, year TEXT, name_vi TEXT, name_en TEXT, source_note TEXT, is_active BOOLEAN) ON COMMIT DROP;
INSERT INTO seed_calendar VALUES
    ('DT_2425', '2024-2025', 'Đại trà 2024-2025', 'Standard and Honors 2024-2025', 'Sổ tay sinh viên 2024', TRUE),
    ('DA_2425', '2024-2025', 'Đề án 2024-2025', 'Special Programs 2024-2025', 'Sổ tay sinh viên 2024', TRUE),
    ('DT_2526', '2025-2026', 'Chuẩn, Tài năng 2025-2026', 'Standard and Honors 2025-2026',
        'Sổ tay sinh viên 2025-2026. The handbook prints the đại trà Tết break as 19/01-08/02/2026 (same as the HK1 exams): a typo, ignored.', TRUE),
    ('DA_2526', '2025-2026', 'Đề án 2025-2026', 'Special Programs 2025-2026', 'Sổ tay sinh viên 2025-2026. Tết break 09/02-01/03/2026 inside HK2.', TRUE),
    ('DA_CNTT_2526', '2025-2026', 'Đề án - Khoa CNTT 2025-2026', 'Special Programs - Faculty of IT 2025-2026',
        'Draft: the Khoa CNTT plan for 2025-2026 is not available yet (TODO: 3 regular terms and their dates).', FALSE),
    ('DT_2627', '2026-2027', 'Chuẩn, Tài năng 2026-2027', 'Standard and Honors 2026-2027',
        'CV 821/KHTN-ĐT (24/06/2026). K2025 starts HK1 on 28/09/2026. Tết break 01/02-21/02/2027 before HK2. Khoa CNTT notice of 17/08/2026: its standard and honors programs use this calendar.', TRUE),
    ('DA_2627', '2026-2027', 'Đề án 2026-2027', 'Special Programs 2026-2027',
        'CV 821/KHTN-ĐT (24/06/2026). K2025 starts HK1 on 28/09/2026. Tết break 01/02-21/02/2027 inside HK2.', TRUE),
    ('DA_CNTT_2627', '2026-2027', 'Đề án - Khoa CNTT 2026-2027', 'Special Programs - Faculty of IT 2026-2027',
        '[CTĐA] Kế hoạch năm học 2026-2027 (dự kiến), ctda.hcmus.edu.vn, 29/07/2026. HK1 and HK2: 14 teaching weeks, ends derived. HK3: 13 teaching weeks with a break for the national high-school exam, end date TODO.', TRUE);
INSERT INTO public."TermCalendar" (academic_year_id, code, name_vi, name_en, source_note, is_active)
SELECT y.academic_year_id, s.code, s.name_vi, s.name_en, s.source_note, s.is_active
FROM seed_calendar s JOIN public."AcademicYear" y ON y.code = s.year
ON CONFLICT (code) DO NOTHING;

-- calendar | code | order | type | start | end | end confirmed | aliases
CREATE TEMP TABLE seed_term (calendar TEXT, code TEXT, term_order INT, type TEXT, start_date DATE, end_date DATE, confirmed BOOLEAN, aliases TEXT[]) ON COMMIT DROP;
INSERT INTO seed_term VALUES
    ('DT_2425', 'HK1', 1, 'regular', '2024-09-16', '2025-01-26', TRUE, '{}'),
    ('DT_2425', 'HK2', 2, 'regular', '2025-02-24', '2025-07-13', TRUE, '{}'),
    ('DT_2425', 'HE', 3, 'summer', '2025-07-14', '2025-08-31', TRUE, '{HK3}'),
    ('DA_2425', 'HK1', 1, 'regular', '2024-09-16', '2024-12-29', TRUE, '{}'),
    ('DA_2425', 'HK2', 2, 'regular', '2024-12-30', '2025-04-27', TRUE, '{}'),
    ('DA_2425', 'HK3', 3, 'regular', '2025-05-05', '2025-08-10', TRUE, '{}'),
    ('DA_2425', 'HE', 4, 'summer', '2025-07-14', '2025-08-31', TRUE, '{}'),      -- overlaps HK3: allowed for a summer term
    ('DT_2526', 'HK1', 1, 'regular', '2025-09-22', '2026-02-08', TRUE, '{}'),
    ('DT_2526', 'HK2', 2, 'regular', '2026-03-02', '2026-07-19', TRUE, '{}'),
    ('DT_2526', 'HE', 3, 'summer', '2026-07-20', '2026-09-06', TRUE, '{HK3}'),   -- overlaps the start of 2026-2027: allowed
    ('DA_2526', 'HK1', 1, 'regular', '2025-09-22', '2026-01-04', TRUE, '{}'),
    ('DA_2526', 'HK2', 2, 'regular', '2026-01-12', '2026-05-10', TRUE, '{}'),
    ('DA_2526', 'HK3', 3, 'regular', '2026-05-18', '2026-08-23', TRUE, '{}'),
    ('DT_2627', 'HK1', 1, 'regular', '2026-09-14', '2027-01-31', TRUE, '{}'),
    ('DT_2627', 'HK2', 2, 'regular', '2027-02-22', '2027-07-11', TRUE, '{}'),
    ('DT_2627', 'HE', 3, 'summer', '2027-07-12', '2027-09-05', TRUE, '{HK3}'),
    ('DA_2627', 'HK1', 1, 'regular', '2026-09-14', '2027-01-03', TRUE, '{}'),
    ('DA_2627', 'HK2', 2, 'regular', '2027-01-11', '2027-05-09', TRUE, '{}'),
    ('DA_2627', 'HK3', 3, 'regular', '2027-05-17', '2027-08-22', TRUE, '{}'),
    ('DA_CNTT_2627', 'HK1', 1, 'regular', '2026-08-31', '2027-01-03', FALSE, '{}'),
    ('DA_CNTT_2627', 'HK2', 2, 'regular', '2027-01-04', '2027-05-09', FALSE, '{}'),
    ('DA_CNTT_2627', 'HK3', 3, 'regular', '2027-05-10', NULL, FALSE, '{}');      -- end date TODO (admin must fill it)
INSERT INTO public."Term" (calendar_id, code, term_order, type, name_vi, name_en, aliases, start_date, end_date, end_date_confirmed, conduct_evaluated)
SELECT c.calendar_id, s.code, s.term_order, s.type,
       CASE s.code WHEN 'HE' THEN 'Học kỳ hè' ELSE 'Học kỳ ' || substr(s.code, 3) END,
       CASE s.code WHEN 'HE' THEN 'Summer term' ELSE 'Semester ' || substr(s.code, 3) END,
       s.aliases, s.start_date, s.end_date, s.confirmed, s.type = 'regular'
FROM seed_term s JOIN public."TermCalendar" c ON c.code = s.calendar
ON CONFLICT (calendar_id, code) DO NOTHING;

-- Program ↔ calendar. A row with a faculty wins over the row without one. Khoa CNTT runs its đề án programs on its own
-- plan from 2025-2026; there is no Khoa CNTT row for 2024-2025. LK has no row (TODO).
CREATE TEMP TABLE seed_mapping (program TEXT, year TEXT, faculty TEXT, calendar TEXT) ON COMMIT DROP;
INSERT INTO seed_mapping
SELECT p.program, y.year, NULL, CASE WHEN p.program IN ('DT', 'TN') THEN 'DT_' ELSE 'DA_' END || y.suffix
FROM (VALUES ('DT'), ('TN'), ('CLC'), ('TT'), ('TCTA')) AS p(program)
CROSS JOIN (VALUES ('2024-2025', '2425'), ('2025-2026', '2526'), ('2026-2027', '2627')) AS y(year, suffix)
UNION ALL
SELECT p.program, y.year, 'SEED-FAC-IT', 'DA_CNTT_' || y.suffix
FROM (VALUES ('CLC'), ('TT'), ('TCTA'), ('VP')) AS p(program)
CROSS JOIN (VALUES ('2025-2026', '2526'), ('2026-2027', '2627')) AS y(year, suffix);
INSERT INTO public."ProgramCalendar" (program_id, academic_year_id, faculty_id, calendar_id)
SELECT p.program_id, y.academic_year_id, f.faculty_id, c.calendar_id
FROM seed_mapping s
JOIN public."Program" p ON p.code = s.program
JOIN public."AcademicYear" y ON y.code = s.year
JOIN public."TermCalendar" c ON c.code = s.calendar AND c.academic_year_id = y.academic_year_id
LEFT JOIN public."Faculty" f ON f.faculty_id = s.faculty
WHERE s.faculty IS NULL OR f.faculty_id IS NOT NULL   -- a database without Khoa CNTT gets no faculty rows
ON CONFLICT DO NOTHING;

-- Campuses: official addresses after the 2025 ward merger (hcmus.edu.vn, stsv.hcmus.edu.vn).
INSERT INTO public."Campus" (code, name_vi, name_en, address, map_url, latitude, longitude, aliases) VALUES
    ('NVC', 'Cơ sở Nguyễn Văn Cừ', 'Nguyen Van Cu Campus', '227 Nguyễn Văn Cừ, Phường Chợ Quán, TP. Hồ Chí Minh',
     'https://www.google.com/maps/search/?api=1&query=Tr%C6%B0%E1%BB%9Dng%20%C4%90%E1%BA%A1i%20h%E1%BB%8Dc%20Khoa%20h%E1%BB%8Dc%20T%E1%BB%B1%20nhi%C3%AAn%2C%20%C4%90HQG-HCM%2C%20227%20Nguy%E1%BB%85n%20V%C4%83n%20C%E1%BB%AB',
     10.76278, 106.68139,
     '{"Cơ sở 1","cs1","227 Nguyễn Văn Cừ","Phường 4","Quận 5","Q.5","Q5","District 5","Nguyễn Văn Cừ Campus"}'),
    ('LT', 'Cơ sở Linh Trung', 'Linh Trung Campus', 'Khu đô thị ĐHQG-HCM, Phường Đông Hòa, TP. Hồ Chí Minh',
     'https://www.google.com/maps/search/?api=1&query=Tr%C6%B0%E1%BB%9Dng%20%C4%90%E1%BA%A1i%20h%E1%BB%8Dc%20Khoa%20h%E1%BB%8Dc%20T%E1%BB%B1%20nhi%C3%AAn%2C%20%C4%90HQG-HCM%2C%20C%C6%A1%20s%E1%BB%9F%20Linh%20Trung',
     10.87547, 106.79789,
     '{"Cơ sở 2","cs2","KĐT ĐHQG","Khu đô thị ĐHQG-HCM","Linh Trung","P. Linh Trung","KP6","Thủ Đức","Thủ Đức - Dĩ An","Làng Đại học","HCMUS Linh Trung Campus"}')
ON CONFLICT (code) DO NOTHING;

-- Buildings and rooms: only what the existing data names. DH (Nhà Điều hành, offices on floors 2 and 5) from the brief;
-- A01 (Nguyễn Văn Cừ) and B02 (Linh Trung) from the demo session locations, their buildings A and B inferred from the
-- room code the same way as "cs2:F106" → building F. The administrator adds the rest.
INSERT INTO public."Building" (campus_id, code, name_vi, name_en)
SELECT c.campus_id, b.code, b.name_vi, b.name_en
FROM (VALUES ('LT', 'DH', 'Nhà Điều hành', 'Executive Building'),
             ('NVC', 'A', 'Tòa nhà A', 'Building A'),
             ('LT', 'B', 'Tòa nhà B', 'Building B')) AS b(campus, code, name_vi, name_en)
JOIN public."Campus" c ON c.code = b.campus
ON CONFLICT (campus_id, code) DO NOTHING;
INSERT INTO public."Room" (building_id, code, name_vi, name_en, type)
SELECT b.building_id, r.code, 'Phòng ' || r.code, 'Room ' || r.code, 'classroom'
FROM (VALUES ('NVC', 'A', 'A01'), ('LT', 'B', 'B02')) AS r(campus, building, code)
JOIN public."Campus" c ON c.code = r.campus
JOIN public."Building" b ON b.campus_id = c.campus_id AND b.code = r.building
ON CONFLICT (building_id, code) DO NOTHING;

INSERT INTO public.schema_migrations (name) VALUES ('050_reference_seed');
COMMIT;
