import { http, HttpResponse } from "msw";
import { localizedName } from "@/libs/localized-name";
import { MOCK_ORGANIZATIONS, type MockOrganization } from "@/mocks/db/lookups";
import { ORGANIZATION_PARENT } from "@/mocks/db/manager-activities";
import {
  KHOA_CNTT, TT_PROGRAM, nextId, referenceState, resolutionData, touch,
  type CalendarRow, type ReferenceState, type TermRow,
} from "@/mocks/db/reference-data";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import {
  calendarFor, calendarWarnings, nextCalendarCode, nextYearCode, nextYearDay, resolveScoringTerm, validateCalendarTerms, vnDay,
  type CalendarTerm, type FieldError, type YearRange,
} from "@/mocks/utils/reference-calendar";
import { SPECS, readBody, type Values } from "@/mocks/utils/reference-validation";
import { apiUrl } from "@/mocks/utils/shape";
import { withAuth, withFailureSwitch } from "@/mocks/handlers/guards";

/**
 * Mock admin reference data (specs/011, contract 1.14.0): the same status codes, field error codes, `ETag`/`If-Match`
 * versions and remove-or-deactivate rule as the server. Administrators only (the server checks `reference.manage`, which
 * every administrator holds); the lookups are open to any signed-in account.
 */
const admin = (resolver: Parameters<typeof withAuth>[0]) => withFailureSwitch("listLookups", withAuth(resolver, { requireRole: "administrator" }));
const signedIn = (resolver: Parameters<typeof withAuth>[0]) => withAuth(resolver);

const localeOf = (request: Request): string => {
  const first = (request.headers.get("accept-language") ?? "").split(",")[0]?.trim().toLowerCase().split("-")[0];
  return first === "vi" ? "vi" : "en";
};
const named = (row: { nameVi?: string | null; nameEn?: string | null; code?: string | null }, locale: string): Values =>
  ({ ...row, name: localizedName({ vi: row.nameVi, en: row.nameEn }, locale, row.code) });
const etag = (data: Values, status = 200) => ok(data, status, { ETag: `"${String(data.version)}"` });
const invalid = (errors: FieldError[]) => fail(400, "VALIDATION_FAILED", "Validation failed", errors);
const notFound = () => fail(404, "NOT_FOUND", "This item does not exist");
const duplicate = (field: string) => fail(409, "DUPLICATE_VALUE", "This code is already used", [{ field, code: "DUPLICATE_VALUE", message: "Already used" }]);

/** `If-Match: "3"` → 3; absent → null; malformed → undefined. */
function ifMatch(request: Request): number | null | undefined {
  const raw = request.headers.get("if-match");
  if (raw === null) return null;
  const m = /^"?(\d+)"?$/.exec(raw.trim());
  return m ? Number(m[1]) : undefined;
}
const badIfMatch = () => fail(400, "VALIDATION_FAILED", "If-Match must be the ETag of the version you reviewed", [{ field: "If-Match", code: "INVALID_FORMAT", message: "Use the quoted version from the ETag header" }]);
const stale = (current: { version?: unknown }) =>
  HttpResponse.json({ success: false, code: "PRECONDITION_FAILED", message: "The item was changed by someone else, review the latest values", current }, { status: 412, headers: { ETag: `"${current.version}"` } });

const idOk = (v: string | null): v is string => v !== null && /^[1-9][0-9]{0,8}$/.test(v);
const sortBy = <T,>(rows: T[], key: (r: T) => string) => [...rows].sort((a, b) => key(a).localeCompare(key(b)));
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// ---------------------------------------------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------------------------------------------
const yearCode = (s: ReferenceState, id: string) => s.years.find((y) => y.academicYearId === id)?.code ?? "";
const toTerm = (t: TermRow): CalendarTerm => ({
  termId: t.termId, code: t.code as CalendarTerm["code"], order: t.order, type: t.type as CalendarTerm["type"], startDate: t.startDate, endDate: t.endDate,
  endDateConfirmed: t.endDateConfirmed, conductEvaluated: t.conductEvaluated,
});
const draftTerm = (v: Values): CalendarTerm => ({
  ...(v as unknown as CalendarTerm), endDate: (v.endDate as string | null | undefined) ?? null, endDateConfirmed: v.endDateConfirmed !== false,
  conductEvaluated: v.conductEvaluated === undefined ? v.type === "regular" : Boolean(v.conductEvaluated),
});

function calendarView(c: CalendarRow, locale: string) {
  const s = referenceState();
  const terms = s.terms.filter((t) => t.calendarId === c.calendarId).sort((a, b) => a.order - b.order);
  return { ...named(c, locale), academicYearCode: yearCode(s, c.academicYearId), terms: terms.map((t) => named(t, locale)), warnings: calendarWarnings(terms.map(toTerm)) };
}
const mappingView = (m: ReferenceState["mappings"][number]) => {
  const s = referenceState();
  const calendar = s.calendars.find((c) => c.calendarId === m.calendarId)!;
  return {
    ...m, programCode: s.programs.find((p) => p.programId === m.programId)?.code ?? "",
    facultyName: m.facultyId ? (m.facultyId === KHOA_CNTT ? "Computer and Information Technology field" : m.facultyId) : null,
    calendarCode: calendar.code, calendarActive: calendar.isActive,
  };
};
const yearRange = (s: ReferenceState, id: string): YearRange | null => {
  const y = s.years.find((x) => x.academicYearId === id);
  return y ? { code: y.code, startDate: y.startDate, endDate: y.endDate } : null;
};
const withoutPrefix = (errors: FieldError[]) => errors.map((e) => ({ ...e, field: e.field.replace(/^terms\[\d+\]\./, "") }));

// ---------------------------------------------------------------------------------------------------------------
// Generic update / remove (and create) of the simple entities
// ---------------------------------------------------------------------------------------------------------------
type Row = { version: number; updatedAt: string };
interface Entity<R extends Row> {
  spec: "program" | "academicYear" | "calendar" | "campus" | "building" | "room";
  idField: string;
  rows: (s: ReferenceState) => R[];
  view: (row: R, locale: string) => Values;
  /** True when another row already uses the unique key of `values`. */
  taken: (s: ReferenceState, values: Values, self: R | null) => boolean;
  references: (s: ReferenceState, row: R) => number;
  /** False for entities that cannot be deactivated (an academic year). */
  active: boolean;
  fixed?: string[];
  /** Calendars are created together with their terms by a dedicated handler. */
  noCreate?: boolean;
  cross?: (s: ReferenceState, values: Values, current: R | null) => FieldError[];
}

function simple<R extends Row>(path: string, param: string, e: Entity<R>) {
  const get = (s: ReferenceState, id: string) => e.rows(s).find((r) => (r as unknown as Record<string, string>)[e.idField] === id) ?? null;
  const handlers = [
    http.patch(apiUrl(`${path}/:${param}`), admin(async ({ request, params }) => {
      await delay();
      const s = referenceState();
      const row = get(s, String(params[param]));
      if (!row) return notFound();
      const version = ifMatch(request);
      if (version === undefined) return badIfMatch();
      if (version !== null && version !== row.version) return stale(e.view(row, localeOf(request)));
      const spec = { ...SPECS[e.spec] };
      for (const f of e.fixed ?? []) delete spec[f];
      const { values, errors } = readBody(spec, await request.json().catch(() => null), true);
      errors.push(...(e.cross?.(s, values, row) ?? []));
      if (errors.length > 0) return invalid(errors);
      if (e.taken(s, values, row)) return duplicate("code");
      Object.assign(row, values);
      touch(row);
      return etag(e.view(row, localeOf(request)));
    })),
    http.delete(apiUrl(`${path}/:${param}`), admin(async ({ request, params }) => {
      await delay();
      const s = referenceState();
      const row = get(s, String(params[param]));
      if (!row) return notFound();
      const version = ifMatch(request);
      if (version === undefined) return badIfMatch();
      if (version !== null && version !== row.version) return stale(e.view(row, localeOf(request)));
      const references = e.references(s, row);
      if (references === 0) {
        e.rows(s).splice(e.rows(s).indexOf(row), 1);
        return ok({ outcome: "deleted", references: 0 });
      }
      if (!e.active) return fail(409, "IN_USE", `Still used by ${references} record(s), so it cannot be removed`);
      (row as unknown as { isActive: boolean }).isActive = false;
      touch(row);
      return ok({ outcome: "deactivated", references });
    })),
  ];
  if (e.noCreate) return handlers;
  return [
    http.post(apiUrl(path), admin(async ({ request }) => {
      await delay();
      const { values, errors } = readBody(SPECS[e.spec], await request.json().catch(() => null), false);
      const s = referenceState();
      errors.push(...(e.cross?.(s, values, null) ?? []));
      if (errors.length > 0) return invalid(errors);
      if (e.taken(s, values, null)) return duplicate("code");
      const row = { ...values, [e.idField]: nextId(), version: 1, updatedAt: new Date().toISOString() } as unknown as Record<string, unknown> & R;
      if ("isActive" in SPECS[e.spec] && (row as Record<string, unknown>).isActive === undefined) (row as Record<string, unknown>).isActive = true;
      if (e.spec === "campus") Object.assign(row, { aliases: values.aliases ?? [], address: values.address ?? null, mapUrl: values.mapUrl ?? null, latitude: values.latitude ?? null, longitude: values.longitude ?? null });
      if (e.spec === "room") Object.assign(row, { floor: values.floor ?? null, capacity: values.capacity ?? null, accessible: values.accessible ?? false });
      e.rows(s).push(row);
      return etag(e.view(row, localeOf(request)), 201);
    })),
    ...handlers,
  ];
}

type Lists = "programs" | "years" | "calendars" | "campuses" | "buildings" | "rooms";
const listOf = <K extends Lists>(path: string, key: K, view: (r: ReferenceState[K][number], l: string) => Values, order: (r: ReferenceState[K][number]) => string, filter?: (r: ReferenceState[K][number], q: URLSearchParams) => boolean) =>
  http.get(apiUrl(path), admin(async ({ request }) => {
    await delay();
    const q = new URL(request.url).searchParams;
    const inactive = q.get("includeInactive");
    if (inactive !== null && inactive !== "true" && inactive !== "false") return invalid([{ field: "includeInactive", code: "INVALID_TYPE", message: "Use true or false" }]);
    const rows = referenceState()[key] as ReferenceState[K][number][];
    return ok(sortBy(rows.filter((r) => (inactive === "true" || (r as { isActive?: boolean }).isActive !== false) && (filter?.(r, q) ?? true)), order).map((r) => view(r, localeOf(request))));
  }));

const programs: Entity<ReferenceState["programs"][number]> = {
  spec: "program", idField: "programId", rows: (s) => s.programs, view: named, active: true,
  taken: (s, v, self) => s.programs.some((p) => p !== self && typeof v.code === "string" && same(p.code, v.code)),
  references: (s, p) => s.mappings.filter((m) => m.programId === p.programId).length + (p.programId === TT_PROGRAM ? 3 : 0),
};
const years: Entity<ReferenceState["years"][number]> = {
  spec: "academicYear", idField: "academicYearId", rows: (s) => s.years, view: (r) => ({ ...r }), active: false,
  taken: (s, v, self) => s.years.some((y) => y !== self && v.code === y.code),
  references: (s, y) => s.calendars.filter((c) => c.academicYearId === y.academicYearId).length + s.mappings.filter((m) => m.academicYearId === y.academicYearId).length,
  cross: (s, v, current) => {
    const merged = { ...(current ?? {}), ...v } as Record<string, string>;
    const errors: FieldError[] = [];
    if (/^\d{4}-\d{4}$/.test(merged.code ?? "") && Number(merged.code.slice(5)) !== Number(merged.code.slice(0, 4)) + 1) errors.push({ field: "code", code: "INVALID_VALUE", message: "Use two consecutive years, e.g. 2026-2027" });
    if (merged.startDate && merged.endDate && merged.startDate >= merged.endDate) errors.push({ field: "endDate", code: "INVALID_RANGE", message: "The end date must be after the start date" });
    if (current && errors.length === 0 && (v.startDate !== undefined || v.endDate !== undefined)) {
      const range = { code: merged.code, startDate: merged.startDate, endDate: merged.endDate };
      for (const c of s.calendars.filter((x) => x.academicYearId === current.academicYearId)) {
        if (validateCalendarTerms(s.terms.filter((t) => t.calendarId === c.calendarId).map(toTerm), range).some((x) => x.code === "TERM_OUTSIDE_YEAR")) {
          errors.push({ field: "startDate", code: "TERM_OUTSIDE_YEAR", message: `Calendar ${c.code} has terms outside these dates` });
          break;
        }
      }
    }
    return errors;
  },
};
const campuses: Entity<ReferenceState["campuses"][number]> = {
  spec: "campus", idField: "campusId", rows: (s) => s.campuses, view: named, active: true,
  taken: (s, v, self) => s.campuses.some((c) => c !== self && typeof v.code === "string" && same(c.code, v.code)),
  references: (s, c) => s.buildings.filter((b) => b.campusId === c.campusId).length,
  cross: (_s, v, current) => {
    const merged = { ...(current ?? {}), ...v } as Record<string, unknown>;
    const lat = merged.latitude === null || merged.latitude === undefined, lng = merged.longitude === null || merged.longitude === undefined;
    return lat !== lng ? [{ field: "longitude", code: "INVALID_VALUE", message: "Give both coordinates or neither" }] : [];
  },
};
const buildings: Entity<ReferenceState["buildings"][number]> = {
  spec: "building", idField: "buildingId", rows: (s) => s.buildings, view: named, active: true, fixed: ["campusId"],
  taken: (s, v, self) => s.buildings.some((b) => b !== self && b.campusId === String(v.campusId ?? self?.campusId) && typeof v.code === "string" && same(b.code, v.code)),
  references: (s, b) => s.rooms.filter((r) => r.buildingId === b.buildingId).length,
  cross: (s, v) => (v.campusId && !s.campuses.some((c) => c.campusId === v.campusId) ? [{ field: "campusId", code: "UNKNOWN_REFERENCE", message: "Choose a campus from the list" }] : []),
};
const roomView = (r: ReferenceState["rooms"][number], locale: string) => ({ ...named(r, locale), campusId: referenceState().buildings.find((b) => b.buildingId === r.buildingId)?.campusId ?? "" });
const rooms: Entity<ReferenceState["rooms"][number]> = {
  spec: "room", idField: "roomId", rows: (s) => s.rooms, view: roomView, active: true, fixed: ["buildingId"],
  taken: (s, v, self) => s.rooms.some((r) => r !== self && r.buildingId === String(v.buildingId ?? self?.buildingId) && typeof v.code === "string" && same(r.code, v.code)),
  references: (_s, r) => (r.roomId === "1" || r.roomId === "2" ? 10 : 0),
  cross: (s, v) => (v.buildingId && !s.buildings.some((b) => b.buildingId === v.buildingId) ? [{ field: "buildingId", code: "UNKNOWN_REFERENCE", message: "Choose a building from the list" }] : []),
};
const calendars: Entity<CalendarRow> = {
  spec: "calendar", idField: "calendarId", rows: (s) => s.calendars, view: (c, l) => calendarView(c, l), active: true, fixed: ["academicYearId"], noCreate: true,
  taken: (s, v, self) => s.calendars.some((c) => c !== self && typeof v.code === "string" && same(c.code, v.code)),
  references: (s, c) => s.mappings.filter((m) => m.calendarId === c.calendarId).length,
  cross: (s, v) => (v.academicYearId && !s.years.some((y) => y.academicYearId === v.academicYearId) ? [{ field: "academicYearId", code: "UNKNOWN_REFERENCE", message: "Choose an academic year from the list" }] : []),
};

// ---------------------------------------------------------------------------------------------------------------
// Organizations (create / update / remove; the list is in admin-lookups)
// ---------------------------------------------------------------------------------------------------------------
export function organizationView(o: MockOrganization, locale: string) {
  const extra = referenceState().organizations[o.id];
  return {
    id: o.id, name: localizedName({ vi: extra?.nameVi, en: extra?.nameEn }, locale, null, o.name), type: o.type, isActive: o.isActive,
    parentOrganizationId: ORGANIZATION_PARENT[o.id] ?? null, code: extra?.code ?? null, nameVi: extra?.nameVi ?? null, nameEn: extra?.nameEn ?? null,
    facultyId: extra?.facultyId ?? null, version: extra?.version ?? 1, updatedAt: extra?.updatedAt ?? "2026-12-20T00:00:00.000Z",
  };
}
const depthOf = (id: string): number => (ORGANIZATION_PARENT[id] ? 1 + depthOf(ORGANIZATION_PARENT[id]!) : 1);
const heightOf = (id: string): number => 1 + Math.max(0, ...Object.keys(ORGANIZATION_PARENT).filter((k) => ORGANIZATION_PARENT[k] === id).map(heightOf));
const isAncestor = (ancestor: string, of: string): boolean => {
  for (let p = ORGANIZATION_PARENT[of]; p; p = ORGANIZATION_PARENT[p]) if (p === ancestor) return true;
  return false;
};

function organizationErrors(values: Values, merged: Record<string, unknown>, self: MockOrganization | null): FieldError[] {
  const errors: FieldError[] = [];
  const s = referenceState();
  if (merged.facultyId && merged.type !== "faculty") errors.push({ field: "facultyId", code: "FACULTY_LINK_TYPE", message: "Only a faculty organization links to a faculty" });
  if (values.facultyId && Object.entries(s.organizations).some(([id, x]) => x.facultyId === values.facultyId && id !== self?.id)) {
    errors.push({ field: "facultyId", code: "FACULTY_ALREADY_LINKED", message: "Already used" });
  }
  const parent = values.parentOrganizationId as string | null | undefined;
  if (parent) {
    if (!MOCK_ORGANIZATIONS.some((o) => o.id === parent)) errors.push({ field: "parentOrganizationId", code: "UNKNOWN_REFERENCE", message: "Choose an organization from the list" });
    else if (self && (parent === self.id || isAncestor(self.id, parent))) errors.push({ field: "parentOrganizationId", code: "ORGANIZATION_CYCLE", message: "An organization cannot be placed under itself or its descendants" });
    else if (depthOf(parent) + (self ? heightOf(self.id) : 1) > 4) errors.push({ field: "parentOrganizationId", code: "ORGANIZATION_TOO_DEEP", message: "The organization tree is at most 4 levels deep" });
  }
  return errors;
}
const codeTaken = (code: unknown, selfId: string | null) => typeof code === "string" && Object.entries(referenceState().organizations).some(([id, x]) => id !== selfId && x.code === code);
const orgStamp = () => ({ version: 1, updatedAt: new Date().toISOString() });

const organizationHandlers = [
  http.post(apiUrl("/admin/organizations"), admin(async ({ request }) => {
    await delay();
    const { values, errors } = readBody(SPECS.organization, await request.json().catch(() => null), false);
    errors.push(...organizationErrors(values, values, null));
    if (errors.length > 0) return invalid(errors);
    if (codeTaken(values.code, null)) return duplicate("code");
    const id = nextId();
    const org: MockOrganization = { id, name: String(values.nameVi), type: values.type as MockOrganization["type"], isActive: values.isActive !== false };
    MOCK_ORGANIZATIONS.push(org);
    ORGANIZATION_PARENT[id] = (values.parentOrganizationId as string | null) ?? null;
    referenceState().organizations[id] = {
      code: String(values.code), nameVi: String(values.nameVi), nameEn: (values.nameEn as string | null) ?? null, facultyId: (values.facultyId as string | null) ?? null, ...orgStamp(),
    };
    return etag(organizationView(org, localeOf(request)), 201);
  })),
  http.patch(apiUrl("/admin/organizations/:organizationId"), admin(async ({ request, params }) => {
    await delay();
    const org = MOCK_ORGANIZATIONS.find((o) => o.id === params.organizationId);
    if (!org) return notFound();
    const s = referenceState();
    const extra = s.organizations[org.id] ?? (s.organizations[org.id] = { code: null, nameVi: null, nameEn: org.name, facultyId: null, ...orgStamp() });
    const version = ifMatch(request);
    if (version === undefined) return badIfMatch();
    if (version !== null && version !== extra.version) return stale(organizationView(org, localeOf(request)));
    const { values, errors } = readBody(SPECS.organization, await request.json().catch(() => null), true);
    errors.push(...organizationErrors(values, { ...org, ...extra, ...values }, org));
    if (errors.length > 0) return invalid(errors);
    if (codeTaken(values.code, org.id)) return duplicate("code");
    if (values.type !== undefined) org.type = values.type as MockOrganization["type"];
    if (values.isActive !== undefined) org.isActive = values.isActive as boolean;
    if (values.parentOrganizationId !== undefined) ORGANIZATION_PARENT[org.id] = values.parentOrganizationId as string | null;
    for (const key of ["code", "nameVi", "nameEn", "facultyId"] as const) if (values[key] !== undefined) (extra as unknown as Record<string, unknown>)[key] = values[key];
    if (values.nameVi) org.name = String(values.nameVi);
    touch(extra);
    return etag(organizationView(org, localeOf(request)));
  })),
  http.delete(apiUrl("/admin/organizations/:organizationId"), admin(async ({ request, params }) => {
    await delay();
    const org = MOCK_ORGANIZATIONS.find((o) => o.id === params.organizationId);
    if (!org) return notFound();
    const extra = referenceState().organizations[org.id];
    const version = ifMatch(request);
    if (version === undefined) return badIfMatch();
    if (version !== null && extra && version !== extra.version) return stale(organizationView(org, localeOf(request)));
    const references = Object.keys(ORGANIZATION_PARENT).filter((k) => ORGANIZATION_PARENT[k] === org.id).length + (org.id === "4" ? 25 : 0);
    if (references === 0) {
      MOCK_ORGANIZATIONS.splice(MOCK_ORGANIZATIONS.indexOf(org), 1);
      delete ORGANIZATION_PARENT[org.id];
      delete referenceState().organizations[org.id];
      return ok({ outcome: "deleted", references: 0 });
    }
    org.isActive = false;
    if (extra) touch(extra);
    return ok({ outcome: "deactivated", references });
  })),
];

// ---------------------------------------------------------------------------------------------------------------
// Calendars, terms, mappings, lookups
// ---------------------------------------------------------------------------------------------------------------
function termRow(calendarId: string, values: Values): TermRow {
  return {
    termId: nextId(), calendarId, code: String(values.code), order: Number(values.order), type: String(values.type), nameVi: String(values.nameVi), nameEn: String(values.nameEn),
    aliases: (values.aliases as string[] | undefined) ?? [], startDate: String(values.startDate), endDate: (values.endDate as string | null | undefined) ?? null,
    endDateConfirmed: values.endDateConfirmed !== false, conductEvaluated: values.conductEvaluated === undefined ? values.type === "regular" : Boolean(values.conductEvaluated),
    version: 1, updatedAt: new Date().toISOString(),
  };
}

const calendarHandlers = [
  listOf("/admin/term-calendars", "calendars", calendarView, (c) => c.code, (c, q) => !q.get("academicYearId") || c.academicYearId === q.get("academicYearId")),
  http.get(apiUrl("/admin/term-calendars/:calendarId"), admin(async ({ request, params }) => {
    await delay();
    const c = referenceState().calendars.find((x) => x.calendarId === params.calendarId);
    return c ? etag(calendarView(c, localeOf(request))) : notFound();
  })),
  http.get(apiUrl("/admin/term-calendars/:calendarId/next-year-draft"), admin(async ({ params }) => {
    await delay();
    const s = referenceState();
    const c = s.calendars.find((x) => x.calendarId === params.calendarId);
    if (!c) return notFound();
    const current = yearCode(s, c.academicYearId);
    const next = s.years.find((y) => y.code === nextYearCode(current));
    if (!next) return fail(404, "NEXT_YEAR_MISSING", "Create the next academic year first");
    return ok({
      academicYearId: next.academicYearId, code: nextCalendarCode(c.code), nameVi: c.nameVi.replace(current, next.code), nameEn: c.nameEn.replace(current, next.code),
      sourceNote: `Copied from ${c.code}; review every date.`, isActive: false,
      terms: s.terms.filter((t) => t.calendarId === c.calendarId).sort((a, b) => a.order - b.order).map((t) => ({
        code: t.code, order: t.order, type: t.type, nameVi: t.nameVi, nameEn: t.nameEn, aliases: t.aliases, startDate: nextYearDay(t.startDate),
        endDate: t.endDate === null ? null : nextYearDay(t.endDate), endDateConfirmed: false, conductEvaluated: t.conductEvaluated,
      })),
    });
  })),
  http.post(apiUrl("/admin/term-calendars"), admin(async ({ request }) => {
    await delay();
    const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const { terms: termsRaw, ...rest } = raw ?? {};
    const { values, errors } = readBody(SPECS.calendar, rest, false);
    const s = referenceState();
    errors.push(...(calendars.cross?.(s, values, null) ?? []));
    const terms: Values[] = [];
    if (termsRaw !== undefined) {
      if (!Array.isArray(termsRaw) || termsRaw.length > 4) errors.push({ field: "terms", code: "INVALID_VALUE", message: "Send at most 4 terms" });
      else termsRaw.forEach((t, i) => { const r = readBody(SPECS.term, t, false, `terms[${i}].`); errors.push(...r.errors); terms.push(r.values); });
    }
    if (errors.length === 0) errors.push(...validateCalendarTerms(terms.map(draftTerm), yearRange(s, String(values.academicYearId))));
    if (errors.length > 0) return invalid(errors);
    if (calendars.taken(s, values, null)) return duplicate("code");
    const calendar: CalendarRow = {
      calendarId: nextId(), academicYearId: String(values.academicYearId), code: String(values.code), nameVi: String(values.nameVi), nameEn: String(values.nameEn),
      sourceNote: (values.sourceNote as string | null | undefined) ?? null, isActive: values.isActive !== false, version: 1, updatedAt: new Date().toISOString(),
    };
    s.calendars.push(calendar);
    for (const t of terms) s.terms.push(termRow(calendar.calendarId, t));
    return etag(calendarView(calendar, localeOf(request)), 201);
  })),
  http.post(apiUrl("/admin/terms"), admin(async ({ request }) => {
    await delay();
    const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const { calendarId, ...rest } = raw ?? {};
    const { values, errors } = readBody(SPECS.term, rest, false);
    const s = referenceState();
    const calendar = s.calendars.find((c) => c.calendarId === calendarId);
    if (!calendar) errors.push({ field: "calendarId", code: "REQUIRED", message: "Choose a calendar" });
    if (errors.length > 0 || !calendar) return invalid(errors);
    const existing = s.terms.filter((t) => t.calendarId === calendar.calendarId).map(toTerm);
    const problems = withoutPrefix(validateCalendarTerms([...existing, draftTerm(values)], yearRange(s, calendar.academicYearId)));
    if (problems.length > 0) return invalid(problems);
    s.terms.push(termRow(calendar.calendarId, values));
    return etag(calendarView(calendar, localeOf(request)), 201);
  })),
  http.patch(apiUrl("/admin/terms/:termId"), admin(async ({ request, params }) => {
    await delay();
    const s = referenceState();
    const term = s.terms.find((t) => t.termId === params.termId);
    if (!term) return notFound();
    const version = ifMatch(request);
    if (version === undefined) return badIfMatch();
    if (version !== null && version !== term.version) return stale(term);
    const { values, errors } = readBody(SPECS.term, await request.json().catch(() => null), true);
    if (errors.length > 0) return invalid(errors);
    if (values.type === "summer") values.conductEvaluated = false;
    const calendar = s.calendars.find((c) => c.calendarId === term.calendarId)!;
    const next = s.terms.filter((t) => t.calendarId === term.calendarId).map((t) => (t === term ? { ...toTerm(t), ...(values as unknown as Partial<CalendarTerm>) } : toTerm(t)));
    const problems = withoutPrefix(validateCalendarTerms(next, yearRange(s, calendar.academicYearId)));
    if (problems.length > 0) return invalid(problems);
    Object.assign(term, values);
    touch(term);
    return etag(calendarView(calendar, localeOf(request)));
  })),
  http.delete(apiUrl("/admin/terms/:termId"), admin(async ({ request, params }) => {
    await delay();
    const s = referenceState();
    const term = s.terms.find((t) => t.termId === params.termId);
    if (!term) return notFound();
    const version = ifMatch(request);
    if (version === undefined) return badIfMatch();
    if (version !== null && version !== term.version) return stale(term);
    s.terms.splice(s.terms.indexOf(term), 1);
    return etag(calendarView(s.calendars.find((c) => c.calendarId === term.calendarId)!, localeOf(request)));
  })),
];

const mappingHandlers = [
  http.get(apiUrl("/admin/program-calendars"), admin(async ({ request }) => {
    await delay();
    const year = new URL(request.url).searchParams.get("academicYearId");
    if (!idOk(year)) return invalid([{ field: "academicYearId", code: "REQUIRED", message: "Choose an academic year" }]);
    const s = referenceState();
    if (!s.years.some((y) => y.academicYearId === year)) return notFound();
    const items = s.mappings.filter((m) => m.academicYearId === year).map(mappingView);
    const mapped = new Set(items.filter((m) => m.facultyId === null).map((m) => m.programId));
    return ok({ items, unmappedPrograms: s.programs.filter((p) => !mapped.has(p.programId)).map((p) => named(p, localeOf(request))) });
  })),
  http.post(apiUrl("/admin/program-calendars"), admin(async ({ request }) => {
    await delay();
    const { values, errors } = readBody(SPECS.mapping, await request.json().catch(() => null), false);
    const s = referenceState();
    if (errors.length === 0) {
      const calendar = s.calendars.find((c) => c.calendarId === values.calendarId);
      if (!calendar) errors.push({ field: "calendarId", code: "UNKNOWN_REFERENCE", message: "Choose a calendar from the list" });
      else if (calendar.academicYearId !== values.academicYearId) errors.push({ field: "calendarId", code: "CALENDAR_YEAR_MISMATCH", message: "The calendar belongs to another academic year" });
      if (!s.programs.some((p) => p.programId === values.programId)) errors.push({ field: "programId", code: "UNKNOWN_REFERENCE", message: "Choose a program from the list" });
    }
    if (errors.length > 0) return invalid(errors);
    if (s.mappings.some((m) => m.programId === values.programId && m.academicYearId === values.academicYearId && (m.facultyId ?? "") === ((values.facultyId as string | null) ?? ""))) {
      return fail(409, "DUPLICATE_MAPPING", "This program, year and faculty already have a calendar", [{ field: "facultyId", code: "DUPLICATE_MAPPING", message: "Already used" }]);
    }
    const row = {
      programCalendarId: nextId(), programId: String(values.programId), academicYearId: String(values.academicYearId), facultyId: (values.facultyId as string | null) ?? null,
      calendarId: String(values.calendarId), version: 1, updatedAt: new Date().toISOString(),
    };
    s.mappings.push(row);
    return etag(mappingView(row), 201);
  })),
  http.patch(apiUrl("/admin/program-calendars/:programCalendarId"), admin(async ({ request, params }) => {
    await delay();
    const s = referenceState();
    const row = s.mappings.find((m) => m.programCalendarId === params.programCalendarId);
    if (!row) return notFound();
    const version = ifMatch(request);
    if (version === undefined) return badIfMatch();
    if (version !== null && version !== row.version) return stale(mappingView(row));
    const { values, errors } = readBody({ calendarId: SPECS.mapping.calendarId }, await request.json().catch(() => null), false);
    const calendar = s.calendars.find((c) => c.calendarId === values.calendarId);
    if (errors.length === 0 && !calendar) errors.push({ field: "calendarId", code: "UNKNOWN_REFERENCE", message: "Choose a calendar from the list" });
    else if (calendar && calendar.academicYearId !== row.academicYearId) errors.push({ field: "calendarId", code: "CALENDAR_YEAR_MISMATCH", message: "The calendar belongs to another academic year" });
    if (errors.length > 0) return invalid(errors);
    row.calendarId = String(values.calendarId);
    touch(row);
    return etag(mappingView(row));
  })),
  http.delete(apiUrl("/admin/program-calendars/:programCalendarId"), admin(async ({ request, params }) => {
    await delay();
    const s = referenceState();
    const row = s.mappings.find((m) => m.programCalendarId === params.programCalendarId);
    if (!row) return notFound();
    const version = ifMatch(request);
    if (version === undefined) return badIfMatch();
    if (version !== null && version !== row.version) return stale(mappingView(row));
    s.mappings.splice(s.mappings.indexOf(row), 1);
    return ok({ outcome: "deleted", references: 0 });
  })),
];

/** Every mock student is in the Advanced program, so the term lookups can be tried (real students have none until imported). */
const studentProgram = (): string => TT_PROGRAM;

const lookupHandlers = [
  http.get(apiUrl("/lookups/programs"), signedIn(async ({ request }) => {
    await delay();
    return ok(sortBy(referenceState().programs.filter((p) => p.isActive), (p) => p.code).map((p) => named(p, localeOf(request))));
  })),
  http.get(apiUrl("/lookups/locations"), signedIn(async ({ request }) => {
    await delay();
    const s = referenceState();
    const locale = localeOf(request);
    const campusId = new URL(request.url).searchParams.get("campusId");
    if (campusId !== null && !idOk(campusId)) return invalid([{ field: "campusId", code: "INVALID_VALUE", message: "Use an identifier from the list" }]);
    return ok(sortBy(s.campuses.filter((c) => c.isActive && (!campusId || c.campusId === campusId)), (c) => c.code).map((c) => ({
      ...named(c, locale),
      buildings: sortBy(s.buildings.filter((b) => b.campusId === c.campusId && b.isActive), (b) => b.code).map((b) => ({
        ...named(b, locale), rooms: sortBy(s.rooms.filter((r) => r.buildingId === b.buildingId && r.isActive), (r) => r.code).map((r) => named(r, locale)),
      })),
    })));
  })),
  http.get(apiUrl("/lookups/organizations"), signedIn(async ({ request }) => {
    await delay();
    const s = referenceState();
    const locale = localeOf(request);
    return ok(MOCK_ORGANIZATIONS.filter((o) => o.isActive).map((o) => {
      const x = s.organizations[o.id];
      return {
        organizationId: o.id, code: x?.code ?? null, nameVi: x?.nameVi ?? o.name, nameEn: x?.nameEn ?? o.name,
        name: localizedName({ vi: x?.nameVi, en: x?.nameEn }, locale, null, o.name), type: o.type, parentOrganizationId: ORGANIZATION_PARENT[o.id] ?? null,
      };
    }));
  })),
  http.get(apiUrl("/lookups/my-terms"), signedIn(async ({ request }, { user }) => {
    await delay();
    if (user.role !== "student") return fail(403, "FORBIDDEN", "Only student accounts have a term calendar");
    const year = new URL(request.url).searchParams.get("academicYear");
    if (year !== null && !/^\d{4}-\d{4}$/.test(year)) return invalid([{ field: "academicYear", code: "INVALID_VALUE", message: "Use e.g. 2026-2027" }]);
    const data = resolutionData();
    const today = vnDay(new Date());
    const considered = data.years.filter((y) => (year ? y.code === year : y.startDate <= today && today <= y.endDate));
    const found = considered.map((y) => calendarFor(data, studentProgram(), user.facultyId, y.code)).filter((c): c is NonNullable<typeof c> => c !== null);
    if (found.length === 0) return ok({ calendarCode: null, terms: [], reason: "NO_CALENDAR" });
    const locale = localeOf(request);
    const s = referenceState();
    return ok({
      calendarCode: found[0].code, reason: null,
      terms: found.flatMap((c) => c.terms.map((t) => {
        const row = s.terms.find((x) => x.termId === t.termId)!;
        return {
          termId: row.termId, code: row.code, type: row.type, nameVi: row.nameVi, nameEn: row.nameEn, name: localizedName({ vi: row.nameVi, en: row.nameEn }, locale, row.code),
          calendarCode: c.code, academicYearCode: c.academicYearCode, startDate: row.startDate, endDate: row.endDate, endDateConfirmed: row.endDateConfirmed,
        };
      })).sort((a, b) => a.startDate.localeCompare(b.startDate)),
    });
  })),
];

/** The scoring term of the mock student for a day (used by the mock activity detail). */
export function mockScoringTerm(day: string, facultyId: string | null, locale: string) {
  const data = resolutionData();
  const found = resolveScoringTerm(data, day, { programId: studentProgram(), facultyId });
  if (!found.term) return { scoringTerm: null, scoringTermReason: found.reason };
  const row = referenceState().terms.find((t) => t.termId === found.term!.term.termId)!;
  return {
    scoringTerm: {
      termId: row.termId, code: row.code, type: row.type, nameVi: row.nameVi, nameEn: row.nameEn, name: localizedName({ vi: row.nameVi, en: row.nameEn }, locale, row.code),
      calendarCode: found.term.calendar.code, academicYearCode: found.term.calendar.academicYearCode, startDate: row.startDate, endDate: row.endDate, endDateConfirmed: row.endDateConfirmed,
    },
    scoringTermReason: null,
  };
}

export const referenceDataHandlers = [
  ...simple("/admin/programs", "programId", programs),
  listOf("/admin/programs", "programs", named, (p) => p.code),
  ...simple("/admin/academic-years", "academicYearId", years),
  listOf("/admin/academic-years", "years", (y) => ({ ...y }), (y) => `${9999 - Number(y.code.slice(0, 4))}`),
  ...simple("/admin/campuses", "campusId", campuses),
  listOf("/admin/campuses", "campuses", named, (c) => c.code),
  ...simple("/admin/buildings", "buildingId", buildings),
  listOf("/admin/buildings", "buildings", named, (b) => `${b.campusId}/${b.code}`, (b, q) => !q.get("campusId") || b.campusId === q.get("campusId")),
  ...simple("/admin/rooms", "roomId", rooms),
  listOf("/admin/rooms", "rooms", roomView, (r) => `${r.buildingId}/${r.code}`, (r, q) => {
    const s = referenceState();
    const search = (q.get("search") ?? "").trim().toLowerCase();
    const campus = q.get("campusId"), building = q.get("buildingId");
    return (!building || r.buildingId === building) && (!campus || s.buildings.find((b) => b.buildingId === r.buildingId)?.campusId === campus)
      && (!search || `${r.code} ${r.nameVi} ${r.nameEn}`.toLowerCase().includes(search));
  }),
  ...simple("/admin/term-calendars", "calendarId", calendars),
  ...calendarHandlers,
  ...mappingHandlers,
  ...organizationHandlers,
  ...lookupHandlers,
];
