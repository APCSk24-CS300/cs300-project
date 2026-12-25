import { api } from "@/libs/api-client";
import type { components } from "@/types/openapi.gen";

export type RequestSchemas = components["schemas"];
type Schemas = RequestSchemas;
type Success<T> = { success: true; data: T };
export type RecognitionDraft = Schemas["RecognitionSubmit"];
export type FilingDraft = RecognitionDraft | Schemas["ActivityAppealSubmit"] | Schemas["NonActivityAppealSubmit"];
export type RequestReceipt = Schemas["MutationReceipt"];
export type RequestDetail = Schemas["Detail"];
export type RequestStatus = Schemas["RequestStatus"];

const path = "/requests";
const detailPath = (id: string) => `${path}/${encodeURIComponent(id)}`;
const headers = (key: string) => ({ "Idempotency-Key": key });
const mutation = (key: string, version: number) => ({ headers:{ ...headers(key), "If-Match":`"${version}"` } });
const staffReview = (id: string) => `/manager/appeals/${encodeURIComponent(id)}`;
const windowPath = (faculty: string, semester: string) => `/manager/appeal-windows/${encodeURIComponent(faculty)}/${encodeURIComponent(semester)}`;
const get = async <T>(url: string) => (await api.get<Success<T>>(url)).data;

export const requestsApi = {
  async options(category?: string) {
    const query = new URLSearchParams({ type: "external_recognition" });
    if (category) query.set("categoryCode", category);
    return (await api.get<Success<Schemas["FilingOptions"]>>(`${path}/filing-options?${query}`)).data;
  },
  async appealOptions(type: Exclude<FilingDraft["type"],"external_recognition">, fields: Record<string,string> = {}) {
    return get<Schemas["FilingOptions"]>(`${path}/filing-options?${new URLSearchParams({ type,...fields })}`);
  },
  async stage(draftKey: string, file: File, key: string, target?: { operation:"edit"|"reply"; requestId:string; promptId?:string }) {
    const form = new FormData();
    form.set("operation", target?.operation ?? "create");
    if (target) {
      form.set("requestId",target.requestId);
      if (target.promptId) form.set("promptId",target.promptId);
    } else form.set("draftKey", draftKey);
    form.set("file", file);
    return (await api.post<Success<Schemas["StageResult"]>>(`${path}/evidence-uploads`, form, { headers: headers(key) })).data;
  },
  async submit(input: FilingDraft, key: string) {
    return (await api.post<Success<RequestReceipt>>(path, input, { headers: headers(key) })).data;
  },
  async list(cursor?: string) {
    const suffix = cursor ? `?${new URLSearchParams({ cursor })}` : "";
    return (await api.get<Success<Schemas["RequestPage"]>>(path + suffix)).data;
  },
  async detail(id: string) {
    return (await api.get<Success<RequestDetail>>(detailPath(id))).data;
  },
  evidence(id: string, evidenceId: string, disposition: "inline" | "attachment") {
    return api.blob(`${detailPath(id)}/evidence/${encodeURIComponent(evidenceId)}?disposition=${disposition}`);
  },
  async mutate(id: string, type:"revisions"|"replies"|"withdrawal",
    body:Schemas["RevisionWrite"]|Schemas["ReplyWrite"]|Schemas["WithdrawalWrite"], key:string, version:number) {
    return (await api.post<Success<RequestReceipt>>(`${detailPath(id)}/${type}`,body,mutation(key,version))).data;
  },
  queue(cursor?: string) {
    return get<Schemas["AssignedRequestPage"]>(`/manager/appeals${cursor ? `?${new URLSearchParams({cursor})}` : ""}`);
  },
  reviewVersion(id: string) { return get<Schemas["OpenContext"]>(`${staffReview(id)}/review-context?view=open`); },
  reviewContext(id: string) { return get<Schemas["ReviewContext"]>(`${staffReview(id)}/review-context?view=review`); },
  async previewRecognition(id:string, body:Schemas["RecognitionProofReview"], version:number) {
    return requestsApi.previewScoringProof(id,body,version);
  },
  async previewScoringProof(id:string, body:Schemas["RecognitionProofReview"]|Schemas["NonActivityProofReview"], version:number) {
    return (await api.post<Success<Schemas["RecognitionProofResult"]>>(`${staffReview(id)}/review-context`,body,
      { headers:{ "If-Match":`"${version}"` } })).data;
  },
  async open(id: string, key: string, version: number) {
    return (await api.post<Success<Schemas["OpenResult"]>>(`${staffReview(id)}/open`,{open:true},mutation(key,version))).data;
  },
  async reviewAction(id: string, body: ReviewAction, key:string,version:number) {
    return (await api.post<Success<RequestReceipt>>(`${staffReview(id)}/actions`,body,mutation(key,version))).data;
  },
  windowOptions() { return get<Schemas["WindowOptions"]>("/manager/appeal-windows"); },
  window(faculty: string, term: string) { return get<Schemas["Window"]>(windowPath(faculty,term)); },
  async saveWindow(faculty: string,term:string,body:Schemas["WindowWrite"],key:string) {
    return (await api.put<Success<Schemas["WindowResult"]>>(windowPath(faculty,term),body,{headers:headers(key)})).data;
  },
};

export type ReviewAction = Schemas["Ask"] | Schemas["OrdinaryRejection"] | Schemas["DuplicateRejection"] |
  Schemas["ApproveActivity"] | Schemas["ApproveNonActivity"] | Schemas["ApproveRecognition"] |
  Schemas["AlreadyReflectedActivity"] | Schemas["AlreadyReflectedNonActivity"];
