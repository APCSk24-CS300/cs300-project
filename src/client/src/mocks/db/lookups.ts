/**
 * Fixed reference data behind the semester and organization selects (specs/006-system-admin, D-021). The ids match what the
 * mock configuration and the mock report dataset use, so a semester or organization picked here is one they know.
 */

export interface MockSemester {
  id: string;
  code: string;
  startDate: string;
  endDate: string;
}

export interface MockOrganization {
  id: string;
  name: string;
  type: "club" | "faculty_unit" | "department" | "student_affairs_office";
  isActive: boolean;
}

export const MOCK_SEMESTERS: MockSemester[] = [
  { id: "20261", code: "12026", startDate: "2026-09-01", endDate: "2027-01-31" },
  { id: "20262", code: "22026", startDate: "2027-02-01", endDate: "2027-06-30" },
];

export const MOCK_ORGANIZATIONS: MockOrganization[] = [
  { id: "1", name: "Faculty of IT", type: "faculty_unit", isActive: true },
  { id: "2", name: "Chess club", type: "club", isActive: true },
  { id: "3", name: "Old Debate Club", type: "club", isActive: false },
  { id: "4", name: "Student Affairs Office", type: "student_affairs_office", isActive: true },
];

/** `12026` is term 1 of 2026-2027 (the database `quarter_academic_year`). */
export function semesterName(code: string): string {
  const m = /^(\d)(\d{4})$/.exec(code.trim());
  return m ? `Semester ${m[1]}, ${m[2]}-${Number(m[2]) + 1}` : code.trim();
}
