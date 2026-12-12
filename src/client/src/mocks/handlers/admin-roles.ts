import { http } from "msw";
import { pushAudit, roleVersionOf } from "@/mocks/db/admin";
import {
  ADMINISTRATORS_MANAGE,
  ROLE_ALLOWED,
  administratorsManageRequired,
  holds,
  keepAccountSets,
  notAllowedForRole,
  permissionList,
  permissionRequired,
} from "@/mocks/db/permissions";
import { updateDb } from "@/mocks/db/store";
import { ADMIN_PERMISSION_CODES } from "@/mocks/db/seed";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import { apiUrl } from "@/mocks/utils/shape";
import { withAuth, withFailureSwitch } from "@/mocks/handlers/guards";

type FieldError = { field: string; code?: string; message: string };

/** UC-29 role permissions (specs/006-system-admin): the same rules as the server for `PUT /admin/roles/{roleId}/permissions`. */
export const adminRoleHandlers = [
  http.get(
    apiUrl("/admin/permissions"),
    withFailureSwitch(
      "listPermissions",
      withAuth(
        async (_info, { db }) => {
          await delay();
          return ok(db.permissions);
        },
        { requireRole: "administrator" },
      ),
    ),
  ),

  http.put(
    apiUrl("/admin/roles/:roleId/permissions"),
    withFailureSwitch(
      "replaceRolePermissions",
      withAuth(
        async ({ request, params }, { db, user: actor }) => {
          await delay();
          if (!holds(db, actor, "roles.manage")) return permissionRequired();
          let body: Record<string, unknown> = {};
          try {
            body = (await request.json()) as Record<string, unknown>;
          } catch {
            body = {};
          }
          const errors: FieldError[] = [];
          const ids = body.permissionIds;
          if (!Array.isArray(ids) || ids.some((i) => typeof i !== "string")) {
            errors.push({ field: "permissionIds", code: "INVALID_TYPE", message: "Send a list of permission ids" });
          } else if (new Set(ids).size !== ids.length) {
            errors.push({ field: "permissionIds", code: "DUPLICATE_VALUE", message: "Each permission may appear once" });
          }
          const reason = typeof body.reason === "string" ? body.reason.trim() : "";
          if (!reason) errors.push({ field: "reason", code: "REQUIRED", message: "Enter the reason for this change" });
          if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);

          const role = db.roles.find((r) => r.id === params.roleId);
          if (!role) return fail(404, "NOT_FOUND", "This role does not exist");
          if (role.code === "administrator" && !holds(db, actor, ADMINISTRATORS_MANAGE)) return administratorsManageRequired();
          const version = roleVersionOf(db, role.id);
          const match = request.headers.get("If-Match")?.match(/^(?:W\/)?"?(\d+)"?$/);
          if (match && Number(match[1]) !== version) {
            return fail(412, "PRECONDITION_FAILED", "The role was changed by someone else, review the latest permissions", undefined, {
              ETag: `"${version}"`,
            });
          }
          const wanted = ids as string[];
          const unknown = wanted.filter((id) => !db.permissions.some((p) => p.id === id));
          if (unknown.length > 0) {
            return fail(400, "VALIDATION_FAILED", "Validation failed", [
              { field: "permissionIds", code: "UNKNOWN_PERMISSION", message: `Unknown permission ids: ${unknown.join(", ")}` },
            ]);
          }
          const codes = db.permissions.filter((p) => wanted.includes(p.id)).map((p) => p.code);
          const outside = codes.filter((c) => c === ADMINISTRATORS_MANAGE || !ROLE_ALLOWED[role.code].includes(c)).sort();
          if (outside.length > 0) return notAllowedForRole(outside);
          if (role.code === "administrator") {
            const missing = ADMIN_PERMISSION_CODES.filter((c) => !codes.includes(c));
            if (missing.length > 0) {
              return fail(400, "ROLE_POLICY_VIOLATION", `The administrator role must keep these permissions: ${missing.join(", ")}`);
            }
          }
          const next = updateDb((d) => {
            // Existing accounts keep what they have; only later accounts receive the new default.
            keepAccountSets(d, role.code);
            const before = [...(d.rolePermissions[role.id] ?? [])].sort();
            d.rolePermissions[role.id] = codes;
            const roleVersions = (d.roleVersions ??= {});
            roleVersions[role.id] = version + 1;
            pushAudit(d, {
              actorId: actor.id,
              action: "role.permissions.replace",
              entityType: "Role",
              entityId: role.id,
              reason,
              before: { permissions: before },
              after: { permissions: [...codes].sort() },
            });
            return { permissions: d.permissions.filter((p) => codes.includes(p.code)), allowed: permissionList(d, ROLE_ALLOWED[role.code]), version: version + 1 };
          });
          return ok({ role, permissions: next.permissions, allowed: next.allowed, version: next.version }, 200, { ETag: `"${next.version}"` });
        },
        { requireRole: "administrator" },
      ),
    ),
  ),
];
