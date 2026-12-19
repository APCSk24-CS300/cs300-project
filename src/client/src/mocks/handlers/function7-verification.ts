import { http } from "msw";
import type { components } from "@/types/openapi.gen";
import type { StoredVerification } from "@/mocks/db/function7-verification";
import { ensureManager, type MockActivity } from "@/mocks/db/manager-activities";
import { readDb, writeDb } from "@/mocks/db/store";
import type { AuthContext } from "@/mocks/handlers/guards";
import { fail, ok } from "@/mocks/utils/envelope";
import { apiUrl } from "@/mocks/utils/shape";
import { mockAttendanceActivity, mockAttendanceRows, mockPage, withMockAttendance } from "./function7-attendance";

type Review = components["schemas"]["ParticipationReview"];
type Candidate = Review["candidates"]["items"][number];
const path = "/manager/activities/:activityId/participation-review";
const headers = { "Cache-Control": "no-store" };
const problem = (status: number, code: string) => fail(status, code, code, undefined, headers);

function reviewOf(ctx: AuthContext, activity: MockActivity, serverTime: Date) {
  const { activityId, sessions, minAttendedSessions: minimum } = activity;
  const manager = ensureManager(ctx.db);
  const fixture = manager.verificationDemo?.[activityId];
  const completedAt = fixture?.completedAt ?? (activityId === "ACT-DONE" ? "2026-12-01T03:00:00.000Z" : null);
  const deadlineAt = completedAt ? new Date(Date.parse(completedAt) + 120 * 3600000).toISOString() : null;
  const pending = deadlineAt ? serverTime.getTime() > Date.parse(deadlineAt) ? "overdue" : "pending_verification" : null;
  const registrations = manager.registrations.filter(row => row.activityId === activityId && row.status === "confirmed");
  const evidenceSupported = minimum !== null && minimum > 0 && minimum <= sessions.length;
  const rows = new Map<string, { registrationId: string; studentNumber: string; studentName: string; attended: number }>();
  for (const session of sessions) {
    for (const entry of mockAttendanceRows(ctx, activityId, session.sessionId)) {
      const previous = rows.get(entry.registrationId);
      rows.set(entry.registrationId, { ...entry, attended: (previous?.attended ?? 0) + Number(entry.attendanceState === "attended") });
    }
  }
  const eligible = evidenceSupported ? [...rows.values()].filter(row => row.attended >= minimum) : [];
  const verified = registrations.filter(row => row.verified);
  const verifiedIds = new Set(verified.map(row => row.id.replace(/^R/, "")));
  const candidates = eligible.filter(row => !verifiedIds.has(row.registrationId))
    .map<Candidate>(row => ({ registrationId: row.registrationId, studentNumber: row.studentNumber, studentName: row.studentName,
      eligibleAttendedCount: row.attended, minimumAttendedCount: minimum!, currentOutcome: pending,
      existingCredit: fixture ? fixture.independentCredit.includes(row.registrationId) ? "valid" : "none" : null,
    })).sort((left, right) => left.registrationId.localeCompare(right.registrationId, "en", { numeric: true }));
  const blockers = [
    ...(completedAt ? [] : ["COMPLETION_ANCHOR_UNAVAILABLE"]),
    ...(evidenceSupported ? [] : ["ATTENDANCE_EVIDENCE_UNAVAILABLE"]),
    ...(fixture?.hasScoringConfiguration ? [] : ["SCORING_CONFIGURATION_REQUIRED"]),
  ];
  const revision = encodeURIComponent(JSON.stringify([activityId, activity.version, completedAt, minimum, blockers,
    candidates.map(row => [row.registrationId, row.eligibleAttendedCount, row.existingCredit, fixture?.invalidatedParticipation[row.registrationId]]),
    [...verifiedIds].sort(),
  ]));
  const summary: Omit<Review, "candidates"> = {
    activityId, completedAt, deadlineAt, revision, serverTime: serverTime.toISOString(),
    status: completedAt && candidates.length === 0 && verified.length ? "verified" : pending,
    blockers,
    counts: { confirmed: registrations.length, eligible: eligible.length, outstanding: candidates.length,
      verified: verified.length, unavailable: evidenceSupported ? 0 : registrations.length },
  };
  return { summary, candidates, fixture, registrations };
}

function receiptResponse(receipt: StoredVerification, request: Request) {
  return ok({ ...receipt.summary, results: mockPage(receipt.results, request) }, 200, headers);
}

function validReceiptPage(request: Request) {
  const params = new URL(request.url).searchParams;
  return [...params].every(([name, value]) => (name === "page" || name === "limit") && params.getAll(name).length === 1 &&
    (value === "" || (/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= (name === "limit" ? 100 : 1_000_000))));
}

export const function7VerificationHandlers = [
  http.get(apiUrl(path), withMockAttendance(({ params, request }, ctx) => {
    const activity = mockAttendanceActivity(ctx, String(params.activityId));
    if (!activity) return problem(404, "NOT_FOUND");
    if (activity.status !== "completed") return problem(409, "INVALID_STATE");
    const { summary, candidates } = reviewOf(ctx, activity, new Date());
    const query = new URL(request.url).searchParams.get("q")?.toLowerCase();
    const filtered = query ? candidates.filter(row => `${row.studentName} ${row.studentNumber}`.toLowerCase().includes(query)) : candidates;
    return ok({ ...summary, candidates: mockPage(filtered, request) }, 200, { ...headers, ETag: `"${summary.revision}"` });
  })),
  http.post(apiUrl(`${path}/verify`), withMockAttendance(async ({ params, request }, ctx) => {
    const activityId = String(params.activityId);
    if (!mockAttendanceActivity(ctx, activityId)) return problem(404, "NOT_FOUND");
    const ifMatch = request.headers.get("If-Match");
    if (!ifMatch) return problem(428, "PRECONDITION_REQUIRED");
    if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")) return problem(415, "UNSUPPORTED_MEDIA_TYPE");
    const body = await request.json().catch(() => null) as components["schemas"]["VerifyRequest"] | null;
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => key !== "reason") ||
      (body.reason !== undefined && (typeof body.reason !== "string" || !body.reason.trim() || body.reason.length > 1000))) {
      return problem(400, "VALIDATION_FAILED");
    }

    // Re-read after parsing. The rest of the mock confirmation runs synchronously against one store snapshot.
    const db = readDb();
    const current = { ...ctx, db };
    const activity = mockAttendanceActivity(current, activityId);
    if (!activity) return problem(404, "NOT_FOUND");
    if (activity.status !== "completed") return problem(409, "INVALID_STATE");
    const now = new Date();
    const { summary, candidates, fixture, registrations } = reviewOf(current, activity, now);
    const reason = body.reason?.trim() ?? "";
    const firstPage = new Request(new URL(request.url).origin);
    const previous = fixture?.receipts.find(item => item.revision === ifMatch && item.actor === ctx.user.id);
    if (previous) {
      if (previous.reason !== reason) return problem(409, "ALREADY_CONFIRMED");
      if (!previous.results.every(result => registrations.some(row => row.id === `R${result.registrationId}` && row.verified))) {
        return problem(409, "DATA_INTEGRITY_VIOLATION");
      }
      return receiptResponse(previous, firstPage);
    }
    if (ifMatch !== `"${summary.revision}"`) return problem(412, "PRECONDITION_FAILED");
    if (summary.blockers.length) return problem(409, summary.blockers[0]);
    if (!fixture || !summary.deadlineAt || !candidates.length) return problem(409, "INVALID_STATE");

    const results: StoredVerification["results"] = candidates.map(row => {
      const existing = fixture.invalidatedParticipation[row.registrationId];
      return { registrationId: row.registrationId, participationId: existing ?? `mock-p-${row.registrationId}`,
        creditOutcome: existing ? "requalified" : row.existingCredit === "valid" ? "already_credited" : "awarded" };
    });
    const verificationId = `mock-${activityId}-${fixture.receipts.length + 1}`;
    const count = (outcome: (typeof results)[number]["creditOutcome"]) => results.filter(row => row.creditOutcome === outcome).length;
    const receipt: StoredVerification = { actor: ctx.user.id, revision: ifMatch, reason, results, summary: {
      activityId, verificationId, deadlineAt: summary.deadlineAt, verifiedAt: now.toISOString(),
      late: now.getTime() > Date.parse(summary.deadlineAt), processedCount: results.length,
      awardedCount: count("awarded"), requalifiedCount: count("requalified"), alreadyCreditedCount: count("already_credited"), auditRef: verificationId,
    } };
    const processedIds = new Set(results.map(row => `R${row.registrationId}`));
    for (const row of registrations) {
      if (processedIds.has(row.id)) row.verified = true;
    }
    fixture.receipts.push(receipt);
    writeDb(db);
    return receiptResponse(receipt, firstPage);
  })),
  http.get(apiUrl(`${path}/verifications/:verificationId`), withMockAttendance(({ params, request }, ctx) => {
    const activityId = String(params.activityId);
    if (!mockAttendanceActivity(ctx, activityId)) return problem(404, "NOT_FOUND");
    if (!validReceiptPage(request)) return problem(400, "VALIDATION_FAILED");
    const receipt = ensureManager(ctx.db).verificationDemo?.[activityId]?.receipts
      .find(item => item.summary.verificationId === params.verificationId);
    return receipt ? receiptResponse(receipt, request) : problem(404, "NOT_FOUND");
  })),
];
