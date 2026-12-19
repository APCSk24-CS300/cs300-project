// One in-memory "database" for the admin user, role and audit fakes, so a change made through one store is seen by the
// others (specs/006-system-admin). The rules match the SQL: single role, no self-demotion, last administrator, versions,
// an audit entry with every change, protected administrator permissions, and no partial writes.
import type { AdminAccessStore, AccountState } from '../../src/repositories/AdminAccessRepository.ts';
import type {
	AdminUser, AdminUserStore, ChangeContext, CreateUserInput, FacultySummary, RoleCode, UpdateUserPatch, UserChange, UserFilters
} from '../../src/types/AdminUser.ts';
import type {
	AdminAuditStore, AdminPermission, AdminRole, AdminRoleStore, AuditEntryView, AuditFilters, DefaultApplication, DefaultApply, DefaultPreview,
	RoleChange, RolePermissions
} from '../../src/types/AdminRole.ts';
import { PROTECTED_ADMIN_PERMISSIONS } from '../../src/types/AdminRole.ts';
import { ADMINISTRATORS_MANAGE, type AccountPermissionChange, type AccountPermissions, type AccountPermissionStore, type PermissionRefusal } from '../../src/types/PermissionModel.ts';
import {
	appliedDefault, difference, holds, lostPermissions, outsideCeiling, readOnlyReason, sameSet, type AdministratorState
} from '../../src/helper/permissionRules.ts';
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
	{ id: '1', code: 'registration.create' }, { id: '2', code: 'activity.manage' }, { id: '9', code: 'criteria.manage' }, { id: '10', code: 'reports.view' },
	{ id: '900', code: 'ai.chat' }, { id: '902', code: 'ai.usage.read' }, { id: '920', code: 'users.manage' }, { id: '921', code: 'roles.manage' },
	{ id: '922', code: 'audit.read' }, { id: '923', code: 'activity.reports.view' }, { id: '929', code: 'administrators.manage' }
];

/** The allowed set of each role (ids), as migration 008 fills it, restricted to the permissions of this fake. */
const ALLOWED: [string, string[]][] = [
	['1', ['1', '900']],
	['2', ['2', '900', '923']],
	['3', ['9', '10', '902', '920', '921', '922', '929']]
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
	/** Role defaults. */
	rolePermissions = new Map<string, Set<string>>([
		['1', new Set(['1', '900'])],
		['2', new Set(['2', '900'])],
		['3', new Set(['9', '10', '902', '920', '921', '922'])]
	]);
	allowed = new Map<string, Set<string>>(ALLOWED.map(([role, ids]) => [role, new Set(ids)]));
	/** The own set of each account (permission ids). */
	userPermissions = new Map<string, Set<string>>();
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
		const add = (id: string, role: RoleCode, extra: Partial<FakeUserRow> = {}) => w.addUser({
			id, email: `${id.toLowerCase()}@example.com`, fullName: `User ${id}`, phoneNumber: null, active: true,
			facultyId: role === 'student' ? 'SEED-FAC-IT' : null, role, createdAt: '2026-09-01T00:00:00.000Z', version: 1,
			mustChangePassword: false, passwordHash: 'hash', ...extra
		});
		add('admin', 'administrator'); add('admin2', 'administrator'); add('manager1', 'manager');
		add('student1', 'student'); add('student2', 'student');
		// Both default administrators may govern administrators; a test that needs one without it revokes it.
		w.grant('admin', ADMINISTRATORS_MANAGE); w.grant('admin2', ADMINISTRATORS_MANAGE);
		return w;
	}

	/** Adds an account holding the default of its role. */
	addUser(row: FakeUserRow): void {
		this.users.set(row.id, row);
		this.userPermissions.set(row.id, new Set(this.rolePermissions.get(this.roleOf(row.role).id)));
	}
	idOf(code: string): string { return this.permissions.find(p => p.code === code)!.id; }
	/** For tests of the permission check itself: lets one account hold a code its role could not really hold. */
	force(userId: string, code: string, granted = true): void {
		if (!this.permissions.some(p => p.code === code)) this.permissions.push({ id: String(8000 + this.permissions.length), code, description: null });
		this.allowed.get(this.roleOf(this.users.get(userId)!.role).id)!.add(this.idOf(code));
		if (granted) this.grant(userId, code); else this.revoke(userId, code);
	}
	grant(userId: string, ...codes: string[]): void { for (const c of codes) this.userPermissions.get(userId)!.add(this.idOf(c)); }
	revoke(userId: string, ...codes: string[]): void { for (const c of codes) this.userPermissions.get(userId)!.delete(this.idOf(c)); }
	codesOf(ids: Iterable<string>): string[] { return [...ids].map(id => this.permissions.find(p => p.id === id)!.code).sort(); }
	permissionsOf(ids: Iterable<string>): AdminPermission[] {
		const set = new Set(ids);
		return this.permissions.filter(p => set.has(p.id)).sort((a, b) => a.code.localeCompare(b.code)).map(p => ({ ...p }));
	}
	ownCodes(userId: string): string[] { return this.codesOf(this.userPermissions.get(userId) ?? []); }
	administrators(): AdministratorState[] {
		return [...this.users.values()].filter(u => u.role === 'administrator').map(u => ({ id: u.id, active: u.active, codes: this.ownCodes(u.id) }));
	}
	snapshotAccounts() {
		return {
			users: new Map([...this.users].map(([k, v]) => [k, { ...v }])),
			userPermissions: new Map([...this.userPermissions].map(([k, v]) => [k, new Set(v)])),
			audit: [...this.audit]
		};
	}
	restoreAccounts(s: ReturnType<FakeAdminWorld['snapshotAccounts']>): void { this.users = s.users; this.userPermissions = s.userPermissions; this.audit = s.audit; }
	/** Applies a write and undoes it when a guarded permission lost its last holder, like the rolled-back transaction. */
	guarded(write: () => void): PermissionRefusal | null {
		const before = this.administrators();
		const snapshot = this.snapshotAccounts();
		write();
		const lost = lostPermissions(before, this.administrators());
		if (lost.length === 0) return null;
		this.restoreAccounts(snapshot);
		return { kind: 'last_permission_holder', codes: lost };
	}
	/** The set an account receives with a role, or why not. */
	choose(role: RoleCode, requested: string[] | undefined, mayEdit: boolean): { kind: 'ok', ids: string[] } | { kind: 'unknown_permission', ids: string[] } | PermissionRefusal {
		const roleId = this.roleOf(role).id;
		const defaults = [...this.rolePermissions.get(roleId)!];
		if (requested === undefined) return { kind: 'ok', ids: defaults };
		const unknown = requested.filter(id => !this.permissions.some(p => p.id === id));
		if (unknown.length > 0) return { kind: 'unknown_permission', ids: unknown };
		if (!mayEdit && !sameSet(requested, defaults)) return { kind: 'roles_manage_required' };
		const outside = outsideCeiling(this.codesOf(requested), this.codesOf(this.allowed.get(roleId)!));
		return outside.length > 0 ? { kind: 'not_allowed_for_role', codes: outside } : { kind: 'ok', ids: requested };
	}

	roleOf(code: RoleCode): AdminRole { return this.roles.find(r => r.code === code)!; }
	codesOfRole(roleId: string): string[] {
		return this.codesOf(this.rolePermissions.get(roleId) ?? []);
	}
	/** What authorization sees: the account set inside the allowed set of its role. */
	codesOfUser(userId: string): string[] {
		const u = this.users.get(userId);
		if (!u) return [];
		const allowed = this.allowed.get(this.roleOf(u.role).id)!;
		return this.codesOf([...(this.userPermissions.get(userId) ?? [])].filter(id => allowed.has(id)));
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
		const admins = this.w.administrators();
		if (input.role === 'administrator' && !holds(admins, ctx.actorUserId, ADMINISTRATORS_MANAGE)) return { kind: 'administrators_manage_required' };
		if (input.facultyId && !this.w.faculties.some(f => f.id === input.facultyId)) return { kind: 'unknown_faculty' };
		const chosen = this.w.choose(input.role, input.permissionIds, holds(admins, ctx.actorUserId, 'roles.manage'));
		if (chosen.kind !== 'ok') return chosen;
		const row: FakeUserRow = {
			id: input.id, email: input.email, fullName: input.fullName, phoneNumber: input.phoneNumber, active: true,
			facultyId: input.role === 'student' ? input.facultyId : null, role: input.role, createdAt: '2026-11-30T00:00:00.000Z',
			version: 1, mustChangePassword: true, passwordHash: input.passwordHash
		};
		this.w.addUser(row);
		this.w.userPermissions.set(row.id, new Set(chosen.ids));
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'User', entityId: row.id, action: 'user.create', reason: ctx.reason ?? 'Account created with the reviewed permissions',
			after: { id: row.id, email: row.email, fullName: row.fullName, role: row.role, facultyId: row.facultyId, permissions: this.w.codesOf(chosen.ids) } });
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

	async findForImport(emails: string[], ids: string[], actorUserId: string) {
		const wanted = new Set(emails.map(e => e.toLowerCase()));
		const users = [...this.w.users.values()]
			.filter(u => wanted.has(u.email.toLowerCase()) || ids.includes(u.id))
			.map(u => ({ id: u.id, email: u.email, role: u.role, active: u.active, facultyId: u.facultyId }));
		return { users, activeAdministrators: this.w.activeAdministrators().length, administratorsManage: holds(this.w.administrators(), actorUserId, ADMINISTRATORS_MANAGE) };
	}

	/** Another administrator may be touched only with administrators.manage. */
	private ungoverned(u: FakeUserRow, actor: string): boolean {
		return u.role === 'administrator' && u.id !== actor && !holds(this.w.administrators(), actor, ADMINISTRATORS_MANAGE);
	}

	async setTemporaryPassword(id: string, passwordHash: string, ctx: ChangeContext): Promise<UserChange> {
		const u = this.w.users.get(id);
		if (!u) return { kind: 'not_found' };
		if (this.ungoverned(u, ctx.actorUserId)) return { kind: 'administrators_manage_required' };
		this.w.maybeFail();
		u.passwordHash = passwordHash;
		u.mustChangePassword = true;
		u.version += 1;
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'User', entityId: id, action: 'user.password.reissue', reason: ctx.reason });
		return { kind: 'ok', user: this.view(u, true) };
	}

	async changeRole(id: string, role: RoleCode, version: number | null, ctx: ChangeContext, permissionIds?: string[]): Promise<UserChange> {
		const u = this.w.users.get(id);
		if (!u) return { kind: 'not_found' };
		const admins = this.w.administrators();
		const roleChanges = u.role !== role;
		const own = [...this.w.userPermissions.get(id)!];
		const differs = permissionIds !== undefined && !sameSet(permissionIds, own);
		if (id === ctx.actorUserId && (roleChanges || differs)) return { kind: 'self_protection' };
		if (roleChanges && (u.role === 'administrator' || role === 'administrator') && !holds(admins, ctx.actorUserId, ADMINISTRATORS_MANAGE)) {
			return { kind: 'administrators_manage_required' };
		}
		if (version !== null && version !== u.version) return { kind: 'precondition_failed', current: this.view(u, true) };
		if (!roleChanges && differs) return { kind: 'role_unchanged_permissions' };
		if (roleChanges && u.role === 'administrator' && u.active && this.w.activeAdministrators().length <= 1) return { kind: 'last_administrator' };
		let next = own;
		if (roleChanges) {
			const chosen = this.w.choose(role, permissionIds, holds(admins, ctx.actorUserId, 'roles.manage'));
			if (chosen.kind !== 'ok') return chosen;
			next = chosen.ids;
		}
		this.w.maybeFail();
		const before = { role: u.role, permissions: this.w.codesOf(own) };
		const refused = this.w.guarded(() => {
			const row = this.w.users.get(id)!;
			row.role = role;
			row.version += 1;
			this.w.userPermissions.set(id, new Set(next));
		});
		if (refused) return refused;
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'User', entityId: id, action: 'user.role.update', reason: ctx.reason,
			before, after: { role, permissions: this.w.codesOf(next) } });
		return { kind: 'ok', user: this.view(this.w.users.get(id)!, true) };
	}

	async changeStatus(id: string, active: boolean, version: number | null, ctx: ChangeContext): Promise<UserChange> {
		const u = this.w.users.get(id);
		if (!u) return { kind: 'not_found' };
		const disables = !active && u.active;
		if (disables && u.id === ctx.actorUserId) return { kind: 'self_protection' };
		if (this.ungoverned(u, ctx.actorUserId)) return { kind: 'administrators_manage_required' };
		if (version !== null && version !== u.version) return { kind: 'precondition_failed', current: this.view(u, true) };
		if (disables && u.role === 'administrator' && this.w.activeAdministrators().length <= 1) return { kind: 'last_administrator' };
		this.w.maybeFail();
		const before = { status: u.active ? 'active' : 'inactive' };
		const refused = this.w.guarded(() => {
			const row = this.w.users.get(id)!;
			row.active = active;
			row.version += 1;
		});
		if (refused) return refused;
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'User', entityId: id, action: 'user.status.update', reason: ctx.reason,
			before, after: { status: active ? 'active' : 'inactive' } });
		return { kind: 'ok', user: this.view(this.w.users.get(id)!, true) };
	}
}

/** The permissions of one account over the same world. */
export class FakeAccountPermissionStore implements AccountPermissionStore {
	private readonly w: FakeAdminWorld;
	constructor(world: FakeAdminWorld) { this.w = world; }

	private view(userId: string, actorUserId: string): AccountPermissions | null {
		const u = this.w.users.get(userId);
		if (!u) return null;
		const roleId = this.w.roleOf(u.role).id;
		return {
			userId, role: u.role, permissions: this.w.permissionsOf(this.w.userPermissions.get(userId)!),
			allowed: this.w.permissionsOf(this.w.allowed.get(roleId)!), roleDefault: this.w.permissionsOf(this.w.rolePermissions.get(roleId)!),
			version: u.version, readOnlyReason: readOnlyReason(actorUserId, this.w.codesOfUser(actorUserId), userId, u.role)
		};
	}

	async get(userId: string, actorUserId: string) { return this.view(userId, actorUserId); }

	async replace(userId: string, permissionIds: string[], version: number | null, ctx: ChangeContext): Promise<AccountPermissionChange> {
		const u = this.w.users.get(userId);
		if (!u) return { kind: 'not_found' };
		if (userId === ctx.actorUserId) return { kind: 'self_protection' };
		if (u.role === 'administrator' && !holds(this.w.administrators(), ctx.actorUserId, ADMINISTRATORS_MANAGE)) return { kind: 'administrators_manage_required' };
		if (version !== null && version !== u.version) return { kind: 'precondition_failed', current: this.view(userId, ctx.actorUserId)! };
		const chosen = this.w.choose(u.role, permissionIds, true);
		if (chosen.kind !== 'ok') return chosen;
		this.w.maybeFail();
		const before = this.w.ownCodes(userId);
		const refused = this.w.guarded(() => {
			this.w.userPermissions.set(userId, new Set(permissionIds));
			this.w.users.get(userId)!.version += 1;
		});
		if (refused) return refused;
		const after = this.w.ownCodes(userId);
		this.w.record({ actorUserId: ctx.actorUserId, entityType: 'User', entityId: userId,
			action: before.includes(ADMINISTRATORS_MANAGE) !== after.includes(ADMINISTRATORS_MANAGE) ? 'administrator.governance.update' : 'user.permissions.replace',
			reason: ctx.reason, before: { permissions: before }, after: { permissions: after } });
		return { kind: 'ok', value: this.view(userId, ctx.actorUserId)! };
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
		return {
			role: { ...role }, permissions: this.w.permissionsOf(this.w.rolePermissions.get(roleId) ?? []),
			allowed: this.w.permissionsOf(this.w.allowed.get(roleId) ?? []), version: this.w.roleVersion.get(roleId)!
		};
	}
	async getRolePermissions(roleId: string) { return this.view(roleId); }

	async replaceRolePermissions(roleId: string, permissionIds: string[], version: number | null, ctx: ChangeContext): Promise<RoleChange> {
		const current = this.view(roleId);
		if (!current) return { kind: 'not_found' };
		if (current.role.code === 'administrator' && !holds(this.w.administrators(), ctx.actorUserId, ADMINISTRATORS_MANAGE)) return { kind: 'administrators_manage_required' };
		if (version !== null && version !== current.version) return { kind: 'precondition_failed', current };
		const unknown = permissionIds.filter(id => !this.w.permissions.some(p => p.id === id));
		if (unknown.length > 0) return { kind: 'unknown_permission', ids: unknown };
		const outside = outsideCeiling(this.w.codesOf(permissionIds), current.allowed.map(p => p.code).filter(c => c !== ADMINISTRATORS_MANAGE));
		if (outside.length > 0) return { kind: 'not_allowed_for_role', codes: outside };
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

	private application(roleId: string, actorUserId: string): DefaultApplication {
		const current = this.view(roleId)!;
		const defaults = current.permissions.map(p => p.code);
		const accounts = [...this.w.users.values()]
			.filter(u => u.role === current.role.code && u.id !== actorUserId)
			.sort((a, b) => a.fullName.localeCompare(b.fullName) || a.id.localeCompare(b.id))
			.map(u => ({ u, codes: this.w.ownCodes(u.id) }))
			.filter(({ codes }) => !sameSet(codes, appliedDefault(codes, defaults)))
			.map(({ u, codes }) => ({
				userId: u.id, fullName: u.fullName, email: u.email, status: u.active ? 'active' as const : 'inactive' as const,
				...difference(codes, appliedDefault(codes, defaults))
			}));
		return { role: current.role, version: current.version, accounts };
	}

	private refusedFor(roleId: string, actorUserId: string): boolean {
		return this.view(roleId)!.role.code === 'administrator' && !holds(this.w.administrators(), actorUserId, ADMINISTRATORS_MANAGE);
	}

	async previewDefault(roleId: string, actorUserId: string): Promise<DefaultPreview> {
		if (!this.view(roleId)) return { kind: 'not_found' };
		if (this.refusedFor(roleId, actorUserId)) return { kind: 'administrators_manage_required' };
		return { kind: 'ok', value: this.application(roleId, actorUserId) };
	}

	async applyDefault(roleId: string, userIds: string[], version: number | null, ctx: ChangeContext): Promise<DefaultApply> {
		if (!this.view(roleId)) return { kind: 'not_found' };
		if (this.refusedFor(roleId, ctx.actorUserId)) return { kind: 'administrators_manage_required' };
		const preview = this.application(roleId, ctx.actorUserId);
		if ((version !== null && version !== preview.version) || !sameSet(userIds, preview.accounts.map(a => a.userId))) return { kind: 'precondition_failed', current: preview };
		this.w.maybeFail();
		const defaults = this.w.codesOfRole(roleId);
		const entries: AuditInput[] = [];
		const refused = this.w.guarded(() => {
			for (const account of preview.accounts) {
				const before = this.w.ownCodes(account.userId);
				const after = appliedDefault(before, defaults);
				this.w.userPermissions.set(account.userId, new Set(after.map(c => this.w.idOf(c))));
				this.w.users.get(account.userId)!.version += 1;
				entries.push({ actorUserId: ctx.actorUserId, entityType: 'User', entityId: account.userId, action: 'role.default.apply', reason: ctx.reason,
					before: { permissions: before }, after: { permissions: after } });
			}
		});
		if (refused) return refused;
		entries.forEach(e => this.w.record(e));
		return { kind: 'ok', updated: preview.accounts.length };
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

		const snapshot = this.w.snapshotAccounts();
		const configHandle = this.config as unknown as { snapshot?: () => unknown, restore?: (s: unknown) => void } | null;
		const configSnapshot = configHandle?.snapshot?.();
		const restore = () => {
			this.w.restoreAccounts(snapshot);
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
