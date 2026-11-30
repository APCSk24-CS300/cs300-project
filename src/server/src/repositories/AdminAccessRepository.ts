import type { Pool } from 'pg';
import type { IdentityStore } from './IdentityRepository.ts';
import { IdentityRepository } from './IdentityRepository.ts';

/** What the admin access check needs to know about an account (read on every request, never cached). */
export interface AccountState {
	exists: boolean,
	isActive: boolean,
	mustChangePassword: boolean
}

/** Permission checks plus the account state, for `/api/v1/admin/*` (specs/006-system-admin, research R4). */
export interface AdminAccessStore extends IdentityStore {
	getAccountState(userId: string): Promise<AccountState>
}

/** `AdminAccessStore` over "User", "UserRole", "RolePermission" and "Permission". */
export class AdminAccessRepository implements AdminAccessStore {
	private readonly pool: Pool;
	private readonly identity: IdentityRepository;

	constructor(pool: Pool) {
		this.pool = pool;
		this.identity = new IdentityRepository(pool);
	}

	getRoles(userId: string) { return this.identity.getRoles(userId); }
	getFacultyId(userId: string) { return this.identity.getFacultyId(userId); }
	hasPermission(userId: string, permissionCode: string) { return this.identity.hasPermission(userId, permissionCode); }

	/**
	 * Reads whether the account exists, is active (<code>is_active IS NOT FALSE</code>) and must change its password.
	 * @param {string} userId - <code>User.user_id</code>.
	 * @returns {Promise<AccountState>}
	 */
	async getAccountState(userId: string): Promise<AccountState> {
		const { rows } = await this.pool.query<{ is_active: boolean | null, must_change_password: boolean }>(
			`SELECT is_active, must_change_password FROM "User" WHERE user_id = $1`, [userId]);
		const row = rows[0];
		if (!row) return { exists: false, isActive: false, mustChangePassword: false };
		return { exists: true, isActive: row.is_active !== false, mustChangePassword: row.must_change_password === true };
	}
}
