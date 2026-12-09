/** Activity Management (UC-18, UC-19), manager only. Domain types derived from the contract (spec 007-activity-management). */
import { msg } from "@/i18n/message";
import type { components } from "@/types/openapi.gen";

type S = components["schemas"];

export type ActivityStatus = S["ManagerActivity"]["status"];
export type ActivityTopic = S["ManagerActivity"]["topic"];
export type AccessMode = S["ActivitySession"]["accessMode"];

export type ManagerActivity = S["ManagerActivity"];
export type ManagerActivitySummary = S["ManagerActivitySummary"];
export type ActivitySession = S["ActivitySession"];
export type ActivityEligibility = S["ActivityEligibility"];
export type ManagerActivityInput = S["ManagerActivityInput"];
export type ManagerActivityPatch = S["ManagerActivityPatch"];
export type ActivityAnnouncement = S["ActivityAnnouncement"];
export type ActivityHistoryEntry = S["ActivityHistoryEntry"];
export type NotificationOutcome = S["NotificationOutcome"];
export type ActivityAttachment = S["ActivityAttachment"];
export type ManagerOrganization = S["ManagerOrganization"];
export type ManagerScopeSummary = S["ManagerScopeSummary"];

/** The caller's scope: the organizations (with level, parent and how each got into scope) and the line shown on the list (D-081). */
export interface ManagerScope {
  items: ManagerOrganization[];
  summary: ManagerScopeSummary;
}
export type ManagerFaculty = S["ManagerFaculty"];
export type ManagerImportSession = S["ManagerImportSession"];
export type ManagerImportRow = S["ManagerImportRow"];

/** Training policy sections and the AI suggestions for them (spec 010-rag-section-suggestions). */
export type TrainingSection = S["TrainingSection"];
export type TrainingSectionSuggestion = S["TrainingSectionSuggestion"];
export type TrainingSectionSuggestionResult = S["TrainingSectionSuggestionResponse"]["data"];
export type TrainingSectionSuggestionRequest = S["TrainingSectionSuggestionRequest"];
export type ActivityTrainingSection = S["ActivityTrainingSection"];

/** The current policy and its sections; `policyKey` is null when no policy is loaded. */
export interface TrainingSectionList {
  policyKey: string | null;
  items: TrainingSection[];
}

export const STATUS_LABEL: Record<ActivityStatus, string> = {
  draft: msg("managerActivities.status.draft"),
  published: msg("managerActivities.status.published"),
  ongoing: msg("managerActivities.status.ongoing"),
  completed: msg("managerActivities.status.completed"),
  cancelled: msg("managerActivities.status.cancelled"),
};

export const TOPIC_LABEL: Record<ActivityTopic, string> = { a: msg("managerActivities.topic.a"), b: msg("managerActivities.topic.b"), neither: msg("managerActivities.topic.neither") };
export const ACCESS_LABEL: Record<AccessMode, string> = { online: msg("managerActivities.access.online"), offline: msg("managerActivities.access.offline"), hybrid: msg("managerActivities.access.hybrid") };

/** One page of a list, as the services return it. */
export interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

export interface ActivityListQuery {
  page?: number;
  limit?: number;
  status?: ActivityStatus | "";
  organizationId?: string;
  q?: string;
  /** Only the activities the manager may change (`canManage`). */
  manageable?: boolean;
  /** Only the activities the manager created. */
  createdByMe?: boolean;
}

/** An activity read together with its version (the `ETag`), which every write sends back as `If-Match`. */
export interface VersionedActivity {
  activity: ManagerActivity;
  version: number;
}

/** A field problem from `errors[]`, keyed by the contract path such as `sessions[1].endsAt`. */
export type FieldErrors = Record<string, string>;
