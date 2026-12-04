import { api, unwrap } from "@/libs/api-client";
import type { components } from "@/types/openapi.gen";
import type {
  Category,
  CategoryForm,
  Criterion,
  CriterionForm,
  PolicyForm,
  PolicyPreview,
  PolicyStatus,
  PolicyVersion,
} from "@/features/admin-config/types/admin-config";

type Schemas = components["schemas"];
interface Envelope<T> {
  success: boolean;
  data: T;
}

const STATUSES: readonly string[] = ["draft", "scheduled", "active", "superseded"];

export function toPolicyVersion(dto: Schemas["ScoringPolicyVersion"]): PolicyVersion {
  return {
    id: dto.id ?? "",
    criterionId: dto.criterionId ?? "",
    semesterId: dto.semesterId ?? "",
    activationAt: new Date(dto.activationAt ?? 0),
    weight: dto.weight ?? 0,
    minPoints: dto.minPoints ?? 0,
    maxPoints: dto.maxPoints ?? 0,
    semesterCap: dto.semesterCap ?? 0,
    isUsed: dto.isUsed ?? false,
    status: (STATUSES.includes(dto.status ?? "") ? dto.status : "draft") as PolicyStatus,
    version: dto.version ?? 1,
  };
}

export function toCategory(dto: Schemas["ActivityCategory"]): Category {
  return {
    id: dto.id ?? "",
    name: dto.name ?? "",
    description: dto.description ?? "",
    isActive: dto.isActive !== false,
    activityCount: dto.activityCount ?? 0,
    version: dto.version ?? 1,
  };
}

export function toCriterion(dto: Schemas["ScoreCriterion"]): Criterion {
  return {
    id: dto.id ?? "",
    code: dto.code ?? "",
    name: dto.name ?? "",
    description: dto.description ?? "",
    isActive: dto.isActive !== false,
    policyVersions: (dto.policyVersions ?? []).map(toPolicyVersion),
    awardCount: dto.awardCount ?? 0,
    version: dto.version ?? 1,
  };
}

/** UTC+7 (Vietnam) has no daylight saving, so a local date and time maps to a fixed offset. */
export function toActivationIso(local: string): string {
  return `${local.length === 16 ? `${local}:00` : local}+07:00`;
}

/** UC-30 service contract: one HTTP implementation, mocked by MSW. Domain types only. */
export interface AdminConfigService {
  listCategories(includeInactive: boolean): Promise<Category[]>;
  createCategory(form: CategoryForm, reason: string): Promise<Category>;
  updateCategory(id: string, form: CategoryForm, version: number, reason: string): Promise<Category>;
  /** Deactivates; refused with CATEGORY_IN_USE while activities use it. */
  deactivateCategory(id: string, version: number, reason: string): Promise<void>;
  listCriteria(includeInactive: boolean): Promise<Criterion[]>;
  createCriterion(form: CriterionForm, reason: string): Promise<Criterion>;
  updateCriterion(id: string, form: Pick<CriterionForm, "name" | "description">, version: number, reason: string): Promise<Criterion>;
  deactivateCriterion(id: string, version: number, reason: string): Promise<void>;
  /** Creates a draft rule version; nothing changes until it is activated. */
  createPolicyVersion(criterionId: string, form: PolicyForm, reason: string): Promise<PolicyVersion>;
  previewPolicyVersion(criterionId: string, versionId: string): Promise<PolicyPreview>;
  activatePolicyVersion(criterionId: string, versionId: string, version: number, reason: string): Promise<PolicyVersion>;
}

const ifMatch = (version: number) => ({ "If-Match": `"${version}"` });
const enc = encodeURIComponent;

class HttpAdminConfigService implements AdminConfigService {
  async listCategories(includeInactive: boolean) {
    const response = await api.get<Envelope<Schemas["ActivityCategory"][]>>(`/admin/activity-categories?includeInactive=${includeInactive}`);
    return unwrap(response).map(toCategory);
  }

  async createCategory(form: CategoryForm, reason: string) {
    const response = await api.post<Envelope<Schemas["ActivityCategory"]>>("/admin/activity-categories", {
      name: form.name.trim(),
      description: form.description.trim(),
      reason: reason.trim(),
    });
    return toCategory(unwrap(response));
  }

  async updateCategory(id: string, form: CategoryForm, version: number, reason: string) {
    const response = await api.patch<Envelope<Schemas["ActivityCategory"]>>(
      `/admin/activity-categories/${enc(id)}`,
      { name: form.name.trim(), description: form.description.trim(), reason: reason.trim() },
      { headers: ifMatch(version) },
    );
    return toCategory(unwrap(response));
  }

  async deactivateCategory(id: string, version: number) {
    await api.delete(`/admin/activity-categories/${enc(id)}`, { headers: ifMatch(version) });
  }

  async listCriteria(includeInactive: boolean) {
    const response = await api.get<Envelope<Schemas["ScoreCriterion"][]>>(`/admin/score-criteria?includeInactive=${includeInactive}`);
    return unwrap(response).map(toCriterion);
  }

  async createCriterion(form: CriterionForm, reason: string) {
    const response = await api.post<Envelope<Schemas["ScoreCriterion"]>>("/admin/score-criteria", {
      code: form.code.trim(),
      name: form.name.trim(),
      description: form.description.trim(),
      reason: reason.trim(),
    });
    return toCriterion(unwrap(response));
  }

  async updateCriterion(id: string, form: Pick<CriterionForm, "name" | "description">, version: number, reason: string) {
    const response = await api.patch<Envelope<Schemas["ScoreCriterion"]>>(
      `/admin/score-criteria/${enc(id)}`,
      { name: form.name.trim(), description: form.description.trim(), reason: reason.trim() },
      { headers: ifMatch(version) },
    );
    return toCriterion(unwrap(response));
  }

  async deactivateCriterion(id: string, version: number) {
    await api.delete(`/admin/score-criteria/${enc(id)}`, { headers: ifMatch(version) });
  }

  async createPolicyVersion(criterionId: string, form: PolicyForm, reason: string) {
    const response = await api.post<Envelope<Schemas["ScoringPolicyVersion"]>>(`/admin/score-criteria/${enc(criterionId)}/policy-versions`, {
      semesterId: form.semesterId.trim(),
      activationAt: toActivationIso(form.activationAt),
      weight: Number(form.weight),
      minPoints: Number(form.minPoints),
      maxPoints: Number(form.maxPoints),
      semesterCap: Number(form.semesterCap),
      reason: reason.trim(),
    });
    return toPolicyVersion(unwrap(response));
  }

  async previewPolicyVersion(criterionId: string, versionId: string) {
    const response = await api.post<Envelope<Schemas["PolicyImpactPreview"]>>(`/admin/score-criteria/${enc(criterionId)}/policy-versions/${enc(versionId)}/preview`);
    const dto = unwrap(response);
    return {
      versionId: dto.versionId ?? versionId,
      criterionId: dto.criterionId ?? criterionId,
      affectedSemesters: dto.affectedSemesters ?? [],
      currentVersion: dto.currentVersion ? toPolicyVersion(dto.currentVersion) : null,
      proposedVersion: toPolicyVersion(dto.proposedVersion ?? {}),
      affectedActivityCount: dto.affectedActivityCount ?? 0,
      existingAwardCount: dto.existingAwardCount ?? 0,
      warnings: dto.warnings ?? [],
    } satisfies PolicyPreview;
  }

  async activatePolicyVersion(criterionId: string, versionId: string, version: number, reason: string) {
    const response = await api.post<Envelope<Schemas["ScoringPolicyVersion"]>>(
      `/admin/score-criteria/${enc(criterionId)}/policy-versions/${enc(versionId)}/activate`,
      { reason: reason.trim() },
      { headers: ifMatch(version) },
    );
    return toPolicyVersion(unwrap(response));
  }
}

export const adminConfigService: AdminConfigService = new HttpAdminConfigService();
