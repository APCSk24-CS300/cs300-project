import { http, type HttpResponseResolver } from "msw";
import { function7OwnedPolicyScoreHandlers } from "./function7-owned-policy-score";
import { withAuth } from "@/mocks/handlers/guards";
import { mockStudentSemesters } from "@/mocks/handlers/function7-history";
import { fail, ok } from "@/mocks/utils/envelope";
import { apiUrl, permissionsOf } from "@/mocks/utils/shape";
import type { components } from "@/types/openapi.gen";

type Summary = components["schemas"]["SemesterScoreView"];
type Criterion = components["schemas"]["CriterionSummary"];
type Contribution = components["schemas"]["ScoreContribution"];
type Detail = components["schemas"]["ContributionView"];

const headers = { "Cache-Control": "no-store" };
const problem = (status: number, code: string) => fail(status, code, code, undefined, headers);
const wrongMethod = () => fail(405, "METHOD_NOT_ALLOWED", "Use GET", undefined, { ...headers, Allow: "GET" });

const missingPolicy = "SCORING_CONFIGURATION_REQUIRED";
const issues = [
  { code: "DUPLICATE_ACTIVITY_AWARD", issueRef: "F7-DEMO-01" },
  { code: "INVALID_AWARD_SOURCE", issueRef: "F7-DEMO-02" },
];
const criteria: Criterion[] = [
  { criterionId: "1", code: "SERVICE", label: "Community service", cap: "25", subtotal: "25", state: "authoritative" },
  { criterionId: "2", code: "ACADEMIC", label: "Academic engagement", cap: "30", subtotal: "11.50", state: "authoritative" },
  { criterionId: "3", code: "CAMPUS", label: "Campus involvement", cap: "20", subtotal: "0", state: "no_records" },
];
const heldCriteria: Criterion[] = [
  { ...criteria[0], subtotal: null, state: "integrity_exception" },
  { ...criteria[1], cap: null, subtotal: null, state: "configuration_unavailable" },
];

// The activity is associated with both terms and designated to score in 20261.
// These owned response fixtures represent already-reviewed effective amounts.
const contributions: Record<string, Contribution[]> = {
  "1": [
    {
      contributionId: "101", sourceType: "activity_participation", sourceRef: "ACT-COMMUNITY-DAY",
      occurredAt: "2026-11-20T03:00:00Z", amount: "19.75", policyVersionId: "POL-20261-V1",
      appliedAdjustments: [{ adjustmentId: "A-101", signedChange: "1.25", appliedAt: "2026-11-24T02:00:00Z" }],
    },
    {
      contributionId: "102", sourceType: "recognition", sourceRef: "REC-VOLUNTEER-2026",
      occurredAt: "2026-11-24T03:00:00Z", amount: "29.50", policyVersionId: "POL-20261-V1", appliedAdjustments: [],
    },
    {
      contributionId: "103", sourceType: "non_activity", sourceRef: "COUNT-SERVICE-20261",
      occurredAt: "2026-12-01T03:00:00Z", amount: "-18.50", policyVersionId: "POL-20261-V1",
      appliedAdjustments: [], occurrenceChange: { beforeCount: 4, afterCount: 3 },
    },
  ],
  "2": [
    {
      contributionId: "104", sourceType: "non_activity", sourceRef: "COUNT-ACADEMIC-20261",
      occurredAt: "2026-11-25T03:00:00Z", amount: "11.50", policyVersionId: "POL-20261-V2",
      appliedAdjustments: [], occurrenceChange: { beforeCount: 0, afterCount: 2 },
    },
  ],
};

function parseQuery(url: string) {
  const query = new URL(url).searchParams;
  const semesterId = query.get("semesterId") ?? "";
  const pageText = query.get("page") ?? "1";
  const limitText = query.get("limit") ?? "10";
  const page = Number(pageText);
  const limit = Number(limitText);
  const valid = [...query.keys()].every(key => ["semesterId", "page", "limit"].includes(key) && query.getAll(key).length === 1);
  if (!valid || !/^[1-9]\d{0,9}$/.test(semesterId) || Number(semesterId) > 2147483647 ||
    !/^\d+$/.test(pageText) || page < 1 || page > 1_000_000 ||
    !/^\d+$/.test(limitText) || limit < 1 || limit > 100) return null;
  return { semesterId, page, limit };
}

function paginate<T>(items: T[], page: number, limit: number) {
  return {
    items: items.slice((page - 1) * limit, page * limit),
    pagination: { page, limit, totalItems: items.length, totalPages: Math.max(1, Math.ceil(items.length / limit)) },
  };
}

function studentScore(detail: boolean): HttpResponseResolver {
  const authorized = withAuth(({ request, params }, { db, user }) => {
    if (!permissionsOf(db, user).includes("score.read_own")) return problem(403, "FORBIDDEN");
    const query = parseQuery(request.url);
    if (!query) return problem(400, "VALIDATION_FAILED");
    const { semesterId, page, limit } = query;
    const semester = mockStudentSemesters.find(item => item.semesterId === semesterId);
    if (!semester) return problem(404, "NOT_FOUND");
    const hasFixture = user.id === "user-001" && (semesterId === "20261" || semesterId === "20262");
    const held = hasFixture && semesterId === "20262";
    const rows = hasFixture ? (held ? heldCriteria : criteria) : [];
    if (!detail) {
      return ok<Summary>({
        semester, state: held ? "integrity_exception" : hasFixture ? "authoritative" : "no_records",
        total: held ? null : hasFixture ? "36.50" : "0",
        blockers: held ? [missingPolicy] : [], integrityIssues: held ? issues : [],
        criteria: paginate(rows, page, limit),
      }, 200, headers);
    }
    const criterionId = String(params.criterionId);
    if (!/^[1-9]\d{0,18}$/.test(criterionId) || (criterionId.length === 19 && criterionId > "9223372036854775807")) {
      return problem(400, "VALIDATION_FAILED");
    }
    const criterion = rows.find(row => row.criterionId === criterionId);
    if (!criterion) return problem(404, "NOT_FOUND");
    const items = held ? [] : [...(contributions[criterionId] ?? [])].sort((a, b) =>
      b.occurredAt.localeCompare(a.occurredAt) || b.sourceRef.localeCompare(a.sourceRef));
    return ok<Detail>({
      semesterId, criterionId, state: criterion.state,
      blockers: criterion.state === "configuration_unavailable" ? [missingPolicy] : [],
      integrityIssues: criterion.state === "integrity_exception" ? issues : [],
      contributions: paginate(items, page, limit),
    }, 200, headers);
  }, { requireRole: "student" });
  return async info => {
    const response = await authorized(info);
    if (response instanceof Response) response.headers.set("Cache-Control", "no-store");
    return response;
  };
}

const summaryPath = apiUrl("/training-scores/me");
const detailPath = apiUrl("/training-scores/me/criteria/:criterionId/contributions");
export const function7TrainingScoresHandlers = [
  ...function7OwnedPolicyScoreHandlers,
  http.get(summaryPath, studentScore(false)),
  http.get(detailPath, studentScore(true)),
  http.all(summaryPath, wrongMethod),
  http.all(detailPath, wrongMethod),
];
