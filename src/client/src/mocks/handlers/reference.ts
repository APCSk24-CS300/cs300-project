import { ROLE_ALLOWED, permissionList } from "@/mocks/db/permissions";
import { http } from "msw";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import { roleVersionOf } from "@/mocks/db/admin";
import { apiUrl } from "@/mocks/utils/shape";
import { withAuth, withFailureSwitch } from "@/mocks/handlers/guards";

export const referenceHandlers = [
  http.get(
    apiUrl("/admin/faculties"),
    withFailureSwitch(
      "listFaculties",
      withAuth(
        async (_info, { db }) => {
          await delay();
          return ok(db.faculties);
        },
        { requireRole: "administrator" },
      ),
    ),
  ),
  http.get(
    apiUrl("/admin/roles"),
    withFailureSwitch(
      "listRoles",
      withAuth(
        async (_info, { db }) => {
          await delay();
          return ok(db.roles);
        },
        { requireRole: "administrator" },
      ),
    ),
  ),
  http.get(
    apiUrl("/admin/roles/:roleId/permissions"),
    withFailureSwitch(
      "listRoles",
      withAuth(
        async ({ params }, { db }) => {
          await delay();
          const role = db.roles.find((r) => r.id === params.roleId);
          if (!role) {
            return fail(404, "NOT_FOUND", "Role not found");
          }
          const codes = db.rolePermissions[role.id] ?? [];
          const allowed = permissionList(db, ROLE_ALLOWED[role.code]);
          return ok({
            role,
            permissions: db.permissions.filter((p) => codes.includes(p.code)),
            allowed,
            version: roleVersionOf(db, role.id),
          }, 200, { ETag: `"${roleVersionOf(db, role.id)}"` });
        },
        { requireRole: "administrator" },
      ),
    ),
  ),
];
