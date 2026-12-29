import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deadline } from '../helpers/function7Fixtures.ts';
import { databaseUrl, disposableFunction7Database, disposableFunction7ActivityDatabase } from '../helpers/function7Postgres.ts';
import { function7Http } from '../helpers/function7Http.ts';
import { ManagerActivityRepository } from '../../src/repositories/ManagerActivityRepository.ts';
import { ParticipationVerificationService } from '../../src/services/ParticipationVerificationService.ts';
import { historicalPolicy, seedConfirmationFixture } from '../helpers/function7C2bFixture.ts';
import { pdfSquashed } from '../helpers/pdfText.ts';

const revised = '/manager/attendance-result/activities/F7-ACT';
type Http = Awaited<ReturnType<typeof function7Http>>;

async function saveList(http: Http, session: string, ids: string[], operation = 'create') {
	const review = await http.call('POST', session + '/previews', 201, { data: { operation, registrationIds: ids } });
	return http.call('POST', `/manager/attendance-result/previews/${review.body.data.previewId}/confirm`, 200,
		{ etag: review.etag, data: { confirmed: true, acknowledgeDestructive: true, reason: 'Isolated attendance test' } });
}

test('UC-21 export stays authorized, latest-only and immutable through reconfirmation and deletion', { skip: !databaseUrl }, async t => {
	const db = await disposableFunction7Database(databaseUrl!);
	t.after(() => db.close());
	await seedConfirmationFixture(db.pool);
	await db.pool.query(`UPDATE "User" SET full_name='Nguyễn Thị Ánh Dương' WHERE user_id='f7-s1';
		UPDATE "User" SET full_name='Trần Thị Hồng' WHERE user_id='f7-manager';
		INSERT INTO "User" (user_id,email,password_hash,full_name)
		SELECT 'd2-student-' || n,'d2-student-' || n || '@example.invalid','test-hash','Sinh viên ' || n FROM generate_series(1,12) n;
		INSERT INTO "UserRole" (user_id,role_id,granted_by_user_id)
		SELECT user_id,42,'f7-manager' FROM "User" WHERE user_id LIKE 'd2-student-%';
		INSERT INTO "Student" (user_id,faculty_id,enrollment_year)
		SELECT user_id,'F7',2024 FROM "User" WHERE user_id LIKE 'd2-student-%';
		INSERT INTO "Registration" (activity_id,user_id,attempt_number,status,confirmed_at)
		SELECT 'F7-ACT',user_id,1,'confirmed',now() FROM "User" WHERE user_id LIKE 'd2-student-%';
		INSERT INTO "RegistrationSession" (registration_id,activity_id,schedule_id)
		SELECT registration_id,'F7-ACT',1 FROM "Registration" WHERE user_id LIKE 'd2-student-%';`);
	let pause: (() => Promise<void>) | undefined;
	const source = async () => { await pause?.(); return [historicalPolicy]; };
	const http = await function7Http(db.pool, undefined, source, new ParticipationVerificationService(db.pool, source));
	t.after(() => http.close());
	const path = revised + '/export';
	const absent = await http.call('GET', path, 409);
	assert.equal(absent.body.code, 'INVALID_STATE');
	await http.call('GET', path, 404, { actor: 'f7-other' });
	await http.call('GET', path, 403, { actor: 'f7-s1' });
	await http.call('GET', path, 401, { actor: null });
	for (const query of ['?version=1', '?page=1', '?q=student', '?language=fr', '?language=vi&language=en']) {
		assert.equal((await http.call('GET', path + query, 400)).body.code, 'VALIDATION_FAILED');
	}
	const s1 = revised + '/sessions/1';
	const s2 = revised + '/sessions/2';
	const { rows } = await db.pool.query<{ id: string }>(`SELECT registration_id::text AS id FROM "Registration" WHERE user_id LIKE 'd2-student-%'`);
	await saveList(http, s1, ['1', ...rows.map(row => row.id)]);
	await saveList(http, s2, []);
	const proposal = () => http.call('GET', revised + '/proposal', 200);
	const send = (etag: string | undefined) => http.call('POST', revised + '/versions', 200, { etag, data: { confirmed: true } });
	const confirm = async () => send((await proposal()).etag);
	assert.equal((await confirm()).body.data.summary.version, 1);
	assert.equal((await http.call('GET', revised + '/versions/1?limit=1', 200)).body.data.items.length, 1);
	const state = async () => (await db.pool.query(`SELECT
		ARRAY(SELECT to_jsonb(v) FROM "ParticipationListVersion" v ORDER BY version) AS versions,
		ARRAY(SELECT to_jsonb(p) FROM "Participation" p ORDER BY participation_id) AS participation,
		ARRAY(SELECT to_jsonb(t) FROM "TrainingScore" t ORDER BY score_id) AS scores,
		ARRAY(SELECT to_jsonb(c) FROM "ActivityScoreAwardClaim" c ORDER BY student_id) AS claims,
		ARRAY(SELECT to_jsonb(a) FROM "AuditLog" a ORDER BY audit_id) AS audit`)).rows[0];
	const first = await state();
	const vi = await http.pdf(path);
	const en = await http.pdf(path + '?language=en');
	assert.equal(vi.headers.get('Content-Language'), 'vi');
	assert.equal(en.headers.get('Content-Language'), 'en');
	assert.equal(vi.headers.get('Content-Disposition'), 'attachment; filename="participation-list-F7-ACT-v1.pdf"');
	assert.ok(pdfSquashed(vi.bytes).includes('NguyễnThịÁnhDương'));
	assert.ok(pdfSquashed(vi.bytes).includes('Ngườixácnhận:TrầnThịHồng'));
	const initialText = pdfSquashed(en.bytes);
	assert.ok(initialText.includes('OfficialParticipationList') && initialText.includes('Confirmedparticipants:13'));
	for (let n = 1; n <= 12; n++) assert.match(initialText, new RegExp(`d2-student-${n}Sinhviên${n}`));
	assert.deepEqual(await state(), first);

	await saveList(http, s1, ['2'], 'replace');
	assert.equal((await proposal()).body.data.activity.resultState, 'pending_reconfirmation');
	assert.equal(pdfSquashed((await http.pdf(path + '?language=en')).bytes), initialText);
	const newReview = await proposal();
	const reached = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	pause = async () => { reached.resolve(); await release.promise; };
	const reconfirming = send(newReview.etag);
	try {
		await reached.promise;
		// The writer holds Activity. Export reads a complete committed snapshot without waiting for publication.
		assert.equal(pdfSquashed((await http.pdf(path + '?language=en')).bytes), initialText);
	} finally {
		release.resolve();
		pause = undefined;
		assert.equal((await reconfirming).body.data.summary.version, 2);
	}
	const second = await state();
	await http.call('GET', revised + '/versions/1?limit=1', 200);
	const latest = await http.pdf(path + '?language=en');
	const secondText = pdfSquashed(latest.bytes);
	assert.equal(latest.headers.get('Content-Disposition'), 'attachment; filename="participation-list-F7-ACT-v2.pdf"');
	assert.ok(secondText.includes('Version:2') && secondText.includes('Confirmedparticipants:1') && secondText.includes('f7-s2StudentTwo'));
	assert.ok(!secondText.includes('NguyễnThịÁnhDương'));
	assert.deepEqual(await state(), second);
	await http.call('GET', path, 404, { actor: 'f7-other' });
	const saved = await http.call('GET', s2, 200);
	await http.call('POST', s2 + '/delete-list', 200, { etag: saved.etag, data: { confirmed: true, reason: 'PDF fixture' } });
	assert.equal(pdfSquashed((await http.pdf(path + '?language=en')).bytes), secondText);
	await saveList(http, s2, []);
	await saveList(http, s1, [], 'replace');
	assert.equal((await confirm()).body.data.summary.version, 3);
	const empty = pdfSquashed((await http.pdf(path + '?language=en')).bytes);
	assert.ok(empty.includes('Confirmedparticipants:0') && empty.includes('Thisconfirmedversionhasnoparticipants.'));
});

test('revised proposal waits for every saved list and evaluates the complete Confirmed population', { skip: !databaseUrl }, async t => {
	const db = await disposableFunction7ActivityDatabase(databaseUrl!);
	t.after(() => db.close());
	const http = await function7Http(db.pool);
	t.after(() => http.close());
	const read = (query = '') => http.call('GET', revised + '/proposal' + query, 200);
	await http.call('GET', revised + '/proposal', 404, { actor: 'f7-other' });
	await http.call('GET', revised + '/proposal', 403, { actor: 'f7-s1' });
	await http.call('GET', revised + '/proposal', 401, { actor: null });
	await http.call('GET', revised + '/proposal', 409);
	await new ManagerActivityRepository(db.pool).transition('F7-ACT', 'completed', null, 'f7-manager');
	const draft = (session: number, registrationIds: string[]) => http.call('POST', revised + `/sessions/${session}/previews`, 201,
		{ data: { operation: 'create', registrationIds } });
	const save = (review: Awaited<ReturnType<typeof draft>>) => http.call('POST',
		`/manager/attendance-result/previews/${review.body.data.previewId}/confirm`, 200,
		{ etag: review.etag, data: { confirmed: true } });
	await save(await draft(1, ['1']));
	const empty = await draft(2, []);
	const blocked = await read();
	assert.equal(blocked.body.data.hasProposal, false);
	assert.deepEqual(blocked.body.data.activity.progress, { savedSessions: 1, totalSessions: 2 });
	assert.deepEqual(blocked.body.data.items, []);
	await save(empty);
	const first = await read('?page=1&limit=1');
	const second = await read('?page=2&limit=1');
	assert.equal(first.etag, second.etag);
	assert.match(first.etag!, /^"[\w-]+"$/);
	assert.equal(first.headers.get('Cache-Control'), 'no-store');
	assert.equal(first.body.data.hasProposal, true);
	assert.equal(first.body.data.canConfirm, false);
	assert.equal(first.body.data.participantCount, 1);
	assert.equal(first.body.data.items[0].difference, 'added');
	assert.equal(second.body.data.items[0].proposedAttendedCount, 0);
	assert.ok(first.body.data.blockers.includes('SCORING_CONFIGURATION_REQUIRED'));
	assert.ok(first.body.data.blockers.includes('AWARD_INTEGRATION_UNAVAILABLE'));
});

test('whole-activity digest changes on off-page identity, links, threshold, configuration, policy and award evidence', { skip: !databaseUrl }, async t => {
	const db = await disposableFunction7ActivityDatabase(databaseUrl!);
	t.after(() => db.close());
	const http = await function7Http(db.pool);
	t.after(() => http.close());
	const read = (page = 1) => http.call('GET', `${revised}/proposal?page=${page}&limit=1`, 200);
	const session1 = revised + '/sessions/1';
	const session2 = revised + '/sessions/2';
	await new ManagerActivityRepository(db.pool).transition('F7-ACT', 'completed', null, 'f7-manager');
	await db.pool.query(`UPDATE "Registration" SET status='confirmed', confirmed_at=now() WHERE registration_id=3;
		UPDATE "Activity" SET scoring_semester_id=1 WHERE activity_id='F7-ACT';
		INSERT INTO "Attendance" (activity_id,schedule_id,registration_id,status,recorded_by_user_id)
			VALUES ('F7-ACT',2,2,'attended','f7-manager');
		INSERT INTO "Participation" (registration_id,verified_by_user_id) VALUES (1,'f7-manager');
		INSERT INTO "ScoreCriterion" (code,name) VALUES ('F7-C1','Historical fixture');
		INSERT INTO "ScoringPolicyVersion" (criterion_id,semester_id,activation_at,weight,min_points,max_points,semester_cap)
			VALUES (1,1,now(),1,0,20,100);
		INSERT INTO "TrainingScore" (participation_id,criterion_id,semester_id,policy_version_id,base_points,weighted_points,points_awarded,awarded_by_user_id)
			VALUES (1,1,1,1,3,3,3,'f7-manager');`);
	const official = async () => (await db.pool.query(`SELECT (SELECT jsonb_agg(p) FROM "Participation" p) AS participation,
		(SELECT jsonb_agg(s) FROM "TrainingScore" s) AS scores, (SELECT count(*)::int FROM "ParticipationListVersion") AS versions`)).rows[0];
	const baseline = await official();
	await saveList(http, session1, ['1', '2']);
	await saveList(http, session2, []);
	const original = await read();
	assert.equal(original.body.data.activity.resultState, 'pending_verification');
	assert.equal(original.body.data.participantCount, 2);
	assert.equal(original.body.data.pagination.totalItems, 3);
	assert.equal((await read(2)).body.data.items[0].proposedAttendedCount, 1); // saved empty supersedes legacy session 2
	await saveList(http, session1, ['1', '3'], 'replace');
	const swapped = await read();
	assert.notEqual(swapped.etag, original.etag);
	assert.equal((await read(3)).etag, swapped.etag);
	assert.deepEqual(swapped.body.data, original.body.data);
	assert.equal((await read(2)).body.data.items[0].proposedAttendedCount, 0);
	assert.equal((await read(3)).body.data.items[0].proposedAttendedCount, 1);
	assert.deepEqual(await official(), baseline);
	// Bypass the attendance workflow in this isolated fixture to prove identities
	// affect the token even with identical list revisions and displayed results.
	await db.pool.query(`UPDATE "AttendanceListMember" SET registration_id=2, student_id='f7-s2'
		WHERE activity_id='F7-ACT' AND schedule_id=1 AND registration_id=3`);
	const sameRevision = await read();
	assert.deepEqual(sameRevision.body.data, swapped.body.data);
	assert.notEqual(sameRevision.etag, swapped.etag);
	await db.pool.query(`UPDATE "AttendanceListMember" SET registration_id=3, student_id='f7-s3'
		WHERE activity_id='F7-ACT' AND schedule_id=1 AND registration_id=2`);
	assert.equal((await read()).etag, swapped.etag);

	const changed = async (sql: string, before: string | undefined) => {
		await db.pool.query(sql);
		const after = await read();
		assert.notEqual(after.etag, before);
		return after;
	};
	const linked = await changed(`INSERT INTO "RegistrationSession" VALUES (3,'F7-ACT',2)`, swapped.etag);
	assert.equal(linked.body.data.participantCount, 2);
	const threshold = await changed(`UPDATE "Activity" SET min_attended_sessions=2 WHERE activity_id='F7-ACT'`, linked.etag);
	assert.equal(threshold.body.data.participantCount, 0);
	await saveList(http, session2, ['3'], 'add');
	const two = await read();
	assert.equal(two.body.data.participantCount, 1);
	assert.equal((await read(3)).body.data.items[0].proposedAttendedCount, 2);
	const configured = await changed(`UPDATE "ActivitySchedule" SET location='Updated room' WHERE schedule_id=2`, two.etag);
	const linkedPolicy = await changed(`INSERT INTO "ActivityScore" VALUES ('F7-ACT',1,3)`, configured.etag);
	const updatedPolicy = await changed(`UPDATE "ScoringPolicyVersion" SET max_points=19 WHERE policy_version_id=1`, linkedPolicy.etag);
	assert.equal(updatedPolicy.body.data.canConfirm, false);
	assert.ok(updatedPolicy.body.data.blockers.includes('SCORING_CONFIGURATION_REQUIRED'));
	const award = await changed(`INSERT INTO "ScoreChange" (score_id,old_points,new_points,changed_by_user_id,reason)
		VALUES (1,3,4,'f7-manager','Test source evidence only')`, updatedPolicy.etag);
	assert.ok(award.body.data.blockers.includes('AWARD_INTEGRATION_UNAVAILABLE'));
	const missing = await changed(`DELETE FROM "RegistrationSession" WHERE registration_id=2`, award.etag);
	assert.equal(missing.body.data.hasProposal, false);
	assert.ok(missing.body.data.blockers.includes('REGISTRATION_EVIDENCE_UNAVAILABLE'));
	assert.deepEqual(missing.body.data.items, []);
	await db.pool.query(`INSERT INTO "RegistrationSession" VALUES (2,'F7-ACT',1),(2,'F7-ACT',2);
		UPDATE "UserRole" SET role_id=41 WHERE user_id='f7-s2'`);
	assert.equal((await read()).body.data.hasProposal, false);
	await db.pool.query(`UPDATE "UserRole" SET role_id=42 WHERE user_id='f7-s2';
		UPDATE "Registration" SET status='cancelled' WHERE registration_id=3`);
	const invalid = await read();
	assert.equal(invalid.body.data.hasProposal, false);
	assert.ok(invalid.body.data.blockers.includes('DATA_INTEGRITY_VIOLATION'));
	await db.pool.query(`UPDATE "Registration" SET status='confirmed' WHERE registration_id=3`);
	const saved = await http.call('GET', session2, 200);
	await http.call('POST', session2 + '/delete-list', 200,
		{ etag: saved.etag, data: { confirmed: true, reason: 'Isolated deletion test' } });
	const deleted = await read();
	assert.equal(deleted.body.data.hasProposal, false);
	assert.equal(deleted.body.data.activity.resultState, 'incomplete_attendance');
	assert.deepEqual(deleted.body.data.activity.progress, { savedSessions: 1, totalSessions: 2 });
	assert.equal((await read()).etag, deleted.etag);
	await http.call('POST', revised + '/versions', 405, { etag: two.etag, data: { confirmed: true } });
	assert.deepEqual(await official(), baseline);
});

test('single-session and flexible-window activities use actual saved lists and original completion deadlines', { skip: !databaseUrl }, async t => {
	const db = await disposableFunction7Database(databaseUrl!);
	t.after(() => db.close());
	let now = new Date('2026-11-06T12:00:00.000Z');
	const http = await function7Http(db.pool, () => now);
	t.after(() => http.close());
	await db.pool.query(`
		INSERT INTO "Activity" (activity_id,organization_id,title,category_id,semester_id,capacity,registration_opens_at,
			registration_closes_at,status,created_by_user_id,min_attended_sessions)
			SELECT id,1,id,1,1,10,'2026-10-01','2026-10-10','completed','f7-manager',1
			FROM unnest(ARRAY['F7-SINGLE','F7-WINDOW','F7-NO-SESSIONS']) id;
		INSERT INTO "ActivityManage" (activity_id,user_id)
			VALUES ('F7-SINGLE','f7-manager'),('F7-WINDOW','f7-manager'),('F7-NO-SESSIONS','f7-manager');
		INSERT INTO "ActivitySchedule" (activity_id,starts_at,ends_at,location)
			VALUES ('F7-SINGLE','2026-10-11T10:00Z','2026-10-11T11:00Z','Single session'),
				('F7-WINDOW','2026-10-15T00:00Z','2026-10-23T00:00Z','Flexible window one'),
				('F7-WINDOW','2026-10-25T00:00Z','2026-10-28T00:00Z','Flexible window two');
		INSERT INTO "AuditLog" (actor_user_id,entity_type,entity_id,action,reason,before_values,after_values)
			VALUES ('f7-manager','Activity','F7-SINGLE','activity.transition','fixture','{"status":"ongoing"}',
				'{"status":"completed","completedAt":"2026-11-01T12:00:00Z"}'),
				('f7-manager','Activity','F7-WINDOW','activity.transition','legacy fixture','{"status":"ongoing"}','{"status":"completed"}');
	`);
	const base = '/manager/attendance-result/activities/';
	const proposal = (id: string) => http.call('GET', base + id + '/proposal', 200);
	await saveList(http, base + 'F7-SINGLE/sessions/3', []);
	const equality = await proposal('F7-SINGLE');
	assert.equal(equality.body.data.activity.initialDeadlineAt, now.toISOString());
	assert.equal(equality.body.data.activity.initialOverdue, false);
	assert.equal(equality.body.data.hasProposal, true);
	assert.equal(equality.body.data.participantCount, 0);
	assert.deepEqual(equality.body.data.items, []);
	now = new Date(now.getTime() + 1);
	const overdue = await proposal('F7-SINGLE');
	assert.equal(overdue.etag, equality.etag);
	assert.equal(overdue.body.data.activity.initialOverdue, true);
	await db.pool.query(`UPDATE "Activity" SET min_attended_sessions=NULL WHERE activity_id='F7-SINGLE';
		UPDATE "Activity" SET min_attended_sessions=3 WHERE activity_id='F7-WINDOW'`);
	assert.ok((await proposal('F7-SINGLE')).body.data.blockers.includes('INVALID_THRESHOLD'));
	await saveList(http, base + 'F7-WINDOW/sessions/4', []);
	const oneWindow = await proposal('F7-WINDOW');
	assert.deepEqual(oneWindow.body.data.activity.progress, { savedSessions: 1, totalSessions: 2 });
	assert.equal(oneWindow.body.data.hasProposal, false);
	assert.ok(oneWindow.body.data.blockers.includes('INVALID_THRESHOLD'));
	await db.pool.query(`UPDATE "Activity" SET min_attended_sessions=2 WHERE activity_id='F7-WINDOW'`);
	await saveList(http, base + 'F7-WINDOW/sessions/5', []);
	const bothWindows = await proposal('F7-WINDOW');
	assert.equal(bothWindows.body.data.hasProposal, true);
	assert.equal(bothWindows.body.data.activity.initialOverdue, false);
	assert.equal(bothWindows.body.data.activity.initialDeadlineAt, null);
	assert.ok(bothWindows.body.data.blockers.includes('COMPLETION_UNAVAILABLE'));
	const none = await proposal('F7-NO-SESSIONS');
	assert.ok(none.body.data.blockers.includes('NO_CONFIGURED_SESSIONS'));
	assert.equal(none.body.data.hasProposal, false);
});

test('real review requires activity completion, counts only valid Confirmed evidence and preserves the original instant', { skip: !databaseUrl }, async () => {
	const db = await disposableFunction7ActivityDatabase(databaseUrl!);
	let now = deadline;
	const http = await function7Http(db.pool, () => now);
	try {
		const path = '/manager/activities/F7-ACT/participation-review';
		await http.call('GET', path, 404, { actor: 'f7-other' });
		await http.call('GET', path, 409);
		await db.pool.query(`UPDATE "Activity" SET status='completed' WHERE activity_id='F7-ACT'`);
		const legacy = await http.call('GET', path, 200);
		assert.equal(legacy.body.data.status, null);
		assert.equal(legacy.body.data.deadlineAt, null);
		assert.ok(legacy.body.data.blockers.includes('COMPLETION_ANCHOR_UNAVAILABLE'));
		await db.pool.query(`
			INSERT INTO "Attendance" (activity_id,schedule_id,registration_id,status,recorded_by_user_id) VALUES
				('F7-ACT',1,1,'attended','f7-manager'),('F7-ACT',2,1,'attended','f7-manager'),
				('F7-ACT',1,2,'absent','f7-manager'),('F7-ACT',1,3,'attended','f7-manager');
			UPDATE "Activity" SET status='ongoing' WHERE activity_id='F7-ACT';
		`);
		const { ManagerActivityRepository } = await import('../../src/repositories/ManagerActivityRepository.ts');
		const owner = new ManagerActivityRepository(db.pool);
		const transition = await owner.transition('F7-ACT', 'completed', null, 'f7-manager');
		assert.equal(transition.kind, 'ok');
		const anchor = (await db.pool.query(`SELECT occurred_at FROM "AuditLog" WHERE action='activity.transition'`)).rows[0].occurred_at as Date;
		now = new Date(anchor.getTime() + 120 * 3600_000);
		const pending = await http.call('GET', path, 200);
		assert.equal(pending.body.data.completedAt, anchor.toISOString());
		assert.equal(pending.body.data.deadlineAt, now.toISOString());
		assert.equal(pending.body.data.status, 'pending_verification');
		assert.equal(pending.body.data.counts.confirmed, 2);
		assert.deepEqual(pending.body.data.candidates.items.map((row: { registrationId: string; eligibleAttendedCount: number }) =>
			[row.registrationId, row.eligibleAttendedCount]), [['1', 1]]);
		now = new Date(now.getTime() + 1);
		const overdue = await http.call('GET', path, 200);
		assert.equal(overdue.body.data.status, 'overdue');
		assert.deepEqual(overdue.body.data.blockers, ['SCORING_CONFIGURATION_REQUIRED']);
		assert.equal(overdue.etag, pending.etag);
		assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM "Participation"')).rows[0].n, 0);
	} finally {
		await http.close();
		await db.close();
	}
});

test('session evidence distinguishes explicit selections, represented required links and unavailable evidence', { skip: !databaseUrl }, async () => {
	const db = await disposableFunction7Database(databaseUrl!);
	const http = await function7Http(db.pool, () => deadline);
	try {
		const roster = (session: number) => http.call('GET', `/manager/activities/F7-ACT/sessions/${session}/attendance`, 200);
		const review = () => http.call('GET', '/manager/activities/F7-ACT/participation-review', 200);
		await db.pool.query(`UPDATE "Activity" SET status='completed' WHERE activity_id='F7-ACT'`);
		await db.pool.query(`INSERT INTO "Attendance" (activity_id,schedule_id,registration_id,status,recorded_by_user_id)
			VALUES ('F7-ACT',2,1,'attended','f7-manager'),('F7-ACT',2,2,'attended','f7-manager')`);

		// Only registration 2 selected session 2. Historical attendance alone cannot add a roster entry.
		assert.deepEqual((await roster(2)).body.data.roster.items.map((row: { registrationId: string }) => row.registrationId), ['2']);
		assert.deepEqual((await review()).body.data.candidates.items.map((row: { registrationId: string }) => row.registrationId), ['2']);

		// When both links are explicitly represented, the full required-session roster can be used.
		await db.pool.query(`INSERT INTO "RegistrationSession" (activity_id,registration_id,schedule_id) VALUES ('F7-ACT',1,2)`);
		assert.deepEqual((await roster(2)).body.data.roster.items.map((row: { registrationId: string }) => row.registrationId), ['1', '2']);

		await db.pool.query(`DELETE FROM "RegistrationSession" WHERE registration_id=2`);
		const unavailable = (await roster(2)).body.data;
		assert.equal(unavailable.evidenceStatus, 'unavailable');
		assert.deepEqual(unavailable.roster.items, []);
		const reviewWithGap = (await review()).body.data;
		assert.equal(reviewWithGap.counts.unavailable, 1);
		assert.ok(reviewWithGap.blockers.includes('ATTENDANCE_EVIDENCE_UNAVAILABLE'));
		assert.deepEqual(reviewWithGap.candidates.items.map((row: { registrationId: string }) => row.registrationId), ['1']);
		assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM "Attendance"')).rows[0].n, 2);

		// Single scheduled session still requires its explicit registration link.
		await db.pool.query(`
			DELETE FROM "Attendance";
			DELETE FROM "RegistrationSession" WHERE schedule_id=2;
			DELETE FROM "ActivitySchedule" WHERE schedule_id=2;
			INSERT INTO "RegistrationSession" (activity_id,registration_id,schedule_id) VALUES ('F7-ACT',2,1);
		`);
		assert.equal((await roster(1)).body.data.roster.items.length, 2);
		// With no scheduled links or owner-provided window evidence, the review cannot infer attendance.
		await db.pool.query(`DELETE FROM "RegistrationSession"; DELETE FROM "ActivitySchedule"`);
		const noEvidence = (await review()).body.data;
		assert.equal(noEvidence.counts.unavailable, 2);
		assert.deepEqual(noEvidence.candidates.items, []);
		assert.ok(noEvidence.blockers.includes('ATTENDANCE_EVIDENCE_UNAVAILABLE'));
	} finally {
		await http.close();
		await db.close();
	}
});
