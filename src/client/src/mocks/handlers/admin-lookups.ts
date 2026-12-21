import { http } from "msw";
import { MOCK_ORGANIZATIONS, MOCK_SEMESTERS, semesterName } from "@/mocks/db/lookups";
import { organizationView } from "@/mocks/handlers/reference-data";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import { apiUrl } from "@/mocks/utils/shape";
import { withAuth, withFailureSwitch } from "@/mocks/handlers/guards";

/**
 * Read-only lookups behind the selects of the administration screens (specs/006-system-admin, D-021). The same rules as the
 * server: semesters newest first with `isCurrent` by date, organizations ordered by name with search, type and isActive
 * filters, `page`/`limit` validation, administrators only.
 */

type FieldError = { field: string; code: string; message: string };
const TYPES = ["club", "faculty", "department", "student_affairs_office", "office", "union", "association", "center", "external"];

const guarded = (resolver: Parameters<typeof withAuth>[0]) => withFailureSwitch("listLookups", withAuth(resolver, { requireRole: "administrator" }));

/** Today in Vietnam time, YYYY-MM-DD. */
const todayVn = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

function wholeNumber(raw: string | null, name: string, fallback: number, min: number, max: number, errors: FieldError[]): number {
  if (raw === null || raw === "") return fallback;
  const n = /^[0-9]+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(n) || n < min || n > max) {
    errors.push({ field: name, code: "INVALID_VALUE", message: `Use a whole number from ${min} to ${max}` });
    return fallback;
  }
  return n;
}

export const adminLookupHandlers = [
  http.get(apiUrl("/admin/semesters"), guarded(async () => {
    await delay();
    const today = todayVn();
    return ok([...MOCK_SEMESTERS].sort((a, b) => b.startDate.localeCompare(a.startDate)).map((s) => ({
      semesterId: s.id, code: s.code, name: semesterName(s.code), startDate: s.startDate, endDate: s.endDate, isCurrent: s.startDate <= today && s.endDate >= today,
    })));
  })),

  http.get(apiUrl("/admin/organizations"), guarded(async ({ request }) => {
    await delay();
    const q = new URL(request.url).searchParams;
    const errors: FieldError[] = [];
    const page = wholeNumber(q.get("page"), "page", 1, 1, 1_000_000, errors);
    const limit = wholeNumber(q.get("limit"), "limit", 10, 1, 100, errors);
    const search = q.get("search")?.trim() ?? "";
    if (search.length > 100) errors.push({ field: "search", code: "TOO_LONG", message: "Use at most 100 characters" });
    const type = q.get("type") ?? "";
    if (type && !TYPES.includes(type)) errors.push({ field: "type", code: "INVALID_VALUE", message: `Use one of ${TYPES.join(", ")}` });
    const active = q.get("isActive") ?? "";
    if (active && active !== "true" && active !== "false") errors.push({ field: "isActive", code: "INVALID_TYPE", message: "Use true or false" });
    if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
    const rows = MOCK_ORGANIZATIONS
      .filter((o) => (!search || o.name.toLowerCase().includes(search.toLowerCase())) && (!type || o.type === type) && (!active || o.isActive === (active === "true")))
      .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id.localeCompare(b.id));
    return ok({
      items: rows.slice((page - 1) * limit, page * limit).map((o) => organizationView(o, (request.headers.get("accept-language") ?? "en").toLowerCase().startsWith("vi") ? "vi" : "en")),
      pagination: { page, limit, totalItems: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / limit)) },
    });
  })),
];
