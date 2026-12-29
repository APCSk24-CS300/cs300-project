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
  type: "club" | "faculty" | "department" | "student_affairs_office" | "office" | "union" | "association" | "center" | "external";
  isActive: boolean;
}

export const MOCK_SEMESTERS: MockSemester[] = [
  { id: "20261", code: "Q32026", startDate: "2026-09-01", endDate: "2027-01-31" },
  { id: "20262", code: "Q12027", startDate: "2027-02-01", endDate: "2027-06-30" },
];

export const MOCK_ORGANIZATIONS: MockOrganization[] = [
  { id: "1", name: "Faculty of IT", type: "faculty", isActive: true },
  { id: "2", name: "Chess club", type: "club", isActive: true },
  { id: "3", name: "Old Debate Club", type: "club", isActive: false },
  { id: "4", name: "Student Affairs Office", type: "student_affairs_office", isActive: true },
];

/** Format the compact `QnYYYY` value kept in the database's existing CHAR(6) field. */
export function semesterName(code: string): string {
  const m = /^Q([1-4])(\d{4})$/.exec(code.trim());
  return m ? `Q${m[1]}/${m[2]}` : code.trim();
}
