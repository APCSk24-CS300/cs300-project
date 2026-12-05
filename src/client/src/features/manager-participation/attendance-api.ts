import { api, unwrap } from "@/libs/api-client";
import type { components } from "@/types/openapi.gen";

type Schema = components["schemas"];
type Envelope<T> = { success: boolean; data: T };
export type AttendanceState = Schema["AttendanceProposal"]["rows"][number]["attendanceState"];

const rosterPath = (activityId: string, sessionId: string) =>
  `/manager/activities/${encodeURIComponent(activityId)}/sessions/${encodeURIComponent(sessionId)}/attendance`;
const previewPath = (id: string) => `/manager/attendance-previews/${encodeURIComponent(id)}`;

async function readPreview(path: string, method: string, body?: unknown, revision?: string) {
  const res = await api.request<Envelope<Schema["AttendancePreview"]>>(path, method, {
    body, headers: revision ? { "If-Match": revision } : undefined,
  });
  const etag = res.headers.get("ETag");
  if (!etag) throw new Error("Preview revision is unavailable");
  return { data: unwrap(res.data), etag };
}
export type AttendancePreview = Awaited<ReturnType<typeof readPreview>>;

export const attendanceApi = {
  roster: async (activityId: string, sessionId: string, page: number) =>
    unwrap(await api.get<Envelope<Schema["AttendanceRoster"]>>(`${rosterPath(activityId, sessionId)}?page=${page}`)),
  create: (activityId: string, sessionId: string, body: Schema["AttendanceProposal"] | FormData) =>
    readPreview(`${rosterPath(activityId, sessionId)}/previews`, "POST", body),
  get: (id: string, page: number) => readPreview(`${previewPath(id)}?page=${page}`, "GET"),
  repair: (id: string, etag: string, body: Schema["AttendanceRepair"]) => readPreview(previewPath(id), "PATCH", body, etag),
  cancel: (id: string, etag: string) => api.delete(previewPath(id), { headers: { "If-Match": etag } }),
  confirm: async (id: string, etag: string, rowIds: string[]) =>
    unwrap(await api.post<Envelope<Schema["AttendanceReceipt"]>>(`${previewPath(id)}/confirm`, { rowIds }, { headers: { "If-Match": etag } })),
};
