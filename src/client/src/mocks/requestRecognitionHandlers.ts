import { http, HttpResponse, type HttpResponseResolver } from "msw";
import { holds } from "@/mocks/db/permissions";
import { withAuth } from "@/mocks/handlers/guards";
import { fail, ok } from "@/mocks/utils/envelope";
import { apiUrl } from "@/mocks/utils/shape";
import type { components } from "@/types/openapi.gen";

type S = components["schemas"];
type MockEvidence = { info: S["Evidence"]; bytes: Blob };
type MockRequest = { actor: string; detail: S["Detail"]; files: MockEvidence[] };

export function createRecognitionFixtures({ loseFirstResponse = false, unavailable = false } = {}) {
  const cases = new Map<string, MockRequest>();
  const stages = new Map<string, { actor: string; draft: string; bytes: File; used: boolean; key: string }>();
  const receipts = new Map<string, { input: string; receipt: S["MutationReceipt"] }>();
  const categories = [{ id: "community", label: "Community service / Hoạt động cộng đồng" }, { id: "academic", label: "Academic / Học thuật" }];
  const semester = { id: "20261", label: "Q1 2026–2027" };
  const cache = { "Cache-Control": "private, no-store" };
  const error = (status: number, code: string) => fail(status, code, code, undefined, cache);

  const student = (resolver: Parameters<typeof withAuth>[0]): HttpResponseResolver => withAuth((info, context) =>
    holds(context.db, context.user, "appeal.submit") ? resolver(info, context) : error(403, "FORBIDDEN"), { requireRole: "student" });

  const filing = [
    http.get(apiUrl("/requests/filing-options"), student(({ request }, { user }) => {
      const query = new URL(request.url).searchParams;
      if (unavailable || query.get("type") !== "external_recognition") return error(503, "SERVICE_UNAVAILABLE");
      const category = query.get("categoryCode");
      const data: S["FilingOptions"] = {
        type: "external_recognition", semesters: [semester], categories, availability: "ready", blockerCodes: [], nextCursor: null,
        contextToken: `recognition-fixture-${user.id}`,
        ruleChoices: category === "community" ? [{ label: "Community participation / Tham gia cộng đồng", semesterId: semester.id,
          rule: { policyKey: "mock-policy", ruleKey: "mock-community" } }] : [],
        potentialMatches: [...cases.values()].filter(item => item.actor === user.id &&
          "categoryCode" in item.detail.subjectDetails && item.detail.subjectDetails.categoryCode === category).map(({ detail }) => ({
          requestId: detail.request.requestId, status: detail.request.status, submittedAt: detail.request.submittedAt,
          type: "external_recognition", subjectLabel: detail.request.subjectLabel, matchBasis: "category", hasAuthorizedDetail: true,
        })),
      };
      return ok(data, 200, cache);
    })),
    http.post(apiUrl("/requests/evidence-uploads"), student(async ({ request }, { user }) => {
      const key = request.headers.get("Idempotency-Key");
      if (!key) return error(428, "PRECONDITION_REQUIRED");
      const form = await request.formData();
      const draft = form.get("draftKey");
      const file = form.get("file");
      if (typeof draft !== "string" || !file || typeof file === "string" || form.get("operation") !== "create") {
        return error(400, "VALIDATION_FAILED");
      }
      const mimeType = file.type;
      if (file.size > 10485760) return error(413, "FILE_TOO_LARGE");
      if (!file.size || (mimeType !== "application/pdf" && mimeType !== "image/jpeg" && mimeType !== "image/png")) return error(422, "UNSUPPORTED_FILE");
      const prior = [...stages].find(([, stage]) => stage.actor === user.id && stage.draft === draft && stage.key === key);
      const handle = prior?.[0] ?? crypto.randomUUID();
      if (!prior) stages.set(handle, { actor: user.id, draft, bytes: file, used: false, key });
      const data: S["StageResult"] = { replayed: !!prior, currentState: prior?.[1].used ? "consumed" : "staged",
        original: { handle, uploadState: "staged", file: { fileName: file.name, mimeType, sizeBytes: file.size } } };
      return ok(data, 201, cache);
    })),
    http.post(apiUrl("/requests"), student(async ({ request }, { user }) => {
      const received = await request.json() as S["RecognitionSubmit"];
      const key = request.headers.get("Idempotency-Key");
      if (!key) return error(428, "PRECONDITION_REQUIRED");
      const identity = JSON.stringify([user.id, received.draftKey, key]);
      const saved = receipts.get(identity);
      const input = JSON.stringify(received);
      if (saved) return saved.input === input ? ok({ ...saved.receipt, replayed: true }, 201, cache) : error(409, "IDEMPOTENCY_CONFLICT");
      if (unavailable || received.type !== "external_recognition") return error(503, "SERVICE_UNAVAILABLE");
      if (received.contextToken !== `recognition-fixture-${user.id}`) return error(412, "PRECONDITION_FAILED");
      if (!received.subject?.trim() || !received.description?.trim() || !categories.some(category => category.id === received.categoryCode) ||
        !received.uploadHandles?.length) return error(422, "VALIDATION_FAILED");
      const attached = received.uploadHandles.map(handle => stages.get(handle));
      if (attached.some(stage => !stage || stage.actor !== user.id || stage.draft !== received.draftKey)) return error(404, "NOT_FOUND");
      if (attached.some(stage => stage?.used)) return error(410, "EVIDENCE_UNAVAILABLE");
      const files: MockEvidence[] = attached.map((stage, i) => {
        stage!.used = true;
        const file = stage!.bytes;
        return { bytes: file, info: { evidenceId: String(i + 1), file: { fileName: file.name, sizeBytes: file.size,
          mimeType: file.type as S["File"]["mimeType"] }, availability: "available" } };
      });
      const requestId = `m-${cases.size + 1}`;
      const recordedAt = new Date().toISOString();
      const status = user.id === "user-001" ? "pending_review" : "pending_assignment";
      const detail: S["Detail"] = {
        request: { requestId, status, version: 1, type: "external_recognition", submittedAt: recordedAt,
          semesterId: semester.id, activityId: null, legacyCriterionId: null, subjectLabel: received.subject, subjectState: "known" },
        description: received.description, actions: [], blockerCodes: [], prompts: [],
        subjectDetails: { type: "external_recognition", subject: received.subject, categoryCode: received.categoryCode },
        revisions: [{ revisionId: "1", number: 1, kind: "initial", description: received.description, recordedAt,
          proposedRule: received.proposedRule ?? null, evidence: files.map(file => file.info) }],
      };
      const result: S["RequestResult"] = { requestId, status, version: 1, recordedAt, revisionId: "1" };
      const receipt: S["MutationReceipt"] = { replayed: false, original: result, current: result };
      cases.set(requestId, { actor: user.id, detail, files });
      receipts.set(identity, { input, receipt });
      if (loseFirstResponse) { loseFirstResponse = false; return HttpResponse.error(); }
      return ok(receipt, 201, { ...cache, Location: `/api/v1/requests/${requestId}`, ETag: '"1"' });
    })),
  ];
  const tracking = [
    http.get(apiUrl("/requests"), student((_info, { user }) => {
      const items = [...cases.values()].filter(item => item.actor === user.id).reverse().map(item => item.detail.request);
      return ok<S["RequestPage"]>({ items, nextCursor: null }, 200, cache);
    })),
    http.get(apiUrl("/requests/:id/evidence/:evidenceId"), student(({ params, request }, { user }) => {
      const item = cases.get(String(params.id));
      const file = item?.actor === user.id && item.files.find(file => file.info.evidenceId === params.evidenceId);
      if (!file) return error(404, "NOT_FOUND");
      const disposition = new URL(request.url).searchParams.get("disposition") ?? "attachment";
      if (disposition === "metadata") return ok(file.info, 200, cache);
      if (disposition !== "inline" && disposition !== "attachment") return error(400, "VALIDATION_FAILED");
      return new HttpResponse(file.bytes, { headers: { ...cache, "Content-Type": file.info.file.mimeType,
        "Content-Disposition": disposition, "X-Content-Type-Options": "nosniff" } });
    })),
    http.get(apiUrl("/requests/:id"), student(({ params }, { user }) => {
      const item = cases.get(String(params.id));
      return item?.actor === user.id ? ok(item.detail, 200, { ...cache, ETag: '"1"' }) : error(404, "NOT_FOUND");
    })),
  ];
  return { filing, tracking };
}

const recognitionFixtures = createRecognitionFixtures();
export const requestRecognitionHandlers = recognitionFixtures.filing;
export const requestStudentHandlers = recognitionFixtures.tracking;
