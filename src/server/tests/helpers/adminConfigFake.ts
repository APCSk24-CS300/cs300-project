// In-memory configuration store (UC-30) with the same rules as AdminConfigRepository: names and codes are unique, a used
// category cannot be deactivated, a policy version is only ever created as a draft and activated (never edited), history is
// untouched, every change is audited, and a failed write changes nothing. Borrows the clock, audit list and failure switch
// from FakeAdminWorld (D-006).
import type { ChangeContext } from '../../src/types/AdminUser.ts';
import type {
	AdminConfigStore, Category, CategoryChange, CategoryPatch, ConfigImportLookups, Criterion, CriterionChange, CriterionPatch, NewCategory,
	NewCriterion, NewPolicyVersion, PolicyChange, PolicyPreview, PolicyVersion
} from '../../src/types/AdminConfig.ts';
import { policyStatus, type PolicyTimes } from '../../src/helper/policyStatus.ts';
import type { FakeAdminWorld } from './adminWorld.ts';

interface CategoryRow { id: string, name: string, description: string | null, active: boolean, version: number }
interface CriterionRow { id: string, code: string, name: string, description: string | null, active: boolean, version: number }
interface VersionRow {
	id: string, criterionId: string, semesterId: string, activationAt: Date, activatedAt: Date | null,
	weight: number, minPoints: number, maxPoints: number, semesterCap: number, version: number
}

export class FakeConfigState {
	categories: CategoryRow[] = [
		{ id: '1', name: 'Volunteering', description: 'Community work', active: true, version: 1 },
		{ id: '2', name: 'Research', description: null, active: true, version: 1 }
	];
	/** Activities that use each category. */
	activitiesByCategory = new Map<string, number>([['1', 3]]);
	criteria: CriterionRow[] = [
		{ id: '1', code: 'SEED-COMMUNITY', name: 'Community engagement', description: null, active: true, version: 1 },
		{ id: '2', code: 'SEED-ACADEMIC', name: 'Academic development', description: null, active: true, version: 1 }
	];
	versions: VersionRow[] = [
		{ id: '1', criterionId: '1', semesterId: '20261', activationAt: new Date('2026-09-01T00:00:00+07:00'), activatedAt: new Date('2026-09-01T00:00:00+07:00'), weight: 1, minPoints: 0, maxPoints: 10, semesterCap: 30, version: 1 },
		{ id: '2', criterionId: '2', semesterId: '20261', activationAt: new Date('2026-09-01T00:00:00+07:00'), activatedAt: new Date('2026-09-01T00:00:00+07:00'), weight: 1, minPoints: 0, maxPoints: 10, semesterCap: 30, version: 1 }
	];
	/** Versions that awards were made under (immutable). */
	usedVersions = new Set<string>(['1']);
	awardsByCriterion = new Map<string, number>([['1', 5]]);
	semesterIds = ['20261', '20262'];
	private seq = 100;
	nextId(): string { return String(++this.seq); }
}

export class FakeAdminConfigStore implements AdminConfigStore {
	readonly state = new FakeConfigState();
	private readonly w: FakeAdminWorld;
	constructor(world: FakeAdminWorld) { this.w = world; }

	/** For all-or-nothing imports: a copy of the whole configuration state and a way back to it. */
	snapshot(): FakeConfigState { return structuredClone(this.state); }
	restore(snapshot: FakeConfigState): void { Object.assign(this.state, snapshot); }

	private times(): PolicyTimes[] {
		return this.state.versions.map(v => ({ id: v.id, criterionId: v.criterionId, semesterId: v.semesterId, activationAt: v.activationAt, activatedAt: v.activatedAt }));
	}
	private versionView(v: VersionRow): PolicyVersion {
		const all = this.times();
		return {
			id: v.id, criterionId: v.criterionId, semesterId: v.semesterId, activationAt: v.activationAt.toISOString(), weight: v.weight, minPoints: v.minPoints,
			maxPoints: v.maxPoints, semesterCap: v.semesterCap, isUsed: this.state.usedVersions.has(v.id),
			status: policyStatus(all.find(t => t.id === v.id)!, all, new Date(this.w.now())), version: v.version
		};
	}
	private categoryView(c: CategoryRow): Category {
		return { id: c.id, name: c.name, description: c.description ?? '', isActive: c.active, activityCount: this.state.activitiesByCategory.get(c.id) ?? 0, version: c.version };
	}
	private criterionView(c: CriterionRow): Criterion {
		return {
			id: c.id, code: c.code, name: c.name, description: c.description ?? '', isActive: c.active,
			policyVersions: this.state.versions.filter(v => v.criterionId === c.id).map(v => this.versionView(v)),
			awardCount: this.state.awardsByCriterion.get(c.id) ?? 0, version: c.version
		};
	}
	private sameName(a: string, b: string) { return a.trim().toLowerCase() === b.trim().toLowerCase(); }

	async listCategories(includeInactive: boolean) { return this.state.categories.filter(c => includeInactive || c.active).map(c => this.categoryView(c)); }

	async createCategory(input: NewCategory, ctx: ChangeContext): Promise<CategoryChange> {
		if (this.state.categories.some(c => this.sameName(c.name, input.name))) return { kind: 'duplicate' };
		this.w.maybeFail();
		const row = { id: this.state.nextId(), name: input.name, description: input.description, active: true, version: 1 };
		this.state.categories.push(row);
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'ActivityCategory', entityId: row.id, action: 'category.create', reason: ctx.reason, after: { name: row.name, description: row.description } });
		return { kind: 'ok', category: this.categoryView(row) };
	}

	async updateCategory(id: string, patch: CategoryPatch, version: number | null, ctx: ChangeContext): Promise<CategoryChange> {
		const c = this.state.categories.find(x => x.id === id);
		if (!c) return { kind: 'not_found' };
		if (version !== null && version !== c.version) return { kind: 'precondition_failed', current: this.categoryView(c) };
		if (patch.name !== undefined && this.state.categories.some(o => o.id !== id && this.sameName(o.name, patch.name!))) return { kind: 'duplicate' };
		const used = this.state.activitiesByCategory.get(id) ?? 0;
		if (patch.isActive === false && c.active && used > 0) return { kind: 'in_use', activityCount: used };
		this.w.maybeFail();
		const before = { name: c.name, description: c.description, isActive: c.active };
		if (patch.name !== undefined) c.name = patch.name;
		if (patch.description !== undefined) c.description = patch.description;
		if (patch.isActive !== undefined) c.active = patch.isActive;
		c.version += 1;
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'ActivityCategory', entityId: id, action: 'category.update', reason: ctx.reason, before, after: { name: c.name, description: c.description, isActive: c.active } });
		return { kind: 'ok', category: this.categoryView(c) };
	}

	async deactivateCategory(id: string, version: number | null, ctx: ChangeContext): Promise<CategoryChange> {
		const c = this.state.categories.find(x => x.id === id);
		if (!c) return { kind: 'not_found' };
		if (version !== null && version !== c.version) return { kind: 'precondition_failed', current: this.categoryView(c) };
		const used = this.state.activitiesByCategory.get(id) ?? 0;
		if (used > 0) return { kind: 'in_use', activityCount: used };
		this.w.maybeFail();
		const before = { isActive: c.active };
		c.active = false;
		c.version += 1;
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'ActivityCategory', entityId: id, action: 'category.deactivate', reason: ctx.reason, before, after: { isActive: false } });
		return { kind: 'ok', category: this.categoryView(c) };
	}

	async listCriteria(includeInactive: boolean, semesterId: string | null) {
		return this.state.criteria.filter(c => includeInactive || c.active).map(c => {
			const view = this.criterionView(c);
			return semesterId ? { ...view, policyVersions: view.policyVersions.filter(v => v.semesterId === semesterId) } : view;
		});
	}
	async getCriterion(id: string) { const c = this.state.criteria.find(x => x.id === id); return c ? this.criterionView(c) : null; }

	async createCriterion(input: NewCriterion, ctx: ChangeContext): Promise<CriterionChange> {
		if (this.state.criteria.some(c => c.code.toLowerCase() === input.code.toLowerCase())) return { kind: 'duplicate' };
		this.w.maybeFail();
		const row = { id: this.state.nextId(), code: input.code, name: input.name, description: input.description, active: true, version: 1 };
		this.state.criteria.push(row);
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'ScoreCriterion', entityId: row.id, action: 'criterion.create', reason: ctx.reason, after: { code: row.code, name: row.name } });
		return { kind: 'ok', criterion: this.criterionView(row) };
	}

	async updateCriterion(id: string, patch: CriterionPatch, version: number | null, ctx: ChangeContext): Promise<CriterionChange> {
		const c = this.state.criteria.find(x => x.id === id);
		if (!c) return { kind: 'not_found' };
		if (version !== null && version !== c.version) return { kind: 'precondition_failed', current: this.criterionView(c) };
		this.w.maybeFail();
		const before = { name: c.name, description: c.description, isActive: c.active };
		if (patch.name !== undefined) c.name = patch.name;
		if (patch.description !== undefined) c.description = patch.description;
		if (patch.isActive !== undefined) c.active = patch.isActive;
		c.version += 1;
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'ScoreCriterion', entityId: id, action: 'criterion.update', reason: ctx.reason, before, after: { name: c.name, description: c.description, isActive: c.active } });
		return { kind: 'ok', criterion: this.criterionView(c) };
	}

	async deactivateCriterion(id: string, version: number | null, ctx: ChangeContext): Promise<CriterionChange> {
		const c = this.state.criteria.find(x => x.id === id);
		if (!c) return { kind: 'not_found' };
		if (version !== null && version !== c.version) return { kind: 'precondition_failed', current: this.criterionView(c) };
		this.w.maybeFail();
		const before = { isActive: c.active };
		c.active = false;
		c.version += 1;
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'ScoreCriterion', entityId: id, action: 'criterion.deactivate', reason: ctx.reason, before, after: { isActive: false } });
		return { kind: 'ok', criterion: this.criterionView(c) };
	}

	async listPolicyVersions(criterionId: string) {
		return this.state.criteria.some(c => c.id === criterionId) ? this.state.versions.filter(v => v.criterionId === criterionId).map(v => this.versionView(v)) : null;
	}

	async createPolicyVersion(criterionId: string, input: NewPolicyVersion, ctx: ChangeContext): Promise<PolicyChange> {
		if (!this.state.criteria.some(c => c.id === criterionId)) return { kind: 'not_found' };
		if (!this.state.semesterIds.includes(input.semesterId)) return { kind: 'unknown_semester' };
		const same = this.state.versions.find(v => v.criterionId === criterionId && v.semesterId === input.semesterId && v.activationAt.getTime() === input.activationAt.getTime());
		if (same) return { kind: 'duplicate', used: this.state.usedVersions.has(same.id) };
		this.w.maybeFail();
		const row: VersionRow = {
			id: this.state.nextId(), criterionId, semesterId: input.semesterId, activationAt: input.activationAt, activatedAt: null,
			weight: input.weight, minPoints: input.minPoints, maxPoints: input.maxPoints, semesterCap: input.semesterCap, version: 1
		};
		this.state.versions.push(row);
		this.w.record({
			actorUserId: ctx.actorUserId, entityType: 'ScoringPolicyVersion', entityId: row.id, action: 'policy.create', reason: ctx.reason,
			after: { criterionId, semesterId: row.semesterId, activationAt: row.activationAt.toISOString(), weight: row.weight, minPoints: row.minPoints, maxPoints: row.maxPoints, semesterCap: row.semesterCap }
		});
		return { kind: 'ok', version: this.versionView(row) };
	}

	async activatePolicyVersion(criterionId: string, versionId: string, version: number | null, ctx: ChangeContext): Promise<PolicyChange> {
		const v = this.state.versions.find(x => x.id === versionId && x.criterionId === criterionId);
		if (!v) return { kind: 'not_found' };
		if (version !== null && version !== v.version) return { kind: 'precondition_failed', current: this.versionView(v) };
		if (v.activatedAt !== null) return { kind: 'invalid_state', message: 'This version was already activated' };
		this.w.maybeFail();
		v.activatedAt = new Date(this.w.now());
		v.version += 1;
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'ScoringPolicyVersion', entityId: versionId, action: 'policy.activate', reason: ctx.reason, before: { status: 'draft' }, after: { status: this.versionView(v).status } });
		return { kind: 'ok', version: this.versionView(v) };
	}

	async previewPolicyVersion(criterionId: string, versionId: string): Promise<PolicyPreview | null> {
		const v = this.state.versions.find(x => x.id === versionId && x.criterionId === criterionId);
		if (!v) return null;
		const current = this.state.versions.filter(o => o.id !== v.id && o.criterionId === criterionId && o.semesterId === v.semesterId).map(o => this.versionView(o)).find(o => o.status === 'active') ?? null;
		const warnings: string[] = [];
		if (v.activationAt.getTime() <= this.w.now()) warnings.push('This version takes effect immediately. Awards already made keep the version they were made under.');
		return {
			versionId, criterionId, affectedSemesters: [v.semesterId], currentVersion: current, proposedVersion: this.versionView(v),
			affectedActivityCount: 0, existingAwardCount: this.state.awardsByCriterion.get(criterionId) ?? 0, warnings
		};
	}

	async importLookups(): Promise<ConfigImportLookups> {
		return {
			categories: this.state.categories.map(c => ({ id: c.id, name: c.name, isActive: c.active, activityCount: this.state.activitiesByCategory.get(c.id) ?? 0 })),
			criteria: this.state.criteria.map(c => ({ id: c.id, code: c.code, name: c.name, awardCount: this.state.awardsByCriterion.get(c.id) ?? 0 })),
			versions: this.state.versions.map(v => ({
				criterionId: v.criterionId, criterionCode: this.state.criteria.find(c => c.id === v.criterionId)!.code, semesterId: v.semesterId,
				activationAt: v.activationAt.toISOString(), isUsed: this.state.usedVersions.has(v.id)
			})),
			semesterIds: [...this.state.semesterIds]
		};
	}
}
