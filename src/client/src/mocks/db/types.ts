import type { MockManager } from "@/mocks/db/manager-activities";
import type { RoleCode } from "@/libs/roles";

export type AccountStatus = "active" | "inactive";

/** A user in the mock store (data-model §4). `passwordPlain` exists only in the mock. */
export interface MockUser {
  id: string;
  email: string;
  fullName: string;
  phoneNumber: string | null;
  role: RoleCode | null;
  status: AccountStatus;
  studentNumber: string | null;
  facultyId: string | null;
  passwordPlain: string;
  mustChangePassword: boolean;
  /** Same-origin avatar URL as the BE stores it (`/api/v1/profile/avatar/files/{name}`), or null (plan 006). */
  avatarUrl: string | null;
  version: number;
  createdAt: string;
}

export interface MockFaculty {
  id: string;
  code: string;
  name: string;
}

export interface MockRole {
  id: string;
  code: RoleCode;
  name: string;
  description: string;
}

export interface MockPermission {
  id: string;
  code: string;
  description: string;
}

/**
 * A University Services Hub link (BR `ServiceLink`, contract `UniversityService` incl. `version`).
 * Same shape as the backend sends (src/server/src/types/ServiceLink.ts).
 */
export interface MockServiceLink {
  id: string;
  name: string;
  url: string;
  description: string | null;
  displayOrder: number;
  isActive: boolean;
  version: number;
}

/** Failure-switch operation ids (contracts/mock-api.md). `:network` = network error instead of 500. */
export type OperationName =
  | "login"
  | "logout"
  | "me"
  | "changePassword"
  | "listUsers"
  | "createUser"
  | "listFaculties"
  | "getUser"
  | "updateUser"
  | "changeUserRole"
  | "changeUserStatus"
  | "listPermissions"
  | "getAccountPermissions"
  | "replaceAccountPermissions"
  | "previewDefaultApplication"
  | "applyDefault"
  | "replaceRolePermissions"
  | "listAuditLogs"
  | "uploadImport"
  | "confirmImport"
  | "reissuePassword"
  | "manageConfig"
  | "viewReports"
  | "listLookups"
  | "manageMemberships"
  | "manageAttachments"
  | "listManagerActivities"
  | "saveManagerActivity"
  | "publishManagerActivity"
  | "transitionManagerActivity"
  | "listManagerHistory"
  | "listAnnouncements"
  | "publishAnnouncement"
  | "viewManagerReport"
  | "exportManagerReport"
  | "importActivities"
  | "listRoles"
  | "listServices"
  | "manageServiceLinks"
  | "getProfile"
  | "getCalendar"
  | "exportCalendar"
  | "updateProfile"
  | "uploadAvatar"
  | "removeAvatar"
  | "aiChat"
  | "aiQuota"
  | "listAiFlags"
  | "reviewAiFlag"
  | "aiUsage"
  | "aiSettings"
  | "aiKnowledge"
  | "listTrainingSections"
  | "suggestTrainingSections";
/** `:conflict` = the BE's 409 when another avatar update won the compare-and-set (UC-03 A9). */
/** `aiChat:rate-limited` / `aiChat:unavailable` = the BE's 429 (10 per minute) and 503 (AI down or out of quota). */
/** `suggestTrainingSections:rate-limited` / `:unavailable` = the BE's 429 AI_QUOTA_EXCEEDED and 503 AI_UNAVAILABLE (spec 010). */
export type OperationId =
  | OperationName
  | `${OperationName}:network`
  | "uploadAvatar:conflict"
  | "removeAvatar:conflict"
  | "aiChat:rate-limited"
  | "aiChat:unavailable"
  /** The BE's 429 when a usage bar is full or the assistant is paused for the student (specs/003 FR-017, FR-020). */
  | "aiChat:quota-full"
  | "aiChat:paused"
  | "suggestTrainingSections:rate-limited"
  | "suggestTrainingSections:unavailable"
  /** The BE's 429 AI_QUOTA_EXCEEDED and 503 when embedding a knowledge upload fails (specs/003 T076); `:partial` = after some pieces were saved. */
  | "aiKnowledge:quota"
  | "aiKnowledge:unavailable"
  | "aiKnowledge:partial";

/** One row of an import session: what validation said about one line of the uploaded file. */
export interface MockImportRow {
  rowNumber: number;
  status: "valid" | "invalid";
  action: "create" | "update" | "none" | null;
  errors: { field: string; code: string; message: string }[];
  proposedValues: Record<string, unknown>;
}

/** A validated upload waiting for confirm (spec FR-009..FR-014). `expired` is derived from `expiresAt`. */
export interface MockImport {
  id: string;
  resource: string;
  status: "validated" | "confirmed" | "cancelled";
  fileName: string;
  rows: MockImportRow[];
  createdBy: string;
  result: { created: number; updated: number; skipped: number } | null;
  createdAt: string;
  expiresAt: string;
}

/** Categories, criteria and scoring policy versions of System Configuration (UC-30). */
export interface MockConfig {
  categories: { id: string; name: string; description: string; active: boolean; version: number }[];
  /** Activities that use each category id. */
  activitiesByCategory: Record<string, number>;
  criteria: { id: string; code: string; name: string; description: string; active: boolean; version: number }[];
  versions: {
    id: string;
    criterionId: string;
    semesterId: string;
    activationAt: string;
    /** Null while the version is a draft. */
    activatedAt: string | null;
    weight: number;
    minPoints: number;
    maxPoints: number;
    semesterCap: number;
    version: number;
  }[];
  /** Version ids that awards were made under; they never change. */
  usedVersions: string[];
  awardsByCriterion: Record<string, number>;
  semesterIds: string[];
  seq: number;
}

/** One audit entry (BR-ADM-03): who changed what, why, and the values before and after. */
export interface MockAudit {
  id: string;
  occurredAt: string;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string | null;
  beforeValues: Record<string, unknown> | null;
  afterValues: Record<string, unknown> | null;
}

export interface MockDb {
  version: 1;
  users: MockUser[];
  faculties: MockFaculty[];
  roles: MockRole[];
  permissions: MockPermission[];
  /** Role defaults (specs/008-permission-model). */
  rolePermissions: Record<string, string[]>;
  /** Account sets; see mocks/db/permissions.ts. Older stores lack it; `readDb` migrates. */
  userPermissions?: Record<string, string[]>;
  /** Tokens issued by the mock: jti -> user id. Unknown jti = forged token. */
  issuedTokens: Record<string, string>;
  revokedTokenIds: string[];
  loginAttempts: Record<string, { consecutiveFailures: number; lockedUntil?: string }>;
  failures: OperationId[];
  nextUserSeq: number;
  /** Hub links (plan 005). Older stores lack them; `readDb` migrates (see store.ts). */
  serviceLinks: MockServiceLink[];
  nextServiceLinkId: number;
  /** Administration (specs/006-system-admin). Older stores lack them; `readDb` migrates (see store.ts). */
  audit?: MockAudit[];
  imports?: MockImport[];
  config?: MockConfig;
  roleVersions?: Record<string, number>;
  /** Activity Management (specs/007-activity-management). Older stores lack it; `ensureManager` adds it. */
  manager?: MockManager;
  /** AI flags saved for review (specs/003 FR-032, FR-033). Older stores lack it. */
  aiFlags?: MockAiFlag[];
  /** Units used on the AI usage bars, by user id (FR-015). Older stores lack it. */
  aiUsage?: Record<string, { fiveHour: number; fiveHourEndsAt: string | null; week: number }>;
  /** `ai.*` settings as typed values (specs/003 FR-026). Older stores lack them; the handler fills the defaults. */
  aiSettings?: Record<string, unknown>;
  /** Per-user AI limits set by administrators (FR-027), by user id. */
  aiUserQuotas?: Record<string, { limit5h: number | null; limitWeek: number | null; aiDisabled: boolean; reason: string | null; updatedAt: string | null }>;
  /** AI knowledge documents uploaded by administrators (specs/003 T076). Older stores lack it. */
  aiKnowledge?: MockKnowledgeSource[];
}

/** One uploaded knowledge document as `GET /admin/ai/knowledge` summarises it, plus its text (the BE keeps chunks, not the text). */
export interface MockKnowledgeSource {
  sourceType: string;
  sourceId: string;
  title: string;
  audience: string;
  chunks: number;
  flaggedChunks: number;
  facultyIds: string[] | null;
  validUntil: string | null;
  updatedAt: string;
}

/** One flagged AI request as the BE's review queue returns it (camelCase, redacted texts). */
export interface MockAiFlag {
  flagId: string;
  requestId: string;
  userId: string | null;
  category: string;
  severity: "low" | "medium" | "high";
  status: "open" | "false_positive" | "confirmed_abuse" | "bypass_found";
  redactedPrompt: string | null;
  createdAt: string;
  expiresAt: string;
  reviewedAt: string | null;
  modelReply: string | null;
  history: { role: "user" | "assistant"; text: string }[];
  reviewedBy: string | null;
  reviewNote: string | null;
}
