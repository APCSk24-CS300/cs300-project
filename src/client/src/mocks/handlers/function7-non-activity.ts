import { http } from "msw";
import { policyEvidenceHandlers } from "./function7-policy-evidence";
import { z } from "zod";
import { withAuth } from "@/mocks/handlers/guards";
import { mockPage } from "@/mocks/handlers/function7-attendance";
import { parseCsv } from "@/mocks/utils/csv";
import { fail, ok } from "@/mocks/utils/envelope";
import { apiUrl, permissionsOf } from "@/mocks/utils/shape";
import type { components } from "@/types/openapi.gen";

type Schema = components["schemas"];
type Row = Schema["CountPreviewRow"];
type Input = Omit<Schema["CountProposal"]["rows"][number], "occurrenceCount"> & { occurrenceCount: number | null };
type Preview = {
  data: Omit<Schema["CountPreview"], "rows" | "counts">;
  actor: string;
  inputs: Input[];
  reviewed: Row[];
  excluded: Set<number>;
  versions: Map<string, number>;
  receipt?: { fingerprint: string; data: Schema["CountReceipt"] };
};

const faculty = { facultyId: "120", name: "Information Technology" } satisfies Schema["Function7FacultyRef"];
const semesters = [
  { semesterId: "20261", academicYear: "2026-2027", name: "1", startsOn: "2026-09-01", endsOn: "2027-01-15" },
  { semesterId: "20252", academicYear: "2025-2026", name: "2", startsOn: "2026-02-01", endsOn: "2026-06-30" },
  { semesterId: "20251", academicYear: "2025-2026", name: "1", startsOn: "2025-09-01", endsOn: "2026-01-15" },
] satisfies Schema["Function7SemesterRef"][];
const criteria: Record<string, Schema["PolicyChoice"][]> = {
  "20261": [
    { criterionId: "SERVICE", code: "SERVICE", label: "Community service", policyVersionId: "demo-20261", pointsPerOccurrence: "2.5" },
    { criterionId: "CONDUCT", code: "CONDUCT", label: "Conduct deduction", policyVersionId: "demo-20261", pointsPerOccurrence: "-1.25", maximumOccurrenceCount: 20 },
  ],
  "20252": [
    { criterionId: "SERVICE", code: "SERVICE", label: "Community service", policyVersionId: "demo-20252", pointsPerOccurrence: "1.25" },
  ],
};
// Deliberately separate from activity office scope and from the production student/faculty data.
const assignments = new Map([["user-002", faculty.facultyId]]);
const currentMembership = new Map([["23127001", "120"], ["23127003", "110"], ["23127004", "120"]]);
const verifiedMembership = new Map([["23127001", "120"], ["23127003", "120"]]);
const previews = new Map<string, Preview>();
const keyOf = (semesterId: string, row: Pick<Input, "studentNumber" | "criterionId">) =>
  JSON.stringify([semesterId, row.studentNumber, row.criterionId]);
const counts = new Map<string, { count: number; version: number }>([
  [keyOf("20261", { studentNumber: "23127001", criterionId: "SERVICE" }), { count: 2, version: 1 }],
]);
const root = "/manager/non-activity-scores";
const previewPath = "/manager/non-activity-score-previews";
const cache = { "Cache-Control": "no-store" };
const problem = (status: number, code: string) => fail(status, code, code, undefined, cache);
const etag = (preview: Preview) => `"${preview.data.previewId}:${preview.data.revision}"`;
const maxRows = 5000;
const maxCount = 2147483647;
const countField = z.number().int().min(0).max(maxCount);
const inputSchema = z.strictObject({ studentNumber: z.string(), criterionId: z.string(), occurrenceCount: countField });
const scopeSchema = z.strictObject({ facultyId: z.string().min(1), semesterId: z.string().min(1) });
const proposalSchema = scopeSchema.extend({ rows: z.array(inputSchema).min(1).max(maxRows) });
const ids = z.array(z.string()).max(maxRows).refine(values => new Set(values).size === values.length);
const repairSchema = z.strictObject({
  edits: z.array(inputSchema.extend({ rowId: z.string() })).max(maxRows).optional(),
  excludeRowIds: ids.optional(),
});
const confirmSchema = z.strictObject({
  rowIds: ids.refine(values => values.length > 0), reductionConfirmations: ids, reason: z.string().trim().min(1),
});

function actor(handler: Parameters<typeof withAuth>[0]) {
  return withAuth((info, ctx) => permissionsOf(ctx.db, ctx.user).includes("score.submit")
    ? handler(info, ctx) : problem(403, "FORBIDDEN"), { requireRole: "manager" });
}

function scopeError(actorId: string, facultyId: string | null, semesterId?: string | null) {
  if (!facultyId || semesterId === null || semesterId === "") return problem(400, "VALIDATION_FAILED");
  if (assignments.get(actorId) !== facultyId) return problem(403, "FORBIDDEN");
  if (semesterId && !semesters.some(semester => semester.semesterId === semesterId)) return problem(404, "NOT_FOUND");
}

function resolveInput(input: Input, position: number, preview: Preview): Row {
  const { semesterId, facultyId } = preview.data;
  const row: Row = {
    rowId: `row-${position}`, rowNumbers: [position], disposition: "invalid", issues: [],
    studentNumber: null, criterionId: null, submittedCount: null, currentCount: null,
    pointsPerOccurrence: null, signedScoreChange: null, direction: null,
    requiresReductionConfirmation: false, duplicateRowNumbers: [],
  };
  if (preview.excluded.has(position)) return { ...row, disposition: "excluded" };
  const { studentNumber, criterionId, occurrenceCount } = input;
  const membership = semesterId === "20261" ? currentMembership : semesterId === "20252" ? verifiedMembership : undefined;
  const policy = criteria[semesterId]?.find(choice => choice.criterionId === criterionId);
  const member = membership?.get(studentNumber);
  let code = "";
  if (!policy) code = "SCORING_CONFIGURATION_REQUIRED";
  else if (!currentMembership.has(studentNumber) || (member && member !== facultyId)) code = "STUDENT_OUT_OF_SCOPE";
  else if (!member) code = "HISTORICAL_FACULTY_UNVERIFIED";
  else if (occurrenceCount === null || !countField.safeParse(occurrenceCount).success) code = "INVALID_OCCURRENCE_COUNT";
  else if (occurrenceCount < (policy.minimumOccurrenceCount ?? 0) ||
    occurrenceCount > (policy.maximumOccurrenceCount ?? maxCount)) code = "OCCURRENCE_COUNT_OUT_OF_BOUNDS";
  if (code) {
    const visible = member === facultyId;
    return { ...row, issues: [{ code, severity: "error", message: code }],
      studentNumber: visible ? studentNumber : null, criterionId: visible && policy ? criterionId : null,
      submittedCount: visible ? occurrenceCount : null };
  }
  if (!policy || occurrenceCount === null) return row;

  const key = keyOf(semesterId, input);
  const current = counts.get(key);
  preview.versions.set(key, current?.version ?? 0);
  const currentCount = current?.count ?? 0;
  const delta = occurrenceCount - currentCount;
  // Fixed values have at most two decimal places. Keep the computation in integer hundredths.
  const [whole, fraction = ""] = policy.pointsPerOccurrence.replace(/^-/, "").split(".");
  const hundredths = BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
  const signed = BigInt(delta) * (policy.pointsPerOccurrence.startsWith("-") ? -hundredths : hundredths);
  const abs = signed < BigInt(0) ? -signed : signed;
  const decimals = String(abs % BigInt(100)).padStart(2, "0").replace(/0+$/, "");
  const change = `${signed < BigInt(0) ? "-" : ""}${abs / BigInt(100)}${decimals ? "." + decimals : ""}`;
  return { ...row, studentNumber, criterionId, currentCount, submittedCount: occurrenceCount,
    pointsPerOccurrence: policy.pointsPerOccurrence, signedScoreChange: change,
    disposition: delta ? "ready" : "unchanged", direction: delta < 0 ? "reduction" : delta > 0 ? "increase" : "unchanged",
    requiresReductionConfirmation: delta < 0 };
}

function evaluate(preview: Preview) {
  preview.versions.clear();
  const groups = new Map<string, Row[]>();
  const rows = preview.inputs.map((input, index) => {
    const row = resolveInput(input, index + 1, preview);
    if (row.disposition === "ready" || row.disposition === "unchanged") {
      const key = keyOf(preview.data.semesterId, input);
      const group = groups.get(key) ?? [];
      group.push(row);
      groups.set(key, group);
    }
    return row;
  });
  const duplicates = new Set<string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const [first, ...rest] = group;
    if (group.some(row => row.submittedCount !== first.submittedCount)) {
      for (const row of group) {
        row.disposition = "conflict";
        row.issues.push({ code: "CONFLICTING_COUNTS", severity: "error", message: "CONFLICTING_COUNTS" });
      }
      continue;
    }
    first.rowId = `group-${first.rowNumbers[0]}`;
    first.rowNumbers = group.flatMap(row => row.rowNumbers);
    first.duplicateRowNumbers = rest.flatMap(row => row.rowNumbers);
    first.disposition = "duplicate_group";
    first.issues.push({ code: "DUPLICATE_COUNTS", severity: "warning", message: "DUPLICATE_COUNTS" });
    for (const row of rest) duplicates.add(row.rowId);
  }
  preview.reviewed = rows.filter(row => !duplicates.has(row.rowId));
}

function render(preview: Preview, request: Request, status = 200) {
  const { data, reviewed } = preview;
  const count = (state: Row["disposition"]) => reviewed.filter(row => row.disposition === state).length;
  const state = data.state === "review" && Date.parse(data.expiresAt) <= Date.now() ? "expired" : data.state;
  return ok({ ...data, state, rows: mockPage(reviewed, request),
    counts: { input: preview.inputs.length, effective: reviewed.length - count("excluded"),
      ready: count("ready"), unchanged: count("unchanged"), invalid: count("invalid"), conflicting: count("conflict"),
      duplicate: reviewed.reduce((total, row) => total + row.duplicateRowNumbers.length, 0) },
  } satisfies Schema["CountPreview"], status, {
    ...cache, ETag: etag(preview),
    ...(status === 201 ? { Location: `/api/v1${previewPath}/${data.previewId}` } : {}),
  });
}

async function proposal(request: Request): Promise<{ facultyId: string; semesterId: string; rows: Input[] } | Response> {
  const type = request.headers.get("Content-Type")?.split(";")[0];
  if (type === "application/json") {
    const parsed = proposalSchema.safeParse(await request.json().catch(() => null));
    return parsed.success ? parsed.data : problem(400, "VALIDATION_FAILED");
  }
  if (type !== "multipart/form-data") return problem(415, "UNSUPPORTED_MEDIA_TYPE");
  const form = await request.formData().catch(() => null);
  if (!form || [...form.keys()].length !== 3) return problem(400, "VALIDATION_FAILED");
  const scope = scopeSchema.safeParse({ facultyId: form.get("facultyId"), semesterId: form.get("semesterId") });
  const file = form.get("file");
  if (!scope.success || !file || typeof file === "string") return problem(400, "VALIDATION_FAILED");
  if (!file.name.toLowerCase().endsWith(".csv")) return problem(400, "UNSUPPORTED_FILE");
  if (file.size > 2 * 1024 * 1024) return problem(413, "FILE_TOO_LARGE");
  const source = await file.text();
  const table = parseCsv(source.replace(/^\uFEFF/, ""));
  if (!table || source.includes("\0") || table.length < 2 || table.length > maxRows + 1) return problem(400, "VALIDATION_FAILED");
  const [header, ...rows] = table;
  const columns = ["studentnumber", "criterionid", "occurrencecount"].map(name => header.findIndex(cell => cell.toLowerCase() === name));
  if (header.length !== columns.length || columns.includes(-1)) return problem(400, "VALIDATION_FAILED");
  return { ...scope.data, rows: rows.map(row => {
    const [studentNumber, criterionId, text] = columns.map(index => row[index]);
    const numeric = /^\d+$/.test(text) ? countField.safeParse(Number(text)) : null;
    return { studentNumber, criterionId, occurrenceCount: numeric?.success ? numeric.data : null };
  }) };
}

function locate(actorId: string, id: string) {
  const preview = previews.get(id);
  return preview?.actor === actorId && assignments.get(actorId) === preview.data.facultyId ? preview : undefined;
}

function precondition(preview: Preview, request: Request) {
  const match = request.headers.get("If-Match");
  if (!match) return problem(428, "PRECONDITION_REQUIRED");
  if (match !== etag(preview)) return problem(412, "PRECONDITION_FAILED");
  if (preview.data.state === "cancelled") return problem(409, "INVALID_STATE");
  if (preview.data.state === "review" && Date.parse(preview.data.expiresAt) <= Date.now()) return problem(409, "IMPORT_EXPIRED");
}

export const function7NonActivityHandlers = [
  ...policyEvidenceHandlers((actor,faculty,semester) => scopeError(actor,faculty,semester) ?? undefined,
    (semester,student,faculty) => (semester === "20261" ? currentMembership : verifiedMembership).get(student) === faculty),
  http.get(apiUrl(`${root}/faculties`), actor((_, ctx) =>
    ok({ items: assignments.has(ctx.user.id) ? [faculty] : [] }, 200, cache))),
  http.get(apiUrl(`${root}/semesters`), actor(({ request }, ctx) => {
    const query = new URL(request.url).searchParams;
    const error = scopeError(ctx.user.id, query.get("facultyId"));
    const year = query.get("academicYear");
    return error ?? ok({ items: semesters.filter(semester => !year || semester.academicYear === year) }, 200, cache);
  })),
  http.get(apiUrl(`${root}/criteria`), actor(({ request }, ctx) => {
    const query = new URL(request.url).searchParams;
    const semesterId = query.get("semesterId");
    const error = scopeError(ctx.user.id, query.get("facultyId"), semesterId);
    return error ?? ok(mockPage(criteria[semesterId ?? ""] ?? [], request), 200, cache);
  })),
  http.post(apiUrl(`${root}/previews`), actor(async ({ request }, ctx) => {
    const body = await proposal(request);
    if (body instanceof Response) return body;
    const { facultyId, semesterId, rows } = body;
    const error = scopeError(ctx.user.id, facultyId, semesterId);
    if (error) return error;
    const previewId = crypto.randomUUID();
    const preview: Preview = {
      data: { previewId, facultyId, semesterId, state: "review", revision: "1",
        expiresAt: new Date(Date.now() + 30 * 60_000).toISOString() },
      actor: ctx.user.id, inputs: rows.map(row => ({ ...row, studentNumber: row.studentNumber.trim(), criterionId: row.criterionId.trim() })),
      excluded: new Set(), reviewed: [], versions: new Map(),
    };
    evaluate(preview);
    previews.set(previewId, preview);
    return render(preview, request, 201);
  })),
  http.get(apiUrl(`${previewPath}/:previewId`), actor(({ request, params }, ctx) => {
    const preview = locate(ctx.user.id, String(params.previewId));
    return preview ? render(preview, request) : problem(404, "NOT_FOUND");
  })),
  http.patch(apiUrl(`${previewPath}/:previewId`), actor(async ({ request, params }, ctx) => {
    const body = repairSchema.safeParse(await request.json().catch(() => null));
    const preview = locate(ctx.user.id, String(params.previewId));
    if (!preview) return problem(404, "NOT_FOUND");
    const error = precondition(preview, request);
    if (error) return error;
    if (preview.receipt) return problem(409, "ALREADY_CONFIRMED");
    if (!body.success) return problem(400, "VALIDATION_FAILED");
    const { edits = [], excludeRowIds = [] } = body.data;
    const rows = new Map(preview.reviewed.map(row => [row.rowId, row.rowNumbers]));
    const targets = [...edits.map(edit => edit.rowId), ...excludeRowIds];
    if (new Set(targets).size !== targets.length || targets.some(id => !rows.has(id))) return problem(422, "VALIDATION_FAILED");
    for (const edit of edits) {
      for (const position of rows.get(edit.rowId) ?? []) {
        preview.inputs[position - 1] = { studentNumber: edit.studentNumber.trim(), criterionId: edit.criterionId.trim(), occurrenceCount: edit.occurrenceCount };
        preview.excluded.delete(position);
      }
    }
    for (const id of excludeRowIds) for (const position of rows.get(id) ?? []) preview.excluded.add(position);
    preview.data.revision = String(Number(preview.data.revision) + 1);
    evaluate(preview);
    return render(preview, request);
  })),
  http.delete(apiUrl(`${previewPath}/:previewId`), actor(({ request, params }, ctx) => {
    const preview = locate(ctx.user.id, String(params.previewId));
    if (!preview) return problem(404, "NOT_FOUND");
    const error = precondition(preview, request);
    if (error) return error;
    if (preview.receipt) return problem(409, "ALREADY_CONFIRMED");
    preview.data.state = "cancelled";
    return ok({ status: "cancelled" }, 200, cache);
  })),
  http.post(apiUrl(`${previewPath}/:previewId/confirm`), actor(async ({ request, params }, ctx) => {
    const body = confirmSchema.safeParse(await request.json().catch(() => null));
    const preview = locate(ctx.user.id, String(params.previewId));
    if (!preview) return problem(404, "NOT_FOUND");
    const error = precondition(preview, request);
    if (error) return error;
    if (!body.success) return problem(400, "VALIDATION_FAILED");
    const { rowIds, reductionConfirmations, reason } = body.data;
    const fingerprint = JSON.stringify([rowIds.toSorted(), reductionConfirmations.toSorted(), reason]);
    if (preview.receipt) return preview.receipt.fingerprint === fingerprint
      ? ok(preview.receipt.data, 200, cache) : problem(409, "ALREADY_CONFIRMED");
    const ids = new Set(rowIds);
    const checked = new Set(reductionConfirmations);
    const selected = preview.reviewed.filter(row => ids.has(row.rowId));
    if (selected.length !== ids.size || selected.some(row =>
      !["ready", "unchanged", "duplicate_group"].includes(row.disposition))) return problem(422, "VALIDATION_FAILED");
    if (checked.size !== selected.filter(row => row.requiresReductionConfirmation).length ||
      selected.some(row => row.requiresReductionConfirmation !== checked.has(row.rowId))) return problem(422, "REDUCTION_CONFIRMATION_REQUIRED");
    const semesterId = preview.data.semesterId;
    const prepared = selected.map(row => ({ row, key: keyOf(semesterId, preview.inputs[row.rowNumbers[0] - 1]) }));
    if (prepared.some(({ key }) => (counts.get(key)?.version ?? 0) !== preview.versions.get(key))) return problem(409, "STALE_PREVIEW");
    const resultRows: Schema["CountReceipt"]["resultRows"] = prepared.map(({ row, key }) => {
      const beforeCount = row.currentCount!;
      const afterCount = row.submittedCount!;
      const changed = beforeCount !== afterCount;
      if (changed) counts.set(key, { count: afterCount, version: (counts.get(key)?.version ?? 0) + 1 });
      return { rowId: row.rowId, outcome: changed ? "applied" : "unchanged", beforeCount, afterCount, signedScoreChange: row.signedScoreChange! };
    });
    const data = { previewId: preview.data.previewId, confirmedAt: new Date().toISOString(), resultRows,
      ...(resultRows.some(row => row.outcome === "applied") ? { auditRef: preview.data.previewId } : {}) };
    preview.data.state = "confirmed";
    preview.receipt = { fingerprint, data };
    return ok(data, 200, cache);
  })),
];
