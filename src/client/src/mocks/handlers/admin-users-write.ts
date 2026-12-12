import { http } from "msw";
import { isRoleCode } from "@/libs/roles";
import { pushAudit } from "@/mocks/db/admin";
import { updateDb } from "@/mocks/db/store";
import {
  ADMINISTRATORS_MANAGE,
  administratorsManageRequired,
  chooseCodes,
  holds,
  invalidPermissionIds,
  lastHolder,
  lostCodes,
  ownCodes,
  permissionList,
  readPermissionIds,
  sameSet,
} from "@/mocks/db/permissions";
import type { MockDb, MockUser } from "@/mocks/db/types";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import { apiUrl, toAdminUser } from "@/mocks/utils/shape";
import { withAuth, withFailureSwitch } from "@/mocks/handlers/guards";
import { PHONE_INVALID, isValidPhoneNumber } from "@/libs/validation/phone";

/**
 * UC-29 edits of one account (specs/006-system-admin): details, single role, status. The rules match the server
 * (src/server): reason required, If-Match honoured (412), one role only, never your own or the last administrator's
 * demotion or disabling. Kept apart from admin-users.ts, which holds the list and create handlers.
 */

type FieldError = { field: string; code?: string; message: string };

const ifMatchOf = (request: Request): number | null => {
  const match = request.headers.get("If-Match")?.match(/^(?:W\/)?"?(\d+)"?$/);
  return match ? Number(match[1]) : null;
};

const stale = (user: MockUser) =>
  fail(412, "PRECONDITION_FAILED", "The account was changed by someone else, review the latest values", undefined, {
    ETag: `"${user.version}"`,
  });

const readBody = async (request: Request): Promise<Record<string, unknown>> => {
  try {
    const body = await request.json();
    return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

const reasonOf = (body: Record<string, unknown>) => (typeof body.reason === "string" ? body.reason.trim() : "");
const activeAdministrators = (users: MockUser[]) =>
  users.filter((u) => u.role === "administrator" && u.status === "active").length;

const SELF = "You cannot disable or demote your own account";
const LAST = "This is the only active administrator, so it cannot be disabled or demoted";

export const adminUserWriteHandlers = [
  /** GET /admin/users/{userId}: one account with permissions and ETag. */
  http.get(
    apiUrl("/admin/users/:userId"),
    withFailureSwitch(
      "getUser",
      withAuth(
        async ({ params }, { db }) => {
          await delay();
          const user = db.users.find((u) => u.id === params.userId);
          if (!user) return fail(404, "NOT_FOUND", "This account does not exist");
          return ok(toAdminUser(db, user, true), 200, { ETag: `"${user.version}"` });
        },
        { requireRole: "administrator" },
      ),
    ),
  ),

  /** PATCH /admin/users/{userId}: full name and phone number, reason required. */
  http.patch(
    apiUrl("/admin/users/:userId"),
    withFailureSwitch(
      "updateUser",
      withAuth(
        async ({ request, params }, { db, user: actor }) => {
          await delay();
          const body = await readBody(request);
          const errors: FieldError[] = [];
          if (!reasonOf(body)) errors.push({ field: "reason", code: "REQUIRED", message: "Enter the reason for this change" });
          const fullName = typeof body.fullName === "string" ? body.fullName.trim() : undefined;
          if (body.fullName !== undefined && !fullName) errors.push({ field: "fullName", code: "REQUIRED", message: "Enter the full name" });
          const phone = body.phoneNumber === null ? null : typeof body.phoneNumber === "string" ? body.phoneNumber.trim() : undefined;
          if (typeof phone === "string" && phone && !isValidPhoneNumber(phone)) errors.push({ field: "phoneNumber", message: PHONE_INVALID });
          if (body.fullName === undefined && body.phoneNumber === undefined) {
            errors.push({ field: "body", code: "NO_CHANGE", message: "Send at least one of fullName or phoneNumber" });
          }
          if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
          const current = db.users.find((u) => u.id === params.userId);
          if (!current) return fail(404, "NOT_FOUND", "This account does not exist");
          const wanted = ifMatchOf(request);
          if (wanted !== null && wanted !== current.version) return stale(current);
          const next = updateDb((d) => {
            const user = d.users.find((u) => u.id === params.userId)!;
            const before = { fullName: user.fullName, phoneNumber: user.phoneNumber };
            if (fullName !== undefined) user.fullName = fullName;
            if (phone !== undefined) user.phoneNumber = phone || null;
            user.version += 1;
            pushAudit(d, { actorId: actor.id, action: "user.update", entityType: "User", entityId: user.id, reason: reasonOf(body), before, after: { fullName: user.fullName, phoneNumber: user.phoneNumber } });
            return { user, db: d };
          });
          return ok(toAdminUser(next.db, next.user, true), 200, { ETag: `"${next.user.version}"` });
        },
        { requireRole: "administrator" },
      ),
    ),
  ),

  /** PUT /admin/users/{userId}/role: exactly one role (BR-ADM-12, UC-29 A11). */
  http.put(
    apiUrl("/admin/users/:userId/role"),
    withFailureSwitch(
      "changeUserRole",
      withAuth(
        async ({ request, params }, { db, user: actor }) => {
          await delay();
          const body = await readBody(request);
          if (Array.isArray(body.role) || body.roles !== undefined) {
            return fail(400, "ROLE_POLICY_VIOLATION", "An account has exactly one role. Use a separate account for each role");
          }
          const errors: FieldError[] = [];
          if (!isRoleCode(body.role)) errors.push({ field: "role", code: "INVALID_VALUE", message: "Use student, manager or administrator" });
          if (!reasonOf(body)) errors.push({ field: "reason", code: "REQUIRED", message: "Enter the reason for this change" });
          if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
          const permissionIds = readPermissionIds(body.permissionIds);
          if (permissionIds === null) return invalidPermissionIds();
          const role = body.role as NonNullable<MockUser["role"]>;
          const current = db.users.find((u) => u.id === params.userId);
          if (!current) return fail(404, "NOT_FOUND", "This account does not exist");
          const roleChanges = current.role !== role;
          const own = ownCodes(db, current);
          const differs = permissionIds !== undefined && !sameSet(permissionIds, permissionList(db, own).map((p) => p.id));
          if (current.id === actor.id && (roleChanges || differs)) return fail(409, "SELF_PROTECTION", SELF);
          if (roleChanges && (current.role === "administrator" || role === "administrator") && !holds(db, actor, ADMINISTRATORS_MANAGE)) {
            return administratorsManageRequired();
          }
          const wanted = ifMatchOf(request);
          if (wanted !== null && wanted !== current.version) return stale(current);
          if (!roleChanges && differs) {
            return fail(400, "VALIDATION_FAILED", "Validation failed", [
              { field: "permissionIds", code: "ROLE_UNCHANGED", message: "The role does not change; edit the permissions of the account instead" },
            ]);
          }
          if (roleChanges && current.role === "administrator" && current.status === "active" && activeAdministrators(db.users) <= 1) {
            return fail(409, "LAST_ADMINISTRATOR", LAST);
          }
          const chosen = roleChanges ? chooseCodes(db, role, permissionIds, holds(db, actor, "roles.manage")) : { codes: own, refused: undefined };
          if (chosen.refused) return chosen.refused;
          if (role === "student" && !current.facultyId) {
            return fail(400, "VALIDATION_FAILED", "Validation failed", [
              { field: "facultyId", code: "UNKNOWN_FACULTY", message: "A student needs a faculty first" },
            ]);
          }
          const apply = (d: MockDb) => {
            const user = d.users.find((u) => u.id === params.userId)!;
            user.role = role;
            (d.userPermissions ??= {})[user.id] = chosen.codes!;
          };
          if (roleChanges) {
            const lost = lostCodes(db, apply);
            if (lost.length > 0) return lastHolder(lost);
          }
          const next = updateDb((d) => {
            const user = d.users.find((u) => u.id === params.userId)!;
            const before = { role: user.role, permissions: [...ownCodes(d, user)].sort() };
            if (roleChanges) apply(d);
            user.version += 1;
            pushAudit(d, { actorId: actor.id, action: "user.role.update", entityType: "User", entityId: user.id, reason: reasonOf(body), before, after: { role, permissions: [...chosen.codes!].sort() } });
            return { user, db: d };
          });
          return ok(toAdminUser(next.db, next.user, true), 200, { ETag: `"${next.user.version}"` });
        },
        { requireRole: "administrator" },
      ),
    ),
  ),

  /** PATCH /admin/users/{userId}/status: enable or disable, same safeguards as the role change. */
  http.patch(
    apiUrl("/admin/users/:userId/status"),
    withFailureSwitch(
      "changeUserStatus",
      withAuth(
        async ({ request, params }, { db, user: actor }) => {
          await delay();
          const body = await readBody(request);
          const errors: FieldError[] = [];
          if (body.status !== "active" && body.status !== "inactive") errors.push({ field: "status", code: "INVALID_VALUE", message: "Use active or inactive" });
          if (!reasonOf(body)) errors.push({ field: "reason", code: "REQUIRED", message: "Enter the reason for this change" });
          if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
          const status = body.status as "active" | "inactive";
          const current = db.users.find((u) => u.id === params.userId);
          if (!current) return fail(404, "NOT_FOUND", "This account does not exist");
          const disables = status === "inactive" && current.status === "active";
          if (disables && current.id === actor.id) return fail(409, "SELF_PROTECTION", SELF);
          if (current.role === "administrator" && current.id !== actor.id && !holds(db, actor, ADMINISTRATORS_MANAGE)) {
            return administratorsManageRequired();
          }
          const wanted = ifMatchOf(request);
          if (wanted !== null && wanted !== current.version) return stale(current);
          if (disables) {
            if (current.role === "administrator" && activeAdministrators(db.users) <= 1) return fail(409, "LAST_ADMINISTRATOR", LAST);
            const lost = lostCodes(db, (d) => {
              d.users.find((u) => u.id === current.id)!.status = "inactive";
            });
            if (lost.length > 0) return lastHolder(lost);
          }
          const next = updateDb((d) => {
            const user = d.users.find((u) => u.id === params.userId)!;
            const before = { status: user.status };
            user.status = status;
            user.version += 1;
            pushAudit(d, { actorId: actor.id, action: "user.status.update", entityType: "User", entityId: user.id, reason: reasonOf(body), before, after: { status } });
            return { user, db: d };
          });
          return ok(toAdminUser(next.db, next.user, true), 200, { ETag: `"${next.user.version}"` });
        },
        { requireRole: "administrator" },
      ),
    ),
  ),
];
