import { http } from "msw";
import { recordChange } from "@/mocks/db/activity-history";
import { textToDoc } from "@/mocks/utils/rich-document";
import { MOCK_ORGANIZATIONS, MOCK_SEMESTERS } from "@/mocks/db/lookups";
import { ensureManager, scopeOf, type MockActivity, type MockManager } from "@/mocks/db/manager-activities";
import { writeDb } from "@/mocks/db/store";
import type { MockDb } from "@/mocks/db/types";
import { withAuth, withFailureSwitch, type AuthContext } from "@/mocks/handlers/guards";
import { computeCancellationDeadline } from "@/mocks/utils/activity-rules";
import { ACTIVITY_COLUMNS, validateActivityRows, type ImportRowOut } from "@/mocks/utils/activity-import-rules";
import { parseCsv } from "@/mocks/utils/csv";
import { fail, ok } from "@/mocks/utils/envelope";
import { delay } from "@/mocks/utils/latency";
import { apiUrl } from "@/mocks/utils/shape";

/**
 * The manager's activity import (spec 007, UC-18 A11, D-013 to D-015) in the mock: the same two steps, rules, codes and statuses as the
 * server. A session is only visible to the manager who created it. The mock reads CSV only (XLSX is verified by the server tests).
 */

export interface MockManagerImport {
  id: string;
  status: "validated" | "confirmed" | "cancelled";
  fileName: string;
  rows: ImportRowOut[];
  createdBy: string;
  result: { created: number; skipped: number } | null;
  expiresAt: number;
}

const TTL_MS = 60 * 60 * 1000;
const CATEGORY_IDS = ["1", "2"];

const guarded = (resolver: Parameters<typeof withAuth>[0]) => withFailureSwitch("importActivities", withAuth(resolver, { requireRole: "manager" }));
const problem = (field: string, code: string, message: string) => [{ field, code, message }];

const importsOf = (m: MockManager): MockManagerImport[] => ((m as MockManager & { imports?: MockManagerImport[] }).imports ??= []);

const EXAMPLE = ["Open Day", "1", "1", "neither", "20261", "", "20261", "2026-12-01 08:00", "2026-12-10 08:00", "30", "false", "2026-12-15 09:00", "2026-12-15 12:00", "offline", "Hall A", "", "Campus open day", "2024;2025", "", ""];

function view(s: MockManagerImport) {
  const expired = s.status === "validated" && Date.now() >= s.expiresAt;
  const valid = s.rows.filter((r) => r.status === "valid").length;
  return {
    id: s.id, status: expired ? "expired" : s.status, fileName: s.fileName, totalRows: s.rows.length, validRows: valid, invalidRows: s.rows.length - valid,
    rows: s.rows, result: s.result,
  };
}

function lookups(db: MockDb, m: MockManager, userId: string) {
  return {
    memberOrganizationIds: scopeOf(m, userId).organizationIds,
    organizationIds: MOCK_ORGANIZATIONS.map((o) => o.id), categoryIds: CATEGORY_IDS, facultyIds: db.faculties.map((f) => f.id),
    semesters: MOCK_SEMESTERS.map((s) => ({ id: s.id, startsAt: s.startDate })),
  };
}

export const managerImportHandlers = [
  http.post(apiUrl("/manager/imports"), guarded(async ({ request }, { db, user }: AuthContext) => {
    await delay();
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return fail(400, "VALIDATION_FAILED", "Validation failed", problem("file", "INVALID", "Send the file as multipart/form-data"));
    }
    const resource = String(form.get("resource") ?? "").trim();
    const file = form.get("file");
    if (!resource) return fail(400, "VALIDATION_FAILED", "Validation failed", problem("resource", "REQUIRED", "Choose what to import"));
    if (!(file instanceof Blob) || !(file as File).name) return fail(400, "VALIDATION_FAILED", "Validation failed", problem("file", "REQUIRED", "Choose a CSV file"));
    if (resource !== "activities") return fail(400, "VALIDATION_FAILED", "Validation failed", problem("resource", "INVALID_VALUE", "Use activities"));
    const name = (file as File).name;
    if (!name.toLowerCase().endsWith(".csv")) return fail(400, "UNSUPPORTED_FILE", "The mock accepts .csv files only. Upload a .csv file");
    if (file.size === 0) return fail(400, "UNSUPPORTED_FILE", "The file is empty");
    const table = parseCsv(await file.text());
    if (!table || table.length === 0) return fail(400, "UNSUPPORTED_FILE", "The CSV file could not be read");
    const headers = table[0]!.map((h) => h.trim().toLowerCase());
    if (!["title", "organizationid"].every((h) => headers.includes(h))) return fail(400, "UNSUPPORTED_FILE", "The file needs these columns: title, organizationid. Download the template for the full list.");
    const records = table.slice(1).map((cells) => Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? ""])));
    if (records.length > 5000) return fail(400, "UNSUPPORTED_FILE", "The file has more than 5000 rows");
    const m = ensureManager(db);
    const rows = validateActivityRows(records, lookups(db, m, user.id));
    const list = importsOf(m);
    const created: MockManagerImport = { id: `import-${String(list.length + 1).padStart(3, "0")}`, status: "validated", fileName: name, rows, createdBy: user.id, result: null, expiresAt: Date.now() + TTL_MS };
    list.push(created);
    writeDb(db);
    return ok(view(created), 201);
  })),

  http.get(apiUrl("/manager/imports/templates/activities"), guarded(async () => {
    await delay();
    return new Response(`﻿${ACTIVITY_COLUMNS.join(",")}\r\n${EXAMPLE.join(",")}\r\n`, {
      status: 200,
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="activity-import-template.csv"', "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
    });
  })),

  http.get(apiUrl("/manager/imports/:importId"), guarded(async ({ params }, { db, user }: AuthContext) => {
    await delay();
    const s = importsOf(ensureManager(db)).find((x) => x.id === params.importId && x.createdBy === user.id);
    return s ? ok(view(s)) : fail(404, "NOT_FOUND", "This import does not exist");
  })),

  http.delete(apiUrl("/manager/imports/:importId"), guarded(async ({ params }, { db, user }: AuthContext) => {
    await delay();
    const s = importsOf(ensureManager(db)).find((x) => x.id === params.importId && x.createdBy === user.id);
    if (!s) return fail(404, "NOT_FOUND", "This import does not exist");
    if (s.status === "confirmed") return fail(409, "INVALID_STATE", "This import was already confirmed and cannot be cancelled");
    s.status = "cancelled";
    writeDb(db);
    return new Response(JSON.stringify({ success: true, message: "Import cancelled. Nothing was created." }), { status: 200, headers: { "Content-Type": "application/json" } });
  })),

  http.post(apiUrl("/manager/imports/:importId/confirm"), guarded(async ({ params }, { db, user }: AuthContext) => {
    await delay();
    const m = ensureManager(db);
    const s = importsOf(m).find((x) => x.id === params.importId && x.createdBy === user.id);
    if (!s) return fail(404, "NOT_FOUND", "This import does not exist");
    if (s.status === "confirmed") return fail(409, "ALREADY_CONFIRMED", "This import was already confirmed; nothing more was created");
    if (s.status === "cancelled" || Date.now() >= s.expiresAt) return fail(409, "IMPORT_EXPIRED", "This import was cancelled or its review time ran out; upload the file again");
    const look = lookups(db, m, user.id);
    let created = 0;
    for (const row of s.rows) {
      if (row.status !== "valid") continue;
      const d = row.proposedValues as Record<string, unknown> & { sessions?: { startsAt: string; endsAt: string; accessMode: string; location: string | null; accessLink: string | null }[] };
      const stillOk = look.memberOrganizationIds.includes(String(d.organizationId)) && (!d.categoryId || look.categoryIds.includes(String(d.categoryId)));
      if (!stillOk) continue;
      m.seq += 1;
      const id = `ACT-NEW-${m.seq}`;
      const elig = (d.eligibility ?? { enrollmentYears: [], facultyIds: [] }) as { enrollmentYears: number[]; facultyIds: string[] };
      const activity: MockActivity = {
        activityId: id, title: String(d.title), description: (d.description as string | null) ?? null, descriptionDoc: d.description ? textToDoc(String(d.description)) : null, status: "draft", organizationId: String(d.organizationId),
        categoryId: (d.categoryId as string | null) ?? null, topic: (d.topic as MockActivity["topic"]) ?? "neither", semesterId: (d.semesterId as string | null) ?? null,
        secondSemesterId: (d.secondSemesterId as string | null) ?? null, scoringSemesterId: (d.scoringSemesterId as string | null) ?? null, eligibility: elig,
        registrationOpensAt: (d.registrationOpensAt as string | null) ?? null, registrationClosesAt: (d.registrationClosesAt as string | null) ?? null,
        cancellationDeadline: computeCancellationDeadline(d.sessions ?? []), waitlistEnabled: d.waitlistEnabled === true, capacity: (d.capacity as number | null) ?? null,
        minAttendedSessions: (d.minAttendedSessions as number | null) ?? null,
        sessions: (d.sessions ?? []).map((x, i) => ({ sessionId: `s-${id}-${i + 1}`, startsAt: x.startsAt, endsAt: x.endsAt, accessMode: x.accessMode as "online" | "offline" | "hybrid", location: x.location, accessLink: x.accessLink, capacity: null })),
        version: 1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), wasPublished: false, createdBy: user.id,
      };
      m.activities.push(activity);
      m.links.push(`${user.id}|${id}`);
      recordChange(db, { actorId: user.id, activityId: id, action: "activity.import_create", reason: "Imported from a file", after: { title: activity.title, status: "draft" } });
      created += 1;
    }
    s.status = "confirmed";
    s.result = { created, skipped: s.rows.length - created };
    writeDb(db);
    return ok(view(s));
  })),
];
