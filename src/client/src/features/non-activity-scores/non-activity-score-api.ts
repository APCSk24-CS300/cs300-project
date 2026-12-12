import { api, unwrap } from "@/libs/api-client";
import type { components } from "@/types/openapi.gen";

type Schema = components["schemas"];
type Envelope<T> = { data: T };
export type EvidenceScope = Schema["F7PolicyEvidenceScope"];
export type Scope = Extract<Schema["F7PolicyEvidenceScope"], { kind: "non_activity" }>;
export type EvidenceInput = Schema["F7PolicyEvidenceInput"];
export type EvidenceValue = Schema["F7PolicyEvidenceValue"];
export type EvidenceRecord = Schema["F7PolicyEvidenceRecord"];
export type EvidenceGroup = Schema["F7PolicyEvidenceOptions"]["groups"][number];
export type EvidenceReceipt = Schema["F7PolicyEvidenceReceipt"];

const base = "/manager/training-score-evidence";
const references = "/manager/non-activity-scores";
const path = (id: string) => base + "/previews/" + encodeURIComponent(id);
const get = async <T,>(url: string) => unwrap(await api.get<Envelope<T>>(url));
const match = (etag: string) => ({ "If-Match": etag });

async function preview(url: string, method: string, body?: unknown, etag?: string) {
  const response = await api.request<Envelope<Schema["F7PolicyEvidencePreview"]>>(url, method, {
    body, headers: etag ? match(etag) : undefined,
  });
  const revision = response.headers.get("ETag");
  if (!revision) throw new Error("Preview revision is unavailable");
  return { data: unwrap(response.data), etag: revision };
}

export type EvidenceReview = Awaited<ReturnType<typeof preview>>;

export const nonActivityScoreApi = {
  faculties: () => get<{ items: Schema["Function7FacultyRef"][] }>(references + "/faculties"),
  semesters: (facultyId: string) => get<{ items: Schema["Function7SemesterRef"][] }>(
    references + "/semesters?" + new URLSearchParams({ facultyId })),
  options: (scope: EvidenceScope) => get<Schema["F7PolicyEvidenceOptions"]>(base + "/options?" + new URLSearchParams(scope)),
  records: (scope: EvidenceScope, page: number) => get<{ items: EvidenceRecord[]; pagination: Schema["Pagination"] }>(
    base + "/records?" + new URLSearchParams({ ...scope, page: String(page) })),
  create: (body: { scope: EvidenceScope; rows: EvidenceInput[] } | FormData) => preview(base + "/previews", "POST", body),
  get: (id: string) => preview(path(id),"GET"),
  repair: (id: string, etag: string, body: Schema["F7PolicyEvidenceRepair"]) => preview(path(id),"PATCH",body,etag),
  cancel: (id: string, etag: string) => api.delete(path(id),{ headers:match(etag) }),
  confirm: async (id: string, etag: string, key: string, body: Schema["F7PolicyEvidenceConfirm"]) =>
    unwrap(await api.post<Envelope<EvidenceReceipt>>(path(id)+"/confirm",body,{ headers:{ ...match(etag),"Idempotency-Key":key } })),
};
