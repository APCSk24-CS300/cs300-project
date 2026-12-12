// Activity categories, training-score criteria and scoring policy versions (UC-30), shaped like openapi.yaml.
import type { ChangeContext } from './AdminUser.ts';

export interface Category {
	id: string,
	name: string,
	description: string,
	isActive: boolean,
	/** Activities that use this category (read-only). A used category cannot be deactivated. */
	activityCount: number,
	version: number
}

/** `draft` until activated; `scheduled` when activated for a future time; `active`; `superseded` by a later active version. */
export type PolicyStatus = 'draft' | 'scheduled' | 'active' | 'superseded';

export interface PolicyVersion {
	id: string,
	criterionId: string,
	semesterId: string,
	activationAt: string,
	weight: number,
	minPoints: number,
	maxPoints: number,
	semesterCap: number,
	/** True once any award used this version; it is then immutable. */
	isUsed: boolean,
	status: PolicyStatus,
	version: number
}

export interface Criterion {
	id: string,
	code: string,
	name: string,
	description: string,
	isActive: boolean,
	policyVersions: PolicyVersion[],
	/** Awards recorded under this criterion (read-only). */
	awardCount: number,
	version: number
}

export interface NewCategory { name: string, description: string | null }
export interface CategoryPatch { name?: string, description?: string | null, isActive?: boolean }
export interface NewCriterion { code: string, name: string, description: string | null }
export interface CriterionPatch { name?: string, description?: string | null, isActive?: boolean }

export interface NewPolicyVersion {
	semesterId: string,
	activationAt: Date,
	weight: number,
	minPoints: number,
	maxPoints: number,
	semesterCap: number
}

/** openapi.yaml `PolicyImpactPreview`: what activating a version changes. Nothing is recalculated. */
export interface PolicyPreview {
	versionId: string,
	criterionId: string,
	affectedSemesters: string[],
	currentVersion: PolicyVersion | null,
	proposedVersion: PolicyVersion,
	affectedActivityCount: number,
	existingAwardCount: number,
	warnings: string[]
}

export type CategoryChange =
	| { kind: 'ok', category: Category }
	| { kind: 'not_found' }
	| { kind: 'precondition_failed', current: Category }
	| { kind: 'duplicate' }
	| { kind: 'in_use', activityCount: number };

export type CriterionChange =
	| { kind: 'ok', criterion: Criterion }
	| { kind: 'not_found' }
	| { kind: 'precondition_failed', current: Criterion }
	| { kind: 'duplicate' };

export type PolicyChange =
	| { kind: 'ok', version: PolicyVersion }
	| { kind: 'not_found' }
	| { kind: 'unknown_semester' }
	| { kind: 'duplicate', used: boolean }
	| { kind: 'precondition_failed', current: PolicyVersion }
	| { kind: 'invalid_state', message: string };

/** What a configuration import knows about the data it validates against. */
export interface ConfigImportLookups {
	categories: { id: string, name: string, isActive: boolean, activityCount: number }[],
	criteria: { id: string, code: string, name: string, awardCount: number }[],
	versions: { criterionId: string, criterionCode: string, semesterId: string, activationAt: string, isUsed: boolean }[],
	semesterIds: string[]
}

/** Rows a configuration import applies in one transaction. */
export interface PreparedCategoryRow {
	rowNumber: number,
	name: string,
	description: string | null,
	isActive: boolean
}

export interface PreparedCriterionRow {
	rowNumber: number,
	code: string,
	name: string,
	description: string | null,
	policy: NewPolicyVersion | null
}

export interface AdminConfigStore {
	listCategories(includeInactive: boolean): Promise<Category[]>,
	createCategory(input: NewCategory, ctx: ChangeContext): Promise<CategoryChange>,
	updateCategory(id: string, patch: CategoryPatch, version: number | null, ctx: ChangeContext): Promise<CategoryChange>,
	/** Deactivates (never deletes). A category used by activities is refused with <code>in_use</code> (UC-30 A6). */
	deactivateCategory(id: string, version: number | null, ctx: ChangeContext): Promise<CategoryChange>,

	listCriteria(includeInactive: boolean, semesterId: string | null): Promise<Criterion[]>,
	getCriterion(id: string): Promise<Criterion | null>,
	createCriterion(input: NewCriterion, ctx: ChangeContext): Promise<CriterionChange>,
	updateCriterion(id: string, patch: CriterionPatch, version: number | null, ctx: ChangeContext): Promise<CriterionChange>,
	deactivateCriterion(id: string, version: number | null, ctx: ChangeContext): Promise<CriterionChange>,

	listPolicyVersions(criterionId: string): Promise<PolicyVersion[] | null>,
	/** Creates a draft. Never edits an existing version. */
	createPolicyVersion(criterionId: string, input: NewPolicyVersion, ctx: ChangeContext): Promise<PolicyChange>,
	/** Draft to scheduled or active. Earlier versions and the awards made under them are not touched. */
	activatePolicyVersion(criterionId: string, versionId: string, version: number | null, ctx: ChangeContext): Promise<PolicyChange>,
	previewPolicyVersion(criterionId: string, versionId: string): Promise<PolicyPreview | null>,

	importLookups(): Promise<ConfigImportLookups>
}
