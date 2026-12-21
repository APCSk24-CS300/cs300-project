# 011 – Admin reference data: documentation changes and open decisions

`docs/requirements/` and `docs/analysis-and-design/` are read-only for this work (CLAUDE.md, Scope). The changes they
need are recorded here for the team; the contract changes are in `docs/api/openapi-changes.md` (1.14.0).

## DOC-011-01 – Scoring term resolved per student (business rules)

The business rules tie an activity to one scoring semester (`Activity.scoring_semester_id`). Phase 1 adds a second,
independent notion: the **scoring term** of a student for an activity, resolved from the first session date (Vietnam
day), the student program and faculty:

1. `calendarFor(program, faculty, academic year)`: the mapping with the student's faculty wins over the mapping without
   one; an inactive faculty-specific calendar resolves to no calendar (no fallback to the generic one).
2. `termsAt(date, student)`: every term containing the date (regular and summer), across academic years.
3. `resolveScoringTerm(date, student)`: only regular terms with conduct evaluation. A gap (Tết, end-of-term break), a
   summer-only date, an unmapped program, a missing calendar or an unknown end date gives no term: the UI shows "Term not
   determined" and never guesses.

The detail response returns it as `scoringTerm` next to the unchanged `scoringSemester`. Training scores (Function 7)
keep using `semester_id`.

**Open team decision (Term ↔ Semester):** should a term point to a `"Semester"` row (or replace it) so that Function 7
scores by term? Phase 1 does not link them. Owners: Function 7 and the activity management group.

## DOC-011-02 – Conduct evaluation per regular term

Đánh giá rèn luyện is per regular term (HK1, HK2, HK3), never for the summer term. Recorded as `Term.conduct_evaluated`
(true only for regular terms, enforced by a CHECK).

## DOC-011-03 – Calendars depend on program and faculty

The đại trà calendar (Chuẩn, Tài năng: 2 regular terms + summer, the summer term called "HK3" by registration) and the
đề án calendar (Chất lượng cao, Tiên tiến, Tăng cường tiếng Anh: 3 regular terms, summer optional) differ, and Khoa Công
nghệ Thông tin runs its đề án programs (Tiên tiến/APCS, Chất lượng cao, Việt-Pháp) on its own plan. Its standard and
honors programs follow the university đại trà plan (notice of 17/08/2026). The design documents describe one semester
list for everyone; they need the program ↔ calendar model (`ProgramCalendar`).

## DOC-011-04 – Organizations, faculties and departments

Organizations get Vietnamese and English names, codes and a faculty link (`Organization.faculty_id`). The legacy `name`
column is unchanged. Org "Student Affairs Office" is Phòng Công tác Sinh viên and keeps the type
`student_affairs_office`, which Function 7 uses to find the office. The `"Department"` and `"Club"` tables are not linked
to organizations in Phase 1 (follow-up for Phase 2). Correspondences are listed in `"ReferenceMigrationReport"`.

## DOC-011-05 – Session locations

A session has an optional room (campus → building → room). `ActivitySchedule.location` stays required and holds the
composed label (room · building · campus) or the legacy free text, so the ICS export, the calendar and the AI tool
registry keep working.

## Brief vs. seed conflicts found while building PR (a)

| # | Brief | Resolution |
|---|---|---|
| C-1 | "end_date nullable only while the calendar is a draft" vs. DA_CNTT_2627 (active) HK3 with no end date | The rule is tied to `end_date_confirmed = false` instead (CHECK). |
| C-2 | "A 4th regular term is rejected" | Structurally impossible: regular codes are HK1–HK3 and codes are unique per calendar. The count rule exists too (defence in depth). |
| C-3 | resolveScoringTerm table: IT student (TT, Khoa CNTT) on 2025-07-20 → "(no calendar) null" | With the stated resolution rules the IT student falls back to the generic DA_2425 (no Khoa CNTT row for 2024-2025) and gets HK3 2024-2025. To get null, a Khoa CNTT 2024-2025 calendar (inactive) would be needed. **Decision needed before PR (b)'s tests.** |
| C-4 | Org 17 `type = office` | Kept `student_affairs_office` (Function 7 dependency); answer of 2026-12-20. |
| C-5 | Buildings A (NVC) and B (LT) | Inferred from the demo room codes A01 and B02, like "cs2:F106" → building F. Rename them when the real building names are known. |

## TODO for the team

- Khoa CNTT 2026-2027: HK3 end date, and the exact HK1/HK2 exam ends (all three end dates are unconfirmed).
- Khoa CNTT 2025-2026 plan (calendar DA_CNTT_2526 is a draft without terms).
- LK (Other joint programs): calendar mapping; its students resolve to no term until then.
- Real students: program import (only seed and demo students have a program, TT).
- Building and room names for Nguyễn Văn Cừ and Linh Trung beyond A01, B02 and Nhà Điều hành.
- Vietnamese names of the clubs (only English names exist today) and English names of the faculties created from the
  Vietnamese `"Faculty"` rows.

## Phase 2

Per-cohort term dates (e.g. K2025 starting HK1 on 28/09/2026), holidays and breaks as entities, timetables and class
periods (timetable conflicts), the approval workflow (`approval_required` stays unused), links between `"Department"` /
`"Club"` and `"Organization"`, and the Term ↔ Semester decision.
