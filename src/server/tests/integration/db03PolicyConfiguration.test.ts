import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { test } from 'node:test';
import { Pool } from 'pg';
import { AdminLookupRepository } from '../../src/repositories/AdminLookupRepository.ts';
import { ManagerLookupRepository } from '../../src/repositories/ManagerLookupRepository.ts';
import { withTransaction } from '../../src/repositories/AdminAudit.ts';
import { fixedActivityBaseRule, hasCompatibleLegacyAward } from '../../src/repositories/LegacyScoringConfiguration.ts';
import { readCurrentSemester } from '../../src/repositories/SemesterRepository.ts';
import { readCurrentTrainingPolicy, readHistoricalTrainingPolicy } from '../../src/repositories/TrainingPolicyRepository.ts';
import { FacultyAuthority } from '../../src/services/FacultyAuthority.ts';
import { recognitionReferencesFromCurrentPolicy } from '../../src/services/RecognitionFilingService.ts';
import { SemesterPolicyPublisher } from '../../src/services/SemesterPolicyPublisher.ts';
import { distinctEntitlementRevision, interpretationRevision, policyKey } from '../../src/services/TrainingPolicyInterpretation.ts';

const connectionString = process.env.DB03_TEST_DATABASE_URL;
test('DB-03 prospective publication, exact term bindings and restricted readers', { skip: !connectionString }, async t => {
	const url = new URL(connectionString!);
	assert.deepEqual([url.hostname, url.port, url.pathname], ['127.0.0.1', '15434', '/myHCMUS']);
	const pool = new Pool({ connectionString });
	t.after(() => pool.end());
	const first = randomInt(300000, 999990), second = first + 1, unsupported = first + 2;
	await pool.query(`UPDATE "Semester" SET starts_at=(statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-10,
		ends_at=(statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+10 WHERE semester_id=20261`);
	await pool.query(`INSERT INTO "Semester" VALUES
		($1,'12095','2095-01-01','2095-06-01'),($2,'22095','2095-07-01','2095-12-01'),
		($3,'12096','2096-01-01','2096-06-01')`, [first, second, unsupported]);
	const actor = 'SEED-ADMIN';
	const publication = { actor, semesterId: String(first), publicationRef: 'disposable-test-publication', reason: 'Fixture only' };
	const operators = new Set([actor]);
	const baseline = { policyKey, interpretationRevision, approvedBy:actor, approvedAt:'2025-01-01T00:00:00Z',
		approvalRef:'approved-v2', applicableFromSemesterId:'20261' };
	const v3 = { ...baseline, interpretationRevision:distinctEntitlementRevision, approvedAt:'2025-02-01T00:00:00Z',
		approvalRef:'approved-v3', designatedSemesterId:String(second) };
	const approval = async () => [v3,baseline,{ ...baseline,approvalRef:'earlier',approvedAt:'2024-12-01T00:00:00Z' }];
	const publish = new SemesterPolicyPublisher(pool, operators, approval);
	await assert.rejects(new SemesterPolicyPublisher(pool, new Set(), approval).publish(publication), { status: 403 });
	await assert.rejects(new SemesterPolicyPublisher(pool, operators, async () => null).publish(publication), { status: 503 });
	await assert.rejects(new SemesterPolicyPublisher(pool,operators,async () => [{ ...baseline,interpretationRevision:'unknown' }])
		.publish(publication), { status:422 });
	await assert.rejects(new SemesterPolicyPublisher(pool,operators,async () => [baseline,{ ...baseline,approvalRef:'tie' }])
		.publish(publication), { status:409 });
	const current = await publish.publish({ ...publication, semesterId:'20261' });
	assert.equal(current.initializedCurrent,true);
	assert.equal(current.approvalRef,'approved-v2');
	assert.ok(Math.abs(Date.now()-Date.parse(current.publishedAt)) < 60_000);
	await assert.rejects(publish.publish({ ...publication,semesterId:'20261' }),{ code:'CONFLICT' });
	const outcomes = await Promise.allSettled([publish.publish(publication), publish.publish(publication)]);
	assert.equal(outcomes.filter(outcome => outcome.status === 'fulfilled').length, 1);
	const rejected = outcomes.find(outcome => outcome.status === 'rejected');
	assert.equal(rejected?.reason.code, 'CONFLICT');
	await withTransaction(pool, async db => {
		await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
		assert.equal((await readHistoricalTrainingPolicy(db, String(second))).kind, 'unavailable');
		const future = await publish.publish({ ...publication, semesterId: String(second) });
		assert.equal(future.approvalRef,'approved-v3');
		assert.equal(future.initializedCurrent,false);
		assert.equal((await readHistoricalTrainingPolicy(db, String(second))).kind, 'unavailable');
	});
	assert.equal((await pool.query(`SELECT count(*)::integer AS n FROM "AuditLog"
		WHERE action='training_policy.publish' AND entity_id=ANY($1::text[])`, [[String(first), String(second)]])).rows[0].n, 2);
	await assert.rejects(pool.query('UPDATE "SemesterTrainingPolicy" SET approval_ref=approval_ref WHERE semester_id=$1', [first]),
		/immutable/);
	await assert.rejects(withTransaction(pool, async db => {
		await db.query('SET LOCAL ROLE app_runtime');
		await db.query('INSERT INTO "SemesterTrainingPolicy" DEFAULT VALUES');
	}), { code: '42501' });
	await withTransaction(pool, async db => {
		await db.query('SET LOCAL ROLE app_runtime');
		const term = await readCurrentSemester(db);
		assert.equal(term.kind, 'resolved');
		if (term.kind === 'resolved') {
			const scoped = await new FacultyAuthority('1').currentSemesterFaculty(db, 'SEED-STUDENT-1');
			assert.deepEqual(scoped, { ...term, faculty: { kind: 'unsupported_history' } });
		}
		assert.equal((await readCurrentTrainingPolicy(db)).policy?.kind, 'resolved');
		for (const [semester, revision] of [[first, interpretationRevision], [second, distinctEntitlementRevision]] as const) {
			const result = await readHistoricalTrainingPolicy(db, String(semester));
			assert.equal(result.kind, 'resolved');
			assert.equal(result.policy.revision, revision);
			assert.ok(fixedActivityBaseRule(result.policy, '4.1.blood'));
			const nonNumeric = [...result.policy.rules.values()].find(rule => rule.points === null);
			assert.ok(nonNumeric);
			assert.equal(fixedActivityBaseRule(result.policy, nonNumeric.key), null);
		}
		assert.deepEqual(await readHistoricalTrainingPolicy(db, String(unsupported)), { kind: 'unavailable', reason: 'missing' });
	});
	const scope = await pool.connect();
	try {
		await scope.query('BEGIN');
		await scope.query(`UPDATE "Semester" SET starts_at=(statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-1,
			ends_at=(statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date WHERE semester_id=$1`, [first]);
		assert.deepEqual(await readCurrentSemester(scope), { kind: 'ambiguous' });
		await scope.query(`UPDATE "Semester" SET ends_at=(statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-1 WHERE semester_id=20261`);
		const current = await readCurrentTrainingPolicy(scope);
		assert.equal(current.term.kind, 'resolved');
		assert.deepEqual(current.policy, { kind: 'unavailable', reason: 'unapproved' });
		await scope.query('UPDATE "Semester" SET starts_at=DATE \'2095-01-01\',ends_at=DATE \'2095-06-01\' WHERE semester_id=$1', [first]);
		assert.deepEqual(await readCurrentSemester(scope), { kind: 'missing' });
		assert.equal(await recognitionReferencesFromCurrentPolicy(async () => {
			throw new Error('External catalogue must remain gated without an approved current term');
		})(scope, 'SEED-STUDENT-1'), null);
		await scope.query(`UPDATE "Semester" SET starts_at=(statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-1,
			ends_at=(statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date WHERE semester_id=$1`, [unsupported]);
		// A historical fact supplied by the test authority, visible only inside this rollback fixture.
		await scope.query(`INSERT INTO "SemesterTrainingPolicy"
			SELECT semester_id,$2,$3,$4,'controlled approval','controlled publication',
				starts_at-2,starts_at-1 FROM "Semester" WHERE semester_id=$1`, [unsupported, policyKey, interpretationRevision, actor]);
		await scope.query(`INSERT INTO "StudentSemesterFaculty" (student_user_id,semester_id,faculty_id,source_ref,certified_by_user_id)
			VALUES ('SEED-STUDENT-1',$1,'SEED-FAC-MCS','test only',$2)`, [unsupported, actor]);
		const references = recognitionReferencesFromCurrentPolicy(async (_db, _actor, semester, policy) => {
			assert.equal(semester, String(unsupported));
			assert.equal(policy.revision, interpretationRevision);
			return { revision: 'fixture', rules: [] };
		});
		const shared = await references(scope, 'SEED-STUDENT-1');
		assert.equal(shared?.semester.id, String(unsupported));
		const catalogue = await new ManagerLookupRepository(pool).categories();
		assert.ok(catalogue.length);
		assert.deepEqual(shared?.categories,catalogue.map(row => ({ id:row.categoryId,label:row.name })));
		assert.deepEqual(await new FacultyAuthority('1').currentSemesterFaculty(scope, 'SEED-STUDENT-1'),
			{ kind: 'resolved', semester: { id: String(unsupported), code: '12096' },
				faculty: { kind: 'verified', facultyId: 'SEED-FAC-MCS', revision: 1 } });
	} finally { await scope.query('ROLLBACK'); scope.release(); }
	const terms = await new AdminLookupRepository(pool).listSemesters();
	assert.equal(terms.filter(term => term.isCurrent).length, 1);
	await withTransaction(pool, async db => {
		await db.query('SET LOCAL ROLE db02_authority_reader');
		assert.deepEqual(await readCurrentSemester(db), { kind: 'unavailable' });
	});
	await withTransaction(pool, async db => {
		const { rows: [version] } = await db.query<{ id: string; criterion: string }>(`
			INSERT INTO "ScoringPolicyVersion" (criterion_id,semester_id,activation_at,activated_at,weight,min_points,max_points,semester_cap)
			SELECT min(criterion_id),$1,now(),now(),1,0,5,15 FROM "ScoreCriterion"
			RETURNING policy_version_id::text AS id, criterion_id::text AS criterion`, [first]);
		const tuple = { policyVersionId: version.id, criterionId: version.criterion, semesterId: String(first), points: 2.5 };
		assert.equal(await hasCompatibleLegacyAward(db, tuple), true);
		assert.equal(await hasCompatibleLegacyAward(db, { ...tuple, points: 5.01 }), false);
		assert.equal(await hasCompatibleLegacyAward(db, { ...tuple, semesterId: String(second) }), false);
		assert.equal(await hasCompatibleLegacyAward(db, { ...tuple, criterionId: '0' }), false);
	});
});
