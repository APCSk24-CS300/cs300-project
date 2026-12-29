import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import { applyAttendanceListMigration, databaseUrl, disposableFunction7ActivityDatabase } from '../helpers/function7Postgres.ts';
import { function7Http } from '../helpers/function7Http.ts';
import { ManagerActivityRepository } from '../../src/repositories/ManagerActivityRepository.ts';
import { AttendanceService } from '../../src/services/AttendanceService.ts';

const queue = '/manager/attendance-result/activities';
const activity = queue + '/F7-ACT';
const session = activity + '/sessions/1';
const draftPath = (id: string) => '/manager/attendance-result/previews/' + id;
const legacyRoster = '/manager/activities/F7-ACT/sessions/1/attendance';
const reviewed = { confirmed: true, acknowledgeDestructive: true };
const options = { skip: !databaseUrl };
type Http = Awaited<ReturnType<typeof function7Http>>;

function manual(http: Http, operation: string, registrationIds: string[], path = session) {
	return http.call('POST', path + '/previews', 201, { data: { operation, registrationIds } });
}
function confirm(http: Http, draft: Awaited<ReturnType<typeof manual>>, status = 200, data = reviewed) {
	return http.call('POST', draftPath(draft.body.data.previewId) + '/confirm', status, { etag: draft.etag, data });
}

test('B1 scopes and filters the Completed queue before paging and uses only reliable actual completion evidence', options, async t => {
	const db = await disposableFunction7ActivityDatabase(databaseUrl!);
	t.after(() => db.close());
	const now = new Date();
	const http = await function7Http(db.pool, () => now);
	t.after(() => http.close());
	await http.call('GET', queue, 401, { actor: null });
	await http.call('GET', queue, 403, { actor: 'f7-s1' });
	assert.equal((await http.call('GET', queue, 200)).body.data.pagination.totalItems, 0);
	await http.call('GET', session, 409);
	await http.call('POST', session + '/previews', 409, { data: { operation: 'create', registrationIds: [] } });
	await http.call('GET', session, 404, { actor: 'f7-other' });

	const lock = await db.pool.connect();
	try {
		await lock.query('BEGIN');
		await lock.query('SELECT 1 FROM "Activity" WHERE activity_id=$1 FOR UPDATE', ['F7-ACT']);
		const transition = new ManagerActivityRepository(db.pool).transition('F7-ACT', 'completed', null, 'f7-manager');
		await setTimeout(75);
		const { rows: [beforeRelease] } = await lock.query('SELECT clock_timestamp() AS time');
		await lock.query('COMMIT');
		assert.equal((await transition).kind, 'ok');
		assert.ok(Date.parse((await http.call('GET', activity, 200)).body.data.activity.completedAt) >= beforeRelease.time.getTime());
	} finally {
		await lock.query('ROLLBACK');
		lock.release();
	}

	await db.pool.query(`INSERT INTO "Activity" (activity_id,organization_id,title,category_id,semester_id,capacity,
			registration_opens_at,registration_closes_at,status,created_by_user_id,created_at)
		SELECT id,1,'Queue fixture ' || id,1,1,10,now()-interval '20 days',now()-interval '19 days','completed','f7-manager',
			CASE WHEN id='F7-EARLY' THEN now() ELSE now()-interval '100 days' END
		FROM unnest(ARRAY['F7-EARLY','F7-UNKNOWN','F7-AMBIGUOUS','F7-FOREIGN']) id;
		INSERT INTO "ActivityManage" (activity_id,user_id)
			VALUES ('F7-EARLY','f7-manager'),('F7-UNKNOWN','f7-manager'),('F7-AMBIGUOUS','f7-manager'),('F7-FOREIGN','f7-other');
		INSERT INTO "ActivitySchedule" (activity_id,starts_at,ends_at,location)
			VALUES ('F7-EARLY',now()-interval '1 day',now(),'Single session');
		INSERT INTO "AuditLog" (actor_user_id,entity_type,entity_id,action,reason,before_values,after_values)
			SELECT 'f7-manager','Activity', id,'activity.transition','fixture','{"status":"ongoing"}', payload::jsonb
			FROM (VALUES ('F7-EARLY','{"status":"completed","completedAt":"2026-11-01T00:00:00Z"}'),
				('F7-UNKNOWN','{"status":"completed"}'),
				('F7-AMBIGUOUS','{"status":"completed","completedAt":"2026-11-01T00:00:00Z"}'),
				('F7-AMBIGUOUS','{"status":"completed","completedAt":"not a time"}')) evidence(id,payload)`);
	const first = (await http.call('GET', queue + '?limit=1', 200)).body.data;
	assert.equal(first.items[0].activityId, 'F7-EARLY');
	assert.equal(first.items[0].initialDeadlineAt, '2026-11-06T00:00:00.000Z');
	assert.equal(first.pagination.totalItems, 4);
	const remaining = (await http.call('GET', queue, 200)).body.data.items;
	assert.deepEqual(remaining.map((row: { activityId: string }) => row.activityId), ['F7-EARLY', 'F7-ACT', 'F7-AMBIGUOUS', 'F7-UNKNOWN']);
	const filtered = (await http.call('GET', queue + '?q=queue%20fixture&categoryId=1&initialOverdue=true&limit=1', 200)).body.data;
	assert.equal(filtered.items[0].activityId, 'F7-EARLY');
	assert.equal(filtered.pagination.totalItems, 1);
	for (const id of ['F7-AMBIGUOUS', 'F7-UNKNOWN']) {
		const unknown = (await http.call('GET', queue + '/' + id, 200)).body.data;
		assert.equal(unknown.activity.completedAt, null);
		assert.equal(unknown.activity.initialDeadlineAt, null);
		assert.equal(unknown.activity.initialOverdue, false);
		assert.ok(unknown.blockers.includes('COMPLETION_UNAVAILABLE'));
	}
	await http.call('GET', queue + '/F7-FOREIGN', 404);
	await http.call('GET', activity + '/sessions/3', 404);
	const detail = (await http.call('GET', activity, 200)).body.data;
	assert.deepEqual(detail.sessions.map((row: { sessionId: string }) => row.sessionId), ['1', '2']);
	assert.equal(detail.sessions[0].registeredCount, 2);
	assert.equal(detail.sessions[1].registeredCount, 1);
	assert.equal(detail.sessions[0].attendedCount, null);
	assert.equal((await http.call('GET', session + '?view=registered&q=Two', 200)).body.data.items[0].student.studentNumber, 'f7-s2');
	const single = queue + '/F7-EARLY/sessions/3';
	await confirm(http, await manual(http, 'create', [], single));
	assert.equal((await http.call('GET', single, 200)).body.data.session.listState, 'saved_empty');
});

test('B1 manual revisions, roster validation, destructive review, and exact retries preserve state', options, async t => {
	const db = await disposableFunction7ActivityDatabase(databaseUrl!);
	t.after(() => db.close());
	await new ManagerActivityRepository(db.pool).transition('F7-ACT', 'completed', null, 'f7-manager');
	const http = await function7Http(db.pool);
	t.after(() => http.close());
	const empty = await manual(http, 'create', []);
	assert.equal(empty.headers.get('Location'), '/api/v1' + draftPath(empty.body.data.previewId));
	const saved = await confirm(http, empty);
	assert.equal(saved.body.data.listState, 'saved_empty');
	assert.equal((await http.call('GET', activity, 200)).body.data.activity.progress.savedSessions, 1);
	const invalid = await manual(http, 'add', ['3', '999999']);
	assert.equal(invalid.body.data.summary.invalid, 2);
	await confirm(http, invalid, 422);
	const wrongSession = await manual(http, 'create', ['1'], activity + '/sessions/2');
	assert.equal(wrongSession.body.data.canSave, false);
	const add = await manual(http, 'add', ['1', '1', '2']);
	assert.equal(add.body.data.summary.duplicatesSkipped, 1);
	const addResult = await confirm(http, add);
	assert.equal(addResult.body.data.added, 2);
	assert.deepEqual((await confirm(http, add)).body, addResult.body);
	await confirm(http, add, 409, { ...reviewed, reason: 'Different request' } as typeof reviewed);

	const noChange = await manual(http, 'add', ['1']);
	assert.equal(noChange.body.data.summary.alreadyPresent, 1);
	assert.equal((await confirm(http, noChange)).body.data.auditId, null);
	const drop = await manual(http, 'remove', ['1', '2']);
	const dropPath = draftPath(drop.body.data.previewId);
	await http.call('POST', dropPath + '/confirm', 428, { data: reviewed });
	await http.call('POST', dropPath + '/confirm', 412, { etag: '"old"', data: reviewed });
	await confirm(http, drop, 422, { confirmed: true, acknowledgeDestructive: false });
	assert.equal((await confirm(http, drop)).body.data.removed, 2);
	const cancelled = await manual(http, 'replace', ['1']);
	await http.call('DELETE', draftPath(cancelled.body.data.previewId), 200, { etag: cancelled.etag });
	await confirm(http, cancelled, 409);
	const stale = await manual(http, 'add', ['2']);
	const edit = await manual(http, 'replace', ['1']);
	await confirm(http, edit);
	await confirm(http, stale, 409);
	const fresh = await http.call('GET', session, 200);
	const deleted = await http.call('POST', session + '/delete-list', 200, { etag: fresh.etag, data: { confirmed: true } });
	assert.equal(deleted.body.data.listState, 'missing');
	assert.deepEqual((await http.call('POST', session + '/delete-list', 200,
		{ etag: fresh.etag, data: { confirmed: true } })).body, deleted.body);
	assert.equal((await http.call('GET', session, 200)).body.data.session.attendedCount, null);
	assert.equal((await http.call('GET', activity, 200)).body.data.activity.progress.savedSessions, 0);
	assert.equal((await db.pool.query('SELECT count(*)::int AS total FROM "Registration" WHERE status=\'confirmed\'')).rows[0].total, 2);
	const history = activity + '/history';
	await http.call('GET', history, 401, { actor: null });
	await http.call('GET', history, 403, { actor: 'f7-s1' });
	await http.call('GET', history, 404, { actor: 'f7-other' });
	await db.pool.query(`
		INSERT INTO "AuditLog" (actor_user_id,entity_type,entity_id,action,reason,before_values,after_values)
			SELECT actor_user_id,entity_type,entity_id,'fixture.unrelated','Unrelated operation',before_values,after_values
			FROM "AuditLog" WHERE entity_type='AttendanceList' AND action='attendance.list.change' AND entity_id='F7-ACT'
			ORDER BY audit_id DESC LIMIT 1`);
	const audit = await http.call('GET', history, 200);
	assert.equal(audit.headers.get('Cache-Control'), 'no-store');
	const events = audit.body.data.items;
	assert.equal(events.length, 5);
	assert.deepEqual(events[0].change.removedRegistrationIds, ['1']);
	assert.equal(events[0].actorUserId, 'f7-manager');
	assert.equal(events[0].change.beforeState, 'saved_nonempty');
	assert.equal(events[0].auditId, deleted.body.data.auditId);
	assert.equal((await http.call('GET', history + '?limit=1', 200)).body.data.items[0].auditId, deleted.body.data.auditId);
	await db.pool.query(`DELETE FROM "ActivityManage" WHERE activity_id='F7-ACT' AND user_id='f7-manager'`);
	await http.call('GET', history, 404);
	assert.equal((await db.pool.query('SELECT count(*)::int AS total FROM "Participation"')).rows[0].total, 0);
});

test('B1 CSV and XLSX backend use staged review, all file operations, and safe repair and exclusion', options, async t => {
	const db = await disposableFunction7ActivityDatabase(databaseUrl!);
	t.after(() => db.close());
	await new ManagerActivityRepository(db.pool).transition('F7-ACT', 'completed', null, 'f7-manager');
	const http = await function7Http(db.pool);
	t.after(() => http.close());
	const workbook = new Uint8Array(await readFile(new URL('../fixtures/function7-attendance-list.xlsx', import.meta.url)));
	const file = (content: string | Uint8Array<ArrayBuffer>, name: string) => {
		const body = new FormData();
		body.set('file', new Blob([content]), name);
		return body;
	};
	await http.call('POST', session + '/previews', 400, { data: file('studentNumber\n', 'attendance.csv') });
	await http.call('POST', session + '/previews', 400, { data: file('studentNumber,attendanceState\nf7-s2,attended', 'old.csv') });
	await http.call('POST', session + '/previews', 400, { data: file('not workbook', 'attendance.xlsx') });
	await http.call('POST', session + '/previews', 413, { data: file('x'.repeat(2_097_153), 'oversize.csv') });
	await http.call('POST', session + '/previews', 422, { data: file('studentNumber\n' + 'f7-s1\n'.repeat(5001), 'rows.csv') });
	const badMetadata = file('studentNumber\nf7-s2', 'attendance.csv');
	badMetadata.set('intent', 'record');
	await http.call('POST', session + '/previews', 400, { data: badMetadata });
	for (const kind of ['csv', 'xlsx']) {
		for (const operation of ['create', 'add', 'remove', 'replace']) {
			const parsed = await http.call('POST', session + '/previews', 201, {
				data: file(kind === 'csv' ? 'studentNumber\nf7-s2\nf7-s2\nunknown\n' : workbook, 'attendance.' + kind),
			});
			assert.equal(parsed.body.data.state, 'parsed');
			assert.equal(parsed.body.data.canSave, false);
			const path = draftPath(parsed.body.data.previewId);
			const draft = await http.call('PATCH', path, 200, { etag: parsed.etag, data: {
				operation, ...(kind === 'csv' ? { excludeRowIds: ['3'] } : {}),
			} });
			if (kind === 'csv') {
				assert.equal(draft.body.data.summary.duplicatesSkipped, 1);
				assert.equal(draft.body.data.summary.excluded, 1);
			}
			const result = await confirm(http, draft);
			assert.equal(result.body.data.listState, operation === 'remove' ? 'saved_empty' : 'saved_nonempty');
			assert.equal(result.body.data.finalCount, operation === 'remove' ? 0 : 1);
		}
		const final = await http.call('GET', session, 200);
		await http.call('POST', session + '/delete-list', 200, { etag: final.etag, data: { confirmed: true } });
	}
	const invalid = await http.call('POST', session + '/previews', 201, { data: file('studentNumber\nunknown', 'attendance.csv') });
	const path = draftPath(invalid.body.data.previewId);
	const excluded = await http.call('PATCH', path, 200, { etag: invalid.etag, data: { operation: 'create', excludeRowIds: ['1'] } });
	await confirm(http, excluded, 422);
	const repaired = await http.call('PATCH', path, 200, { etag: excluded.etag, data: { repairs: [{ rowId: '1', studentNumber: 'f7-s1' }] } });
	await confirm(http, repaired);
});

test('B1 populated migration and cutover retain historical attendance, participation, and credit', options, async t => {
	const db = await disposableFunction7ActivityDatabase(databaseUrl!, false);
	t.after(() => db.close());
	const old = new AttendanceService(db.pool, 30);
	const oldDraft = await old.create('f7-manager', { activityId: 'F7-ACT', sessionId: '1', intent: 'record' },
		[{ registrationId: '2', attendanceState: 'attended' }], 'pre-cutover', 1);
	await db.pool.query(`INSERT INTO "Attendance" (activity_id,schedule_id,registration_id,status,recorded_by_user_id)
		VALUES ('F7-ACT',1,1,'attended','f7-manager');
		INSERT INTO "Participation" (registration_id,verified_by_user_id) VALUES (1,'f7-manager');
		INSERT INTO "ScoreCriterion" (code,name) VALUES ('F7','Fixture historical practice');
		INSERT INTO "ScoringPolicyVersion" (criterion_id,semester_id,activation_at,weight,min_points,max_points,semester_cap)
			VALUES (1,1,now(),1,0,20,100);
		INSERT INTO "TrainingScore" (participation_id,criterion_id,semester_id,policy_version_id,base_points,weighted_points,points_awarded,awarded_by_user_id)
			VALUES (1,1,1,1,3,3,3,'f7-manager');`);
	const historical = (await db.pool.query(`SELECT (SELECT jsonb_agg(a) FROM "Attendance" a) AS attendances,
		(SELECT jsonb_agg(p) FROM "Participation" p) AS participation,
		(SELECT jsonb_agg(s) FROM "TrainingScore" s) AS scores`)).rows[0];
	await applyAttendanceListMigration(db.pool);
	await new ManagerActivityRepository(db.pool).transition('F7-ACT', 'completed', null, 'f7-manager');
	const http = await function7Http(db.pool);
	t.after(() => http.close());
	const oldPath = '/manager/attendance-previews/' + oldDraft.data.previewId;
	await http.call('GET', legacyRoster, 200);
	await http.call('GET', oldPath, 200);
	await http.call('POST', legacyRoster + '/previews', 409, { data: { intent: 'record', rows: [] } });
	await http.call('PATCH', oldPath, 409, { etag: oldDraft.etag, data: {} });
	await http.call('POST', oldPath + '/confirm', 409, { etag: oldDraft.etag, data: { rowIds: ['1'] } });
	await http.call('POST', oldPath + '/confirm', 404, { actor: 'f7-other', etag: oldDraft.etag, data: {} });
	await http.call('POST', draftPath(oldDraft.data.previewId) + '/confirm', 404, { etag: oldDraft.etag, data: reviewed });
	await http.call('DELETE', oldPath, 200, { etag: oldDraft.etag });
	assert.equal((await http.call('GET', session, 200)).body.data.session.listState, 'missing');
	await confirm(http, await manual(http, 'create', ['1']));
	const remove = await manual(http, 'remove', ['1']);
	assert.equal(remove.body.data.requiresReason, true);
	await confirm(http, remove, 422);
	await confirm(http, remove, 200, { ...reviewed, reason: 'Correct reviewed attendance' } as typeof reviewed);
	const saved = await http.call('GET', session, 200);
	await http.call('POST', session + '/delete-list', 422, { etag: saved.etag, data: { confirmed: true } });
	await http.call('POST', session + '/delete-list', 200, { etag: saved.etag, data: { confirmed: true, reason: 'Correct list' } });
	await applyAttendanceListMigration(db.pool);
	assert.equal((await db.pool.query("SELECT count(*)::int AS total FROM schema_migrations WHERE name='012_function7_attendance_lists'")).rows[0].total, 1);
	assert.equal((await db.pool.query('SELECT revision::text FROM "AttendanceList"')).rows[0].revision, '3');
	assert.deepEqual((await db.pool.query(`SELECT (SELECT jsonb_agg(a) FROM "Attendance" a) AS attendances,
		(SELECT jsonb_agg(p) FROM "Participation" p) AS participation,
		(SELECT jsonb_agg(s) FROM "TrainingScore" s) AS scores`)).rows[0], historical);
});


test('the public CSV and XLSX templates stage an exact student number without writing attendance', options, async t => {
	const db = await disposableFunction7ActivityDatabase(databaseUrl!);
	t.after(() => db.close());
	await new ManagerActivityRepository(db.pool).transition('F7-ACT', 'completed', null, 'f7-manager');
	const http = await function7Http(db.pool);
	t.after(() => http.close());
	for (const format of ['csv', 'xlsx']) {
		const name = `attendance-import-template.${format}`;
		const bytes = await readFile(new URL(`../../../client/public/templates/${name}`, import.meta.url));
		const body = new FormData();
		body.set('file', new Blob([new Uint8Array(bytes)]), name);
		const preview = await http.call('POST', session + '/previews', 201, { data: body });
		assert.equal(preview.body.data.source, format);
		assert.equal(preview.body.data.state, 'parsed');
		assert.equal(preview.body.data.operation, null);
		assert.equal(preview.body.data.summary.submitted, 1);
		assert.equal(preview.body.data.items[0].studentNumber, '00127001');
		await http.call('DELETE', draftPath(preview.body.data.previewId), 200, { etag: preview.etag });
	}
	assert.equal((await http.call('GET', session, 200)).body.data.session.listState, 'missing');
	assert.deepEqual((await http.call('GET', activity + '/history', 200)).body.data.items, []);
});
