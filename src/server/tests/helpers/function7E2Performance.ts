import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { ParticipationNoticeService } from '../../src/services/ParticipationNoticeService.ts';
import { ParticipationVerificationService } from '../../src/services/ParticipationVerificationService.ts';
import { historicalPolicy, seedConfirmationFixture } from './function7C2bFixture.ts';
import { function7Http } from './function7Http.ts';
import { applyVerificationNoticeMigration, databaseUrl, disposableFunction7Database } from './function7Postgres.ts';

if (!databaseUrl) throw new Error('Set FUNCTION7_TEST_DATABASE_URL to an isolated loopback database');
const size = 350;
const queue = 80;
const db = await disposableFunction7Database(databaseUrl);
let queries = 0;
const instrumented = new WeakSet();
db.pool.on('acquire', client => {
	if (instrumented.has(client)) return;
	instrumented.add(client);
	const query = client.query;
	client.query = new Proxy(query, { apply(run, self, args) {
		queries++;
		return Reflect.apply(run, self, args);
	} });
});

async function measure<T>(name: string, operation: () => Promise<T>, repeats = 1) {
	const ms = [];
	const calls = [];
	let result: T | undefined;
	for (let n = 0; n < repeats; n++) {
		const start = performance.now();
		const before = queries;
		result = await operation();
		ms.push(Math.round(performance.now() - start));
		calls.push(queries - before);
	}
	console.log(JSON.stringify({ name, ms, queries: calls }));
	return result!;
}

const policy = async () => [historicalPolicy];
let http: Awaited<ReturnType<typeof function7Http>> | undefined;
try {
	const { rows } = await db.pool.query(`SHOW server_version`);
	console.log(JSON.stringify({ postgres: rows[0].server_version, node: process.version, cpu: cpus()[0]?.model,
		platform: process.platform, completedActivities: queue + 1, registrations: size, sessions: 3 }));
	await seedConfirmationFixture(db.pool);
	await applyVerificationNoticeMigration(db.pool);
	await db.pool.query(`INSERT INTO "ActivitySchedule" (activity_id,starts_at,ends_at,location)
		VALUES ('F7-ACT',now()-interval '6 days',now()-interval '6 days' + interval '1 hour','Lab');
		INSERT INTO "Activity" (activity_id,organization_id,title,category_id,semester_id,capacity,status,created_by_user_id,min_attended_sessions,
			registration_opens_at,registration_closes_at)
		SELECT 'F7-PERF-' || n,1,'Performance activity ' || n,1,1,100,'completed','f7-manager',1,
			now()-interval '10 days',now()-interval '9 days' FROM generate_series(1,${queue}) n;
		INSERT INTO "ActivityManage" SELECT activity_id,'f7-manager' FROM "Activity" WHERE activity_id LIKE 'F7-PERF-%';
		INSERT INTO "AuditLog" (actor_user_id,entity_type,entity_id,action,reason,before_values,after_values)
		SELECT 'f7-manager','Activity',activity_id,'activity.transition','Performance fixture','{"status":"ongoing"}',
			jsonb_build_object('status','completed','completedAt',to_char(clock_timestamp() AT TIME ZONE 'UTC'-interval '100 hours','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
			FROM "Activity" WHERE activity_id LIKE 'F7-PERF-%';
		INSERT INTO "User" (user_id,email,password_hash,full_name)
		SELECT concat('f7-perf-',n),concat('f7-perf-',n,'@example.invalid'),'fixture',concat('Performance Student ',n)
			FROM generate_series(4,${size}) n;
		INSERT INTO "UserRole" (user_id,role_id,granted_by_user_id)
			SELECT user_id,42,'f7-manager' FROM "User" WHERE user_id LIKE 'f7-perf-%';
		INSERT INTO "Student" (user_id,faculty_id,enrollment_year)
			SELECT user_id,'F7',2024 FROM "User" WHERE user_id LIKE 'f7-perf-%';
		INSERT INTO "Registration" (activity_id,user_id,attempt_number,status,confirmed_at)
			SELECT 'F7-ACT',user_id,1,'confirmed',now() FROM "Student" WHERE user_id LIKE 'f7-perf-%';
		INSERT INTO "RegistrationSession" (registration_id,activity_id,schedule_id)
			SELECT registration_id,r.activity_id,s.schedule_id FROM "Registration" r JOIN "ActivitySchedule" s USING (activity_id)
			WHERE r.activity_id='F7-ACT' ON CONFLICT DO NOTHING;`);
	const server = await function7Http(db.pool, undefined, policy, new ParticipationVerificationService(db.pool, policy));
	http = server;
	const root = '/manager/attendance-result';
	const activity = root + '/activities/F7-ACT';
	const session = (number: number) => activity + '/sessions/' + number;
	const get = (path: string) => server.call('GET', path, 200);
	const post = (path: string, data: unknown, status: number, etag?: string) => server.call('POST', path, status, { data, etag });
	const draft = (number: number, registrationIds: string[], operation = 'create') =>
		post(session(number) + '/previews', { operation, registrationIds }, 201);
	const save = (preview: Awaited<ReturnType<typeof draft>>) => post(root + '/previews/' + preview.body.data.previewId + '/confirm',
		{ confirmed: true, reason: 'Performance fixture', acknowledgeDestructive: true }, 200, preview.etag);
	const proposal = () => get(activity + '/proposal');
	const confirm = (etag: string | undefined) => post(activity + '/versions', { confirmed: true }, 200, etag);
	const { rows: roster } = await db.pool.query<{ registrationId: string; studentId: string }>(`SELECT registration_id::text AS "registrationId",user_id AS "studentId"
		FROM "Registration" WHERE activity_id='F7-ACT' ORDER BY registration_id`);
	const ids = roster.slice(0, 250).map(row => row.registrationId);
	assert.equal(roster.length, size);
	await get(root + '/activities'); // Warm the connection and load the canonical contract.
	await measure('Completed discovery page 2', () => get(root + '/activities?page=2&limit=20'), 3);
	await measure('Activity detail', () => get(activity), 3);
	await measure('Session roster filter', () => get(session(1) + '?view=registered&q=Performance&limit=25'), 3);
	const review = await measure('250-row manual review', () => draft(1, ids), 3);
	const csv = new File([`studentNumber\n${roster.map(row => row.studentId).join('\n')}\n`], 'e2-roster.csv');
	const xlsxBytes = await readFile(process.env.FUNCTION7_E2_PERF_XLSX ?? new URL('../fixtures/function7-attendance-list.xlsx', import.meta.url));
	const xlsx = new File([new Uint8Array(xlsxBytes)], 'e2-roster.xlsx');
	for (const file of [csv, xlsx]) await measure(`${file.name} multipart preview`, () => {
		const form = new FormData();
		form.set('file', file);
		return post(session(1) + '/previews', form, 201);
	}, 3);
	await save(review);
	await save(await draft(2, []));
	await save(await draft(3, []));
	const first = await measure('Whole-activity proposal (250 eligible)', proposal, 3);
	assert.equal(first.body.data.participantCount, 250, JSON.stringify(first.body.data.blockers));
	assert.equal((await measure('Initial confirmation (250 new awards)', () => confirm(first.etag))).body.data.awardedCredits, 250);
	await save(await draft(1, ids.slice(20), 'replace'));
	const second = await measure('Reconfirmation proposal (250 claim identities)', proposal, 3);
	assert.equal((await measure('Reconfirmation (20 invalidations)', () => confirm(second.etag))).body.data.excludedDependentCredits, 20);
	await measure('Historical version 1 page 2', () => get(activity + '/versions/1?page=2&limit=25'), 3);
	const pdf = await measure('Latest PDF (230 participants)', () => server.pdf(activity + '/export?language=vi'), 3);
	console.log(JSON.stringify({ pdfBytes: pdf.bytes.length, xlsxBytes: xlsx.size, csvBytes: csv.size }));
	const notices = new ParticipationNoticeService(db.pool, async () => ({ userId: 'f7-manager', language: 'en' }));
	const batch = await measure('Verification notice batch (80 due)', () => notices.runBatch(null, 80));
	assert.equal(batch.results.filter(item => item.state === 'queued').length, 80);
} finally {
	await http?.close();
	await db.close();
}
