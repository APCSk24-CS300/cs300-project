import type { RoleCode } from "@/libs/roles";
import type { MockDb, MockPermission, MockUser } from "@/mocks/db/types";
import { fail } from "@/mocks/utils/envelope";

/**
 * The account permission model of specs/008-permission-model as the mock keeps it, with the rules of the server
 * (src/server/src/helper/permissionRules.ts).
 *
 * `rolePermissions` holds the role defaults. `userPermissions` holds the set of an account; an account without an entry
 * still has exactly its role default, and gets its own entry before that default is ever changed through the API.
 */

export const ADMINISTRATORS_MANAGE = "administrators.manage";

export const GUARDED_CODES = [ADMINISTRATORS_MANAGE, "users.manage", "roles.manage", "criteria.manage", "reports.view", "audit.read"];

/** Every code a role can ever hold (data-model.md, "Role catalogue"). */
export const ROLE_ALLOWED: Record<RoleCode, readonly string[]> = {
  student: ["registration.create", "appeal.submit", "ai.chat", "hub.services.read", "activity.discovery.read", "participation.read_own", "score.read_own"],
  manager: [
    "registration.review", "activity.manage", "activity.reports.view", "attendance.record", "score.submit", "score.adjust",
    "appeal.review", "ai.chat", "ai.chat.manager_tools", "hub.services.read", "activity.discovery.read",
  ],
  administrator: [
    "users.manage", "roles.manage", "audit.read", "criteria.manage", "reports.view", "hub.services.read", "hub.services.manage",
    "ai.usage.read", "ai.flags.review", "ai.settings.manage", "ai.knowledge.manage", "reference.manage", ADMINISTRATORS_MANAGE,
  ],
};

const NEW_PERMISSIONS: MockPermission[] = [
  { id: "perm-activity-reports-view", code: "activity.reports.view", description: "View activity reports" },
  { id: "perm-ai-chat-manager-tools", code: "ai.chat.manager_tools", description: "Use the manager tools of the AI assistant" },
  { id: "perm-activity-discovery-read", code: "activity.discovery.read", description: "Discover activities" },
  { id: "perm-ai-usage-read", code: "ai.usage.read", description: "Read AI usage" },
  { id: "perm-ai-flags-review", code: "ai.flags.review", description: "Review flagged AI answers" },
  { id: "perm-ai-settings-manage", code: "ai.settings.manage", description: "Change AI settings" },
  { id: "perm-ai-knowledge-manage", code: "ai.knowledge.manage", description: "Manage the AI knowledge base" },
  { id: "perm-reference-manage", code: "reference.manage", description: "Manage programs, academic calendars, locations and organizations" },
  { id: "perm-administrators-manage", code: ADMINISTRATORS_MANAGE, description: "Create administrators and change what administrators may do" },
];

const ADDED_DEFAULTS: Record<string, string[]> = {
  "role-student": ["activity.discovery.read"],
  "role-manager": ["activity.reports.view", "ai.chat.manager_tools", "score.adjust", "activity.discovery.read"],
  "role-administrator": ["ai.usage.read", "ai.flags.review", "ai.settings.manage", "ai.knowledge.manage", "reference.manage"],
};

/** Adds the account permission model to a store written before it. Runs once; users, sessions and edits are kept. */
export function migratePermissionModel(db: MockDb): boolean {
  if (db.userPermissions) return false;
  for (const permission of NEW_PERMISSIONS) {
    if (!db.permissions.some((p) => p.code === permission.code)) db.permissions.push({ ...permission });
  }
  for (const role of db.roles) {
    const current = db.rolePermissions[role.id] ?? [];
    const wanted = [...new Set([...current, ...(ADDED_DEFAULTS[role.id] ?? [])])];
    db.rolePermissions[role.id] = wanted.filter((c) => c !== ADMINISTRATORS_MANAGE && ROLE_ALLOWED[role.code].includes(c));
  }
  db.userPermissions = {};
  return true;
}

export const roleOf = (db: MockDb, code: RoleCode | null) => db.roles.find((r) => r.code === code);

export function defaultCodes(db: MockDb, role: RoleCode): string[] {
  const found = roleOf(db, role);
  return found ? (db.rolePermissions[found.id] ?? []) : [];
}

/** The first holder of administrators.manage (D-001). */
const BOOTSTRAP_EMAIL = "admin@example.invalid";

/** The account's own set. */
export function ownCodes(db: MockDb, user: MockUser): string[] {
  if (!user.role) return [];
  const own = db.userPermissions?.[user.id];
  if (own) return own;
  const defaults = defaultCodes(db, user.role);
  return user.role === "administrator" && user.email === BOOTSTRAP_EMAIL ? [...defaults, ADMINISTRATORS_MANAGE] : defaults;
}

/** What the account may do now: its own set inside the allowed set of its role. */
export function effectiveCodes(db: MockDb, user: MockUser): string[] {
  if (!user.role) return [];
  const allowed = ROLE_ALLOWED[user.role];
  return ownCodes(db, user).filter((c) => allowed.includes(c));
}

export const holds = (db: MockDb, user: MockUser, code: string) => user.status === "active" && effectiveCodes(db, user).includes(code);

export const permissionList = (db: MockDb, codes: readonly string[]) =>
  db.permissions.filter((p) => codes.includes(p.code)).sort((a, b) => a.code.localeCompare(b.code));

export const sameSet = (a: readonly string[], b: readonly string[]) =>
  new Set(a).size === new Set(b).size && a.every((x) => b.includes(x));

export const difference = (from: string[], to: string[]) => ({
  added: to.filter((c) => !from.includes(c)).sort(),
  removed: from.filter((c) => !to.includes(c)).sort(),
});

/** The default, keeping administrators.manage as the account has it (D-010). */
export function appliedDefault(current: string[], defaults: string[]): string[] {
  const next = defaults.filter((c) => c !== ADMINISTRATORS_MANAGE);
  if (current.includes(ADMINISTRATORS_MANAGE)) next.push(ADMINISTRATORS_MANAGE);
  return next.sort();
}

/** The guarded codes a change would leave without any active administrator (D-023). */
export function lostCodes(before: MockDb, change: (draft: MockDb) => void): string[] {
  const after = structuredClone(before);
  change(after);
  const held = (db: MockDb, code: string) => db.users.some((u) => u.role === "administrator" && holds(db, u, code));
  return GUARDED_CODES.filter((code) => held(before, code) && !held(after, code));
}

export const administratorsManageRequired = () =>
  fail(403, "ADMINISTRATORS_MANAGE_REQUIRED", "Only an account that can manage administrators may do this");

export const permissionRequired = () => fail(403, "FORBIDDEN", "You do not have permission to perform this operation.");

export const notAllowedForRole = (codes: string[]) =>
  fail(422, "PERMISSION_NOT_ALLOWED_FOR_ROLE", `This role cannot hold: ${codes.join(", ")}`,
    codes.map((code) => ({ field: "permissionIds", code: "PERMISSION_NOT_ALLOWED_FOR_ROLE", message: code })));

export const lastHolder = (codes: string[]) =>
  fail(409, "LAST_PERMISSION_HOLDER", `No active administrator would hold: ${codes.join(", ")}`,
    codes.map((code) => ({ field: "permissionIds", code: "LAST_PERMISSION_HOLDER", message: code })));

type Chosen = { codes: string[]; refused?: never } | { codes?: never; refused: ReturnType<typeof fail> };

/** `permissionIds` of a request as a list: undefined when absent, null when malformed. */
export function readPermissionIds(value: unknown): string[] | undefined | null {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((i) => typeof i !== "string") || new Set(value).size !== value.length) return null;
  return value as string[];
}

export const invalidPermissionIds = () =>
  fail(400, "VALIDATION_FAILED", "Validation failed", [
    { field: "permissionIds", code: "INVALID_TYPE", message: "Send a list of permission ids, each once" },
  ]);

const unknownIds = (ids: string[]) =>
  fail(400, "VALIDATION_FAILED", "Validation failed", [
    { field: "permissionIds", code: "UNKNOWN_PERMISSION", message: `Unknown permission ids: ${ids.join(", ")}` },
  ]);

/**
 * The set an account receives with a role: the requested one, or the role default. Departing from the default needs
 * `roles.manage` (D-011); a code outside the allowed set is refused.
 */
export function chooseCodes(db: MockDb, role: RoleCode, ids: string[] | undefined, mayEdit: boolean): Chosen {
  const defaults = defaultCodes(db, role);
  if (ids === undefined) return { codes: [...defaults] };
  const unknown = ids.filter((id) => !db.permissions.some((p) => p.id === id));
  if (unknown.length > 0) return { refused: unknownIds(unknown) };
  const codes = db.permissions.filter((p) => ids.includes(p.id)).map((p) => p.code);
  if (!mayEdit && !sameSet(codes, defaults)) return { refused: permissionRequired() };
  const outside = codes.filter((c) => !ROLE_ALLOWED[role].includes(c)).sort();
  if (outside.length > 0) return { refused: notAllowedForRole(outside) };
  return { codes };
}

/** Gives every account of the role its own entry, so that a change of the default does not reach it. */
export function keepAccountSets(db: MockDb, role: RoleCode): void {
  const sets = (db.userPermissions ??= {});
  for (const user of db.users) {
    if (user.role === role) sets[user.id] ??= [...ownCodes(db, user)];
  }
}
