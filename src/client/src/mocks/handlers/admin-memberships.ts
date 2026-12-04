import { http } from "msw";
import { pushAudit } from "@/mocks/db/admin";
import { MOCK_ORGANIZATIONS } from "@/mocks/db/lookups";
import { ensureManager, expectedScopeLevel, isActiveMember, ORGANIZATION_PARENT, type MockMember, type ScopeLevel } from "@/mocks/db/manager-activities";
import { updateDb } from "@/mocks/db/store";
import type { MockDb } from "@/mocks/db/types";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import { apiUrl } from "@/mocks/utils/shape";
import { withAuth, withFailureSwitch } from "@/mocks/handlers/guards";

/**
 * Organization memberships of the administrator (UC-29, spec 007 D-053, D-054), with the rules of the server: the scope level must match the
 * organization type, only a manager account can be assigned, one active membership per person and organization, an ended membership stays as
 * history. The manager mock reads the same rows, so the manager's scope follows on the next request.
 */

type FieldError = { field: string; code: string; message: string };
const LEVELS: ScopeLevel[] = ["club", "faculty", "office"];
const WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const guarded = (resolver: Parameters<typeof withAuth>[0]) => withFailureSwitch("manageMemberships", withAuth(resolver, { requireRole: "administrator" }));

const readBody = async (request: Request): Promise<Record<string, unknown>> => {
  try {
    const body = await request.json();
    return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() !== "" && v.trim().length <= max ? v.trim() : null);
const dateTime = (v: unknown): string | null => (typeof v === "string" && WITH_OFFSET.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);

function view(db: MockDb, m: MockMember) {
  const org = MOCK_ORGANIZATIONS.find((o) => o.id === m.organizationId)!;
  const user = db.users.find((u) => u.id === m.userId);
  return {
    membershipId: m.membershipId!,
    organization: { id: org.id, name: org.name, type: org.type, isActive: org.isActive, parentOrganizationId: ORGANIZATION_PARENT[org.id] ?? null },
    userId: m.userId,
    userFullName: user?.fullName ?? m.userId,
    responsibility: m.responsibility ?? "",
    scopeLevel: m.scopeLevel ?? null,
    startsAt: m.startsAt ?? new Date(0).toISOString(),
    endsAt: m.endsAt ?? null,
    isActive: isActiveMember(m),
  };
}

export const adminMembershipHandlers = [
  http.get(apiUrl("/admin/organizations/:organizationId/members"), guarded(async ({ request, params }, { db }) => {
    await delay();
    const q = new URL(request.url).searchParams;
    const errors: FieldError[] = [];
    const num = (name: string, fallback: number, min: number, max: number) => {
      const raw = q.get(name);
      if (raw === null || raw === "") return fallback;
      const n = /^[0-9]+$/.test(raw) ? Number(raw) : NaN;
      if (!Number.isInteger(n) || n < min || n > max) {
        errors.push({ field: name, code: "INVALID_VALUE", message: `Use a whole number from ${min} to ${max}` });
        return fallback;
      }
      return n;
    };
    const page = num("page", 1, 1, 1_000_000);
    const limit = num("limit", 10, 1, 100);
    const ended = q.get("includeEnded") ?? "";
    if (ended && ended !== "true" && ended !== "false") errors.push({ field: "includeEnded", code: "INVALID_TYPE", message: "Use true or false" });
    if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
    if (!MOCK_ORGANIZATIONS.some((o) => o.id === params.organizationId)) return fail(404, "NOT_FOUND", "This organization does not exist");
    const rows = ensureManager(db).members
      .filter((m) => m.membershipId && m.organizationId === params.organizationId && (ended === "true" || isActiveMember(m)))
      .sort((a, b) => Number(!isActiveMember(a)) - Number(!isActiveMember(b)) || (db.users.find((u) => u.id === a.userId)?.fullName ?? "").localeCompare(db.users.find((u) => u.id === b.userId)?.fullName ?? ""));
    return ok({
      items: rows.slice((page - 1) * limit, page * limit).map((m) => view(db, m)),
      pagination: { page, limit, totalItems: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / limit)) },
    });
  })),

  http.post(apiUrl("/admin/organizations/:organizationId/members"), guarded(async ({ request, params }, { user: actor }) => {
    await delay();
    const body = await readBody(request);
    const errors: FieldError[] = [];
    const userId = text(body.userId, 100);
    const responsibility = text(body.responsibility, 200);
    const startsAt = dateTime(body.startsAt);
    if (!userId) errors.push({ field: "userId", code: "REQUIRED", message: "Choose a manager" });
    if (!responsibility) errors.push({ field: "responsibility", code: "REQUIRED", message: "Describe the responsibility in at most 200 characters" });
    if (!startsAt) errors.push({ field: "startsAt", code: "INVALID_VALUE", message: "Use a date and time with a time zone" });
    if (typeof body.scopeLevel !== "string" || !LEVELS.includes(body.scopeLevel as ScopeLevel)) errors.push({ field: "scopeLevel", code: "INVALID_VALUE", message: `Use one of ${LEVELS.join(", ")}` });
    if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
    const org = MOCK_ORGANIZATIONS.find((o) => o.id === params.organizationId);
    if (!org) return fail(404, "NOT_FOUND", "This organization does not exist");
    const result = updateDb((d) => {
      const person = d.users.find((u) => u.id === userId);
      if (!person) return { kind: "unknown_user" as const };
      if (person.role !== "manager") return { kind: "not_manager" as const };
      const expected = expectedScopeLevel(org.type);
      if (body.scopeLevel !== expected) return { kind: "mismatch" as const, expected };
      const m = ensureManager(d);
      if (m.members.some((x) => x.organizationId === org.id && x.userId === userId && !x.endsAt)) return { kind: "duplicate" as const };
      m.seq += 1;
      const row: MockMember = { membershipId: `m-${m.seq}`, userId: userId!, organizationId: org.id, scopeLevel: body.scopeLevel as ScopeLevel, responsibility: responsibility!, startsAt: new Date(startsAt!).toISOString(), endsAt: null };
      m.members.push(row);
      pushAudit(d, { actorId: actor.id, action: "organization.member_assign", entityType: "OrganizationMember", entityId: row.membershipId!, after: { organizationId: org.id, userId, scopeLevel: row.scopeLevel } });
      return { kind: "ok" as const, view: view(d, row) };
    });
    switch (result.kind) {
      case "unknown_user": return fail(400, "VALIDATION_FAILED", "Validation failed", [{ field: "userId", code: "UNKNOWN_USER", message: "This account does not exist" }]);
      case "not_manager": return fail(400, "ROLE_POLICY_VIOLATION", "Only an account with the manager role can be assigned to an organization");
      case "mismatch": return fail(400, "VALIDATION_FAILED", "Validation failed", [{ field: "scopeLevel", code: "SCOPE_LEVEL_MISMATCH", message: `This organization takes the scope level ${result.expected}` }]);
      case "duplicate": return fail(409, "DUPLICATE_VALUE", "This manager already has an active membership in this organization");
      case "ok": return ok(result.view, 201);
    }
  })),

  http.patch(apiUrl("/admin/organizations/:organizationId/members/:membershipId"), guarded(async ({ request, params }, { user: actor }) => {
    await delay();
    const body = await readBody(request);
    const errors: FieldError[] = [];
    const endsAt = dateTime(body.endsAt);
    const reason = text(body.reason, 500);
    if (!endsAt) errors.push({ field: "endsAt", code: "INVALID_VALUE", message: "Use a date and time with a time zone" });
    if (!reason) errors.push({ field: "reason", code: "REQUIRED", message: "Give a reason of at most 500 characters" });
    if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
    const result = updateDb((d) => {
      const row = ensureManager(d).members.find((x) => x.membershipId === params.membershipId && x.organizationId === params.organizationId);
      if (!row) return { kind: "not_found" as const };
      if (row.endsAt) return { kind: "ended" as const };
      if (Date.parse(endsAt!) <= Date.parse(row.startsAt ?? "1970-01-01T00:00:00Z")) return { kind: "before_start" as const };
      row.endsAt = new Date(endsAt!).toISOString();
      pushAudit(d, { actorId: actor.id, action: "organization.member_end", entityType: "OrganizationMember", entityId: row.membershipId!, reason: reason!, before: { endsAt: null }, after: { endsAt: row.endsAt } });
      return { kind: "ok" as const, view: view(d, row) };
    });
    switch (result.kind) {
      case "not_found": return fail(404, "NOT_FOUND", "This membership does not exist in this organization");
      case "ended": return fail(409, "INVALID_STATE", "This membership has already ended");
      case "before_start": return fail(400, "VALIDATION_FAILED", "Validation failed", [{ field: "endsAt", code: "BEFORE_START", message: "The end must be after the start of the membership" }]);
      case "ok": return ok(result.view);
    }
  })),
];
