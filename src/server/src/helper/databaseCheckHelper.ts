import type { CheckResult } from '../types/CheckResult.ts';
import config from '../config/config.ts';
import DbConnection from '../connections/db.ts';

export async function checkDatabase(): Promise<CheckResult> {
	if (!config.db?.dbHost) {
		return { 
			up: false, 
			message: 'Not configured. Check src/server/src/helper/databaseCheckHelper.ts' 
		};
	}

	const start = Date.now();
	try {
		await DbConnection.pool.query('SELECT 1');
		return { 
			up: true, 
			responseTimeMs: Date.now() - start 
		};
	} catch (err) {
		console.error('Health check: database unreachable', err);
		return { up: false };
	}
}
