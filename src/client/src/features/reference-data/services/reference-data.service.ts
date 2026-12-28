import { api, unwrap } from "@/libs/api-client";
import type {
  AcademicYear, Building, BuildingForm, CalendarForm, Campus, CampusForm, LookupCampus, LookupProgram, MappingForm, MyTerms,
  OrganizationForm, Program, ProgramCalendar, ProgramCalendarOverview, ProgramForm, ReferenceOrganization, Removal, Room, RoomForm,
  Term, TermCalendar, TermForm, YearForm,
} from "@/features/reference-data/types/reference-data";

interface Envelope<T> {
  success: boolean;
  data: T;
}

const ifMatch = (version: number) => ({ "If-Match": `"${version}"` });
const enc = encodeURIComponent;
const orNull = (value: string): string | null => (value.trim() === "" ? null : value.trim());

export const termBody = (t: TermForm) => ({
  code: t.code, order: t.order, type: t.type, nameVi: t.nameVi.trim(), nameEn: t.nameEn.trim(),
  aliases: t.aliases.map((a) => a.trim()).filter(Boolean), startDate: t.startDate, endDate: t.endDate || null,
  endDateConfirmed: t.endDate ? t.endDateConfirmed : false, conductEvaluated: t.type === "regular" && t.conductEvaluated,
});
const campusBody = (f: CampusForm) => ({
  code: f.code.trim(), nameVi: f.nameVi.trim(), nameEn: f.nameEn.trim(), address: orNull(f.address), mapUrl: orNull(f.mapUrl),
  latitude: f.latitude.trim() === "" ? null : Number(f.latitude), longitude: f.longitude.trim() === "" ? null : Number(f.longitude),
  aliases: f.aliases.split(/[\n;]/).map((a) => a.trim()).filter(Boolean), isActive: f.isActive,
});
const roomBody = (f: RoomForm) => ({
  buildingId: f.buildingId, code: f.code.trim(), nameVi: f.nameVi.trim(), nameEn: f.nameEn.trim(), floor: orNull(f.floor), type: f.type,
  capacity: f.capacity.trim() === "" ? null : Number(f.capacity), accessible: f.accessible, isActive: f.isActive,
});
const organizationBody = (f: OrganizationForm) => ({
  code: f.code.trim(), nameVi: f.nameVi.trim(), nameEn: orNull(f.nameEn), type: f.type,
  parentOrganizationId: f.parentOrganizationId || null, facultyId: f.type === "faculty" ? f.facultyId || null : null, isActive: f.isActive,
});

/** Admin reference data (specs/011, contract 1.14.0): one HTTP implementation, mocked by MSW. Domain types only. */
export const referenceDataService = {
  // programs
  async listPrograms(includeInactive: boolean): Promise<Program[]> {
    return unwrap(await api.get<Envelope<Program[]>>(`/admin/programs?includeInactive=${includeInactive}`));
  },
  async createProgram(form: ProgramForm): Promise<Program> {
    return unwrap(await api.post<Envelope<Program>>("/admin/programs", { ...form, code: form.code.trim(), nameVi: form.nameVi.trim(), nameEn: form.nameEn.trim() }));
  },
  async updateProgram(id: string, form: ProgramForm, version: number): Promise<Program> {
    return unwrap(await api.patch<Envelope<Program>>(`/admin/programs/${enc(id)}`, { ...form, code: form.code.trim(), nameVi: form.nameVi.trim(), nameEn: form.nameEn.trim() }, { headers: ifMatch(version) }));
  },
  async removeProgram(id: string, version: number): Promise<Removal> {
    return unwrap(await api.delete<Envelope<Removal>>(`/admin/programs/${enc(id)}`, { headers: ifMatch(version) }));
  },

  // academic years
  async listYears(): Promise<AcademicYear[]> {
    return unwrap(await api.get<Envelope<AcademicYear[]>>("/admin/academic-years"));
  },
  async createYear(form: YearForm): Promise<AcademicYear> {
    return unwrap(await api.post<Envelope<AcademicYear>>("/admin/academic-years", form));
  },
  async updateYear(id: string, form: YearForm, version: number): Promise<AcademicYear> {
    return unwrap(await api.patch<Envelope<AcademicYear>>(`/admin/academic-years/${enc(id)}`, form, { headers: ifMatch(version) }));
  },
  async removeYear(id: string, version: number): Promise<Removal> {
    return unwrap(await api.delete<Envelope<Removal>>(`/admin/academic-years/${enc(id)}`, { headers: ifMatch(version) }));
  },

  // calendars and terms
  async listCalendars(academicYearId: string): Promise<TermCalendar[]> {
    return unwrap(await api.get<Envelope<TermCalendar[]>>(`/admin/term-calendars?academicYearId=${enc(academicYearId)}&includeInactive=true`));
  },
  async createCalendar(form: CalendarForm): Promise<TermCalendar> {
    return unwrap(await api.post<Envelope<TermCalendar>>("/admin/term-calendars", {
      academicYearId: form.academicYearId, code: form.code.trim(), nameVi: form.nameVi.trim(), nameEn: form.nameEn.trim(),
      sourceNote: orNull(form.sourceNote), isActive: form.isActive, terms: form.terms.map(termBody),
    }));
  },
  async updateCalendar(id: string, form: Omit<CalendarForm, "terms" | "academicYearId">, version: number): Promise<TermCalendar> {
    return unwrap(await api.patch<Envelope<TermCalendar>>(`/admin/term-calendars/${enc(id)}`, {
      code: form.code.trim(), nameVi: form.nameVi.trim(), nameEn: form.nameEn.trim(), sourceNote: orNull(form.sourceNote), isActive: form.isActive,
    }, { headers: ifMatch(version) }));
  },
  async removeCalendar(id: string, version: number): Promise<Removal> {
    return unwrap(await api.delete<Envelope<Removal>>(`/admin/term-calendars/${enc(id)}`, { headers: ifMatch(version) }));
  },
  /** "Copy from previous year": the calendar of the next academic year as a form to review; nothing is saved. */
  async nextYearDraft(calendarId: string): Promise<CalendarForm> {
    const draft = unwrap(await api.get<Envelope<Omit<CalendarForm, "sourceNote"> & { sourceNote: string | null }>>(`/admin/term-calendars/${enc(calendarId)}/next-year-draft`));
    return { ...draft, sourceNote: draft.sourceNote ?? "" };
  },
  async addTerm(calendarId: string, form: TermForm): Promise<TermCalendar> {
    return unwrap(await api.post<Envelope<TermCalendar>>("/admin/terms", { calendarId, ...termBody(form) }));
  },
  async updateTerm(term: Term, form: Partial<TermForm>): Promise<TermCalendar> {
    return unwrap(await api.patch<Envelope<TermCalendar>>(`/admin/terms/${enc(term.termId)}`, form, { headers: ifMatch(term.version) }));
  },
  async deleteTerm(term: Term): Promise<TermCalendar> {
    return unwrap(await api.delete<Envelope<TermCalendar>>(`/admin/terms/${enc(term.termId)}`, { headers: ifMatch(term.version) }));
  },

  // program ↔ calendar
  async listMappings(academicYearId: string): Promise<ProgramCalendarOverview> {
    return unwrap(await api.get<Envelope<ProgramCalendarOverview>>(`/admin/program-calendars?academicYearId=${enc(academicYearId)}`));
  },
  async createMapping(form: MappingForm): Promise<ProgramCalendar> {
    return unwrap(await api.post<Envelope<ProgramCalendar>>("/admin/program-calendars", form));
  },
  async updateMapping(mapping: ProgramCalendar, calendarId: string): Promise<ProgramCalendar> {
    return unwrap(await api.patch<Envelope<ProgramCalendar>>(`/admin/program-calendars/${enc(mapping.programCalendarId)}`, { calendarId }, { headers: ifMatch(mapping.version) }));
  },
  async removeMapping(mapping: ProgramCalendar): Promise<Removal> {
    return unwrap(await api.delete<Envelope<Removal>>(`/admin/program-calendars/${enc(mapping.programCalendarId)}`, { headers: ifMatch(mapping.version) }));
  },

  // locations
  async listCampuses(includeInactive = true): Promise<Campus[]> {
    return unwrap(await api.get<Envelope<Campus[]>>(`/admin/campuses?includeInactive=${includeInactive}`));
  },
  async createCampus(form: CampusForm): Promise<Campus> {
    return unwrap(await api.post<Envelope<Campus>>("/admin/campuses", campusBody(form)));
  },
  async updateCampus(c: Campus, form: CampusForm): Promise<Campus> {
    return unwrap(await api.patch<Envelope<Campus>>(`/admin/campuses/${enc(c.campusId)}`, campusBody(form), { headers: ifMatch(c.version) }));
  },
  async removeCampus(c: Campus): Promise<Removal> {
    return unwrap(await api.delete<Envelope<Removal>>(`/admin/campuses/${enc(c.campusId)}`, { headers: ifMatch(c.version) }));
  },
  async listBuildings(includeInactive = true): Promise<Building[]> {
    return unwrap(await api.get<Envelope<Building[]>>(`/admin/buildings?includeInactive=${includeInactive}`));
  },
  async createBuilding(form: BuildingForm): Promise<Building> {
    return unwrap(await api.post<Envelope<Building>>("/admin/buildings", { ...form, code: form.code.trim(), nameVi: form.nameVi.trim(), nameEn: form.nameEn.trim() }));
  },
  async updateBuilding(b: Building, form: BuildingForm): Promise<Building> {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { campusId: _fixed, ...rest } = form;
    return unwrap(await api.patch<Envelope<Building>>(`/admin/buildings/${enc(b.buildingId)}`, { ...rest, code: rest.code.trim(), nameVi: rest.nameVi.trim(), nameEn: rest.nameEn.trim() }, { headers: ifMatch(b.version) }));
  },
  async removeBuilding(b: Building): Promise<Removal> {
    return unwrap(await api.delete<Envelope<Removal>>(`/admin/buildings/${enc(b.buildingId)}`, { headers: ifMatch(b.version) }));
  },
  async listRooms(search = "", includeInactive = true): Promise<Room[]> {
    const query = `includeInactive=${includeInactive}${search.trim() ? `&search=${enc(search.trim())}` : ""}`;
    return unwrap(await api.get<Envelope<Room[]>>(`/admin/rooms?${query}`));
  },
  async createRoom(form: RoomForm): Promise<Room> {
    return unwrap(await api.post<Envelope<Room>>("/admin/rooms", roomBody(form)));
  },
  async updateRoom(r: Room, form: RoomForm): Promise<Room> {
    return unwrap(await api.patch<Envelope<Room>>(`/admin/rooms/${enc(r.roomId)}`, roomBody(form), { headers: ifMatch(r.version) }));
  },
  async removeRoom(r: Room): Promise<Removal> {
    return unwrap(await api.delete<Envelope<Removal>>(`/admin/rooms/${enc(r.roomId)}`, { headers: ifMatch(r.version) }));
  },

  // organizations (the list and members live in admin-organizations)
  async listOrganizations(): Promise<ReferenceOrganization[]> {
    const items: ReferenceOrganization[] = [];
    for (let page = 1; page <= 20; page++) {
      const data = unwrap(await api.get<Envelope<{ items: ReferenceOrganization[]; pagination: { totalPages: number } }>>(`/admin/organizations?page=${page}&limit=100`));
      items.push(...data.items);
      if (page >= data.pagination.totalPages) break;
    }
    return items;
  },
  async createOrganization(form: OrganizationForm): Promise<ReferenceOrganization> {
    return unwrap(await api.post<Envelope<ReferenceOrganization>>("/admin/organizations", organizationBody(form)));
  },
  async updateOrganization(o: ReferenceOrganization, form: OrganizationForm): Promise<ReferenceOrganization> {
    return unwrap(await api.patch<Envelope<ReferenceOrganization>>(`/admin/organizations/${enc(o.id)}`, organizationBody(form), { headers: ifMatch(o.version) }));
  },
  async removeOrganization(o: ReferenceOrganization): Promise<Removal> {
    return unwrap(await api.delete<Envelope<Removal>>(`/admin/organizations/${enc(o.id)}`, { headers: ifMatch(o.version) }));
  },

  // lookups for any signed-in account
  async lookupPrograms(): Promise<LookupProgram[]> {
    return unwrap(await api.get<Envelope<LookupProgram[]>>("/lookups/programs"));
  },
  async lookupLocations(): Promise<LookupCampus[]> {
    return unwrap(await api.get<Envelope<LookupCampus[]>>("/lookups/locations"));
  },
  async myTerms(academicYear?: string): Promise<MyTerms> {
    return unwrap(await api.get<Envelope<MyTerms>>(`/lookups/my-terms${academicYear ? `?academicYear=${enc(academicYear)}` : ""}`));
  },
};
export type ReferenceDataService = typeof referenceDataService;
