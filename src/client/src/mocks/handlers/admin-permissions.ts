import { http } from "msw";
import { pushAudit, roleVersionOf } from "@/mocks/db/admin";
import {
  ADMINISTRATORS_MANAGE,
  ROLE_ALLOWED,
  administratorsManageRequired,
  appliedDefault,
  chooseCodes,
  defaultCodes,
  difference,
  holds,
  invalidPermissionIds,
  lastHolder,
  lostCodes,
  ownCodes,
  permissionList,
  permissionRequired,
  readPermissionIds,
  sameSet,
} from "@/mocks/db/permissions";
import { updateDb } from "@/mocks/db/store";
import type { MockDb, MockRole, MockUser } from "@/mocks/db/types";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import { apiUrl } from "@/mocks/utils/shape";
import { withAuth, withFailureSwitch } from "@/mocks/handlers/guards";

/** UC-29 account permissions and "apply default" (specs/008-permission-model, contracts/permission-api.md). */

const mayRead = (db: MockDb, actor: MockUser) => holds(db, actor, "users.manage") || holds(db, actor, "roles.manage");

const readBody = async (request: Request): Promise<Record<string, unknown>> => {
  try {
    const body = await request.json();
    return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

const reasonOf = (body: Record<string, unknown>) => (typeof body.reason === "string" ? body.reason.trim() : "");
const noReason = () =>
  fail(400, "VALIDATION_FAILED", "Validation failed", [{ field: "reason", code: "REQUIRED", message: "Enter the reason for this change" }]);
const versionOf = (request: Request): number | null => {
  const match = request.headers.get("If-Match")?.match(/^(?:W\/)?"?(\d+)"?$/);
  return match ? Number(match[1]) : null;
};

function accountView(db: MockDb, user: MockUser, actor: MockUser) {
  const role = user.role!;
  const readOnlyReason =
    actor.id === user.id
      ? "self"
      : !holds(db, actor, "roles.manage")
        ? "roles_manage_required"
        : role === "administrator" && !holds(db, actor, ADMINISTRATORS_MANAGE)
          ? "administrators_manage_required"
          : null;
  return {
    userId: user.id,
    role,
    permissions: permissionList(db, ownCodes(db, user)),
    allowed: permissionList(db, ROLE_ALLOWED[role]),
    roleDefault: permissionList(db, defaultCodes(db, role)),
    version: user.version,
    readOnlyReason,
  };
}

/** The accounts of the role, except the caller, whose own set differs from what the default would give them. */
function application(db: MockDb, role: MockRole, actor: MockUser) {
  const defaults = defaultCodes(db, role.code);
  const accounts = db.users
    .filter((u) => u.role === role.code && u.id !== actor.id)
    .map((u) => ({ user: u, own: ownCodes(db, u) }))
    .filter(({ own }) => !sameSet(own, appliedDefault(own, defaults)))
    .sort((a, b) => a.user.fullName.localeCompare(b.user.fullName))
    .map(({ user, own }) => ({
      userId: user.id,
      fullName: user.fullName,
      email: user.email,
      status: user.status,
      ...difference(own, appliedDefault(own, defaults)),
    }));
  return { role, version: roleVersionOf(db, role.id), accounts };
}

export const adminPermissionHandlers = [
  http.get(
    apiUrl("/admin/users/:userId/permissions"),
    withFailureSwitch(
      "getAccountPermissions",
      withAuth(
        async ({ params }, { db, user: actor }) => {
          await delay();
          if (!mayRead(db, actor)) return permissionRequired();
          const user = db.users.find((u) => u.id === params.userId);
          if (!user?.role) return fail(404, "NOT_FOUND", "This account does not exist");
          return ok(accountView(db, user, actor), 200, { ETag: `"${user.version}"` });
        },
        { requireRole: "administrator" },
      ),
    ),
  ),

  http.put(
    apiUrl("/admin/users/:userId/permissions"),
    withFailureSwitch(
      "replaceAccountPermissions",
      withAuth(
        async ({ request, params }, { db, user: actor }) => {
          await delay();
          if (!holds(db, actor, "roles.manage")) return permissionRequired();
          const body = await readBody(request);
          const ids = readPermissionIds(body.permissionIds);
          if (!ids) return invalidPermissionIds();
          if (!reasonOf(body)) return noReason();
          const user = db.users.find((u) => u.id === params.userId);
          if (!user?.role) return fail(404, "NOT_FOUND", "This account does not exist");
          if (user.id === actor.id) return fail(409, "SELF_PROTECTION", "You cannot change your own permissions");
          if (user.role === "administrator" && !holds(db, actor, ADMINISTRATORS_MANAGE)) return administratorsManageRequired();
          const wanted = versionOf(request);
          if (wanted !== null && wanted !== user.version) {
            return fail(412, "PRECONDITION_FAILED", "The account was changed by someone else", undefined, { ETag: `"${user.version}"` });
          }
          const chosen = chooseCodes(db, user.role, ids, true);
          if (chosen.refused) return chosen.refused;
          const lost = lostCodes(db, (draft) => {
            (draft.userPermissions ??= {})[user.id] = chosen.codes;
          });
          if (lost.length > 0) return lastHolder(lost);
          const next = updateDb((d) => {
            const target = d.users.find((u) => u.id === user.id)!;
            const before = [...ownCodes(d, target)].sort();
            (d.userPermissions ??= {})[target.id] = chosen.codes;
            target.version += 1;
            const after = [...chosen.codes].sort();
            const governance = before.includes(ADMINISTRATORS_MANAGE) !== after.includes(ADMINISTRATORS_MANAGE);
            pushAudit(d, {
              actorId: actor.id,
              action: governance ? "administrator.governance.update" : "user.permissions.replace",
              entityType: "User",
              entityId: target.id,
              reason: reasonOf(body),
              before: { permissions: before },
              after: { permissions: after },
            });
            return { target, db: d };
          });
          return ok(accountView(next.db, next.target, actor), 200, { ETag: `"${next.target.version}"` });
        },
        { requireRole: "administrator" },
      ),
    ),
  ),

  http.get(
    apiUrl("/admin/roles/:roleId/default-application"),
    withFailureSwitch(
      "previewDefaultApplication",
      withAuth(
        async ({ params }, { db, user: actor }) => {
          await delay();
          if (!holds(db, actor, "roles.manage")) return permissionRequired();
          const role = db.roles.find((r) => r.id === params.roleId);
          if (!role) return fail(404, "NOT_FOUND", "This role does not exist");
          if (role.code === "administrator" && !holds(db, actor, ADMINISTRATORS_MANAGE)) return administratorsManageRequired();
          const preview = application(db, role, actor);
          return ok(preview, 200, { ETag: `"${preview.version}"` });
        },
        { requireRole: "administrator" },
      ),
    ),
  ),

  http.post(
    apiUrl("/admin/roles/:roleId/default-application"),
    withFailureSwitch(
      "applyDefault",
      withAuth(
        async ({ request, params }, { db, user: actor }) => {
          await delay();
          if (!holds(db, actor, "roles.manage")) return permissionRequired();
          const body = await readBody(request);
          const userIds = readPermissionIds(body.userIds);
          if (!userIds || userIds.length === 0) {
            return fail(400, "VALIDATION_FAILED", "Validation failed", [{ field: "userIds", code: "REQUIRED", message: "Send the listed accounts" }]);
          }
          if (!reasonOf(body)) return noReason();
          const role = db.roles.find((r) => r.id === params.roleId);
          if (!role) return fail(404, "NOT_FOUND", "This role does not exist");
          if (role.code === "administrator" && !holds(db, actor, ADMINISTRATORS_MANAGE)) return administratorsManageRequired();
          const preview = application(db, role, actor);
          const wanted = versionOf(request);
          if ((wanted !== null && wanted !== preview.version) || !sameSet(userIds, preview.accounts.map((a) => a.userId))) {
            return fail(412, "PRECONDITION_FAILED", "The list of accounts changed, review it again", undefined, { ETag: `"${preview.version}"` });
          }
          const apply = (d: MockDb) => {
            const defaults = defaultCodes(d, role.code);
            for (const account of preview.accounts) {
              const user = d.users.find((u) => u.id === account.userId)!;
              (d.userPermissions ??= {})[user.id] = appliedDefault(ownCodes(d, user), defaults);
              user.version += 1;
            }
          };
          const lost = lostCodes(db, apply);
          if (lost.length > 0) return lastHolder(lost);
          updateDb((d) => {
            const before = new Map(preview.accounts.map((a) => [a.userId, [...ownCodes(d, d.users.find((u) => u.id === a.userId)!)].sort()]));
            apply(d);
            for (const account of preview.accounts) {
              pushAudit(d, {
                actorId: actor.id,
                action: "role.default.apply",
                entityType: "User",
                entityId: account.userId,
                reason: reasonOf(body),
                before: { permissions: before.get(account.userId) },
                after: { permissions: d.userPermissions![account.userId] },
              });
            }
          });
          return ok({ updated: preview.accounts.length });
        },
        { requireRole: "administrator" },
      ),
    ),
  ),
];
