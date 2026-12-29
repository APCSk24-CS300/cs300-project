import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';
import { withTransaction } from '../../src/repositories/AdminAudit.ts';
import { FacultyAuthority } from '../../src/services/FacultyAuthority.ts';
import { FacultyAuthorityPublisher } from '../../src/services/FacultyAuthorityPublisher.ts';
import { FacultyAppealWindowService } from '../../src/services/FacultyAppealWindowService.ts';
import { matchesFacultyFence, authorizeTrainingEvidenceFaculty } from '../../src/services/TrainingEvidenceFaculty.ts';
import type { ManagedRequest } from '../../src/repositories/RequestWorkflowRepository.ts';
import { RequestAssignmentService, startRequestAssignmentWorker } from '../../src/services/RequestAssignmentService.ts';
import { RequestEvidenceService } from '../../src/services/RequestEvidenceService.ts';
import { RequestWorkflowService } from '../../src/services/RequestWorkflowService.ts';
import { StudentRequestReadService } from '../../src/services/StudentRequestReadService.ts';
import { PDF } from '../helpers/fileBytes.ts';

const ownerUrl = process.env.DB02_OWNER_URL;
const runtimeUrl = process.env.DB02_RUNTIME_URL;

test('DB-02B faculty facts, restricted grants, automatic routing and authority races', { skip: !ownerUrl || !runtimeUrl }, async t => {
	for (const [connection, role] of [[ownerUrl!, 'postgres'], [runtimeUrl!, 'app_runtime']]) {
		const url = new URL(connection);
		assert.deepEqual([url.hostname, url.port, url.pathname, url.username], ['127.0.0.1', '15434', '/myHCMUS', role]);
	}
	const owner = new Pool({ connectionString: ownerUrl });
	const runtime = new Pool({ connectionString: runtimeUrl });
	t.after(async () => { await Promise.all([owner.end(), runtime.end()]); });
	const suffix = randomUUID().slice(0, 8);
	const [primary, backup, outsider, unassigned, noPermission] = ['primary', 'backup', 'outside', 'unassigned', 'no-permission']
		.map(name => `db02-${suffix}-${name}`);
	const student = 'db02-' + suffix + '-student', admin = 'SEED-ADMIN';
	const current = 'SEED-FAC-IT', historical = 'SEED-FAC-MCS';
	const term = 20261, next = 20301, unsupported = 20302;
	await owner.query(`INSERT INTO "Semester" VALUES ($1,'12030','2030-01-01','2030-05-01') ON CONFLICT DO NOTHING`, [next]);
	await owner.query(`INSERT INTO "Semester" VALUES ($1,'22030','2030-05-02','2030-09-01') ON CONFLICT DO NOTHING`, [unsupported]);
	await owner.query(`INSERT INTO "User"(user_id,email,password_hash,full_name,is_active)
		VALUES ($1,$1||'@example.invalid','unused',$1,true)`, [student]);
	await owner.query('INSERT INTO "Student"(user_id,faculty_id,enrollment_year) VALUES ($1,$2,2026)', [student, current]);
	await owner.query(`INSERT INTO "UserRole"(user_id,role_id,granted_by_user_id)
		SELECT $1,role_id,$2 FROM "Role" WHERE code='student'`, [student, admin]);
	await owner.query(`INSERT INTO "UserPermission"(user_id,permission_id) SELECT $1,permission_id FROM "Permission"
		WHERE code='appeal.submit' ON CONFLICT DO NOTHING`, [student]);
	const { rows: [office] } = await owner.query<{ id: string }>(`INSERT INTO "Organization"(name,type)
		VALUES ($1,'student_affairs_office') RETURNING organization_id::text AS id`, ['Disposable office ' + suffix]);
	for (const manager of [primary, backup, outsider, unassigned, noPermission]) {
		await owner.query(`INSERT INTO "User"(user_id,email,password_hash,full_name,is_active)
			VALUES ($1,$1||'@example.invalid','unused',$1,true)`, [manager]);
		await owner.query('INSERT INTO "Manager"(user_id) VALUES ($1)', [manager]);
		await owner.query(`INSERT INTO "UserRole"(user_id,role_id,granted_by_user_id)
			SELECT $1,role_id,$2 FROM "Role" WHERE code='manager'`, [manager, admin]);
		if (manager !== outsider) await owner.query(`INSERT INTO "OrganizationMember"
			(organization_id,user_id,responsibility,starts_at) VALUES ($1,$2,'Disposable fixture',now()-interval '1 day')`, [office.id, manager]);
		if (manager === noPermission) await owner.query('DELETE FROM "UserPermission" WHERE user_id=$1', [manager]);
		else await owner.query(`INSERT INTO "UserPermission"(user_id,permission_id)
			SELECT $1,permission_id FROM "Permission" WHERE code IN ('score.submit','appeal.review','appeal.window.manage')
			ON CONFLICT DO NOTHING`, [manager]);
	}
	const auth = new FacultyAuthority(office.id);
	const publisher = new FacultyAuthorityPublisher(runtime, { managerAssignments: new Set([admin]), academicFacts: new Set([admin]) }, office.id);
	const publication = { actor: admin, source: 'disposable-acceptance', reason: 'DB-02B synthetic fixture' };
	const assign = (manager: string, faculty = historical, revoke = false, expectedRevision = 0) =>
		publisher.managerAssignment({ ...publication, manager, faculty, revoke, expectedRevision });
	const certify = (semester: number, faculty: string | null, expectedRevision = 0) =>
		publisher.certifySemester({ ...publication, student, semester, faculty, expectedRevision });
	const request = (semesterId: number, kind: ManagedRequest['kind'] = 'non_activity_score_appeal', activityId: string | null = null) =>
		({ kind, ownerId: student, semesterId, activityId } as ManagedRequest);
	const tx = <T>(run: Parameters<typeof withTransaction<T>>[1]) => withTransaction(runtime, run);
	await assert.rejects(new FacultyAuthorityPublisher(runtime, { managerAssignments: new Set(), academicFacts: new Set() })
		.certifySemester({ ...publication, student, semester: term, faculty: historical, expectedRevision: 0 }), { status: 403 });
	// Migration 045 shares the backend runtime; DB privilege is not actor authority.
	assert.deepEqual((await runtime.query(`SELECT current_user::text AS role, session_user::text AS login,
		row_security_active('public."ManagerFaculty"'::regclass) AS manager_rls,
		row_security_active('public."StudentSemesterFaculty"'::regclass) AS roster_rls`)).rows[0],
		{ role:'app_runtime', login:'app_runtime', manager_rls:true, roster_rls:true });
	for (const relation of ['ManagerFaculty','StudentSemesterFaculty']) {
		await runtime.query(`SELECT * FROM "${relation}" WHERE false`);
		await assert.rejects(runtime.query(`DELETE FROM "${relation}" WHERE false`), { code:'42501' });
	}
	await assert.rejects(runtime.query('UPDATE "ManagerFaculty" SET manager_user_id=manager_user_id WHERE false'), { code:'42501' });
	await assert.rejects(runtime.query('UPDATE "StudentSemesterFaculty" SET student_user_id=student_user_id WHERE false'), { code:'42501' });
	const sharedPublisher = new FacultyAuthorityPublisher(runtime, { managerAssignments:null, academicFacts:null }, office.id);
	await assert.rejects(sharedPublisher.managerAssignment({ ...publication, actor:primary, manager:backup,
		faculty:historical, revoke:false, expectedRevision:0 }), { status:403 });
	await assert.rejects(sharedPublisher.certifySemester({ ...publication, actor:student, student,
		semester:term, faculty:historical, expectedRevision:0 }), { status:403 });
	await assert.rejects(assign(outsider), { status:403 });
	await assign(primary);
	await assign(primary, current);
	// Deliberately install an out-of-office grant using the fixture owner, so
	// the consumer must still reject it. The office-aware publisher refused it above.
	await new FacultyAuthorityPublisher(owner, { managerAssignments:new Set([admin]), academicFacts:new Set([admin]) })
		.managerAssignment({ ...publication, manager:outsider, faculty:historical, revoke:false, expectedRevision:0 });
	await assign(noPermission);
	await certify(term, historical);
	await certify(next, current);
	assert.deepEqual((await runtime.query(`SELECT faculty_id,revision,revoked_at IS NULL AS active
		FROM "ManagerFaculty" WHERE manager_user_id=$1 ORDER BY faculty_id`,[primary])).rows,
		[{ faculty_id:current,revision:1,active:true },{ faculty_id:historical,revision:1,active:true }]);
	assert.deepEqual((await runtime.query(`SELECT semester_id,faculty_id,revision FROM "StudentSemesterFaculty"
		WHERE student_user_id=$1 AND semester_id=ANY($2::int[]) ORDER BY semester_id`,[student,[term,next]])).rows,
		[{ semester_id:term,faculty_id:historical,revision:1 },{ semester_id:next,faculty_id:current,revision:1 }]);
	const makeEvidence = (actor: string, semester = term) => ({ actor, facultyId: historical, semesterId: String(semester), studentIds: [student] });
	const preview = await tx(db => authorizeTrainingEvidenceFaculty(db, makeEvidence(primary), auth.scoreEvidence));
	await tx(async db => {
		assert.deepEqual(await auth.listScoringFaculties(db, primary), [current, historical]);
		for (const manager of [outsider, unassigned, noPermission]) {
			assert.notEqual((await auth.facultyGrant(db, manager, historical, 'score.submit')).kind, 'allowed');
		}
		assert.deepEqual(await auth.currentFaculty(db, student), { kind: 'verified', facultyId: current });
		assert.deepEqual(await auth.semesterFaculty(db, student, String(term)), { kind: 'verified', facultyId: historical, revision: 1 });
		assert.deepEqual(await auth.routing(db, request(term)), { scope: { kind: 'faculty', id: historical }, managerIds: [primary] });
		assert.deepEqual(await auth.eligibleReviewers(db, { kind: 'faculty', id: historical }), [primary]);
		assert.deepEqual(await auth.routing(db, request(1)), { scope: null, reason: 'unsupported_history' });
		await assert.rejects(authorizeTrainingEvidenceFaculty(db, makeEvidence(primary, 1), auth.scoreEvidence),
			{ code: 'FACULTY_EVIDENCE_UNAVAILABLE' });
	});
	const activity = (await owner.query<{ activity_id: string }>('SELECT activity_id FROM "ActivityManage" WHERE user_id=$1 LIMIT 1',
		['SEED-MANAGER'])).rows[0].activity_id;
	await tx(async db => {
		const scope = { kind: 'activity' as const, id: activity };
		const routed = await auth.routing(db, request(term, 'activity_score_appeal', activity));
		assert.deepEqual(routed?.scope, scope);
		assert.ok(routed && 'managerIds' in routed && routed.managerIds.includes('SEED-MANAGER'));
	});
	await owner.query(`INSERT INTO "FacultyAppealWindow" (faculty_id,scoring_semester_id,opens_at,closes_at,updated_by_user_id)
		SELECT faculty, $1, now()-interval '1 day', now()+interval '1 day', $2 FROM unnest($3::text[]) faculty
		ON CONFLICT DO NOTHING`, [term, primary, [current, historical]]);
	const windows = new FacultyAppealWindowService(owner, auth.windows);
	await withTransaction(owner, async db => {
		assert.equal((await windows.student(db, student, String(term), 'scoring_semester', true)).window.facultyId, historical);
		assert.equal((await windows.student(db, student, String(term), 'current')).window.facultyId, current);
	});

	// An independent publication connection cannot revoke scope or insert an absent grant
	// while confirmation holds the authority and account fences.
	await tx(async db => {
		assert.equal(await authorizeTrainingEvidenceFaculty(db, makeEvidence(primary), auth.scoreEvidence), preview);
		await assert.rejects(assign(primary, historical, true, 1), { status: 409 });
		await assert.rejects(assign(backup), { status: 409 });
		await assert.rejects(certify(term, current, 1), { status: 409 });
		await withTransaction(owner, async other => {
			await other.query("SET LOCAL lock_timeout='150ms'");
			await assert.rejects(other.query(`DELETE FROM "UserPermission" up USING "Permission" p
				WHERE p.permission_id=up.permission_id AND p.code='score.submit' AND up.user_id=$1`, [primary]), { code: '55P03' });
		});
	});
	await assign(primary, historical, true, 1);
	await tx(async db => assert.equal((await auth.facultyGrant(db, primary, historical, 'score.submit')).kind, 'revoked'));
	await assign(primary, historical, false, 2);
	assert.equal(matchesFacultyFence(preview, await tx(db => authorizeTrainingEvidenceFaculty(db, makeEvidence(primary), auth.scoreEvidence))), false);

	// This legacy routing/custody section still uses the fixture owner connection.
	// It is not restricted-runtime Requests acceptance; see the R7A mixed suite.
	const assignments = new RequestAssignmentService(owner, auth.routing, { pollSeconds: 10, maxBackoffSeconds: 20 });
	const evidence = new RequestEvidenceService(owner, 600);
	const reads = new StudentRequestReadService(owner, evidence, { reviewScope: auth.reviewScope });
	const workflow = new RequestWorkflowService(owner, {
		authorizeFiling: async () => {}, authorizeEdit: async () => {},
		routeInitial: (db, head) => assignments.routeInitial(db, head),
		reviewScope: auth.reviewScope, prepareReview: async (_db, head) => ({ requestId: head.id })
	});
	async function file(key: string, semesterId: number) {
		const staged = await evidence.stage(student, { operation: 'create', draftKey: key }, key,
			{ fileName: 'support.pdf', declaredMime: 'application/pdf', bytes: PDF() });
		return (await workflow.file(student, key, { draftKey: key, contextToken: 'fixture', semesterId,
			subject: { kind: 'non_activity_score_appeal', policySubject: 'fixture', claim: 'missing' },
			description: 'Disposable authority fixture', handles: [staged.original.handle] })).current;
	}
	const first = await file(suffix + '-first', term);
	assert.equal(first.status, 'pending_review');
	const pending = await file(suffix + '-without-history', unsupported);
	assert.equal(pending.status, 'pending_assignment');
	await certify(unsupported, current);
	await owner.query('UPDATE "ManagedRequest" SET next_routing_at=now() WHERE request_id=$1', [pending.requestId.slice(2)]);
	const workerErrors: unknown[] = [];
	const stopWorker = startRequestAssignmentWorker(assignments, 15, 20, error => workerErrors.push(error));
	try {
		let status = pending.status;
		const deadline = Date.now() + 3000;
		while (status === 'pending_assignment' && Date.now() < deadline) {
			await delay(20);
			status = (await owner.query('SELECT status FROM "ManagedRequest" WHERE request_id=$1', [pending.requestId.slice(2)])).rows[0].status;
		}
		assert.equal(status, 'pending_review');
		assert.deepEqual(workerErrors, []);
	} finally { stopWorker(); }
	await assign(backup);
	const third = await file(suffix + '-least', term);
	const id = third.requestId.slice(2);
	assert.equal((await owner.query('SELECT manager_id FROM "ManagedRequestAssignment" WHERE request_id=$1 AND ended_at IS NULL', [id])).rows[0].manager_id, backup);
	const evidenceId = (await owner.query('SELECT evidence_id::text AS id FROM "ManagedRequestEvidence" WHERE request_id=$1', [id])).rows[0].id;
	assert.ok((await reads.file(backup, third.requestId, evidenceId, true)).payload);
	await assign(backup, historical, true, 1);
	await assert.rejects(workflow.act(backup, third.requestId, 'stale', third.version, { kind: 'open' }), { code: 'NOT_FOUND' });
	await assert.rejects(reads.file(backup, third.requestId, evidenceId, true), { code: 'NOT_FOUND' });
	await owner.query('UPDATE "ManagedRequest" SET next_routing_at=now() WHERE request_id=$1', [id]);
	await Promise.all([assignments.retryDue(20), assignments.retryDue(20)]);
	assert.deepEqual((await owner.query('SELECT manager_id FROM "ManagedRequestAssignment" WHERE request_id=$1 AND ended_at IS NULL', [id])).rows,
		[{ manager_id: primary }]);
	await owner.query('UPDATE "OrganizationMember" SET ends_at=clock_timestamp() WHERE organization_id=$1 AND user_id=$2', [office.id, primary]);
	await owner.query('UPDATE "ManagedRequest" SET next_routing_at=now() WHERE request_id=$1', [id]);
	await assignments.retryDue(20);
	assert.equal((await owner.query('SELECT status FROM "ManagedRequest" WHERE request_id=$1', [id])).rows[0].status, 'pending_assignment');
});
