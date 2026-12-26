import { api, unwrap } from "@/libs/api-client";
import type { components } from "@/types/openapi.gen";
import type { ParticipationLocale } from "../participation-shared/locale";

type Schema = components["schemas"];
type Envelope<T> = { success: boolean; data: T };
export type AttendanceActivity = Schema["UC21Activity"];
export type AttendanceSummary = Schema["UC21ActivitySummary"];
export type AttendanceSession = Schema["UC21Session"];
export type AttendanceStudent = Schema["UC21Student"];
export type ManualAttendance = Schema["UC21ManualDraft"];
export type AttendanceOperation = Schema["UC21Operation"];
export type AttendancePreviewData = Schema["UC21Preview"];
export type AttendanceConfirmation = Schema["UC21Confirmation"];
export type ParticipationConfirmationResult = Schema["UC21VersionResult"];
export type OfficialParticipationVersion = Schema["UC21Version"];
export type AttendanceAmendment = Schema["UC21PreviewUpdate"];
export type AttendanceListState = Schema["UC21ListState"];
export type AttendanceFilters = {
  q?: string;
  categoryId?: string;
  resultState?: Schema["UC21ResultState"];
  initialOverdue?: boolean;
  page?: number;
};
type PreviewView = AttendancePreviewData["view"];

const root = "/manager/attendance-result";
const activities = root + "/activities";
const activityPath = (id: string) => activities + "/" + encodeURIComponent(id);
const scoringPath = (id: string) => `/manager/activities/${encodeURIComponent(id)}/training-policy`;
const sessionPath = (id: string, session: string) => activityPath(id) + "/sessions/" + encodeURIComponent(session);
const previewPath = (id: string) => root + "/previews/" + encodeURIComponent(id);
const query = (values: Record<string, string | number | boolean | undefined>) => {
  const result = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) if (value !== undefined && value !== "") result.set(name, String(value));
  return result.size ? "?" + result.toString() : "";
};
const match = (etag: string) => ({ "If-Match": etag });

export class AttendanceSnapshotChanged extends Error {}

async function tagged<T>(path: string, method = "GET", body?: unknown, etag?: string) {
  const response = await api.request<Envelope<T>>(path, method, { body, headers: etag ? match(etag) : undefined });
  const revision = response.headers.get("ETag");
  if (!revision) throw new Error("The server did not provide an evidence revision");
  return { data: unwrap(response.data), etag: revision, location: response.headers.get("Location") };
}

async function preview(path: string, method = "GET", body?: unknown, etag?: string) {
  const result = await tagged<AttendancePreviewData>(path, method, body, etag);
  const endpoint = previewPath(result.data.previewId);
  // Match the canonical scoped Location. Never follow a server-provided URL outside the shared client.
  if (method === "POST" && result.location !== "/api/v1" + endpoint) {
    throw new Error("The server did not identify the created attendance preview");
  }
  return { data: result.data, etag: result.etag, endpoint };
}
export type AttendancePreview = Awaited<ReturnType<typeof preview>>;

export const attendanceApi = {
  queue: async (filter: AttendanceFilters) =>
    unwrap(await api.get<Envelope<Schema["UC21Queue"]>>(activities + query({ ...filter, limit: 10 }))),
  activity: async (activityId: string) =>
    unwrap(await api.get<Envelope<AttendanceActivity>>(activityPath(activityId))),
  proposal: (activityId: string, page: number) =>
    tagged<Schema["UC21Proposal"]>(activityPath(activityId) + "/proposal" + query({ page, limit: 10 })),
  scoringOptions: async (activityId: string) =>
    unwrap(await api.get<Envelope<Schema["ActivityTrainingPolicyOptions"]>>(scoringPath(activityId))),
  versions: async (activityId: string, page: number) =>
    unwrap(await api.get<Envelope<Schema["UC21Versions"]>>(activityPath(activityId) + "/versions" + query({ page, limit: 10 }))),
  version: async (activityId: string, version: number, page: number) =>
    unwrap(await api.get<Envelope<OfficialParticipationVersion>>(activityPath(activityId) + `/versions/${version}` + query({ page, limit: 10 }))),
  exportLatest: (activityId: string, language: ParticipationLocale) =>
    api.request<Blob>(activityPath(activityId) + "/export" + query({ language }), "GET", {
      responseType: "blob", headers: { Accept: "application/pdf" },
    }),
  confirmParticipation: async (activityId: string, etag: string) =>
    unwrap(await api.post<Envelope<ParticipationConfirmationResult>>(activityPath(activityId) + "/versions",
      { confirmed: true } satisfies Schema["UC21VersionConfirmation"], { headers: match(etag) })),
  session: (activityId: string, sessionId: string, view: "registered" | "attendees", page = 1, q = "", limit = 10) =>
    tagged<AttendanceSession>(sessionPath(activityId, sessionId) + query({ view, page, q, limit })),
  snapshot: async (activityId: string, sessionId: string) => {
    const read = (page: number) => attendanceApi.session(activityId, sessionId, "attendees", page, "", 100);
    const base = await read(1);
    const items = [...base.data.items];
    for (let page = 2; page <= base.data.pagination.totalPages; page++) {
      const next = await read(page);
      if (next.etag !== base.etag || next.data.pagination.totalItems !== base.data.pagination.totalItems) {
        throw new AttendanceSnapshotChanged();
      }
      items.push(...next.data.items);
    }
    return { ...base, data: { ...base.data, items } };
  },
  create: (activityId: string, sessionId: string, body: ManualAttendance) =>
    preview(sessionPath(activityId, sessionId) + "/previews", "POST", body),
  upload: (activityId: string, sessionId: string, file: File) => {
    const body = new FormData();
    body.append("file", file);
    return preview(sessionPath(activityId, sessionId) + "/previews", "POST", body);
  },
  history: async (activityId: string, page: number) =>
    unwrap(await api.get<Envelope<Schema["UC21History"]>>(activityPath(activityId) + "/history" + query({ page, limit: 10 }))),
  get: (draft: AttendancePreview, view: PreviewView, page = 1) => preview(draft.endpoint + query({ view, page })),
  repair: (draft: AttendancePreview, body: AttendanceAmendment) => preview(draft.endpoint, "PATCH", body, draft.etag),
  cancel: (draft: AttendancePreview) => api.delete<Envelope<Schema["UC21Cancelled"]>>(draft.endpoint, { headers: match(draft.etag) }),
  confirm: async (draft: AttendancePreview, body: AttendanceConfirmation) =>
    unwrap(await api.post<Envelope<Schema["UC21Receipt"]>>(draft.endpoint + "/confirm", body, { headers: match(draft.etag) })),
  deleteList: async (activityId: string, sessionId: string, etag: string, body: Schema["UC21DestructiveConfirmation"]) =>
    unwrap(await api.post<Envelope<Schema["UC21Receipt"]>>(sessionPath(activityId, sessionId) + "/delete-list", body, { headers: match(etag) })),
};
