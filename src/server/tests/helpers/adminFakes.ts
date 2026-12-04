// In-memory stand-ins for the System Administration stores (specs/006-system-admin), so unit and integration tests run
// without PostgreSQL. They implement the same business rules as the SQL (single role, last administrator, versions,
// audit entry with every change, all-or-nothing writes). Kept apart from fakes.ts, which belongs to other features.
import type { AdminAccessStore, AccountState } from '../../src/repositories/AdminAccessRepository.ts';
import type { AIRole } from '../../src/types/AIIdentity.ts';

export interface FakeAdminAccount { roles: AIRole[], permissions: string[], isActive?: boolean, mustChangePassword?: boolean }

/** Permission and account state per user id; unknown ids do not exist. Change `accounts` between calls to test "next request". */
export class FakeAdminAccessStore implements AdminAccessStore {
	accounts: Record<string, FakeAdminAccount>;
	fail = false;

	constructor(accounts: Record<string, FakeAdminAccount> = {}) {
		this.accounts = accounts;
	}

	async getRoles(userId: string) { if (this.fail) throw new Error('db down'); return this.accounts[userId]?.roles ?? []; }
	async getFacultyId(_userId: string) { return null; }
	async hasPermission(userId: string, code: string) {
		if (this.fail) throw new Error('db down');
		const a = this.accounts[userId];
		return !!a && a.isActive !== false && a.permissions.includes(code);
	}
	async getAccountState(userId: string): Promise<AccountState> {
		if (this.fail) throw new Error('db down');
		const a = this.accounts[userId];
		return a ? { exists: true, isActive: a.isActive !== false, mustChangePassword: a.mustChangePassword === true }
			: { exists: false, isActive: false, mustChangePassword: false };
	}
}
