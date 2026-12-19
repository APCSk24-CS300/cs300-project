import bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import { applyRequestsMigration, requestsDatabaseUrl, requestsFixture } from './requestsPostgres.ts';
import { requestRecognitionHttp } from './requestRecognitionHttp.ts';

if (process.env.NODE_ENV === 'production' || !requestsDatabaseUrl) {
	throw new Error('Use a dedicated loopback function7_test_requests database for the local recognition demo');
}

const db = await requestsFixture();
try {
	const url = new URL(db.databaseUrl);
	process.env.DB_HOST = url.hostname;
	process.env.DB_PORT = url.port || '5432';
	process.env.DB_USER = decodeURIComponent(url.username);
	process.env.DB_PASSWORD = decodeURIComponent(url.password);
	process.env.DB_NAME = url.pathname.slice(1);
	process.env.DB_SSL = 'false';
	process.env.JWT_SECRET = randomBytes(32).toString('hex');
	process.env.AI_HISTORY_SECRET = randomBytes(32).toString('hex');
	const password = 'recognition-demo';
	const hash = await bcrypt.hash(password,10);
	const port = Number(process.env.REQUESTS_DEMO_PORT ?? 18088);
	if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Use a valid local demo port');
	const scoring = process.env.REQUESTS_DEMO_SCORING === '1';
	const http = scoring
		? (await (await import('./requestScoringFixture.ts')).requestScoringFixture(db.pool, port)).http
		: await applyRequestsMigration(db.pool).then(() => requestRecognitionHttp(db.pool, { port,lifecycle:true }));
	try {
		await db.pool.query(`UPDATE "User" SET password_hash=$1, must_change_password=false
			WHERE user_id IN ('f7-s1','f7-manager','f7-other','fixture-admin')`,[hash]);
		console.log(`Requests demo at ${http.base}. Student, Manager and Administrator share the fixture password ${password}.`);
		if (process.env.REQUESTS_DEMO_PENDING_ASSIGNMENT === '1') http.setManagers([]);
		else if (process.env.REQUESTS_DEMO_TWO_REVIEWERS === '1') http.setManagers(['f7-manager','f7-other']);
		await new Promise<void>(resolve => {
			process.once('SIGINT', resolve);
			process.once('SIGTERM', resolve);
		});
	} finally {
		await http.close();
		const { default: dbConnection } = await import('../../src/connections/db.ts');
		await dbConnection.pool.end();
	}
} finally {
	await db.close();
}
