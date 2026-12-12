import { http } from "msw";
import { pushAudit } from "@/mocks/db/admin";
import { ensureConfig, policyStatusOf } from "@/mocks/db/config";
import { readDb, updateDb } from "@/mocks/db/store";
import type { MockConfig } from "@/mocks/db/types";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import { apiUrl } from "@/mocks/utils/shape";
import { withAuth, withFailureSwitch } from "@/mocks/handlers/guards";

/**
 * UC-30 System Configuration (specs/006-system-admin): categories, criteria and scoring policy versions. The same rules as
 * the server: names and codes are unique, a used category cannot be deactivated, a policy version is only created as a draft
 * and activated (never edited), history and awards never change, every change is audited, If-Match is honoured.
 */

type FieldError = { field: string; code?: string; message: string };
const err = (field: string, code: string, message: string): FieldError => ({ field, code, message });

type Cfg = MockConfig;
const ifMatchOf = (request: Request): number | null => {
  const match = request.headers.get("If-Match")?.match(/^(?:W\/)?"?(\d+)"?$/);
  return match ? Number(match[1]) : null;
};
const readBody = async (request: Request): Promise<Record<string, unknown>> => {
  try {
    const body = await request.json();
    return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const reasonOf = (body: Record<string, unknown>) => (typeof body.reason === "string" ? body.reason.trim() : "");
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const stale = (what: string, current: unknown, version: number) =>
  Response.json({ success: false, code: "PRECONDITION_FAILED", message: `The ${what} was changed by someone else, review the latest values`, current }, { status: 412, headers: { ETag: `"${version}"` } });

function categoryView(cfg: Cfg, c: Cfg["categories"][number]) {
  return { id: c.id, name: c.name, description: c.description, isActive: c.active, activityCount: cfg.activitiesByCategory[c.id] ?? 0, version: c.version };
}

function versionView(cfg: Cfg, v: Cfg["versions"][number]) {
  return {
    id: v.id, criterionId: v.criterionId, semesterId: v.semesterId, activationAt: new Date(v.activationAt).toISOString(), weight: v.weight, minPoints: v.minPoints,
    maxPoints: v.maxPoints, semesterCap: v.semesterCap, isUsed: cfg.usedVersions.includes(v.id), status: policyStatusOf(v, cfg.versions), version: v.version,
  };
}

function criterionView(cfg: Cfg, c: Cfg["criteria"][number]) {
  return {
    id: c.id, code: c.code, name: c.name, description: c.description, isActive: c.active,
    policyVersions: cfg.versions.filter((v) => v.criterionId === c.id).map((v) => versionView(cfg, v)),
    awardCount: cfg.awardsByCriterion[c.id] ?? 0, version: c.version,
  };
}

const flag = (request: Request) => new URL(request.url).searchParams.get("includeInactive");

function inactiveFlag(request: Request): boolean | Response {
  const raw = flag(request);
  if (raw === null) return false;
  if (raw !== "true" && raw !== "false") return fail(400, "VALIDATION_FAILED", "Validation failed", [err("includeInactive", "INVALID_TYPE", "Use true or false")]);
  return raw === "true";
}

const guarded = (op: Parameters<typeof withFailureSwitch>[0], resolver: Parameters<typeof withAuth>[0]) =>
  withFailureSwitch(op, withAuth(resolver, { requireRole: "administrator" }));

export const adminConfigHandlers = [
  http.get(apiUrl("/admin/activity-categories"), guarded("manageConfig", async ({ request }) => {
    await delay();
    const inactive = inactiveFlag(request);
    if (inactive instanceof Response) return inactive;
    const cfg = ensureConfig(readDb());
    return ok(cfg.categories.filter((c) => inactive || c.active).map((c) => categoryView(cfg, c)));
  })),

  http.post(apiUrl("/admin/activity-categories"), guarded("manageConfig", async ({ request }, { user: actor }) => {
    await delay();
    const body = await readBody(request);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const errors: FieldError[] = [];
    if (!name) errors.push(err("name", "REQUIRED", "Enter the category name"));
    else if (name.length > 100) errors.push(err("name", "TOO_LONG", "Use at most 100 characters"));
    if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
    const created = updateDb((db) => {
      const cfg = ensureConfig(db);
      if (cfg.categories.some((c) => sameName(c.name, name))) return null;
      cfg.seq += 1;
      const row = { id: String(cfg.seq), name, description: typeof body.description === "string" ? body.description.trim() : "", active: true, version: 1 };
      cfg.categories.push(row);
      pushAudit(db, { actorId: actor.id, action: "category.create", entityType: "ActivityCategory", entityId: row.id, reason: reasonOf(body), after: { name: row.name, description: row.description } });
      return categoryView(cfg, row);
    });
    if (!created) return fail(409, "DUPLICATE_VALUE", "A category with this name already exists", [err("name", "DUPLICATE_VALUE", "Already used")]);
    return ok(created, 201, { ETag: '"1"' });
  })),

  http.patch(apiUrl("/admin/activity-categories/:categoryId"), guarded("manageConfig", async ({ request, params }, { user: actor }) => {
    await delay();
    const body = await readBody(request);
    const errors: FieldError[] = [];
    if (body.name !== undefined && (typeof body.name !== "string" || !body.name.trim())) errors.push(err("name", "REQUIRED", "Enter the category name"));
    if (typeof body.name === "string" && body.name.trim().length > 100) errors.push(err("name", "TOO_LONG", "Use at most 100 characters"));
    if (body.name === undefined && body.description === undefined && body.isActive === undefined) errors.push(err("body", "NO_CHANGE", "Send at least one field to change"));
    if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
    const wanted = ifMatchOf(request);
    const result = updateDb((db) => {
      const cfg = ensureConfig(db);
      const c = cfg.categories.find((x) => x.id === params.categoryId);
      if (!c) return { kind: "not_found" as const };
      if (wanted !== null && wanted !== c.version) return { kind: "stale" as const, view: categoryView(cfg, c), version: c.version };
      const name = typeof body.name === "string" ? body.name.trim() : undefined;
      if (name !== undefined && cfg.categories.some((o) => o.id !== c.id && sameName(o.name, name))) return { kind: "duplicate" as const };
      const used = cfg.activitiesByCategory[c.id] ?? 0;
      if (body.isActive === false && c.active && used > 0) return { kind: "in_use" as const, used };
      const before = { name: c.name, description: c.description, isActive: c.active };
      if (name !== undefined) c.name = name;
      if (typeof body.description === "string") c.description = body.description.trim();
      if (typeof body.isActive === "boolean") c.active = body.isActive;
      c.version += 1;
      pushAudit(db, { actorId: actor.id, action: "category.update", entityType: "ActivityCategory", entityId: c.id, reason: reasonOf(body), before, after: { name: c.name, description: c.description, isActive: c.active } });
      return { kind: "ok" as const, view: categoryView(cfg, c) };
    });
    if (result.kind === "not_found") return fail(404, "NOT_FOUND", "This category does not exist");
    if (result.kind === "stale") return stale("category", result.view, result.version);
    if (result.kind === "duplicate") return fail(409, "DUPLICATE_VALUE", "A category with this name already exists", [err("name", "DUPLICATE_VALUE", "Already used")]);
    if (result.kind === "in_use") return fail(409, "CATEGORY_IN_USE", `Activities use this category (${result.used}), so it cannot be removed`);
    return ok(result.view, 200, { ETag: `"${result.view.version}"` });
  })),

  http.delete(apiUrl("/admin/activity-categories/:categoryId"), guarded("manageConfig", async ({ request, params }, { user: actor }) => {
    await delay();
    const wanted = ifMatchOf(request);
    const result = updateDb((db) => {
      const cfg = ensureConfig(db);
      const c = cfg.categories.find((x) => x.id === params.categoryId);
      if (!c) return { kind: "not_found" as const };
      if (wanted !== null && wanted !== c.version) return { kind: "stale" as const, view: categoryView(cfg, c), version: c.version };
      const used = cfg.activitiesByCategory[c.id] ?? 0;
      if (used > 0) return { kind: "in_use" as const, used };
      c.active = false;
      c.version += 1;
      pushAudit(db, { actorId: actor.id, action: "category.deactivate", entityType: "ActivityCategory", entityId: c.id, before: { isActive: true }, after: { isActive: false } });
      return { kind: "ok" as const };
    });
    if (result.kind === "not_found") return fail(404, "NOT_FOUND", "This category does not exist");
    if (result.kind === "stale") return stale("category", result.view, result.version);
    if (result.kind === "in_use") return fail(409, "CATEGORY_IN_USE", `Activities use this category (${result.used}), so it cannot be removed`);
    return Response.json({ success: true, message: "Category deactivated" });
  })),

  http.get(apiUrl("/admin/score-criteria"), guarded("manageConfig", async ({ request }) => {
    await delay();
    const inactive = inactiveFlag(request);
    if (inactive instanceof Response) return inactive;
    const cfg = ensureConfig(readDb());
    return ok(cfg.criteria.filter((c) => inactive || c.active).map((c) => criterionView(cfg, c)));
  })),

  http.post(apiUrl("/admin/score-criteria"), guarded("manageConfig", async ({ request }, { user: actor }) => {
    await delay();
    const body = await readBody(request);
    const code = typeof body.code === "string" ? body.code.trim() : "";
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const errors: FieldError[] = [];
    if (!code) errors.push(err("code", "REQUIRED", "Enter the criterion code"));
    else if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/.test(code)) errors.push(err("code", "INVALID_FORMAT", "Use letters, digits, dots, dashes and underscores (up to 50)"));
    if (!name) errors.push(err("name", "REQUIRED", "Enter the criterion name"));
    if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
    const created = updateDb((db) => {
      const cfg = ensureConfig(db);
      if (cfg.criteria.some((c) => c.code.toLowerCase() === code.toLowerCase())) return null;
      cfg.seq += 1;
      const row = { id: String(cfg.seq), code, name, description: typeof body.description === "string" ? body.description.trim() : "", active: true, version: 1 };
      cfg.criteria.push(row);
      pushAudit(db, { actorId: actor.id, action: "criterion.create", entityType: "ScoreCriterion", entityId: row.id, reason: reasonOf(body), after: { code, name } });
      return criterionView(cfg, row);
    });
    if (!created) return fail(409, "DUPLICATE_VALUE", "A criterion with this code already exists", [err("code", "DUPLICATE_VALUE", "Already used")]);
    return ok(created, 201, { ETag: '"1"' });
  })),

  http.get(apiUrl("/admin/score-criteria/:criteriaId"), guarded("manageConfig", async ({ params }) => {
    await delay();
    const cfg = ensureConfig(readDb());
    const c = cfg.criteria.find((x) => x.id === params.criteriaId);
    return c ? ok(criterionView(cfg, c), 200, { ETag: `"${c.version}"` }) : fail(404, "NOT_FOUND", "This criterion does not exist");
  })),

  http.patch(apiUrl("/admin/score-criteria/:criteriaId"), guarded("manageConfig", async ({ request, params }, { user: actor }) => {
    await delay();
    const body = await readBody(request);
    if (body.name === undefined && body.description === undefined && body.isActive === undefined) {
      return fail(400, "VALIDATION_FAILED", "Validation failed", [err("body", "NO_CHANGE", "Send at least one field to change")]);
    }
    const wanted = ifMatchOf(request);
    const result = updateDb((db) => {
      const cfg = ensureConfig(db);
      const c = cfg.criteria.find((x) => x.id === params.criteriaId);
      if (!c) return { kind: "not_found" as const };
      if (wanted !== null && wanted !== c.version) return { kind: "stale" as const, view: criterionView(cfg, c), version: c.version };
      const before = { name: c.name, description: c.description, isActive: c.active };
      if (typeof body.name === "string" && body.name.trim()) c.name = body.name.trim();
      if (typeof body.description === "string") c.description = body.description.trim();
      if (typeof body.isActive === "boolean") c.active = body.isActive;
      c.version += 1;
      pushAudit(db, { actorId: actor.id, action: "criterion.update", entityType: "ScoreCriterion", entityId: c.id, reason: reasonOf(body), before, after: { name: c.name, description: c.description, isActive: c.active } });
      return { kind: "ok" as const, view: criterionView(cfg, c) };
    });
    if (result.kind === "not_found") return fail(404, "NOT_FOUND", "This criterion does not exist");
    if (result.kind === "stale") return stale("criterion", result.view, result.version);
    return ok(result.view, 200, { ETag: `"${result.view.version}"` });
  })),

  http.delete(apiUrl("/admin/score-criteria/:criteriaId"), guarded("manageConfig", async ({ request, params }, { user: actor }) => {
    await delay();
    const wanted = ifMatchOf(request);
    const result = updateDb((db) => {
      const cfg = ensureConfig(db);
      const c = cfg.criteria.find((x) => x.id === params.criteriaId);
      if (!c) return { kind: "not_found" as const };
      if (wanted !== null && wanted !== c.version) return { kind: "stale" as const, view: criterionView(cfg, c), version: c.version };
      c.active = false;
      c.version += 1;
      pushAudit(db, { actorId: actor.id, action: "criterion.deactivate", entityType: "ScoreCriterion", entityId: c.id, before: { isActive: true }, after: { isActive: false } });
      return { kind: "ok" as const };
    });
    if (result.kind === "not_found") return fail(404, "NOT_FOUND", "This criterion does not exist");
    if (result.kind === "stale") return stale("criterion", result.view, result.version);
    return Response.json({ success: true, message: "Criterion deactivated" });
  })),

  http.get(apiUrl("/admin/score-criteria/:criteriaId/policy-versions"), guarded("manageConfig", async ({ params }) => {
    await delay();
    const cfg = ensureConfig(readDb());
    if (!cfg.criteria.some((c) => c.id === params.criteriaId)) return fail(404, "NOT_FOUND", "This criterion does not exist");
    return ok(cfg.versions.filter((v) => v.criterionId === params.criteriaId).map((v) => versionView(cfg, v)));
  })),

  http.post(apiUrl("/admin/score-criteria/:criteriaId/policy-versions"), guarded("manageConfig", async ({ request, params }, { user: actor }) => {
    await delay();
    const body = await readBody(request);
    const errors: FieldError[] = [];
    const semesterId = typeof body.semesterId === "string" ? body.semesterId.trim() : "";
    if (!semesterId) errors.push(err("semesterId", "REQUIRED", "Choose the semester the rule starts in"));
    const at = typeof body.activationAt === "string" ? new Date(body.activationAt) : null;
    if (!at || Number.isNaN(at.getTime())) errors.push(err("activationAt", "INVALID_FORMAT", "Enter the date and time the rule takes effect"));
    const num: Record<string, number> = {};
    for (const f of ["weight", "minPoints", "maxPoints", "semesterCap"]) {
      const v = body[f];
      if (v === undefined) errors.push(err(f, "REQUIRED", "Enter a number"));
      else if (typeof v !== "number" || !Number.isFinite(v) || v < 0) errors.push(err(f, "INVALID_VALUE", "Use a number that is zero or more"));
      else num[f] = v;
    }
    if (errors.length === 0 && num.minPoints > num.maxPoints) errors.push(err("minPoints", "RANGE_CONFLICT", "The minimum must not be above the maximum"));
    if (errors.length > 0) return fail(400, "VALIDATION_FAILED", "Validation failed", errors);
    const result = updateDb((db) => {
      const cfg = ensureConfig(db);
      if (!cfg.criteria.some((c) => c.id === params.criteriaId)) return { kind: "not_found" as const };
      if (!cfg.semesterIds.includes(semesterId)) return { kind: "unknown_semester" as const };
      const same = cfg.versions.find((v) => v.criterionId === params.criteriaId && v.semesterId === semesterId && Date.parse(v.activationAt) === at!.getTime());
      if (same) return { kind: "duplicate" as const, used: cfg.usedVersions.includes(same.id) };
      cfg.seq += 1;
      const row = { id: String(cfg.seq), criterionId: String(params.criteriaId), semesterId, activationAt: at!.toISOString(), activatedAt: null, weight: num.weight, minPoints: num.minPoints, maxPoints: num.maxPoints, semesterCap: num.semesterCap, version: 1 };
      cfg.versions.push(row);
      pushAudit(db, { actorId: actor.id, action: "policy.create", entityType: "ScoringPolicyVersion", entityId: row.id, reason: reasonOf(body), after: { criterionId: row.criterionId, semesterId, activationAt: row.activationAt, ...num } });
      return { kind: "ok" as const, view: versionView(cfg, row) };
    });
    if (result.kind === "not_found") return fail(404, "NOT_FOUND", "This criterion does not exist");
    if (result.kind === "unknown_semester") return fail(400, "VALIDATION_FAILED", "Validation failed", [err("semesterId", "UNKNOWN_SEMESTER", "This semester does not exist")]);
    if (result.kind === "duplicate") {
      return result.used
        ? fail(409, "POLICY_VERSION_IMMUTABLE", "A version with this time is already used by awards and cannot be changed")
        : fail(409, "DUPLICATE_VALUE", "A version for this criterion, semester and time already exists", [err("activationAt", "DUPLICATE_VALUE", "Already used")]);
    }
    return ok(result.view, 201, { ETag: '"1"' });
  })),

  http.post(apiUrl("/admin/score-criteria/:criteriaId/policy-versions/:versionId/preview"), guarded("manageConfig", async ({ params }) => {
    await delay();
    const cfg = ensureConfig(readDb());
    const v = cfg.versions.find((x) => x.id === params.versionId && x.criterionId === params.criteriaId);
    if (!v) return fail(404, "NOT_FOUND", "This version does not exist");
    const current = cfg.versions.filter((o) => o.id !== v.id && o.criterionId === v.criterionId && o.semesterId === v.semesterId).map((o) => versionView(cfg, o)).find((o) => o.status === "active") ?? null;
    const warnings = Date.parse(v.activationAt) <= Date.now() ? ["This version takes effect immediately. Awards already made keep the version they were made under."] : [];
    return ok({ versionId: v.id, criterionId: v.criterionId, affectedSemesters: [v.semesterId], currentVersion: current, proposedVersion: versionView(cfg, v), affectedActivityCount: 0, existingAwardCount: cfg.awardsByCriterion[v.criterionId] ?? 0, warnings });
  })),

  http.post(apiUrl("/admin/score-criteria/:criteriaId/policy-versions/:versionId/activate"), guarded("manageConfig", async ({ request, params }, { user: actor }) => {
    await delay();
    const body = await readBody(request);
    const wanted = ifMatchOf(request);
    const result = updateDb((db) => {
      const cfg = ensureConfig(db);
      const v = cfg.versions.find((x) => x.id === params.versionId && x.criterionId === params.criteriaId);
      if (!v) return { kind: "not_found" as const };
      if (wanted !== null && wanted !== v.version) return { kind: "stale" as const, view: versionView(cfg, v), version: v.version };
      if (v.activatedAt !== null) return { kind: "invalid_state" as const };
      v.activatedAt = new Date().toISOString();
      v.version += 1;
      const view = versionView(cfg, v);
      pushAudit(db, { actorId: actor.id, action: "policy.activate", entityType: "ScoringPolicyVersion", entityId: v.id, reason: reasonOf(body), before: { status: "draft" }, after: { status: view.status } });
      return { kind: "ok" as const, view };
    });
    if (result.kind === "not_found") return fail(404, "NOT_FOUND", "This version does not exist");
    if (result.kind === "stale") return stale("version", result.view, result.version);
    if (result.kind === "invalid_state") return fail(409, "INVALID_STATE", "This version was already activated");
    return ok(result.view, 200, { ETag: `"${result.view.version}"` });
  })),
];
