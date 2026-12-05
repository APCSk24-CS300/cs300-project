import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { databaseUrl, disposableFunction7Database } from '../helpers/function7Postgres.ts';
import { function7Http } from '../helpers/function7Http.ts';
import { ManagerActivityRepository } from '../../src/repositories/ManagerActivityRepository.ts';

const roster = '/manager/activities/F7-ACT/sessions/1/attendance';
const preview = (id: string) => `/manager/attendance-previews/${id}`;

test('attendance HTTP uses current role and write scope and validates review, repair, uploads and confirmation', { skip: !databaseUrl }, async () => {
	const db = await disposableFunction7Database(databaseUrl!);
	const http = await function7Http(db.pool);
	try {
		await http.call('GET', roster, 401, { actor: null });
		await http.call('GET', roster, 403, { actor: 'f7-s1' });
		await http.call('GET', roster, 404, { actor: 'f7-other' });
		assert.equal((await http.call('GET', roster, 200)).body.data.roster.items.length, 2);
		await db.pool.query(`UPDATE "User" SET is_active=NULL WHERE user_id='f7-manager'`);
		await http.call('GET', roster, 200);
		await db.pool.query(`UPDATE "User" SET is_active=false WHERE user_id='f7-manager'`);
		assert.equal((await http.call('GET', roster, 403)).body.code, 'ACCOUNT_DISABLED');
		await db.pool.query(`UPDATE "User" SET is_active=true, must_change_password=true WHERE user_id='f7-manager'`);
		assert.equal((await http.call('GET', roster, 403)).body.code, 'PASSWORD_CHANGE_REQUIRED');
		await db.pool.query(`UPDATE "User" SET must_change_password=false WHERE user_id='f7-manager'`);
		await http.call('POST', `${roster}/previews`, 404, { actor: 'f7-other', data: {} });
		const form = (intent?: string, xlsx?: Uint8Array<ArrayBuffer>) => {
			const result = new FormData();
			if (intent !== undefined) result.set('intent', intent);
			result.set('file', new Blob([xlsx ?? 'studentNumber,attendanceState,sessionId\nf7-s1,attended,2\nf7-s2,absent,1\n']),
				xlsx ? 'attendance.xlsx' : 'attendance.csv');
			return result;
		};
		await http.call('POST', `${roster}/previews`, 400, { data: form() });
		await http.call('POST', `${roster}/previews`, 400, { data: form('unknown') });
		assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM "ImportSession"')).rows[0].n, 0);
		const csv = await http.call('POST', `${roster}/previews`, 201, { data: form('record') });
		const path = preview(csv.body.data.previewId);
		assert.equal(csv.headers.get('Location'), `/api/v1${path}`);
		assert.equal(csv.headers.get('Cache-Control'), 'no-store');
		assert.ok(csv.etag);
		assert.equal(csv.body.data.rows.items[0].issues[0].code, 'SESSION_MISMATCH');
		await http.call('GET', path, 404, { actor: 'f7-other' });
		await http.call('POST', `${path}/confirm`, 428, { data: { rowIds: ['1'] } });
		await http.call('POST', `${path}/confirm`, 422, { etag: csv.etag, data: { rowIds: ['1'] } });
		const fixed = await http.call('PATCH', path, 200, { etag: csv.etag, data: {
			edits: [{ rowId: '1', registrationId: '1', attendanceState: 'attended' }], excludeRowIds: ['2'],
		} });
		assert.notEqual(fixed.etag, csv.etag);
		await http.call('POST', `${path}/confirm`, 412, { etag: csv.etag, data: { rowIds: ['1'] } });

		const workbook = await readFile(new URL('../fixtures/function7-attendance.xlsx', import.meta.url));
		const xlsx = await http.call('POST', `${roster}/previews`, 201, { data: form('record', new Uint8Array(workbook)) });
		assert.equal(xlsx.body.data.rows.items[0].registrationId, '2');
		const cancelled = preview(xlsx.body.data.previewId);
		await http.call('DELETE', cancelled, 200, { etag: xlsx.etag });
		await http.call('POST', `${cancelled}/confirm`, 409, { etag: xlsx.etag, data: { rowIds: ['1'] } });

		const request = { etag: fixed.etag, data: { rowIds: ['1'] } };
		await db.pool.query(`DELETE FROM "RolePermission" WHERE role_id=41 AND permission_id=50`);
		await http.call('POST', `${path}/confirm`, 403, request);
		await db.pool.query(`INSERT INTO "RolePermission" (role_id,permission_id) VALUES (41,50)`);
		const receipt = await http.call('POST', `${path}/confirm`, 200, request);
		assert.deepEqual((await http.call('POST', `${path}/confirm`, 200, request)).body, receipt.body);
		assert.equal(receipt.body.data.resultRows[0].outcome, 'applied');
		const manual = await http.call('POST', `${roster}/previews`, 201, { data: {
			intent: 'record', rows: [{ registrationId: '1', attendanceState: 'absent' }],
		} });
		await db.pool.query(`UPDATE "Attendance" SET revision = revision + 1 WHERE registration_id = 1`);
		const stale = await http.call('POST', `${preview(manual.body.data.previewId)}/confirm`, 409,
			{ etag: manual.etag, data: { rowIds: ['1'] } });
		assert.equal(stale.body.code, 'STALE_PREVIEW');

		const rollback = await http.call('POST', `${roster}/previews`, 201, { data: {
			intent: 'record', rows: [{ registrationId: '2', attendanceState: 'attended' }],
		} });
		await db.pool.query(`ALTER TABLE "AuditLog" ADD CONSTRAINT fixture_reject_attendance CHECK (entity_id <> '1:2')`);
		await http.call('POST', `${preview(rollback.body.data.previewId)}/confirm`, 503, { etag: rollback.etag, data: { rowIds: ['1'] } });
		assert.deepEqual((await db.pool.query(`SELECT registration_id::text, status FROM "Attendance"`)).rows,
			[{ registration_id: '1', status: 'attended' }]);
		await db.pool.query(`DELETE FROM "RegistrationSession" WHERE registration_id=1`);
		const unavailable = await http.call('GET', roster, 200);
		assert.equal(unavailable.body.data.evidenceStatus, 'unavailable');
		assert.deepEqual(unavailable.body.data.roster.items, []);
	} finally {
		await http.close();
		await db.close();
	}
});

test('activity changes invalidate open previews and preserve committed receipts', { skip: !databaseUrl }, async () => {
	const db = await disposableFunction7Database(databaseUrl!);
	const http = await function7Http(db.pool);
	try {
		const create = (attendanceState: string) => http.call('POST', `${roster}/previews`, 201, {
			data: { intent: 'record', rows: [{ registrationId: '1', attendanceState }] },
		});
		const confirm = (review: Awaited<ReturnType<typeof create>>, status: number) =>
			http.call('POST', `${preview(review.body.data.previewId)}/confirm`, status, { etag: review.etag, data: { rowIds: ['1'] } });
		const first = await create('attended');
		const receipt = await confirm(first, 200);
		const beforeEdit = await create('absent');
		await db.pool.query(`UPDATE "Activity" SET version=version+1 WHERE activity_id='F7-ACT'`);
		assert.equal((await confirm(beforeEdit, 409)).body.code, 'STALE_PREVIEW');

		const beforeCompletion = await create('absent');
		assert.equal((await new ManagerActivityRepository(db.pool).transition('F7-ACT', 'completed', null, 'f7-manager')).kind, 'ok');
		assert.equal((await confirm(beforeCompletion, 409)).body.code, 'STALE_PREVIEW');
		assert.equal((await http.call('PATCH', preview(beforeCompletion.body.data.previewId), 409, {
			etag: beforeCompletion.etag, data: { excludeRowIds: ['1'] },
		})).body.code, 'STALE_PREVIEW');
		assert.deepEqual((await confirm(first, 200)).body, receipt.body);
		assert.deepEqual((await db.pool.query(`SELECT status, revision FROM "Attendance"`)).rows, [{ status: 'attended', revision: '1' }]);
		assert.equal((await db.pool.query(`SELECT count(*)::int AS n FROM "AuditLog" WHERE action='attendance.record'`)).rows[0].n, 1);

		const legacy = await create('absent');
		await db.pool.query(`UPDATE "ImportSession" SET impact=impact-'activityState'-'activityVersion' WHERE import_id=$1`, [legacy.body.data.previewId]);
		assert.equal((await confirm(legacy, 409)).body.code, 'STALE_PREVIEW');
		await http.call('DELETE', preview(legacy.body.data.previewId), 200, { etag: legacy.etag });
		const afterCompletion = await create('absent');
		assert.equal((await confirm(afterCompletion, 200)).body.data.resultRows[0].resultingAttendanceState, 'absent');
	} finally {
		await http.close();
		await db.close();
	}
});

test('manual, repair and file requests enforce their exclusive student identifiers', { skip: !databaseUrl }, async () => {
	const db = await disposableFunction7Database(databaseUrl!);
	const http = await function7Http(db.pool);
	try {
		const row = { registrationId: '1', attendanceState: 'attended' };
		const conflicting = { ...row, studentNumber: 'f7-s2' };
		await http.call('POST', `${roster}/previews`, 400, { data: { intent: 'record', rows: [conflicting] } });
		const form = new FormData();
		form.set('intent', 'record');
		form.set('file', new Blob(['studentNumber,registrationId,attendanceState\nf7-s2,1,attended\n']), 'conflict.csv');
		await http.call('POST', `${roster}/previews`, 400, { data: form });
		assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM "ImportSession"')).rows[0].n, 0);
		const valid = await http.call('POST', `${roster}/previews`, 201, { data: { intent: 'record', rows: [row] } });
		const path = preview(valid.body.data.previewId);
		await http.call('PATCH', path, 400, { etag: valid.etag, data: { edits: [{ rowId: '1', ...conflicting }] } });
		await http.call('PATCH', path, 400, { etag: valid.etag, data: { edits: [{ rowId: '1', ...row, studentNumber: 'f7-s1' }] } });
		assert.equal((await http.call('GET', path, 200)).etag, valid.etag);
		assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM "Attendance"')).rows[0].n, 0);
	} finally {
		await http.close();
		await db.close();
	}
});
