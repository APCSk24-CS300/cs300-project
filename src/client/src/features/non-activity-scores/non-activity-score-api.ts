import { api, unwrap } from "@/libs/api-client";
import type { components } from "@/types/openapi.gen";

type Schema = components["schemas"];
type Envelope<T> = { data: T };
export type CountScope = Pick<Schema["CountProposal"], "facultyId" | "semesterId">;

const path = "/manager/non-activity-scores";
const previewPath = (id: string) => `/manager/non-activity-score-previews/${encodeURIComponent(id)}`;
const get = async <T,>(url: string) => unwrap(await api.get<Envelope<T>>(url));
const match = (etag: string) => ({ "If-Match": etag });

async function readPreview(url: string, method: string, body?: unknown, revision?: string) {
  const response = await api.request<Envelope<Schema["CountPreview"]>>(url, method, {
    body, headers: revision ? match(revision) : undefined,
  });
  const etag = response.headers.get("ETag");
  if (!etag) throw new Error("Preview revision is unavailable");
  return { data: unwrap(response.data), etag };
}

export type CountReview = Awaited<ReturnType<typeof readPreview>>;

export const nonActivityScoreApi = {
  faculties: () => get<{ items: Schema["Function7FacultyRef"][] }>(`${path}/faculties`),
  semesters: (facultyId: string) =>
    get<{ items: Schema["Function7SemesterRef"][] }>(`${path}/semesters?${new URLSearchParams({ facultyId })}`),
  criteria: (scope: CountScope) =>
    get<{ items: Schema["PolicyChoice"][]; pagination: Schema["Pagination"] }>(
      `${path}/criteria?${new URLSearchParams({ ...scope, limit: "100" })}`,
    ),
  create: (body: Schema["CountProposal"] | FormData) => readPreview(`${path}/previews`, "POST", body),
  get: (id: string, page = 1) => readPreview(`${previewPath(id)}?page=${page}`, "GET"),
  repair: (id: string, etag: string, body: Schema["CountRepair"]) => readPreview(previewPath(id), "PATCH", body, etag),
  cancel: (id: string, etag: string) => api.delete(previewPath(id), { headers: match(etag) }),
  confirm: async (id: string, etag: string, body: Schema["ConfirmCountPreview"]) =>
    unwrap(await api.post<Envelope<Schema["CountReceipt"]>>(`${previewPath(id)}/confirm`, body, { headers: match(etag) })),
};
