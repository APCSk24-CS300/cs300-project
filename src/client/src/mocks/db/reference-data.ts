import type { CalendarTerm, ResolutionData } from "@/mocks/utils/reference-calendar";

/**
 * Mock admin reference data (specs/011-admin-reference-data): the programs, academic years, calendars, terms, mappings,
 * campuses, buildings and rooms of migration 050 (Sổ tay sinh viên 2024 and 2025-2026, CV 821/KHTN-ĐT, CTĐA plan). The
 * mock faculty "120" (Computer and Information Technology) plays Khoa CNTT. State lives in memory and is rebuilt by
 * `resetReferenceData()`, which `__myhcmusMock.reset()` calls.
 */
export const KHOA_CNTT = "120";
export const TT_PROGRAM = "4";

interface Row { version: number; updatedAt: string }
export interface ProgramRow extends Row { programId: string; code: string; nameVi: string; nameEn: string; programGroup: string; isActive: boolean }
export interface YearRow extends Row { academicYearId: string; code: string; startDate: string; endDate: string }
export interface TermRow extends Row {
  termId: string; calendarId: string; code: string; order: number; type: string; nameVi: string; nameEn: string; aliases: string[];
  startDate: string; endDate: string | null; endDateConfirmed: boolean; conductEvaluated: boolean;
}
export interface CalendarRow extends Row { calendarId: string; academicYearId: string; code: string; nameVi: string; nameEn: string; sourceNote: string | null; isActive: boolean }
export interface MappingRow extends Row { programCalendarId: string; programId: string; academicYearId: string; facultyId: string | null; calendarId: string }
export interface CampusRow extends Row {
  campusId: string; code: string; nameVi: string; nameEn: string; address: string | null; mapUrl: string | null;
  latitude: number | null; longitude: number | null; aliases: string[]; isActive: boolean;
}
export interface BuildingRow extends Row { buildingId: string; campusId: string; code: string; nameVi: string; nameEn: string; isActive: boolean }
export interface RoomRow extends Row {
  roomId: string; buildingId: string; code: string; nameVi: string; nameEn: string; floor: string | null; type: string; capacity: number | null; accessible: boolean; isActive: boolean;
}
/** What an organization gains in 1.14.0 beyond the id, legacy name, type, active flag and parent of `MOCK_ORGANIZATIONS`. */
export interface OrganizationExtra extends Row { code: string | null; nameVi: string | null; nameEn: string | null; facultyId: string | null }

export interface ReferenceState {
  programs: ProgramRow[]; years: YearRow[]; calendars: CalendarRow[]; terms: TermRow[]; mappings: MappingRow[];
  campuses: CampusRow[]; buildings: BuildingRow[]; rooms: RoomRow[]; organizations: Record<string, OrganizationExtra>; next: number;
}

const NOW = "2026-12-20T00:00:00.000Z";
const stamp = { version: 1, updatedAt: NOW };

function seed(): ReferenceState {
  const programs: [string, string, string, string][] = [
    ["DT", "Chương trình chuẩn (đại trà)", "Standard Program", "dai_tra"], ["TN", "Chương trình Cử nhân tài năng", "Honors Program", "dai_tra"],
    ["CLC", "Chương trình Chất lượng cao", "High-Quality Program", "de_an"], ["TT", "Chương trình Tiên tiến", "Advanced Program", "de_an"],
    ["TCTA", "Chương trình Tăng cường tiếng Anh", "English-Enhanced Program", "de_an"],
    ["VP", "Chương trình Việt-Pháp (Cử nhân CNTT liên kết ĐH Claude Bernard Lyon 1)", "Vietnam-France Program (UCBL double degree)", "de_an"],
    ["LK", "Chương trình Liên kết (khác)", "Other Joint Programs", "other"],
  ];
  const years: [string, string, string][] = [["2024-2025", "2024-09-01", "2025-08-31"], ["2025-2026", "2025-09-04", "2026-09-06"], ["2026-2027", "2026-08-17", "2027-09-05"]];
  // calendar code, year, name vi, name en, source, active
  const calendars: [string, string, string, string, string | null, boolean][] = [
    ["DT_2425", "2024-2025", "Đại trà 2024-2025", "Standard and Honors 2024-2025", "Sổ tay sinh viên 2024", true],
    ["DA_2425", "2024-2025", "Đề án 2024-2025", "Special Programs 2024-2025", "Sổ tay sinh viên 2024", true],
    ["DT_2526", "2025-2026", "Chuẩn, Tài năng 2025-2026", "Standard and Honors 2025-2026", "Sổ tay sinh viên 2025-2026", true],
    ["DA_2526", "2025-2026", "Đề án 2025-2026", "Special Programs 2025-2026", "Sổ tay sinh viên 2025-2026. Tết break 09/02-01/03/2026 inside HK2.", true],
    ["DA_CNTT_2526", "2025-2026", "Đề án - Khoa CNTT 2025-2026", "Special Programs - Faculty of IT 2025-2026", "Draft: the Khoa CNTT plan for 2025-2026 is not available yet.", false],
    ["DT_2627", "2026-2027", "Chuẩn, Tài năng 2026-2027", "Standard and Honors 2026-2027", "CV 821/KHTN-ĐT (24/06/2026). Tết break 01/02-21/02/2027 before HK2.", true],
    ["DA_2627", "2026-2027", "Đề án 2026-2027", "Special Programs 2026-2027", "CV 821/KHTN-ĐT (24/06/2026). Tết break 01/02-21/02/2027 inside HK2.", true],
    ["DA_CNTT_2627", "2026-2027", "Đề án - Khoa CNTT 2026-2027", "Special Programs - Faculty of IT 2026-2027", "[CTĐA] Kế hoạch năm học 2026-2027 (dự kiến), ctda.hcmus.edu.vn, 29/07/2026. HK3 end date TODO.", true],
  ];
  // calendar, code, start, end, confirmed, aliases
  const terms: [string, string, string, string | null, boolean, string[]][] = [
    ["DT_2425", "HK1", "2024-09-16", "2025-01-26", true, []], ["DT_2425", "HK2", "2025-02-24", "2025-07-13", true, []], ["DT_2425", "HE", "2025-07-14", "2025-08-31", true, ["HK3"]],
    ["DA_2425", "HK1", "2024-09-16", "2024-12-29", true, []], ["DA_2425", "HK2", "2024-12-30", "2025-04-27", true, []], ["DA_2425", "HK3", "2025-05-05", "2025-08-10", true, []], ["DA_2425", "HE", "2025-07-14", "2025-08-31", true, []],
    ["DT_2526", "HK1", "2025-09-22", "2026-02-08", true, []], ["DT_2526", "HK2", "2026-03-02", "2026-07-19", true, []], ["DT_2526", "HE", "2026-07-20", "2026-09-06", true, ["HK3"]],
    ["DA_2526", "HK1", "2025-09-22", "2026-01-04", true, []], ["DA_2526", "HK2", "2026-01-12", "2026-05-10", true, []], ["DA_2526", "HK3", "2026-05-18", "2026-08-23", true, []],
    ["DT_2627", "HK1", "2026-09-14", "2027-01-31", true, []], ["DT_2627", "HK2", "2027-02-22", "2027-07-11", true, []], ["DT_2627", "HE", "2027-07-12", "2027-09-05", true, ["HK3"]],
    ["DA_2627", "HK1", "2026-09-14", "2027-01-03", true, []], ["DA_2627", "HK2", "2027-01-11", "2027-05-09", true, []], ["DA_2627", "HK3", "2027-05-17", "2027-08-22", true, []],
    ["DA_CNTT_2627", "HK1", "2026-08-31", "2027-01-03", false, []], ["DA_CNTT_2627", "HK2", "2027-01-04", "2027-05-09", false, []], ["DA_CNTT_2627", "HK3", "2027-05-10", null, false, []],
  ];
  const state: ReferenceState = { programs: [], years: [], calendars: [], terms: [], mappings: [], campuses: [], buildings: [], rooms: [], organizations: {}, next: 100 };
  programs.forEach(([code, nameVi, nameEn, programGroup], i) => state.programs.push({ programId: String(i + 1), code, nameVi, nameEn, programGroup, isActive: true, ...stamp }));
  years.forEach(([code, startDate, endDate], i) => state.years.push({ academicYearId: String(i + 1), code, startDate, endDate, ...stamp }));
  calendars.forEach(([code, year, nameVi, nameEn, sourceNote, isActive], i) => state.calendars.push({
    calendarId: String(i + 1), academicYearId: String(state.years.find((y) => y.code === year)!.academicYearId), code, nameVi, nameEn, sourceNote, isActive, ...stamp,
  }));
  terms.forEach(([calendar, code, startDate, endDate, endDateConfirmed, aliases], i) => {
    const cal = state.calendars.find((c) => c.code === calendar)!;
    const order = state.terms.filter((t) => t.calendarId === cal.calendarId).length + 1;
    state.terms.push({
      termId: String(i + 1), calendarId: cal.calendarId, code, order, type: code === "HE" ? "summer" : "regular",
      nameVi: code === "HE" ? "Học kỳ hè" : `Học kỳ ${code.slice(2)}`, nameEn: code === "HE" ? "Summer term" : `Semester ${code.slice(2)}`,
      aliases, startDate, endDate, endDateConfirmed, conductEvaluated: code !== "HE", ...stamp,
    });
  });
  const mapping = (program: string, year: string, faculty: string | null, calendar: string) => state.mappings.push({
    programCalendarId: String(state.mappings.length + 1), programId: state.programs.find((p) => p.code === program)!.programId,
    academicYearId: state.years.find((y) => y.code === year)!.academicYearId, facultyId: faculty, calendarId: state.calendars.find((c) => c.code === calendar)!.calendarId, ...stamp,
  });
  for (const [year, s] of [["2024-2025", "2425"], ["2025-2026", "2526"], ["2026-2027", "2627"]] as const) {
    for (const p of ["DT", "TN"]) mapping(p, year, null, `DT_${s}`);
    for (const p of ["CLC", "TT", "TCTA"]) mapping(p, year, null, `DA_${s}`);
    if (year !== "2024-2025") for (const p of ["CLC", "TT", "TCTA", "VP"]) mapping(p, year, KHOA_CNTT, `DA_CNTT_${s}`);
  }
  state.campuses.push(
    { campusId: "1", code: "NVC", nameVi: "Cơ sở Nguyễn Văn Cừ", nameEn: "Nguyen Van Cu Campus", address: "227 Nguyễn Văn Cừ, Phường Chợ Quán, TP. Hồ Chí Minh",
      mapUrl: "https://www.google.com/maps/search/?api=1&query=227%20Nguy%E1%BB%85n%20V%C4%83n%20C%E1%BB%AB", latitude: 10.76278, longitude: 106.68139,
      aliases: ["Cơ sở 1", "cs1", "227 Nguyễn Văn Cừ", "Quận 5"], isActive: true, ...stamp },
    { campusId: "2", code: "LT", nameVi: "Cơ sở Linh Trung", nameEn: "Linh Trung Campus", address: "Khu đô thị ĐHQG-HCM, Phường Đông Hòa, TP. Hồ Chí Minh",
      mapUrl: "https://www.google.com/maps/search/?api=1&query=Linh%20Trung%20HCMUS", latitude: 10.87547, longitude: 106.79789,
      aliases: ["Cơ sở 2", "cs2", "Linh Trung", "Thủ Đức"], isActive: true, ...stamp },
  );
  state.buildings.push(
    { buildingId: "1", campusId: "2", code: "DH", nameVi: "Nhà Điều hành", nameEn: "Executive Building", isActive: true, ...stamp },
    { buildingId: "2", campusId: "1", code: "A", nameVi: "Tòa nhà A", nameEn: "Building A", isActive: true, ...stamp },
    { buildingId: "3", campusId: "2", code: "B", nameVi: "Tòa nhà B", nameEn: "Building B", isActive: true, ...stamp },
  );
  state.rooms.push(
    { roomId: "1", buildingId: "2", code: "A01", nameVi: "Phòng A01", nameEn: "Room A01", floor: null, type: "classroom", capacity: 60, accessible: true, isActive: true, ...stamp },
    { roomId: "2", buildingId: "3", code: "B02", nameVi: "Phòng B02", nameEn: "Room B02", floor: null, type: "classroom", capacity: 40, accessible: false, isActive: true, ...stamp },
  );
  state.organizations = {
    "1": { code: "IT", nameVi: "Khoa Công nghệ Thông tin", nameEn: "Faculty of IT", facultyId: KHOA_CNTT, ...stamp },
    "2": { code: "CHESS", nameVi: "Câu lạc bộ Cờ vua", nameEn: "Chess club", facultyId: null, ...stamp },
    "3": { code: "DEBATE", nameVi: null, nameEn: "Old Debate Club", facultyId: null, ...stamp },
    "4": { code: "CTSV", nameVi: "Phòng Công tác Sinh viên", nameEn: "Student Affairs Office", facultyId: null, ...stamp },
  };
  return state;
}

let state: ReferenceState = seed();

export const referenceState = (): ReferenceState => state;
export function resetReferenceData(): void { state = seed(); }
export const nextId = (): string => String(state.next++);
export const touch = <T extends Row>(row: T): T => { row.version += 1; row.updatedAt = new Date().toISOString(); return row; };

/** The calendars of one academic year with their terms, as the rules need them. */
export function resolutionData(): ResolutionData & { termIds: Record<string, string> } {
  const termIds: Record<string, string> = {};
  const calendars = state.calendars.map((c) => ({
    calendarId: c.calendarId, code: c.code, academicYearCode: state.years.find((y) => y.academicYearId === c.academicYearId)!.code, isActive: c.isActive,
    terms: state.terms.filter((t) => t.calendarId === c.calendarId).map((t): CalendarTerm => {
      termIds[`${c.calendarId}/${t.code}`] = t.termId;
      return { termId: t.termId, code: t.code as CalendarTerm["code"], order: t.order, type: t.type as CalendarTerm["type"], startDate: t.startDate, endDate: t.endDate, endDateConfirmed: t.endDateConfirmed, conductEvaluated: t.conductEvaluated };
    }),
  }));
  return {
    years: state.years.map((y) => ({ code: y.code, startDate: y.startDate, endDate: y.endDate })), calendars, termIds,
    mappings: state.mappings.map((m) => ({ programId: m.programId, academicYearCode: state.years.find((y) => y.academicYearId === m.academicYearId)!.code, facultyId: m.facultyId, calendarId: m.calendarId })),
  };
}

/** The room of a session as the server returns it (`SessionRoom`) and the label written to `location`; null for an unknown room. */
export function mockRoom(roomId: string | null | undefined): { room: Record<string, unknown>; label: string } | null {
  const s = state;
  const room = s.rooms.find((r) => r.roomId === roomId);
  const building = room && s.buildings.find((b) => b.buildingId === room.buildingId);
  const campus = building && s.campuses.find((c) => c.campusId === building.campusId);
  if (!room || !building || !campus) return null;
  return {
    label: [room.nameVi, building.nameVi, campus.nameVi].join(" · "),
    room: {
      roomId: room.roomId, code: room.code, name: room.nameVi, buildingId: building.buildingId, buildingCode: building.code, buildingName: building.nameVi,
      campusId: campus.campusId, campusCode: campus.code, campusName: campus.nameVi, mapUrl: campus.mapUrl, isActive: room.isActive,
    },
  };
}

/** The code of a program, for the program names the mock detail lists. */
export const mockProgramName = (programId: string): string => state.programs.find((p) => p.programId === programId)?.code ?? programId;
