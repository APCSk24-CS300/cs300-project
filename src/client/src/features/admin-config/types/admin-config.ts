import { msg } from "@/i18n/message";
/** System Configuration (UC-30): activity categories, training-score criteria and their scoring policy versions. */

export interface Category {
  id: string;
  name: string;
  description: string;
  isActive: boolean;
  /** Activities that use the category; a used category cannot be deactivated. */
  activityCount: number;
  /** The ETag, sent as If-Match. */
  version: number;
}

export type PolicyStatus = "draft" | "scheduled" | "active" | "superseded";

export interface PolicyVersion {
  id: string;
  criterionId: string;
  semesterId: string;
  activationAt: Date;
  weight: number;
  minPoints: number;
  maxPoints: number;
  semesterCap: number;
  /** True once awards used it; it then never changes. */
  isUsed: boolean;
  status: PolicyStatus;
  version: number;
}

export interface Criterion {
  id: string;
  code: string;
  name: string;
  description: string;
  isActive: boolean;
  policyVersions: PolicyVersion[];
  awardCount: number;
  version: number;
}

export interface PolicyPreview {
  versionId: string;
  criterionId: string;
  affectedSemesters: string[];
  currentVersion: PolicyVersion | null;
  proposedVersion: PolicyVersion;
  affectedActivityCount: number;
  existingAwardCount: number;
  warnings: string[];
}

export interface CategoryForm {
  name: string;
  description: string;
}

export interface CriterionForm {
  code: string;
  name: string;
  description: string;
}

/** What an administrator enters for a new scoring rule; it is created as a draft. */
export interface PolicyForm {
  semesterId: string;
  /** `datetime-local` value, read as Vietnam time (UTC+7). */
  activationAt: string;
  weight: string;
  minPoints: string;
  maxPoints: string;
  semesterCap: string;
}

export const PROTECTED_STATUS_LABEL: Record<PolicyStatus, string> = {
  draft: msg("adminConfig.policyStatus.draft"),
  scheduled: msg("adminConfig.policyStatus.scheduled"),
  active: msg("adminConfig.policyStatus.active"),
  superseded: msg("adminConfig.policyStatus.superseded"),
};
