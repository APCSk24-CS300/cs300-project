import type { operations } from "@/types/openapi.gen";
import { api, unwrap, versionFromEtag, type ApiResponse } from "@/libs/api-client";
import type {
  ActivityListQuery, ActivityStatus, ManagerActivity, ManagerActivityInput, ManagerActivityPatch, ManagerActivitySummary, ManagerFaculty,
  ManagerOrganization, ManagerScope, Page, VersionedActivity,
} from "@/features/manager-activities/types/manager-activities";
import type { components } from "@/types/openapi.gen";

interface Envelope<T> {
  success: boolean;
  data: T;
}
type ListData = { items: ManagerActivitySummary[]; pagination: { page: number; limit: number; totalItems: number; totalPages: number } };
type Schemas = components["schemas"];

const ifMatch = (version: number) => ({ headers: { "If-Match": `"${version}"` } });

function versioned(res: ApiResponse<Envelope<ManagerActivity>>): VersionedActivity {
  const activity = unwrap(res.data);
  return { activity, version: versionFromEtag(res.headers) ?? activity.version };
}

/** Manager activities (UC-18): one HTTP service, mock and real mode differ only by configuration (the MSW handlers answer in mock mode). */
export const managerActivityService = {
  async list(query: ActivityListQuery = {}): Promise<Page<ManagerActivitySummary>> {
    const params = new URLSearchParams();
    params.set("page", String(query.page ?? 1));
    params.set("limit", String(query.limit ?? 10));
    if (query.status) params.set("status", query.status);
    if (query.organizationId) params.set("organizationId", query.organizationId);
    if (query.q?.trim()) params.set("q", query.q.trim());
    if (query.manageable) params.set("manageable", "true");
    if (query.createdByMe) params.set("createdByMe", "true");
    const data = unwrap(await api.get<Envelope<ListData>>(`/manager/activities?${params.toString()}`));
    return { items: data.items, ...data.pagination };
  },

  async get(activityId: string): Promise<VersionedActivity> {
    return versioned(await api.request<Envelope<ManagerActivity>>(`/manager/activities/${encodeURIComponent(activityId)}`, "GET"));
  },

  async create(input: ManagerActivityInput): Promise<VersionedActivity> {
    return versioned(await api.request<Envelope<ManagerActivity>>("/manager/activities", "POST", { body: input }));
  },

  /** `confirmCapacityReduction` goes in the patch after the manager accepted the warning. */
  async update(activityId: string, patch: ManagerActivityPatch, version: number): Promise<VersionedActivity> {
    return versioned(await api.request<Envelope<ManagerActivity>>(`/manager/activities/${encodeURIComponent(activityId)}`, "PATCH", { body: patch, ...ifMatch(version) }));
  },

  async publish(activityId: string, version: number, body: operations["publishManagerActivity"]["requestBody"]["content"]["application/json"]): Promise<VersionedActivity> {
    return versioned(await api.request<Envelope<ManagerActivity>>(`/manager/activities/${encodeURIComponent(activityId)}/publish`, "POST", { body, ...ifMatch(version) }));
  },

  async transition(activityId: string, to: Exclude<ActivityStatus, "draft" | "published">, version: number): Promise<VersionedActivity> {
    return versioned(await api.request<Envelope<ManagerActivity>>(`/manager/activities/${encodeURIComponent(activityId)}/transitions`, "POST", { body: { to }, ...ifMatch(version) }));
  },

  /** The scope of the caller (D-055): its organizations and the "Managing: ..." line. */
  async scope(): Promise<ManagerScope> {
    return unwrap(await api.get<Envelope<ManagerScope>>("/manager/organizations"));
  },

  async organizations(): Promise<ManagerOrganization[]> {
    return (await managerActivityService.scope()).items;
  },

  async faculties(): Promise<ManagerFaculty[]> {
    return unwrap(await api.get<Envelope<{ items: ManagerFaculty[] }>>("/manager/faculties")).items;
  },

  async categories(): Promise<Schemas["ManagerCategory"][]> {
    return unwrap(await api.get<Envelope<{ items: Schemas["ManagerCategory"][] }>>("/manager/categories")).items;
  },

  async semesters(): Promise<Schemas["ManagerSemester"][]> {
    return unwrap(await api.get<Envelope<{ items: Schemas["ManagerSemester"][] }>>("/manager/semesters")).items;
  },
};
