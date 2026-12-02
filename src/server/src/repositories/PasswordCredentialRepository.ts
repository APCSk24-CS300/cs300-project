import type { Pool } from 'pg';
import type { PasswordCredentialStore } from './AuthRepository.ts';

/**
 * <code>PasswordCredentialStore</code> over "User" for <code>PATCH /api/v1/profile/password</code>. It does what the older
 * store did (read the hash of an active account, replace it only if it still matches) and additionally clears
 * <code>must_change_password</code> and bumps <code>version</code>, so an account created or imported by an
 * administrator is released once it sets its own password (specs/006-system-admin, spec 003 GAP-M).
 *
 * @example <caption>Usage</caption>
 * new AuthService(new PasswordCredentialRepository(DbConnection.pool));
 */
export class PasswordCredentialRepository implements PasswordCredentialStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	async getUserPasswordHash(id: string): Promise<string | null> {
		const { rows } = await this.pool.query<{ password_hash: string }>(
			`SELECT password_hash FROM "User" WHERE user_id = $1 AND is_active IS NOT FALSE`, [id]);
		return rows[0]?.password_hash ?? null;
	}

	async updateUserPasswordHash(id: string, currentHash: string, newHash: string): Promise<boolean> {
		const { rows } = await this.pool.query<{ user_id: string }>(
			`UPDATE "User"
			    SET password_hash = $3, must_change_password = FALSE, version = version + 1
			  WHERE user_id = $1 AND password_hash = $2 AND is_active IS NOT FALSE
			RETURNING user_id`, [id, currentHash, newHash]);
		return rows.length > 0;
	}
}
