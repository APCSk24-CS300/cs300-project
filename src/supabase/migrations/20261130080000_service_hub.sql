-- Service Hub fields, constraints, permissions, and initial public links.
-- ServiceLink itself and its RLS setting are created by the core migration.

ALTER TABLE public."ServiceLink"
    ADD COLUMN version INT NOT NULL DEFAULT 1;

ALTER TABLE public."ServiceLink"
    ADD CONSTRAINT service_link_url_http
        CHECK (url ~* '^https?://' AND length(url) <= 2048),
    ADD CONSTRAINT service_link_name_length
        CHECK (length(btrim(name)) <= 100),
    ADD CONSTRAINT service_link_description_length
        CHECK (description IS NULL OR length(description) <= 500),
    ADD CONSTRAINT service_link_display_order_range
        CHECK (display_order BETWEEN 0 AND 9999),
    ADD CONSTRAINT service_link_version_positive
        CHECK (version >= 1);

CREATE UNIQUE INDEX service_link_name_ci
    ON public."ServiceLink" (lower(btrim(name)));
CREATE INDEX service_link_active_order
    ON public."ServiceLink" (is_active, display_order, lower(name));

INSERT INTO public."Permission" (permission_id, code, description) VALUES
    (910, 'hub.services.read', 'View the University Services Hub'),
    (911, 'hub.services.manage', 'Manage university service links');

INSERT INTO public."RolePermission" (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM public."Role" AS r
JOIN public."Permission" AS p ON
       (r.code IN ('student', 'manager', 'administrator') AND p.code = 'hub.services.read')
    OR (r.code = 'administrator' AND p.code = 'hub.services.manage');

INSERT INTO public."ServiceLink" (name, url, description, display_order, is_active) VALUES
    ('HCMUS', 'https://hcmus.edu.vn', 'University website', 7, FALSE),
    ('Moodle', 'https://courses.ctda.hcmus.edu.vn/', 'Courses, assignments and lecture materials', 1, TRUE),
    ('Student Portal', 'https://student.hcmus.edu.vn/login', 'Student information, timetable and grades', 2, TRUE),
    ('Course Registration Portal', 'https://new-portal4.hcmus.edu.vn/Login.aspx', 'Course registration, timetable and results', 3, TRUE),
    ('Special Programs Portal', 'https://portal.ctdb.hcmus.edu.vn/Login', 'Portal for special training programs', 4, TRUE),
    ('Tuition Payment', 'https://hocphi.hcmus.edu.vn/', 'Pay tuition and check payment status', 5, TRUE),
    ('Student Handbook 2025', 'https://hcmus.edu.vn/wp-content/uploads/2025/08/STSV2025_ONLINE.pdf', 'Rules, procedures and student support (PDF)', 6, TRUE);
