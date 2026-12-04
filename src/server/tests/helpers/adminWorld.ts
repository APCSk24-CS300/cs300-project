// One in-memory "database" for the admin user, role and audit fakes, so a change made through one store is seen by the
// others (specs/006-system-admin). The rules match the SQL: single role, no self-demotion, last administrator, versions,
// an audit entry with every change, protected administrator permissions, and no partial writes.
import type { AdminAccessStore, AccountState } from '../../src/repositories/AdminAccessRepository.ts';
import type {
	AdminUser, AdminUserStore, ChangeContext, CreateUserInput, FacultySummary, RoleCode, UpdateUserPatch, UserChange, UserFilters
} from '../../src/types/AdminUser.ts';
import type {
	AdminAuditStore, AdminPermission, AdminRole, AdminRoleStore, AuditEntryView, AuditFilters, RoleChange, RolePermissions
} from '../../src/types/AdminRole.ts';
import { PROTECTED_ADMIN_PERMISSIONS } from '../../src/types/AdminRole.ts';
import type {
	AdminImportStore, CancelOutcome, ConfirmOutcome, ImportSession, NewImportSession, PreparedImport
} from '../../src/types/AdminImport.ts';
import type { AdminConfigStore } from '../../src/types/AdminConfig.ts';

export interface FakeUserRow {
	id: string, email: string, fullName: string, phoneNumber: string | null, active: boolean,
	facultyId: string | null, role: RoleCode, createdAt: string, version: number,
	mustChangePassword: boolean, passwordHash: string
}

const ROLES: AdminRole[] = [
	{ id: '1', code: 'student', name: 'Student' },
	{ id: '2', code: 'manager', name: 'Manager' },
	{ id: '3', code: 'administrator', name: 'Administrator' }
];

const PERMISSIONS: AdminPermission[] = [
	{ id: '1', code: 'registration.create' }, { id: '9', code: 'criteria.manage' }, { id: '10', code: 'reports.view' },
	{ id: '900', code: 'ai.chat' }, { id: '920', code: 'users.manage' }, { id: '921', code: 'roles.manage' }, { id: '922', code: 'audit.read' }
];

export interface AuditInput {
	actorUserId: string, entityType: string, entityId: string, action: string, reason?: string, before?: unknown, after?: unknown
}

export class FakeAdminWorld {
	users = new Map<string, FakeUserRow>();
	faculties: FacultySummary[] = [
		{ id: 'SEED-FAC-IT', code: 'IT', name: 'Faculty of Information Technology' },
		{ id: 'SEED-FAC-MCS', code: 'MCS', name: 'Faculty of Mathematics and Computer Science' }
	];
	roles = ROLES.map(r => ({ ...r }));
	roleVersion = new Map<string, number>([['1', 1], ['2', 1], ['3', 1]]);
	permissions = PERMISSIONS.map(p => ({ ...p }));
	rolePermissions = new Map<string, Set<string>>([
		['1', new Set(['1', '900'])],
		['2', new Set(['900'])],
		['3', new Set(['9', '10', '900', '920', '921', '922'])]
	]);
	audit: (AuditEntryView & { n: number })[] = [];
	imports = new Map<string, ImportSession & { createdByUserId: string, rawStatus: 'validated' | 'confirmed' | 'cancelled', expires: number }>();
	/** The clock the import store uses, so a test can move past an expiry. */
	now = (): number => Date.now();
	private importSeq = 0;
	nextImportId(): string { return `import-${String(++this.importSeq).padStart(3, '0')}`; }
	failNextWrite = false;
	private seq = 0;

	/** Accounts: admin and admin2 (administrators), manager1, student1 and student2. */
	static default(): FakeAdminWorld {
		const w = new FakeAdminWorld();
		const add = (id: string, role: RoleCode, extra: Partial<FakeUserRow> = {}) => w.users.set(id, {
			id, email: `${id.toLowerCase()}@example.com`, fullName: `User ${id}`, phoneNumber: null, active: true,
			facultyId: role === 'student' ? 'SEED-FAC-IT' : null, role, createdAt: '2026-09-01T00:00:00.000Z', version: 1,
			mustChangePassword: false, passwordHash: 'hash', ...extra
		});
		add('admin', 'administrator'); add('admin2', 'administrator'); add('manager1', 'manager');
		add('student1', 'student'); add('student2', 'student');
		return w;
	}

	roleOf(code: RoleCode): AdminRole { return this.roles.find(r => r.code === code)!; }
	codesOfRole(roleId: string): string[] {
		return [...(this.rolePermissions.get(roleId) ?? [])].map(id => this.permissions.find(p => p.id === id)!.code).sort();
	}
	codesOfUser(userId: string): string[] {
		const u = this.users.get(userId);
		return u ? this.codesOfRole(this.roleOf(u.role).id) : [];
	}
	activeAdministrators(): FakeUserRow[] { return [...this.users.values()].filter(u => u.role === 'administrator' && u.active); }

	record(entry: AuditInput): void {
		const n = ++this.seq;
		const actor = this.users.get(entry.actorUserId);
		this.audit.push({
			n, id: String(n), occurredAt: new Date(1_790_000_000_000 + n * 1000).toISOString(),
			actor: { id: entry.actorUserId, fullName: actor?.fullName ?? entry.actorUserId },
			action: entry.action, entityType: entry.entityType, entityId: entry.entityId,
			reason: entry.reason && entry.reason.trim() ? entry.reason.trim() : entry.action,
			beforeValues: (entry.before as Record<string, unknown>) ?? null, afterValues: (entry.after as Record<string, unknown>) ?? null
		});
	}

	/** Throws once, before anything is written, to test that a failed write changes nothing. */
	maybeFail(): void {
		if (this.failNextWrite) { this.failNextWrite = false; throw new Error('db down'); }
	}
}

/** Access store backed by the world: role, status and permission changes show on the next call. */
export class WorldAccessStore implements AdminAccessStore {
	private readonly world: FakeAdminWorld;
	fail = false;
	constructor(world: FakeAdminWorld) { this.world = world; }
	async getRoles(userId: string) { const u = this.world.users.get(userId); return u && u.active ? [u.role] : []; }
	async getFacultyId(userId: string) { return this.world.users.get(userId)?.facultyId ?? null; }
	async hasPermission(userId: string, code: string) {
		if (this.fail) throw new Error('db down');
		const u = this.world.users.get(userId);
		return !!u && u.active && this.world.codesOfUser(userId).includes(code);
	}
	async getAccountState(userId: string): Promise<AccountState> {
		if (this.fail) throw new Error('db down');
		const u = this.world.users.get(userId);
		return u ? { exists: true, isActive: u.active, mustChangePassword: u.mustChangePassword }
			: { exists: false, isActive: false, mustChangePassword: false };
	}
}

export class FakeAdminUserStore implements AdminUserStore {
	private readonly w: FakeAdminWorld;
	constructor(world: FakeAdminWorld) { this.w = world; }

	private view(u: FakeUserRow, withPermissions: boolean): AdminUser {
		const faculty = u.facultyId ? this.w.faculties.find(f => f.id === u.facultyId) ?? null : null;
		return {
			id: u.id, email: u.email, fullName: u.fullName, phoneNumber: u.phoneNumber, status: u.active ? 'active' : 'inactive',
			studentNumber: u.role === 'student' ? u.id : null, faculty, role: u.role,
			...(withPermissions ? { permissions: this.w.codesOfUser(u.id) } : {}),
			createdAt: u.createdAt, version: u.version
		};
	}

	async list(f: UserFilters, page: number, limit: number) {
		const q = f.search?.trim().toLowerCase();
		const rows = [...this.w.users.values()].filter(u =>
			(!q || u.fullName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || u.id.toLowerCase().includes(q))
			&& (!f.role || u.role === f.role) && (!f.status || (u.active ? 'active' : 'inactive') === f.status)
			&& (!f.facultyId || u.facultyId === f.facultyId));
		const key = f.sortBy;
		rows.sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : a.id.localeCompare(b.id)) * (f.sortOrder === 'asc' ? 1 : -1));
		return { items: rows.slice((page - 1) * limit, page * limit).map(u => this.view(u, false)), total: rows.length };
	}
	async get(id: string) { const u = this.w.users.get(id); return u ? this.view(u, true) : null; }
	async listFaculties() { return this.w.faculties.map(f => ({ ...f })); }

	async create(input: CreateUserInput, ctx: ChangeContext): Promise<UserChange> {
		this.w.maybeFail();
		if ([...this.w.users.values()].some(u => u.email.toLowerCase() === input.email.toLowerCase())) return { kind: 'duplicate', field: 'email' };
		if (this.w.users.has(input.id)) return { kind: 'duplicate', field: 'studentNumber' };
		if (input.facultyId && !this.w.faculties.some(f => f.id === input.facultyId)) return { kind: 'unknown_faculty' };
		const row: FakeUserRow = {
			id: input.id, email: input.email, fullName: input.fullName, phoneNumber: input.phoneNumber, active: true,
			facultyId: input.role === 'student' ? input.facultyId : null, role: input.role, createdAt: '2026-11-30T00:00:00.000Z',
			version: 1, mustChangePassword: true, passwordHash: input.passwordHash
		};
		this.w.users.set(row.id, row);
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'User', entityId: row.id, action: 'user.create', reason: ctx.reason,
			after: { id: row.id, email: row.email, fullName: row.fullName, role: row.role, facultyId: row.facultyId } });
		return { kind: 'ok', user: this.view(row, true) };
	}

	async update(id: string, patch: UpdateUserPatch, version: number | null, ctx: ChangeContext): Promise<UserChange> {
		const u = this.w.users.get(id);
		if (!u) return { kind: 'not_found' };
		if (version !== null && version !== u.version) return { kind: 'precondition_failed', current: this.view(u, true) };
		this.w.maybeFail();
		const before = { fullName: u.fullName, phoneNumber: u.phoneNumber };
		if (patch.fullName !== undefined) u.fullName = patch.fullName;
		if (patch.phoneNumber !== undefined) u.phoneNumber = patch.phoneNumber;
		u.version += 1;
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'User', entityId: id, action: 'user.update', reason: ctx.reason,
			before, after: { fullName: u.fullName, phoneNumber: u.phoneNumber } });
		return { kind: 'ok', user: this.view(u, true) };
	}

	async findForImport(emails: string[], ids: string[]) {
		const wanted = new Set(emails.map(e => e.toLowerCase()));
		const users = [...this.w.users.values()]
			.filter(u => wanted.has(u.email.toLowerCase()) || ids.includes(u.id))
			.map(u => ({ id: u.id, email: u.email, role: u.role, active: u.active, facultyId: u.facultyId }));
		return { users, activeAdministrators: this.w.activeAdministrators().length };
	}

	async setTemporaryPassword(id: string, passwordHash: string, ctx: ChangeContext): Promise<UserChange> {
		const u = this.w.users.get(id);
		if (!u) return { kind: 'not_found' };
		this.w.maybeFail();
		u.passwordHash = passwordHash;
		u.mustChangePassword = true;
		u.version += 1;
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'User', entityId: id, action: 'user.password.reissue', reason: ctx.reason });
		return { kind: 'ok', user: this.view(u, true) };
	}

	/** Self-protection and the last-administrator rule, applied only when the change removes an active administrator. */
	private guard(u: FakeUserRow, actor: string, removesAdministrator: boolean): UserChange | null {
		if (!removesAdministrator) return null;
		if (u.id === actor) return { kind: 'self_protection' };
		if (this.w.activeAdministrators().length <= 1) return { kind: 'last_administrator' };
		return null;
	}

	async changeRole(id: string, role: RoleCode, version: number | null, ctx: ChangeContext): Promise<UserChange> {
		const u = this.w.users.get(id);
		if (!u) return { kind: 'not_found' };
		if (version !== null && version !== u.version) return { kind: 'precondition_failed', current: this.view(u, true) };
		const blocked = this.guard(u, ctx.actorUserId, u.role === 'administrator' && u.active && role !== 'administrator');
		if (blocked) return blocked;
		this.w.maybeFail();
		const before = { role: u.role };
		u.role = role;
		u.version += 1;
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'User', entityId: id, action: 'user.role.update', reason: ctx.reason, before, after: { role } });
		return { kind: 'ok', user: this.view(u, true) };
	}

	async changeStatus(id: string, active: boolean, version: number | null, ctx: ChangeContext): Promise<UserChange> {
		const u = this.w.users.get(id);
		if (!u) return { kind: 'not_found' };
		if (version !== null && version !== u.version) return { kind: 'precondition_failed', current: this.view(u, true) };
		if (!active && u.active && u.id === ctx.actorUserId) return { kind: 'self_protection' };
		const blocked = this.guard(u, ctx.actorUserId, !active && u.active && u.role === 'administrator');
		if (blocked) return blocked;
		this.w.maybeFail();
		const before = { status: u.active ? 'active' : 'inactive' };
		u.active = active;
		u.version += 1;
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'User', entityId: id, action: 'user.status.update', reason: ctx.reason,
			before, after: { status: active ? 'active' : 'inactive' } });
		return { kind: 'ok', user: this.view(u, true) };
	}
}

export class FakeAdminRoleStore implements AdminRoleStore {
	private readonly w: FakeAdminWorld;
	constructor(world: FakeAdminWorld) { this.w = world; }

	async listRoles() { return this.w.roles.map(r => ({ ...r })); }
	async listPermissions() { return this.w.permissions.map(p => ({ ...p })); }
	private view(roleId: string): RolePermissions | null {
		const role = this.w.roles.find(r => r.id === roleId);
		if (!role) return null;
		const ids = this.w.rolePermissions.get(roleId) ?? new Set<string>();
		return { role: { ...role }, permissions: this.w.permissions.filter(p => ids.has(p.id)).map(p => ({ ...p })), version: this.w.roleVersion.get(roleId)! };
	}
	async getRolePermissions(roleId: string) { return this.view(roleId); }

	async replaceRolePermissions(roleId: string, permissionIds: string[], version: number | null, ctx: ChangeContext): Promise<RoleChange> {
		const current = this.view(roleId);
		if (!current) return { kind: 'not_found' };
		if (version !== null && version !== current.version) return { kind: 'precondition_failed', current };
		const unknown = permissionIds.filter(id => !this.w.permissions.some(p => p.id === id));
		if (unknown.length > 0) return { kind: 'unknown_permission', ids: unknown };
		if (current.role.code === 'administrator') {
			const codes = new Set(this.w.permissions.filter(p => permissionIds.includes(p.id)).map(p => p.code));
			const missing = PROTECTED_ADMIN_PERMISSIONS.filter(c => !codes.has(c));
			if (missing.length > 0) return { kind: 'protected_permission', codes: missing };
		}
		this.w.maybeFail();
		const before = this.w.codesOfRole(roleId);
		this.w.rolePermissions.set(roleId, new Set(permissionIds));
		this.w.roleVersion.set(roleId, current.version + 1);
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'Role', entityId: roleId, action: 'role.permissions.replace', reason: ctx.reason,
			before: { permissions: before }, after: { permissions: this.w.codesOfRole(roleId) } });
		return { kind: 'ok', value: this.view(roleId)! };
	}
}

export class FakeAdminAuditStore implements AdminAuditStore {
	private readonly w: FakeAdminWorld;
	constructor(world: FakeAdminWorld) { this.w = world; }
	async list(f: AuditFilters, page: number, limit: number) {
		const rows = this.w.audit.filter(e =>
			(!f.actorId || e.actor.id === f.actorId) && (!f.action || e.action === f.action) && (!f.entityType || e.entityType === f.entityType)
			&& (!f.entityId || e.entityId === f.entityId) && (!f.from || e.occurredAt.slice(0, 10) >= f.from) && (!f.to || e.occurredAt.slice(0, 10) <= f.to))
			.sort((a, b) => b.n - a.n);
		return { items: rows.slice((page - 1) * limit, page * limit).map(({ n: _n, ...e }) => e), total: rows.length };
	}
}

/** Import sessions over the world. Confirm applies every prepared row or none (a snapshot is restored on any failure). */
export class FakeAdminImportStore implements AdminImportStore {
	private readonly w: FakeAdminWorld;
	private readonly users: FakeAdminUserStore;
	private readonly config: AdminConfigStore | null;
	constructor(world: FakeAdminWorld, users: FakeAdminUserStore, config: AdminConfigStore | null = null) { this.w = world; this.users = users; this.config = config; }

	private view(entry: ReturnType<FakeAdminWorld['imports']['get']> & object): ImportSession & { createdByUserId: string } {
		const { rawStatus, expires, ...session } = entry;
		return { ...session, status: rawStatus === 'validated' && this.w.now() >= expires ? 'expired' : rawStatus };
	}

	async create(input: NewImportSession): Promise<ImportSession> {
		const valid = input.rows.filter(r => r.status === 'valid').length;
		const entry = {
			id: this.w.nextImportId(), resource: input.resource, status: 'validated' as const, rawStatus: 'validated' as const, fileName: input.fileName,
			totalRows: input.rows.length, validRows: valid, invalidRows: input.rows.length - valid, rows: input.rows, result: null, impact: input.impact,
			createdAt: new Date(this.w.now()).toISOString(), expiresAt: input.expiresAt.toISOString(), createdByUserId: input.createdByUserId, expires: input.expiresAt.getTime()
		};
		this.w.imports.set(entry.id, entry);
		const { createdByUserId: _c, ...session } = this.view(entry);
		return session;
	}

	async get(id: string) {
		const entry = this.w.imports.get(id);
		return entry ? this.view(entry) : null;
	}

	async cancel(id: string): Promise<CancelOutcome> {
		const entry = this.w.imports.get(id);
		if (!entry) return { kind: 'not_found' };
		if (entry.rawStatus === 'confirmed') return { kind: 'confirmed' };
		entry.rawStatus = 'cancelled';
		return { kind: 'ok' };
	}

	async confirm(id: string, prepared: PreparedImport, ctx: ChangeContext): Promise<ConfirmOutcome> {
		const entry = this.w.imports.get(id);
		if (!entry) return { kind: 'not_found' };
		if (entry.rawStatus === 'confirmed') return { kind: 'ok', session: this.view(entry), applied: false };
		if (entry.rawStatus === 'cancelled') return { kind: 'cancelled' };
		if (this.w.now() >= entry.expires) return { kind: 'expired' };

		const snapshot = { users: new Map([...this.w.users].map(([k, v]) => [k, { ...v }])), audit: [...this.w.audit] };
		const configHandle = this.config as unknown as { snapshot?: () => unknown, restore?: (s: unknown) => void } | null;
		const configSnapshot = configHandle?.snapshot?.();
		const restore = () => {
			this.w.users = snapshot.users;
			this.w.audit = snapshot.audit;
			if (configHandle?.restore && configSnapshot !== undefined) configHandle.restore(configSnapshot);
		};
		let created = 0, updated = 0;
		try {
			if (prepared.kind === 'users') {
				for (const c of prepared.creates) {
					const r = await this.users.create(c.input, { ...ctx, reason: `import ${id}` });
					if (r.kind !== 'ok') { restore(); return { kind: 'changed', rowNumbers: [c.rowNumber] }; }
					created += 1;
				}
			} else if (prepared.kind === 'activity-categories') {
				for (const row of prepared.rows) {
					const found = (await this.config!.listCategories(true)).find(c => c.name.trim().toLowerCase() === row.name.trim().toLowerCase());
					const r = found
						? await this.config!.updateCategory(found.id, { description: row.description, isActive: row.isActive }, null, { ...ctx, reason: `import ${id}` })
						: await this.config!.createCategory({ name: row.name, description: row.description }, { ...ctx, reason: `import ${id}` });
					if (r.kind !== 'ok') { restore(); return { kind: 'changed', rowNumbers: [row.rowNumber] }; }
					if (found) updated += 1; else created += 1;
				}
			} else if (prepared.kind === 'score-criteria') {
				for (const row of prepared.rows) {
					const found = (await this.config!.listCriteria(true, null)).find(c => c.code.toLowerCase() === row.code.toLowerCase());
					let criterionId = found?.id;
					if (!found) {
						const made = await this.config!.createCriterion({ code: row.code, name: row.name, description: row.description }, { ...ctx, reason: `import ${id}` });
						if (made.kind !== 'ok') { restore(); return { kind: 'changed', rowNumbers: [row.rowNumber] }; }
						criterionId = made.criterion.id;
					}
					if (row.policy) {
						const v = await this.config!.createPolicyVersion(criterionId!, row.policy, { ...ctx, reason: `import ${id}` });
						if (v.kind !== 'ok') { restore(); return { kind: 'changed', rowNumbers: [row.rowNumber] }; }
					}
					if (found) updated += 1; else created += 1;
				}
			} else {
				for (const c of prepared.changes) {
					const r = await this.users.changeRole(c.userId, c.role, null, { ...ctx, reason: `import ${id}` });
					if (r.kind !== 'ok') { restore(); return { kind: 'changed', rowNumbers: [c.rowNumber] }; }
					updated += 1;
				}
			}
		} catch (err) {
			restore();
			throw err;
		}
		entry.rawStatus = 'confirmed';
		entry.result = { created, updated, skipped: entry.totalRows - created - updated };
		return { kind: 'ok', session: this.view(entry), applied: true };
	}
}
