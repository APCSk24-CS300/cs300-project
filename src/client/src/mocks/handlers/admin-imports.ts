import { http } from "msw";
import { ADMINISTRATORS_MANAGE, administratorsManageRequired, defaultCodes, holds, lastHolder, lostCodes } from "@/mocks/db/permissions";
import { generateTemporaryPassword } from "@/features/admin-users/lib/temporary-password";
import { isRoleCode, type RoleCode } from "@/libs/roles";
import { pushAudit } from "@/mocks/db/admin";
import { ensureConfig } from "@/mocks/db/config";
import { readDb, updateDb } from "@/mocks/db/store";
import type { MockConfig, MockDb, MockImport, MockImportRow, MockUser } from "@/mocks/db/types";
import { fail, ok } from "@/mocks/utils/envelope";
import { parseCsv } from "@/mocks/utils/csv";
import { delay } from "@/mocks/utils/latency";
import { apiUrl } from "@/mocks/utils/shape";
import { withAuth, withFailureSwitch } from "@/mocks/handlers/guards";

/**
 * UC-29 two-step import (specs/006-system-admin). The mock accepts CSV only (spec FR-035 exception: XLSX is verified by
 * the backend tests and in real mode). Same rules and codes as the server: validate writes nothing but the session,
 * confirm applies the valid rows once and shows the temporary passwords once, cancel discards.
 */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TTL_MS = 60 * 60 * 1000;
const err = (field: string, code: string, message: string) => ({ field, code, message });

type ParsedRecord = Record<string, string>;

function recordsOf(table: string[][]): { headers: string[]; records: ParsedRecord[] } {
  const headers = table[0].map((h) => h.trim().toLowerCase());
  return { headers, records: table.slice(1).map((cells) => Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? ""]))) };
}

const needsGovernance = () => err("role", "ADMINISTRATORS_MANAGE_REQUIRED", "Only an account that can manage administrators may import this row");
const governs = (db: MockDb, actorId: string) => {
  const actor = db.users.find((u) => u.id === actorId);
  return actor !== undefined && holds(db, actor, ADMINISTRATORS_MANAGE);
};

function validateUsers(records: ParsedRecord[], db: MockDb, actorId: string): MockImportRow[] {
  const seenEmails = new Set<string>();
  const seenIds = new Set<string>();
  return records.map((r, index) => {
    const errors: ReturnType<typeof err>[] = [];
    const email = (r.email ?? "").trim();
    const fullName = (r.fullname ?? "").trim();
    const role = (r.role ?? "").trim().toLowerCase();
    const studentNumber = (r.studentnumber ?? "").trim();
    const facultyId = (r.facultyid ?? "").trim();
    const phoneNumber = (r.phonenumber ?? "").trim();
    if (!email) errors.push(err("email", "REQUIRED", "Enter an email address"));
    else if (!EMAIL.test(email)) errors.push(err("email", "INVALID_FORMAT", "Enter a valid email address"));
    else if (db.users.some((u) => u.email.toLowerCase() === email.toLowerCase()) || seenEmails.has(email.toLowerCase())) {
      errors.push(err("email", "DUPLICATE_VALUE", "This email is already used"));
    }
    if (!fullName) errors.push(err("fullName", "REQUIRED", "Enter the full name"));
    if (!role) errors.push(err("role", "REQUIRED", "Enter a role"));
    else if (!isRoleCode(role)) errors.push(err("role", "INVALID_ROLE", "Use student, manager or administrator"));
    if (role === "administrator" && !governs(db, actorId)) errors.push(needsGovernance());
    if (role === "student") {
      if (!studentNumber) errors.push(err("studentNumber", "REQUIRED", "A student needs a student number"));
      else if (db.users.some((u) => u.id === studentNumber || u.studentNumber === studentNumber) || seenIds.has(studentNumber)) {
        errors.push(err("studentNumber", "DUPLICATE_VALUE", "This student number is already used"));
      }
      if (!facultyId) errors.push(err("facultyId", "REQUIRED", "A student needs a faculty"));
      else if (!db.faculties.some((f) => f.id === facultyId)) errors.push(err("facultyId", "UNKNOWN_FACULTY", "This faculty does not exist"));
    }
    if (EMAIL.test(email)) seenEmails.add(email.toLowerCase());
    if (role === "student" && studentNumber) seenIds.add(studentNumber);
    const valid = errors.length === 0;
    return {
      rowNumber: index + 1,
      status: valid ? "valid" : "invalid",
      action: valid ? "create" : null,
      errors,
      proposedValues: {
        email, fullName, role,
        studentNumber: role === "student" ? studentNumber || null : null,
        facultyId: role === "student" ? facultyId || null : null,
        phoneNumber: phoneNumber || null,
      },
    };
  });
}

function validateUserRole(records: ParsedRecord[], db: MockDb, actorId: string): MockImportRow[] {
  const counts = new Map<string, number>();
  for (const r of records) {
    const key = (r.email ?? "").trim().toLowerCase();
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const rows = records.map((r, index): MockImportRow => {
    const errors: ReturnType<typeof err>[] = [];
    const email = (r.email ?? "").trim();
    const role = (r.role ?? "").trim().toLowerCase();
    const user = db.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
    if (!email) errors.push(err("email", "REQUIRED", "Enter the account email"));
    else if (!user) errors.push(err("email", "UNKNOWN_USER", "No account has this email"));
    else if ((counts.get(email.toLowerCase()) ?? 0) > 1) {
      errors.push(err("email", "ROLE_POLICY_VIOLATION", "An account has exactly one role, but this account is listed more than once"));
    }
    if (!role) errors.push(err("role", "REQUIRED", "Enter a role"));
    else if (!isRoleCode(role)) errors.push(err("role", "INVALID_ROLE", "Use student, manager or administrator"));
    else if (user && role === "student" && user.role !== "student" && !user.facultyId) {
      errors.push(err("role", "UNKNOWN_FACULTY", "A student needs a faculty first"));
    }
    if (errors.length === 0 && user && user.role === "administrator" && user.status === "active" && role !== "administrator" && user.id === actorId) {
      errors.push(err("role", "ROLE_POLICY_VIOLATION", "You cannot demote your own account"));
    } else if (errors.length === 0 && user && user.role !== role) {
      if (user.id === actorId) errors.push(err("role", "ROLE_POLICY_VIOLATION", "You cannot change your own role"));
      else if ((user.role === "administrator" || role === "administrator") && !governs(db, actorId)) errors.push(needsGovernance());
    }
    const unchanged = user !== undefined && user.role === role;
    const valid = errors.length === 0;
    return {
      rowNumber: index + 1,
      status: valid ? "valid" : "invalid",
      action: valid ? (unchanged ? "none" : "update") : null,
      errors,
      proposedValues: { email, role, userId: user?.id ?? null, currentRole: user?.role ?? null },
    };
  });
  const activeAdmins = db.users.filter((u) => u.role === "administrator" && u.status === "active").length;
  const demoted = rows.filter(
    (r) => r.status === "valid" && r.action === "update" && r.proposedValues.currentRole === "administrator" && r.proposedValues.role !== "administrator",
  );
  if (demoted.length > 0 && activeAdmins - demoted.length < 1) {
    for (const row of demoted) {
      row.status = "invalid";
      row.action = null;
      row.errors.push(err("role", "ROLE_POLICY_VIOLATION", "This change would leave no active administrator"));
    }
  }
  return rows;
}

const FIELD_NAME: Record<string, string> = { semesterid: "semesterId", activationat: "activationAt", weight: "weight", minpoints: "minPoints", maxpoints: "maxPoints", semestercap: "semesterCap" };

function validateCategories(records: ParsedRecord[], cfg: MockConfig): MockImportRow[] {
  const seen = new Set<string>();
  return records.map((r, index) => {
    const errors: ReturnType<typeof err>[] = [];
    const name = (r.name ?? "").trim();
    const description = (r.description ?? "").trim();
    const activeText = (r.isactive ?? "").trim().toLowerCase();
    const key = name.toLowerCase();
    if (!name) errors.push(err("name", "REQUIRED", "Enter the category name"));
    else if (name.length > 100) errors.push(err("name", "TOO_LONG", "Use at most 100 characters"));
    else if (seen.has(key)) errors.push(err("name", "DUPLICATE_VALUE", "This name is listed more than once"));
    let isActive = true;
    if (activeText !== "") {
      if (["true", "yes", "1", "active"].includes(activeText)) isActive = true;
      else if (["false", "no", "0", "inactive"].includes(activeText)) isActive = false;
      else errors.push(err("isActive", "INVALID_VALUE", "Use true or false"));
    }
    const current = cfg.categories.find((c) => c.name.trim().toLowerCase() === key);
    const used = current ? (cfg.activitiesByCategory[current.id] ?? 0) : 0;
    if (current && !isActive && current.active && used > 0) errors.push(err("isActive", "CATEGORY_IN_USE", `Activities use this category (${used}), so it cannot be deactivated`));
    if (name) seen.add(key);
    const valid = errors.length === 0;
    return { rowNumber: index + 1, status: valid ? "valid" : "invalid", action: valid ? (current ? "update" : "create") : null, errors, proposedValues: { name, description: description || null, isActive, existing: current !== undefined } };
  });
}

function validateCriteria(records: ParsedRecord[], cfg: MockConfig): MockImportRow[] {
  const seen = new Set<string>();
  return records.map((r, index) => {
    const errors: ReturnType<typeof err>[] = [];
    const code = (r.code ?? "").trim();
    const name = (r.name ?? "").trim();
    const description = (r.description ?? "").trim();
    if (!code) errors.push(err("code", "REQUIRED", "Enter the criterion code"));
    else if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/.test(code)) errors.push(err("code", "INVALID_FORMAT", "Use letters, digits, dots, dashes and underscores"));
    if (!name) errors.push(err("name", "REQUIRED", "Enter the criterion name"));
    const fields = Object.keys(FIELD_NAME);
    const given = fields.filter((f) => (r[f] ?? "").trim() !== "");
    let policy: Record<string, unknown> | null = null;
    const criterion = cfg.criteria.find((c) => c.code.toLowerCase() === code.toLowerCase());
    if (given.length > 0) {
      for (const f of fields) if ((r[f] ?? "").trim() === "") errors.push(err(FIELD_NAME[f], "REQUIRED", "Give every policy column or none of them"));
      const semesterId = (r.semesterid ?? "").trim();
      if (semesterId && !cfg.semesterIds.includes(semesterId)) errors.push(err("semesterId", "UNKNOWN_SEMESTER", "This semester does not exist"));
      const at = new Date((r.activationat ?? "").trim());
      if ((r.activationat ?? "").trim() && Number.isNaN(at.getTime())) errors.push(err("activationAt", "INVALID_FORMAT", "Use a date and time such as 2026-12-01T00:00:00+07:00"));
      const nums: Record<string, number> = {};
      for (const f of ["weight", "minpoints", "maxpoints", "semestercap"]) {
        const text = (r[f] ?? "").trim();
        if (!text) continue;
        const n = Number(text);
        if (!Number.isFinite(n)) errors.push(err(FIELD_NAME[f], "INVALID_VALUE", "Use a number"));
        else nums[f] = n;
      }
      if (Object.keys(nums).length === 4) {
        if (nums.minpoints > nums.maxpoints) errors.push(err("minPoints", "RANGE_CONFLICT", "The minimum must not be above the maximum"));
        if (nums.semestercap < 0) errors.push(err("semesterCap", "RANGE_CONFLICT", "The semester cap must not be below zero"));
        if (nums.weight < 0) errors.push(err("weight", "RANGE_CONFLICT", "The weight must not be below zero"));
      }
      if (criterion && semesterId && !Number.isNaN(at.getTime())) {
        const same = cfg.versions.find((v) => v.criterionId === criterion.id && v.semesterId === semesterId && Date.parse(v.activationAt) === at.getTime());
        if (same) errors.push(cfg.usedVersions.includes(same.id)
          ? err("activationAt", "POLICY_VERSION_IMMUTABLE", "A version with this time is already used by awards and cannot be changed")
          : err("activationAt", "DUPLICATE_VALUE", "A version for this criterion, semester and time already exists"));
      }
      if (code && semesterId && !Number.isNaN(at.getTime())) {
        const triple = `${code.toLowerCase()}|${semesterId}|${at.getTime()}`;
        if (seen.has(triple)) errors.push(err("activationAt", "DUPLICATE_VALUE", "This criterion, semester and time are listed more than once"));
        seen.add(triple);
      }
      policy = { semesterId, activationAt: Number.isNaN(at.getTime()) ? null : at.toISOString(), weight: nums.weight ?? null, minPoints: nums.minpoints ?? null, maxPoints: nums.maxpoints ?? null, semesterCap: nums.semestercap ?? null };
    }
    const valid = errors.length === 0;
    return { rowNumber: index + 1, status: valid ? "valid" : "invalid", action: valid ? (criterion && !policy ? "none" : criterion ? "update" : "create") : null, errors, proposedValues: { code, name, description: description || null, policy, existing: criterion !== undefined } };
  });
}

function impactOf(session: MockImport, cfg: MockConfig) {
  const valid = session.rows.filter((r) => r.status === "valid" && r.action !== "none");
  if (session.resource === "activity-categories") {
    return { affectedSemesters: [] as string[], affectedRecords: valid.reduce((n, r) => n + (cfg.activitiesByCategory[cfg.categories.find((c) => c.name.trim().toLowerCase() === String(r.proposedValues.name).toLowerCase())?.id ?? ""] ?? 0), 0) };
  }
  if (session.resource === "score-criteria") {
    const semesters = new Set<string>();
    let records = 0;
    for (const r of valid) {
      const policy = r.proposedValues.policy as { semesterId?: string } | null;
      if (policy?.semesterId) semesters.add(policy.semesterId);
      records += cfg.awardsByCriterion[cfg.criteria.find((c) => c.code.toLowerCase() === String(r.proposedValues.code).toLowerCase())?.id ?? ""] ?? 0;
    }
    return { affectedSemesters: [...semesters].sort(), affectedRecords: records };
  }
  return { affectedSemesters: [] as string[], affectedRecords: valid.length };
}

function view(session: MockImport, withCredentials: boolean, credentials: unknown[] = []) {
  const expired = session.status === "validated" && Date.parse(session.expiresAt) <= Date.now();
  return {
    id: session.id,
    resource: session.resource,
    status: expired ? "expired" : session.status,
    fileName: session.fileName,
    totalRows: session.rows.length,
    validRows: session.rows.filter((r) => r.status === "valid").length,
    invalidRows: session.rows.filter((r) => r.status === "invalid").length,
    rows: session.rows,
    result: session.result ? (withCredentials ? { ...session.result, credentials } : session.result) : null,
    impact: impactOf(session, ensureConfig(readDb())),
    createdAt: session.createdAt,
    expiresAt: session.expiresAt,
  };
}

const idOf = (record: MockUser["id"]) => record;

function recordOfRow(session: MockImport, row: MockImportRow): ParsedRecord {
  const p = row.proposedValues;
  const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  if (session.resource === "activity-categories") return { name: text(p.name), description: text(p.description), isactive: text(p.isActive) };
  if (session.resource === "score-criteria") {
    const q = (p.policy ?? {}) as Record<string, unknown>;
    return { code: text(p.code), name: text(p.name), description: text(p.description), semesterid: text(q.semesterId), activationat: text(q.activationAt), weight: text(q.weight), minpoints: text(q.minPoints), maxpoints: text(q.maxPoints), semestercap: text(q.semesterCap) };
  }
  return session.resource === "users"
    ? { email: text(p.email), fullname: text(p.fullName), role: text(p.role), studentnumber: text(p.studentNumber), facultyid: text(p.facultyId), phonenumber: text(p.phoneNumber) }
    : { email: text(p.email), role: text(p.role) };
}

export const adminImportHandlers = [
  http.post(
    apiUrl("/admin/imports"),
    withFailureSwitch(
      "uploadImport",
      withAuth(
        async ({ request }, { db, user: actor }) => {
          await delay();
          let form: FormData;
          try {
            form = await request.formData();
          } catch {
            return fail(400, "VALIDATION_FAILED", "Validation failed", [err("file", "INVALID", "Send the file as multipart/form-data")]);
          }
          const resource = String(form.get("resource") ?? "").trim();
          const file = form.get("file");
          if (!resource) return fail(400, "VALIDATION_FAILED", "Validation failed", [err("resource", "REQUIRED", "Choose what to import")]);
          if (!(file instanceof Blob) || !("name" in file) || !(file as File).name) {
            return fail(400, "VALIDATION_FAILED", "Validation failed", [err("file", "REQUIRED", "Choose a CSV file")]);
          }
          if (!["users", "user-role", "activity-categories", "score-criteria"].includes(resource)) {
            return fail(400, "VALIDATION_FAILED", "Validation failed", [err("resource", "INVALID_VALUE", "Use users, user-role, activity-categories or score-criteria")]);
          }
          const name = (file as File).name;
          if (!name.toLowerCase().endsWith(".csv")) {
            return fail(400, "UNSUPPORTED_FILE", "The mock accepts .csv files only. Upload a .csv file");
          }
          const table = parseCsv(await file.text());
          if (!table || table.length === 0) return fail(400, "UNSUPPORTED_FILE", "The CSV file could not be read");
          const { headers, records } = recordsOf(table);
          const REQUIRED: Record<string, string[]> = { users: ["email", "fullname", "role"], "user-role": ["email", "role"], "activity-categories": ["name"], "score-criteria": ["code", "name"] };
          const required = REQUIRED[resource];
          if (required.some((h) => !headers.includes(h))) {
            return fail(400, "UNSUPPORTED_FILE", `The file needs these columns: ${required.join(", ")}`);
          }
          if (records.length > 5000) return fail(400, "UNSUPPORTED_FILE", "The file has more than 5000 rows");

          const cfgForImport = ensureConfig(db);
          const rows =
            resource === "users" ? validateUsers(records, db, actor.id)
            : resource === "user-role" ? validateUserRole(records, db, actor.id)
            : resource === "activity-categories" ? validateCategories(records, cfgForImport)
            : validateCriteria(records, cfgForImport);
          const session = updateDb((d) => {
            const imports = (d.imports ??= []);
            const created: MockImport = {
              id: `import-${String(imports.length + 1).padStart(3, "0")}`,
              resource, status: "validated", fileName: name, rows, createdBy: actor.id, result: null,
              createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + TTL_MS).toISOString(),
            };
            imports.push(created);
            return created;
          });
          return ok(view(session, false), 201);
        },
        { requireRole: "administrator" },
      ),
    ),
  ),

  http.get(
    apiUrl("/admin/imports/:importId"),
    withFailureSwitch(
      "uploadImport",
      withAuth(
        async ({ params }, { db }) => {
          await delay();
          const session = (db.imports ?? []).find((s) => s.id === params.importId);
          return session ? ok(view(session, false)) : fail(404, "NOT_FOUND", "This import does not exist");
        },
        { requireRole: "administrator" },
      ),
    ),
  ),

  http.delete(
    apiUrl("/admin/imports/:importId"),
    withFailureSwitch(
      "uploadImport",
      withAuth(
        async ({ params }, { db }) => {
          await delay();
          const session = (db.imports ?? []).find((s) => s.id === params.importId);
          if (!session) return fail(404, "NOT_FOUND", "This import does not exist");
          if (session.status === "confirmed") return fail(409, "INVALID_STATE", "This import was already confirmed and cannot be cancelled");
          updateDb((d) => {
            const target = (d.imports ?? []).find((s) => s.id === params.importId)!;
            target.status = "cancelled";
          });
          return Response.json({ success: true, message: "Import cancelled. Nothing was saved." });
        },
        { requireRole: "administrator" },
      ),
    ),
  ),

  http.post(
    apiUrl("/admin/imports/:importId/confirm"),
    withFailureSwitch(
      "confirmImport",
      withAuth(
        async ({ params }, { db, user: actor }) => {
          await delay();
          const session = (db.imports ?? []).find((s) => s.id === params.importId);
          if (!session) return fail(404, "NOT_FOUND", "This import does not exist");
          if (session.status === "confirmed") return ok(view(session, false));
          if (session.status === "cancelled") return fail(409, "IMPORT_EXPIRED", "This import was cancelled. Upload the file again");
          if (Date.parse(session.expiresAt) <= Date.now()) return fail(409, "IMPORT_EXPIRED", "This import expired. Upload the file again");

          // Re-check every valid row against the data as it is now (UC-29 A8).
          const valid = session.rows.filter((r) => r.status === "valid");
          const records = valid.map((r) => recordOfRow(session, r));
          const cfgNow = ensureConfig(db);
          const again =
            session.resource === "users" ? validateUsers(records, db, actor.id)
            : session.resource === "user-role" ? validateUserRole(records, db, actor.id)
            : session.resource === "activity-categories" ? validateCategories(records, cfgNow)
            : validateCriteria(records, cfgNow);
          const changed = again.map((r, i) => ({ r, row: valid[i] })).filter((x) => x.r.status !== "valid").map((x) => x.row.rowNumber);
          if (changed.length > 0) return fail(409, "IMPORT_EXPIRED", `The data changed since validation (rows ${changed.join(", ")}). Upload the file again`);

          if (session.resource === "user-role") {
            const lost = lostCodes(db, (draft) => {
              for (const row of valid.filter((r) => r.action === "update")) {
                const user = draft.users.find((u) => u.id === idOf(String(row.proposedValues.userId)))!;
                user.role = row.proposedValues.role as RoleCode;
                (draft.userPermissions ??= {})[user.id] = [...defaultCodes(draft, user.role)];
              }
            });
            if (lost.length > 0) return lastHolder(lost);
          }

          const credentials: { rowNumber: number; userId: string; email: string; temporaryPassword: string }[] = [];
          const outcome = updateDb((d) => {
            const target = (d.imports ?? []).find((s) => s.id === params.importId)!;
            let created = 0;
            let updated = 0;
            for (const row of valid) {
              const p = row.proposedValues;
              if (session.resource === "users") {
                const role = p.role as RoleCode;
                const fullName = String(p.fullName);
                const studentNumber = typeof p.studentNumber === "string" ? p.studentNumber : null;
                const temporaryPassword = generateTemporaryPassword({ fullName, role, studentNumber });
                const id = role === "student" ? studentNumber! : `user-${String(d.nextUserSeq).padStart(3, "0")}`;
                if (role !== "student") d.nextUserSeq += 1;
                d.users.push({
                  id, email: String(p.email).toLowerCase(), fullName, phoneNumber: typeof p.phoneNumber === "string" ? p.phoneNumber : null, role, status: "active",
                  studentNumber, facultyId: typeof p.facultyId === "string" ? p.facultyId : null, passwordPlain: temporaryPassword, mustChangePassword: true,
                  avatarUrl: null, version: 1, createdAt: new Date().toISOString(),
                });
                (d.userPermissions ??= {})[id] = [...defaultCodes(d, role)];
                credentials.push({ rowNumber: row.rowNumber, userId: id, email: String(p.email), temporaryPassword });
                pushAudit(d, { actorId: actor.id, action: "user.create", entityType: "User", entityId: id, reason: `import ${target.id}`, after: { id, email: String(p.email), role } });
                created += 1;
              } else if (session.resource === "activity-categories") {
                const cfg = ensureConfig(d);
                const existing = cfg.categories.find((c) => c.name.trim().toLowerCase() === String(p.name).toLowerCase());
                if (existing) {
                  existing.description = typeof p.description === "string" ? p.description : existing.description;
                  existing.active = p.isActive !== false;
                  existing.version += 1;
                  updated += 1;
                } else {
                  cfg.seq += 1;
                  cfg.categories.push({ id: String(cfg.seq), name: String(p.name), description: typeof p.description === "string" ? p.description : "", active: p.isActive !== false, version: 1 });
                  created += 1;
                }
                pushAudit(d, { actorId: actor.id, action: existing ? "category.update" : "category.create", entityType: "ActivityCategory", entityId: existing?.id ?? String(cfg.seq), reason: `import ${target.id}`, after: { name: String(p.name) } });
              } else if (session.resource === "score-criteria") {
                const cfg = ensureConfig(d);
                let criterion = cfg.criteria.find((c) => c.code.toLowerCase() === String(p.code).toLowerCase());
                const isNew = criterion === undefined;
                if (!criterion) {
                  cfg.seq += 1;
                  criterion = { id: String(cfg.seq), code: String(p.code), name: String(p.name), description: typeof p.description === "string" ? p.description : "", active: true, version: 1 };
                  cfg.criteria.push(criterion);
                  pushAudit(d, { actorId: actor.id, action: "criterion.create", entityType: "ScoreCriterion", entityId: criterion.id, reason: `import ${target.id}`, after: { code: criterion.code, name: criterion.name } });
                }
                const q = p.policy as { semesterId: string; activationAt: string; weight: number; minPoints: number; maxPoints: number; semesterCap: number } | null;
                if (q) {
                  cfg.seq += 1;
                  cfg.versions.push({ id: String(cfg.seq), criterionId: criterion.id, semesterId: q.semesterId, activationAt: new Date(q.activationAt).toISOString(), activatedAt: null, weight: q.weight, minPoints: q.minPoints, maxPoints: q.maxPoints, semesterCap: q.semesterCap, version: 1 });
                  pushAudit(d, { actorId: actor.id, action: "policy.create", entityType: "ScoringPolicyVersion", entityId: String(cfg.seq), reason: `import ${target.id}`, after: { criterionId: criterion.id, ...q } });
                }
                if (isNew) created += 1;
                else updated += 1;
              } else if (row.action === "update") {
                const user = d.users.find((u) => u.id === idOf(String(p.userId)))!;
                const before = { role: user.role };
                user.role = p.role as RoleCode;
                (d.userPermissions ??= {})[user.id] = [...defaultCodes(d, user.role)];
                user.version += 1;
                pushAudit(d, { actorId: actor.id, action: "user.role.update", entityType: "User", entityId: user.id, reason: `import ${target.id}`, before, after: { role: user.role } });
                updated += 1;
              }
            }
            target.status = "confirmed";
            target.result = { created, updated, skipped: target.rows.length - created - updated };
            pushAudit(d, { actorId: actor.id, action: "import.confirm", entityType: "ImportSession", entityId: target.id, reason: `Confirmed import of ${target.fileName}`, after: { resource: target.resource, ...target.result } });
            return target;
          });
          return ok(view(outcome, true, credentials));
        },
        { requireRole: "administrator" },
      ),
    ),
  ),

  /** POST /admin/users/{userId}/temporary-password: a new temporary password, shown once (recovery after a lost confirm response). */
  http.post(
    apiUrl("/admin/users/:userId/temporary-password"),
    withFailureSwitch(
      "reissuePassword",
      withAuth(
        async ({ request, params }, { db, user: actor }) => {
          await delay();
          let body: Record<string, unknown> = {};
          try {
            body = (await request.json()) as Record<string, unknown>;
          } catch {
            body = {};
          }
          const reason = typeof body.reason === "string" ? body.reason.trim() : "";
          if (!reason) return fail(400, "VALIDATION_FAILED", "Validation failed", [err("reason", "REQUIRED", "Enter the reason for this change")]);
          const user = db.users.find((u) => u.id === params.userId);
          if (!user) return fail(404, "NOT_FOUND", "This account does not exist");
          if (user.role === "administrator" && user.id !== actor.id && !holds(db, actor, ADMINISTRATORS_MANAGE)) return administratorsManageRequired();
          if (user.status !== "active") return fail(409, "INVALID_STATE", "This account is disabled. Enable it first");
          const temporaryPassword = generateTemporaryPassword({ fullName: user.fullName, role: user.role ?? "student", studentNumber: user.studentNumber });
          updateDb((d) => {
            const target = d.users.find((u) => u.id === params.userId)!;
            target.passwordPlain = temporaryPassword;
            target.mustChangePassword = true;
            target.version += 1;
            pushAudit(d, { actorId: actor.id, action: "user.password.reissue", entityType: "User", entityId: target.id, reason });
          });
          return ok({ temporaryPassword });
        },
        { requireRole: "administrator" },
      ),
    ),
  ),
];

/** Kept for tests that need the current sessions. */
export const mockImports = () => readDb().imports ?? [];
