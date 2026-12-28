import { officialBaseDigest } from '../../src/services/OfficialBase.ts';
import { ManagerActivityRepository } from '../../src/repositories/ManagerActivityRepository.ts';
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { Pool, type PoolClient } from 'pg';
import { AdminLookupRepository } from '../../src/repositories/AdminLookupRepository.ts';
import { ManagerLookupRepository } from '../../src/repositories/ManagerLookupRepository.ts';
import { withTransaction, writeAudit } from '../../src/repositories/AdminAudit.ts';
import { fixedActivityBaseRule, hasCompatibleLegacyAward } from '../../src/repositories/LegacyScoringConfiguration.ts';
import { readCurrentSemester, verifiedDesignatedActivitySemester, verifiedPolicyOccurrenceInSemester } from '../../src/repositories/SemesterRepository.ts';
import { readBoundDeclarativeTrainingPolicy, readCurrentTrainingPolicy, readHistoricalTrainingPolicy } from '../../src/repositories/TrainingPolicyRepository.ts';
import { bindF7ScoringSubjects, bindPrivateScoringScope, bindRequestScoringScope,
	bindTrainingScoreLifecycleScope } from '../../src/repositories/PrivateScoringScope.ts';
import { advanceRequest, currentRequestAssignment, readManagedRequest, type ManagedRequest } from '../../src/repositories/RequestWorkflowRepository.ts';
import { addRequestAssignment } from '../../src/repositories/RequestAssignmentRepository.ts';
import { FacultyAuthority } from '../../src/services/FacultyAuthority.ts';
import { recognitionReferencesFromCurrentPolicy } from '../../src/services/RecognitionFilingService.ts';
import { SemesterPolicyPublisher } from '../../src/services/SemesterPolicyPublisher.ts';
import { TrainingEvidenceReviewService } from '../../src/services/TrainingEvidenceReview.ts';
import { ParticipationVerificationService, readOfficialParticipationReview } from '../../src/services/ParticipationVerificationService.ts';
import { attendanceAccess } from '../../src/services/Function7Access.ts';
import { ActivityScoringClosure } from '../../src/services/ActivityScoringClosure.ts';
import { ActivityPolicyPublisher, publishActivityWithScoring, type ActivityScoringPublication } from '../../src/services/ActivityPolicyPublisher.ts';
import { seedSyntheticDb03Projections } from '../helpers/declarativeScoreSeed.ts';
import { readDeclarativeScoreProjection } from '../../src/repositories/DeclarativeScoreProjection.ts';
import { readDeclarativeActivityConfiguration } from '../../src/repositories/ActivityTrainingPolicyRepository.ts';
import { normalActivityEligibility } from '../../src/services/ActivityEligibilityEvidence.ts';
import type { PolicyProofInput } from '../../src/services/TrainingEvidenceProof.ts';
import { TrainingEvidenceLifecycle } from '../../src/services/TrainingEvidenceLifecycle.ts';
import { reviewedEvidencePublication, TrainingAssessmentPublisher } from '../../src/services/TrainingAssessmentPublisher.ts';
import { OwnedTrainingPolicyScoreService, readResolvedDeclarativeContributions } from '../../src/services/OwnedTrainingPolicyScore.ts';
import { readNonActivityAppealSubjects } from '../../src/services/NormalRequests.ts';
import { NonActivityAppealApproval, type NonActivityProofReview } from '../../src/services/NonActivityAppealApproval.ts';
import { reviewedOccurrenceRef } from '../../src/services/TrainingPolicyOccurrence.ts';
import { requestContributionRef } from '../../src/services/RequestScoringContext.ts';
import { readTrainingEvidenceForStudents } from '../../src/repositories/TrainingEvidenceRepository.ts';
import { RecognitionApproval, type RecognitionCommand } from '../../src/services/RecognitionApproval.ts';
import { ActivityAppealApproval } from '../../src/services/ActivityAppealApproval.ts';
import { AppealFilingService, readActivityAppealResult } from '../../src/services/AppealFilingService.ts';
import { FacultyAppealWindowService } from '../../src/services/FacultyAppealWindowService.ts';
import { RequestEvidenceService } from '../../src/services/RequestEvidenceService.ts';
import { RequestWorkflowService, type RequestAction } from '../../src/services/RequestWorkflowService.ts';
import { advanceTrainingScoreLifecycle, pinTrainingScoreTerm, publishTrainingScorePreliminary } from '../../src/services/TrainingScoreLifecycle.ts';
import { verifyP1LifecycleConcurrency } from '../helpers/p1LifecycleConcurrency.ts';
import { mixedPolicyAcceptance, mixedPolicyStudents } from '../helpers/mixedPolicyAcceptance.ts';
import { compileTrainingPolicy, configuredPolicyRevision, distinctEntitlementRevision, handbookPolicyKey,
	interpretationRevision, policyKey } from '../../src/services/TrainingPolicyInterpretation.ts';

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
		assert.equal(await recognitionReferencesFromCurrentPolicy(scope, 'SEED-STUDENT-1'), null);
		await scope.query(`UPDATE "Semester" SET starts_at=(statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-1,
			ends_at=(statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date WHERE semester_id=$1`, [unsupported]);
		// A historical fact supplied by the test authority, visible only inside this rollback fixture.
		await scope.query(`INSERT INTO "SemesterTrainingPolicy"
			SELECT semester_id,$2,$3,$4,'controlled approval','controlled publication',
				starts_at-2,starts_at-1 FROM "Semester" WHERE semester_id=$1`, [unsupported, policyKey, interpretationRevision, actor]);
		await scope.query(`INSERT INTO "StudentSemesterFaculty" (student_user_id,semester_id,faculty_id,source_ref,certified_by_user_id)
			VALUES ('SEED-STUDENT-1',$1,'SEED-FAC-MCS','test only',$2)`, [unsupported, actor]);
		const shared = await recognitionReferencesFromCurrentPolicy(scope, 'SEED-STUDENT-1');
		assert.ok(shared?.rules.length);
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

const b1 = process.env.B1_RUNTIME_URL !== undefined;
if (b1) {
	assert.ok(process.env.DB03_A2_TEST_DATABASE_URL);
	assert.deepEqual(Object.keys(process.env).filter(name=>name.startsWith('DB03_') && name !== 'DB03_A2_TEST_DATABASE_URL'),[]);
}
const consumptionConnection = process.env.DB03_A2_TEST_DATABASE_URL;
test('DB-03 A2 restricted runtime consumes only an exact sealed semester binding', { skip: !consumptionConnection }, async t => {
	const url = new URL(consumptionConnection!);
	assert.deepEqual([url.hostname, url.port, url.pathname], ['127.0.0.1', '15434', '/myHCMUS']);
	const pool = new Pool({ connectionString: consumptionConnection });
	t.after(() => pool.end());
	const db = await pool.connect();
	let fixtureCommitted = false;
	try {
		await db.query("BEGIN; SET LOCAL timezone = 'UTC'");
		if (b1) {
			assert.match(process.env.B1_FIXTURE_TAG ?? '',/^b1-[0-9a-f]{32}$/);
			assert.equal((await db.query("SELECT current_setting('b1.fixture_tag',true) AS tag")).rows[0].tag,process.env.B1_FIXTURE_TAG);
		}
		if (process.env.P2_RUNTIME_URL) {
			assert.equal(url.username,'postgres');
			const runtime = new URL(process.env.P2_RUNTIME_URL);
			assert.deepEqual([runtime.protocol,runtime.host,runtime.pathname,runtime.username],['postgresql:','127.0.0.1:15434','/myHCMUS','app_runtime']);
			assert.equal(runtime.search,'');
			assert.equal(runtime.hash,'');
			if (b1) assert.equal(process.env.B1_RUNTIME_URL,process.env.P2_RUNTIME_URL);
			assert.match(process.env.P2_FIXTURE_TAG ?? '',/^p2-[0-9a-f]{32}$/);
			assert.equal((await db.query("SELECT current_setting('p2.fixture_tag',true) AS tag")).rows[0].tag,process.env.P2_FIXTURE_TAG);
			if (!b1) {
				const { verifyActivityClock } = await import('../helpers/p2ActivityClock.ts');
				await verifyActivityClock(pool,runtime.href);
				console.info('P2 app_runtime cancellation, UC21 cutoff and concurrent completion passed');
			}
		}
		const archivedSemesterId = '847102';
		const r6c = process.env.DB03_R6C_TEST === 'yes';
		const d3b = process.env.DB03_R6D_P2_TEST === 'yes';
		const initializedCurrent = Boolean(process.env.P2_RUNTIME_URL) || b1 || d3b && process.env.DB03_R6D_P2_CURRENT_TEST === 'yes';
		assert.ok(!d3b || r6c, 'The P2 publication fixture uses the R6C sealed handbook');
		const c4 = process.env.DB03_R6C_C4_TEST === 'yes';
		const c5 = process.env.DB03_R6C_C5_TEST === 'yes';
		const d1 = process.env.DB03_R6D_D1_TEST === 'yes';
		const d4School = process.env.DB03_R6D_D4_SCHOOL_TEST === 'yes';
		const school = d4School || process.env.DB03_R6D_D2A_SCHOOL_TEST === 'yes';
		assert.ok(!school || !(r6c || c4 || c5 || d1 || process.env.DB03_R6B_PROOF_TEST === 'yes'));
		const seededCurrent = b1 || school ? await readCurrentSemester(db) : null;
		assert.ok(!seededCurrent || seededCurrent.kind === 'resolved' || seededCurrent.kind === 'missing');
		const semesterId = seededCurrent?.kind === 'resolved' ? seededCurrent.semester.id : '847101';
		const actor = 'SEED-ADMIN';
		if (seededCurrent?.kind !== 'resolved') {
			await db.query(`INSERT INTO "Semester" VALUES
				($1,'12098',(statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + CASE WHEN $2 THEN -40 ELSE 365 END,
				 (statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + CASE WHEN $2 THEN 10 ELSE 540 END)`,
				[semesterId,b1 || r6c || c4 || c5 || d1 || school]);
		}
		await db.query(`INSERT INTO "Semester" VALUES ($1,'22098',CURRENT_DATE+541,CURRENT_DATE+720)`,[archivedSemesterId]);
		if (b1 || process.env.P2_RUNTIME_URL) {
			// The numbered seed has 20261 only. Supply the handbook's synthetic HK1
			// calendar anchor when absent, without ever editing an existing semester.
			await db.query(`INSERT INTO "Semester"(semester_id,quarter_academic_year,starts_at,ends_at)
				VALUES (20201,'12020','2020-09-01','2021-01-31') ON CONFLICT (semester_id) DO NOTHING`);
			const current = await readCurrentSemester(db);
			assert.equal(current.kind,'resolved');
			assert.equal(current.semester.id,semesterId);
			const { rows:[target] } = await db.query(`SELECT s.semester_id::text AS id, s.starts_at, s.ends_at,
				s.starts_at<=((statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-2)
					AND s.starts_at>=first_term.starts_at AS applicable,
				NOT EXISTS (SELECT FROM "SemesterTrainingPolicy" b WHERE b.semester_id=s.semester_id) AS unbound
				FROM "Semester" s CROSS JOIN "Semester" first_term WHERE s.semester_id=$1 AND first_term.semester_id=$2`,
			[semesterId,JSON.parse(readFileSync(new URL('../../../db/datasets/handbook-policy-b1.json', import.meta.url),'utf8')).definition.effectiveFromSemesterId]);
			console.info('B1 owner calendar',seededCurrent?.kind,target);
			assert.ok(target?.applicable && target.unbound,'Requires an unbound term covering the completed schedule and B1 applicability');
		}
		// Provision only the fixture transaction. Keep the catalogue, binding and seal triggers enabled.
		for (const table of ['TrainingPolicy', 'TrainingPolicySection', 'TrainingPolicyRule', 'SemesterTrainingPolicy', 'AuditLog']) {
			await db.query(`GRANT INSERT ON "${table}" TO training_policy_publisher;
				CREATE POLICY db03_fixture_insert ON "${table}" FOR INSERT TO training_policy_publisher WITH CHECK (true)`);
		}
		await db.query(`GRANT SELECT (definition) ON "TrainingPolicy" TO training_policy_publisher;
			GRANT UPDATE (semester_id) ON "Semester" TO training_policy_publisher;
			CREATE POLICY db03_fixture_lock ON "Semester" FOR UPDATE TO training_policy_publisher USING (true) WITH CHECK (false);
			GRANT USAGE ON SEQUENCE "AuditLog_audit_id_seq" TO training_policy_publisher`);

		async function admitCatalogue(semesterId:string, handbook:boolean, handbookVersion?:'b1'|'d1'|'d4'|'d1-school-wide') {
			const fixture = handbook ? JSON.parse(readFileSync(new URL('../fixtures/handbook-v3-a1.json', import.meta.url), 'utf8')) :
				JSON.parse(readFileSync(new URL('../fixtures/training-policy-a1-vectors.json', import.meta.url), 'utf8')).policies.C;
			fixture.definition.effectiveFromSemesterId = semesterId;
			if (c4 && handbook) {
				// Explicit test-only lane. The committed handbook fixture has no Recognition lane.
				fixture.rules.find((rule:{ ruleKey:string }) => rule.ruleKey === '3.1.university-or-higher')
					.metadata.scoring.allowedLanes.push('recognition');
			}
			const compiled = compileTrainingPolicy(school ?
				readFileSync(new URL(d4School ? '../../../db/datasets/handbook-policy-d4-school-wide.json' :
					'../../../db/datasets/handbook-policy-d1-school-wide.json', import.meta.url)) : handbookVersion ?
				readFileSync(new URL(`../../../db/datasets/handbook-policy-${handbookVersion}.json`, import.meta.url)) :
				Buffer.from(JSON.stringify(fixture)));
			assert.equal(compiled.status, 'valid');
			const { rows: [time] } = await db.query(`SELECT CASE WHEN $2 THEN clock_timestamp() ELSE least(clock_timestamp(),
					(starts_at::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') - interval '1 day') END AS now
					FROM "Semester" WHERE semester_id=$1`,[semesterId,initializedCurrent && (handbookVersion === 'd4' || handbookVersion === 'b1')]);
			const receipt = {
				policyKey: compiled.policyKey, schemaVersion: compiled.schemaVersion, evaluator: compiled.evaluator,
				canonicalization: compiled.canonicalization, packageDigest: compiled.digest, ...compiled.scope,
				publicationRef: `db03-${c5 && handbook ? 'c5' : c4 && handbook ? 'c4' : 'catalogue'}-${semesterId}`, approvalRef: `db03-approval-${semesterId}`, approvalAuthorityRef: 'fixture-authority',
				approvedByUserId: actor, publishedByUserId: actor, publishedAt: time.now.toISOString(),
				approvedAt: new Date(time.now.getTime() - 1000).toISOString(),
			};
			const binding = {
				semesterId, policyKey: receipt.policyKey, interpretationRevision: receipt.evaluator, packageDigest: receipt.packageDigest,
				populationRef: receipt.populationRef, publicationRef: receipt.publicationRef, approvalRef: receipt.approvalRef,
				approvedByUserId: actor, assignedByUserId: actor, bindingRef: `db03-binding-${semesterId}`, mode: 'prospective',
			};
			await db.query('SET LOCAL ROLE training_policy_publisher');
			await db.query('INSERT INTO "TrainingPolicy"(policy_key,definition,publication_receipt,created_at) VALUES ($1,$2,$3,$4)',
				[receipt.policyKey, compiled.canonicalPackage.definition, receipt, receipt.publishedAt]);
			for (const section of compiled.canonicalPackage.sections) {
				await db.query('INSERT INTO "TrainingPolicySection"(policy_key,section_key,category,storage_profile) VALUES ($1,$2,$3,1)',
					[receipt.policyKey, section.sectionKey, section.category]);
			}
			for (const rule of compiled.canonicalPackage.rules) {
				await db.query('INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ($1,$2,$3,$4)',
					[receipt.policyKey, rule.ruleKey, rule.sectionKey, rule.metadata]);
			}
			await db.query(`INSERT INTO "AuditLog"(actor_user_id,entity_type,entity_id,action,reason,after_values,occurred_at)
				VALUES ($1,'TrainingPolicy',$2,'training_policy.catalogue_publish_v1','DB03 fixture',$3,$4)`,
			[actor, receipt.policyKey, receipt, receipt.publishedAt]);
			return { receipt,binding,compiled,firstCategory:compiled.canonicalPackage.sections[0].category };
		}
		const catalogue = await admitCatalogue(semesterId,b1 || r6c || c4 || c5,b1 ? 'b1' : d1 || d3b ? 'd4' : undefined);
		const { receipt,binding,firstCategory } = catalogue;
		await db.query('SAVEPOINT sealed');
		await assert.rejects(db.query(`INSERT INTO "TrainingPolicySection"(policy_key,section_key,category,storage_profile)
			VALUES ($1,'late-fixture',$2,1)`, [receipt.policyKey,firstCategory]), { code: '42501' });
		await db.query('ROLLBACK TO SAVEPOINT sealed; RESET ROLE');
		const activation = initializedCurrent ? (await db.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0].now.toISOString()
			: receipt.publishedAt;
		const projections = await seedSyntheticDb03Projections(db,catalogue,activation);

		const insertBinding = `INSERT INTO "SemesterTrainingPolicy"(semester_id,policy_key,interpretation_revision,approved_by_user_id,
			approval_ref,publication_ref,approved_at,published_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`;
		const bindingInputs = [semesterId, receipt.policyKey, receipt.evaluator, actor, receipt.approvalRef, binding.bindingRef,
			receipt.approvedAt, receipt.publishedAt];
		await db.query('SAVEPOINT raw_binding; SET LOCAL SESSION AUTHORIZATION app_runtime');
		assert.deepEqual(await readBoundDeclarativeTrainingPolicy(db, semesterId, receipt.populationRef), { kind: 'unavailable', reason: 'missing' });
		await assert.rejects(db.query(insertBinding, bindingInputs), { code: '42501' });
		await db.query('ROLLBACK TO SAVEPOINT raw_binding; SET LOCAL ROLE training_policy_publisher');
		let boundAt = receipt.publishedAt;
		if (initializedCurrent) {
			if (b1) {
				// 047 grants the publisher id and dates, not the display code.
				// Use 028's actual local day and count every visible matching term.
				const { rows } = await db.query(`SELECT s.semester_id::text AS id,s.starts_at,s.ends_at FROM "Semester" s
					WHERE (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN s.starts_at AND s.ends_at`);
				console.info('B1 publisher calendar',rows);
				assert.deepEqual(rows.map(row=>row.id),[semesterId]);
			}
			const { rows: [current] } = await db.query<{ stamp: string }>(`
				INSERT INTO "SemesterTrainingPolicy"(semester_id,policy_key,interpretation_revision,approved_by_user_id,
					approval_ref,publication_ref,approved_at,published_at,initialized_current)
				VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true)
				RETURNING to_char(published_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS stamp`, bindingInputs);
			boundAt = current.stamp;
		} else await db.query(insertBinding,bindingInputs);
		await db.query('RESET ROLE; SET LOCAL SESSION AUTHORIZATION app_runtime');
		assert.deepEqual(await readBoundDeclarativeTrainingPolicy(db, semesterId, receipt.populationRef), { kind: 'unavailable', reason: 'incompatible' });
		await db.query('RESET SESSION AUTHORIZATION; SET LOCAL ROLE training_policy_publisher');
		const sealBinding = (sealed:typeof binding, publishedAt:string,
			sealedProjections = sealed.semesterId === semesterId ? projections : []) => db.query(`
			INSERT INTO "AuditLog"(actor_user_id,entity_type,entity_id,action,reason,after_values,occurred_at)
			VALUES ($1,'SemesterTrainingPolicy',$2,'training_policy.semester_bind_v1','DB03 fixture',
				jsonb_build_object('binding',$3::jsonb || jsonb_build_object('boundAt',$4::timestamptz)),$4)`,
			[actor,sealed.semesterId,{ ...sealed, db03Projections: sealedProjections },publishedAt]);
		await sealBinding(initializedCurrent ? { ...binding,mode:'current' } : binding,boundAt);
		await db.query('RESET ROLE; SET LOCAL SESSION AUTHORIZATION app_runtime');
		const resolved = await readBoundDeclarativeTrainingPolicy(db, semesterId, receipt.populationRef);
		assert.equal(resolved.kind, 'resolved');
		assert.equal(resolved.compiled.digest, receipt.packageDigest);
		assert.equal(resolved.binding.bindingRef, binding.bindingRef);
		assert.deepEqual(await readHistoricalTrainingPolicy(db, semesterId), { kind: 'unavailable', reason: 'incompatible' });
		await db.query('RESET SESSION AUTHORIZATION; SET LOCAL ROLE phase_c_publisher');
		await db.query(insertBinding, [archivedSemesterId, handbookPolicyKey, configuredPolicyRevision, actor,
			'archive-approval', 'archive-binding', receipt.approvedAt, receipt.publishedAt]);
		await db.query('RESET ROLE; SET LOCAL SESSION AUTHORIZATION app_runtime');
		const archived = await readHistoricalTrainingPolicy(db, archivedSemesterId);
		assert.equal(archived.kind, 'resolved');
		assert.equal(archived.policy.policyKey, handbookPolicyKey);
		assert.deepEqual(await readBoundDeclarativeTrainingPolicy(db, archivedSemesterId, receipt.populationRef),
			{ kind: 'unavailable', reason: 'missing' });
		// Each nested case restores SQL state and authorization even if an assertion or SQL statement fails.
		const isolated = (name:string, run:(caseTest:TestContext)=>Promise<void>) => t.test(name,async caseTest => {
			await db.query('SAVEPOINT scoring_case');
			try {
				await run(caseTest);
			} finally {
				if (!fixtureCommitted) await db.query('ROLLBACK TO SAVEPOINT scoring_case; RELEASE SAVEPOINT scoring_case');
			}
		});
		// The uncommitted catalogue is shared, so emulate each service transaction with a
		// savepoint. Flush deferred guards before restoring the caller's local scope.
		const runtimePool = { connect:async () => {
			let scope:{ claim:string|null; mac:string|null };
			return {
				query:async (sql:string, values?:unknown[]) => {
					switch (sql) {
					case 'BEGIN':
						({ rows:[scope] } = await db.query(`SELECT current_setting('myhcmus.scoring_scope',true) AS claim,
							current_setting('myhcmus.scoring_scope_mac',true) AS mac`));
						return db.query(`SAVEPOINT scoring_service;
							SELECT set_config('myhcmus.scoring_scope','',true),set_config('myhcmus.scoring_scope_mac','',true)`);
					case 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY': return;
					case 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED':
						assert.equal((await db.query('SHOW transaction_isolation')).rows[0].transaction_isolation,'read committed');
						return;
					case 'COMMIT':
						await db.query('SET CONSTRAINTS ALL IMMEDIATE');
						await db.query(`SELECT set_config('myhcmus.scoring_scope',$1,true),
							set_config('myhcmus.scoring_scope_mac',$2,true)`,[scope.claim ?? '',scope.mac ?? '']);
						return db.query('SET CONSTRAINTS ALL DEFERRED; RELEASE SAVEPOINT scoring_service');
					case 'ROLLBACK': return db.query('ROLLBACK TO SAVEPOINT scoring_service; RELEASE SAVEPOINT scoring_service');
					default: return db.query(sql,values);
					}
				},
				release:() => {},
			} as PoolClient;
		} };
		function requestPreview<T>(
			request:{ head:ManagedRequest; assignment:Parameters<typeof bindRequestScoringScope>[2] },
			read:(client:PoolClient)=>Promise<T>, approve = false,
		) {
			return withTransaction(runtimePool, async client => {
				assert.ok(await bindRequestScoringScope(client,request.head,request.assignment,approve));
				return read(client);
			});
		}
		const reviewer = 'SEED-MANAGER';
		const verified = <T,>(value:T) => ({ status:'verified' as const,value });

		if (b1) {
			const rules:Record<string,number> = {
				'1.9.seminar':5,
				'2.2.course-feedback':5,
				'2.3.social-survey':5,
				'3.1.university-or-higher':10,
				'3.1.faculty':5,
				'3.3.mobilization':5,
				'3.8.admission-career-fair':5,
				'3.9.university-history':5,
				'3.10.consultation-dialogue':5,
				'4.2.blood-donation':10,
				'4.5.donation-drive':3,
				'4.6.public-education':10,
			};
			const url = new URL(process.env.B1_RUNTIME_URL!);
			assert.notEqual(url.username,new URL(consumptionConnection!).username);
			assert.equal((await db.query('SELECT count(*)::int AS n FROM "SemesterTrainingPolicy" WHERE policy_key=$1',[receipt.policyKey])).rows[0].n,1);
			assert.deepEqual([url.hostname,url.port,url.pathname,url.username],
				['127.0.0.1','15434','/myHCMUS','app_runtime']);
			assert.equal(receipt.packageDigest,officialBaseDigest);
			assert.deepEqual(catalogue.compiled.canonicalPackage.rules
				.filter(rule=>rule.metadata.scoring.allowedLanes.includes('base_activity')).map(rule=>rule.ruleKey).sort(),
				Object.keys(rules).sort());
			const activities = [...Object.keys(rules),undefined];
			const executed = new Set<string>();
			const faultRule = Object.keys(rules)[0];
			const fault = 'B1-ROLLBACK';
			await seedOfficialActivity(fault,['b1-rollback'],faultRule);
			for (const [index,rule] of activities.entries()) {
				await seedOfficialActivity('B1-'+index,['b1-user-'+index,'b1-absent-'+index],rule);
			}
			// Remove transaction-only producer privileges before opening the runtime pool.
			await db.query('RESET SESSION AUTHORIZATION; SET CONSTRAINTS ALL IMMEDIATE');
			for (const table of ['TrainingPolicy','TrainingPolicySection','TrainingPolicyRule','SemesterTrainingPolicy','AuditLog']) {
				await db.query('DROP POLICY db03_fixture_insert ON "'+table+'"; REVOKE INSERT ON "'+table+'" FROM training_policy_publisher');
			}
			await db.query(`DROP POLICY db03_fixture_lock ON "Semester";
				REVOKE UPDATE (semester_id) ON "Semester" FROM training_policy_publisher;
				REVOKE SELECT (definition) ON "TrainingPolicy" FROM training_policy_publisher;
				REVOKE USAGE ON SEQUENCE "AuditLog_audit_id_seq" FROM training_policy_publisher;
				DELETE FROM "AttendanceListMember" WHERE activity_id LIKE 'B1-%' AND student_id LIKE 'b1-absent-%';
				COMMIT`);
			fixtureCommitted = true;
			const runtime = new Pool({ connectionString:url.href });
			assert.equal((await runtime.query("SELECT current_setting('b1.fixture_tag',true) AS tag")).rows[0].tag,process.env.B1_FIXTURE_TAG);
			t.after(()=>runtime.end());
			const identity = (await runtime.query('SELECT session_user,current_user,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0];
			assert.deepEqual(identity,{ session_user:'app_runtime',current_user:'app_runtime',rolsuper:false,rolbypassrls:false });
			assert.equal((await runtime.query('SELECT public.phase_d_scoring_claims() AS claim')).rows[0].claim,null);
			console.info('B1 runtime',identity,'unsigned scope empty');
			const verification = new ParticipationVerificationService(runtime,'approved_binding',normalActivityEligibility);
			async function preview(activityId:string) {
				return withTransaction(runtime, async client => {
					await attendanceAccess(client,reviewer,activityId,false);
					const review = await readOfficialParticipationReview(client,activityId,'approved_binding',true,false,normalActivityEligibility,false,reviewer);
					assert.deepEqual(review.blockers,[]);
					assert.ok(review.plan);
					return { ...review, etag:'"' + review.revision + '"' };
				});
			}
			if (process.env.P2_RUNTIME_URL) {
				const { ActivityDiscoveryRepository } = await import('../../src/repositories/ActivityDiscoveryRepository.ts');
				const discovery = new ActivityDiscoveryRepository(runtime);
				const criteria = await discovery.publishedScoreCriteria();
				assert.equal(new Set(criteria.map(item=>item.sectionCode)).size,11);
				const variants = criteria.filter(item=>item.sectionCode==='3.1');
				assert.equal(variants.length,2);
				assert.ok(variants.every(item=>item.sectionEn && item.sectionVi && item.categoryEn && item.categoryVi));
				const filters = { scoreCriterionId:variants.map(item=>item.value), q:'B1-' };
				const ids = (await discovery.list('b1-user-3',filters)).map(item=>item.id);
				assert.deepEqual(ids.sort(),['B1-3','B1-4']);
				assert.equal((await discovery.list('b1-user-3',filters,undefined,{limit:1,offset:1})).length,1);
				assert.deepEqual(await discovery.list('b1-user-3',{ ...filters,q:'no-matching-title' }),[]);
				assert.ok((await discovery.publishedScoreCriteria()).length>=12);
				const { ManagerActivityRepository } = await import('../../src/repositories/ManagerActivityRepository.ts');
				await new ManagerActivityRepository(runtime).completeElapsed('B1-2');
				const first = await preview('B1-3');
				assert.equal((await verification.confirm(reviewer,'B1-3',first.etag,true)).awardedCredits,1);
				const closure = new ActivityScoringClosure(runtime);
				const review = await closure.review(reviewer,'B1-3');
				assert.ok('subjects' in review);
				assert.equal(review.subjects[0]?.status,'feedback_pending');
				console.info('P2 B1 published sections, variants, pagination, official verification and closure feedback guard passed');
				return;
			}
			const count = async (activity:string) => (await db.query('SELECT count(*)::int AS n FROM "TrainingScoreRuleLink" WHERE activity_id=$1',[activity])).rows[0].n;
			await t.test('B1 authority is rechecked and a failed deferred audit restores the complete transaction',async ()=>{
				const initial = await preview(fault);
				const submit = () => verification.confirm(reviewer,fault,initial.etag,true);
				// Office scope survives removal of a direct ActivityManage assignment.
				const prior = await db.query(`SELECT organization_id,scope_level FROM "OrganizationMember"
					WHERE user_id=$1 AND scope_level IS NOT NULL`,[reviewer]);
				assert.ok(prior.rowCount);
				await db.query('UPDATE "OrganizationMember" SET scope_level=NULL WHERE user_id=$1',[reviewer]);
				try {
					await assert.rejects(submit(),{ status:404,code:'NOT_FOUND' });
					assert.equal(await count(fault),0);
				} finally {
					for (const row of prior.rows) await db.query(`UPDATE "OrganizationMember" SET scope_level=$3
						WHERE user_id=$1 AND organization_id=$2`,[reviewer,row.organization_id,row.scope_level]);
				}
				const fresh = await preview(fault);
				await db.query(`CREATE FUNCTION public.b1_fixture_lineage_failure() RETURNS trigger LANGUAGE plpgsql AS $test$
					BEGIN
						IF NEW.entity_id='B1-ROLLBACK' AND NEW.action='participation.list.confirm' THEN
							NEW.after_values := NEW.after_values - 'baseScores';
						END IF;
						RETURN NEW;
					END
					$test$;
					CREATE TRIGGER b1_lineage_fault BEFORE INSERT ON "AuditLog"
						FOR EACH ROW EXECUTE FUNCTION public.b1_fixture_lineage_failure()`);
				try {
					await assert.rejects(verification.confirm(reviewer,fault,fresh.etag,true),{ code:'23514' });
					assert.equal(await count(fault),0);
					for (const table of ['ParticipationListVersion','ParticipationConfirmationReplay','ActivityScoreAwardClaim']) {
						assert.equal((await db.query('SELECT FROM "'+table+'" WHERE activity_id=$1',[fault])).rowCount,0);
					}
				} finally {
					await db.query('DROP TRIGGER b1_lineage_fault ON "AuditLog"; DROP FUNCTION public.b1_fixture_lineage_failure()');
				}
				const result = await verification.confirm(reviewer,fault,fresh.etag,true);
				assert.equal(result.awardedCredits,1);
			});
			for (const [index,rule] of activities.entries()) await t.test('B1 '+(rule ?? 'participation only'),async () => {
				const activity = 'B1-'+index, student = 'b1-user-'+index;
				const review = await preview(activity);
				assert.deepEqual(review.participants.map(row=>row.student.studentNumber),[student]);
				const decision = review.scoring?.decisions.find(row=>row.studentId===student);
				if (rule) {
					assert.equal(decision?.state,'effective');
					assert.equal(decision?.points,rules[rule]);
					assert.equal(decision?.officialBase?.kind,'official_base_v1');
					assert.equal(decision?.recordId,undefined);
				} else assert.equal(decision,undefined);
				const apply = () => verification.confirm(reviewer,activity,review.etag,true);
				if (!index) {
					await db.query('UPDATE "AttendanceList" SET revision=revision+1 WHERE activity_id=$1',[activity]);
					await assert.rejects(apply(),{ status:412 });
					assert.equal(await count(activity),0);
					const fresh = await preview(activity);
					const submit = () => verification.confirm(reviewer,activity,fresh.etag,true);
					const race = await Promise.all([submit(),submit()]);
					assert.deepEqual(race[0],race[1]);
				} else {
					const result = await apply();
					assert.equal(result.awardedCredits,rule ? 1 : 0);
					assert.deepEqual(await apply(),result);
				}
				assert.equal(await count(activity),rule ? 1 : 0);
				const { rows:claims } = await db.query(`SELECT c.student_id,c.origin,c.state,
					t.base_points::int AS raw,t.points_awarded::int AS awarded,l.rule_key,l.policy_key
					FROM "ActivityScoreAwardClaim" c JOIN "TrainingScore" t USING(score_id)
					JOIN "TrainingScoreRuleLink" l USING(score_id,activity_id) WHERE c.activity_id=$1`,[activity]);
				assert.deepEqual(claims,rule ? [{ student_id:student,origin:'participation',state:'claimed',
					raw:rules[rule],awarded:rules[rule],rule_key:rule,policy_key:receipt.policyKey }] : []);
				assert.equal((await db.query(`SELECT count(*)::int AS n FROM "Participation" p JOIN "Registration" r USING (registration_id)
					WHERE r.activity_id=$1 AND p.invalidated_at IS NULL`,[activity])).rows[0].n,1);
				assert.equal((await db.query('SELECT count(*)::int AS n FROM "ParticipationListVersion" WHERE activity_id=$1',[activity])).rows[0].n,1);
				assert.equal((await db.query('SELECT count(*)::int AS n FROM "TrainingEvidenceState" WHERE activity_id=$1',[activity])).rows[0].n,0);
				if (!rule) {
					executed.add('participation only');
					return;
				}
				const result = await withTransaction(runtime,async client=>{
					await attendanceAccess(client,reviewer,activity,false);
					await bindF7ScoringSubjects(client,[student],'staff_scoring',reviewer);
					assert.ok((await client.query('SELECT public.phase_d_scoring_claims() IS NOT NULL AS signed')).rows[0].signed);
					return readResolvedDeclarativeContributions(client,student,semesterId,receipt.populationRef);
				});
				assert.equal(result.kind,'resolved');
				assert.deepEqual(result.resolution.outcomes.map(row=>row.points),[rules[rule]]);
				if (rule.startsWith('2.2.')) {
					assert.equal(result.resolution.subtotals.get(2),5n);
					assert.equal((await db.query(`SELECT count(*)::int AS n FROM "ActivityTrainingPolicy"
						WHERE semester_id=$1 AND base_rule_key=$2`,[semesterId,rule])).rows[0].n,1);
					assert.equal((await db.query(`SELECT count(*)::int AS n FROM "TrainingScoreRuleLink" l
						JOIN "ActivityScoreAwardClaim" c USING (activity_id,score_id)
						WHERE l.semester_id=$1 AND l.rule_key=$2 AND c.student_id=$3 AND c.state='claimed'`,
					[semesterId,rule,student])).rows[0].n,1);
					const member = await db.query('DELETE FROM "AttendanceListMember" WHERE activity_id=$1 AND student_id=$2 RETURNING *',[activity,student]);
					assert.equal(member.rowCount,1);
					await db.query('UPDATE "AttendanceList" SET revision=revision+1 WHERE activity_id=$1',[activity]);
					const removal = await preview(activity);
					assert.equal(removal.participants.length,0);
					assert.equal((await verification.confirm(reviewer,activity,removal.etag,true)).excludedDependentCredits,1);
					assert.equal(await count(activity),1);
					await db.query('INSERT INTO "AttendanceListMember" SELECT * FROM jsonb_populate_record(NULL::"AttendanceListMember",$1::jsonb)',[member.rows[0]]);
					await db.query('UPDATE "AttendanceList" SET revision=revision+1 WHERE activity_id=$1',[activity]);
					const restore = await preview(activity);
					assert.equal((await verification.confirm(reviewer,activity,restore.etag,true)).reactivatedCredits,1);
				}
				await verification.confirm(reviewer,activity,(await preview(activity)).etag,true);
				assert.equal(await count(activity),1);
				console.info('B1 confirmed',rule,decision?.points,'with one native award; absent excluded; signed read matched');
				executed.add(rule);
			});
			assert.equal(executed.size,13);
			return;
		}

		if (process.env.DB03_R7A_DISPOSABLE_RUNTIME_URL) {
			await t.test('R7A committed D1 and D4 on independent app_runtime sessions', async mixed => {
				assert.ok(d3b && !initializedCurrent);
				const runtimeUrl = new URL(process.env.DB03_R7A_DISPOSABLE_RUNTIME_URL!);
				assert.deepEqual([runtimeUrl.hostname,runtimeUrl.port,runtimeUrl.pathname,runtimeUrl.username],
					['127.0.0.1','15434','/myHCMUS','app_runtime']);
				const earlier = '847104';
				await db.query('RESET SESSION AUTHORIZATION');
				await db.query(`INSERT INTO "Semester"
					SELECT $1,'12100',starts_at-20,starts_at-1 FROM "Semester" WHERE semester_id=$2`,[earlier,semesterId]);
				// The lifecycle resolves school-wide applicability from the certified roster.
				const prior = await admitCatalogue(earlier,true,'d1-school-wide');
				await db.query(insertBinding,[earlier,prior.receipt.policyKey,prior.receipt.evaluator,actor,
					prior.receipt.approvalRef,prior.binding.bindingRef,prior.receipt.approvedAt,prior.receipt.publishedAt]);
				await db.query('RESET ROLE');
				const priorProjections = await seedSyntheticDb03Projections(db,prior,prior.receipt.publishedAt);
				await db.query('SET LOCAL ROLE training_policy_publisher');
				await sealBinding(prior.binding,prior.receipt.publishedAt,priorProjections);
				await db.query('RESET ROLE');
				await seedOfficialActivity('R7A-D4-REFERENCE',[...mixedPolicyStudents],'3.1.university-or-higher');
				const priorActivity = { semesterId:earlier,receipt:prior.receipt,projections:priorProjections,
					compiled:prior.compiled,boundAt:prior.receipt.publishedAt };
				const appealActivities = ['R7A-D4-NATIVE-FIRST','R7A-D4-APPEAL-FIRST'];
				for (const [index,activity] of appealActivities.entries()) {
					await seedOfficialActivity(activity,[mixedPolicyStudents[7+index]],'4.2.blood-donation',
						'participation_only',true);
				}
				await seedOfficialActivity('R7A-D1-BASE',[mixedPolicyStudents[4]],'4.2.blood-donation',
					'participation_only',true,false,priorActivity);
				await seedOfficialActivity('R7A-D1-ADDITIONAL',[mixedPolicyStudents[4]],undefined,
					'participation_only',true,false,priorActivity);
				const surveyActivities: [string,string] = ['R7A-D1-SURVEY','R7A-D4-SURVEY'];
				await seedOfficialActivity(surveyActivities[0],[mixedPolicyStudents[9]],'2.2.course-feedback',
					'participation_only',true,false,priorActivity);
				await seedOfficialActivity(surveyActivities[1],[mixedPolicyStudents[9]],'2.2.course-feedback','participation_only',true);
				await db.query('RESET SESSION AUTHORIZATION');
				await db.query('COMMIT');
				fixtureCommitted = true;
				await mixedPolicyAcceptance(mixed,pool,runtimeUrl.toString(),{
					terms:[{ id:earlier,...prior.receipt },{ id:semesterId,...receipt }],
					projections:[priorProjections,projections],
					referenceActivity:'R7A-D4-REFERENCE',baseActivity:'R7A-D1-BASE',additionalActivity:'R7A-D1-ADDITIONAL',
					activityManager:reviewer,appealActivities,surveyActivities,admin:actor,
				});
			});
			return;
		}

		if (school) await isolated('D2A school-wide sealed catalogue and owned HTTP across programs',async schoolCase => {
			assert.equal(receipt.populationRef,'school-wide');
			assert.equal(receipt.packageDigest,d4School ? '63d786887531b6a407b7b45d5cc2fe5afc6a3198ffc55d2e3564bae23f4ed39a' :
				'7009939cadb30dfd2d32a727483d32b949c5b4bbe20cc321ae2acd5e62da6ee6');
			assert.deepEqual(await readBoundDeclarativeTrainingPolicy(db,semesterId,'standard-full-time'),
				{ kind:'unavailable',reason:'incompatible' });
			await db.query('RESET SESSION AUTHORIZATION');
			const students = ['d2a-standard','d2a-special','d2a-no-program','d2a-no-roster'];
			await db.query(`INSERT INTO "User"(user_id,email,password_hash,full_name,is_active,must_change_password)
				SELECT id,id||'@example.invalid','unused',id,true,false FROM unnest($1::text[]) id`,[students]);
			const programmes = await db.query<{ program_id:number }>(`INSERT INTO "Program"(code,name_vi,name_en,program_group)
				VALUES ('D2A_STD','D2A Standard','D2A Standard','dai_tra'),('D2A_OTHER','D2A Other','D2A Other','other')
				RETURNING program_id`);
			await db.query(`INSERT INTO "Student"(user_id,faculty_id,enrollment_year,program_id)
				SELECT id,'SEED-FAC-IT',2026,programme FROM unnest($1::text[],$2::int[]) AS subjects(id,programme)`,
				[students,[...programmes.rows.map(row => row.program_id),null,null]]);
			await db.query(`INSERT INTO "UserRole"(user_id,role_id,granted_by_user_id)
				SELECT id,role_id,$2 FROM unnest($1::text[]) id CROSS JOIN "Role" WHERE code='student'`,[students,actor]);
			await db.query(`INSERT INTO "UserPermission"(user_id,permission_id,granted_by_user_id)
				SELECT id,permission_id,$2 FROM unnest($1::text[]) id CROSS JOIN "Permission" WHERE code='score.read_own'
				ON CONFLICT DO NOTHING`,[students,actor]);
			await db.query(`INSERT INTO "StudentSemesterFaculty"(student_user_id,semester_id,faculty_id,source_ref,certified_by_user_id)
				SELECT id,$2,'SEED-FAC-IT','d2a-fixture-roster',$3 FROM unnest($1::text[]) id`,[students.slice(0,3),semesterId,actor]);
			await db.query(`INSERT INTO "TrainingAssessmentContext"(student_user_id,semester_id,discipline,disability,suspended,
					expelled,evidence_ref,verified_by_user_id,handbook_status)
				SELECT id,$2,'none',false,false,false,'d2a-fixture-assessment',$3,'temporary_leave'
				FROM unnest($1::text[]) id`,[students,semesterId,reviewer]);
			await db.query('SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED; SET LOCAL SESSION AUTHORIZATION app_runtime');
			const { function7Http } = await import('../helpers/function7Http.ts');
			const runtime = { ...runtimePool,query:db.query.bind(db) } as unknown as Pool;
			const http = await function7Http(runtime,undefined,undefined,undefined,undefined,new OwnedTrainingPolicyScoreService(runtime));
			const summary = '/training-scores/me/policy-summary?semesterId=' + semesterId;
			const detail = '/training-scores/me/policy-contributions?semesterId=' + semesterId;
			try {
				for (const student of students.slice(0,3)) {
					const score = (await http.call('GET',summary,200,{ actor:student })).body.data;
					assert.deepEqual([score.status,score.total,score.classification],['available',50,'average']);
					const contributions = (await http.call('GET',detail,200,{ actor:student })).body.data;
					assert.deepEqual([contributions.policyKey,contributions.status,contributions.items],[score.policyKey,score.status,[]]);
				}
				const denied = (await http.call('GET',summary,200,{ actor:students[3] })).body.data;
				assert.deepEqual([denied.status,denied.total,denied.provisionalTotal],['unavailable',null,null]);
				const liveTerm = await readCurrentSemester(db);
				assert.ok(liveTerm.kind === 'resolved' && liveTerm.semester.id === semesterId,'Fixture requires a uniquely current seeded scoring term');
				if (process.env.P2_RUNTIME_URL) {
					// This fixture has no program calendar until the historical term setup below.
					await http.call('GET','/training-scores/me/current-policy-summary',404,{ actor:students[0] });
				} else {
					const current = (await http.call('GET','/training-scores/me/current-policy-summary',200,{ actor:students[0] })).body.data;
					assert.deepEqual(current,(await http.call('GET',summary,200,{ actor:students[0] })).body.data);
				}
				await http.call('GET',summary + '&studentId=' + students[1],400,{ actor:students[0] });
				await http.call('GET',summary,403,{ actor:reviewer });
				if (process.env.DB03_R6D_D2B_TEST === 'yes') {
					await db.query('RESET SESSION AUTHORIZATION');
					await db.query('UPDATE "Semester" SET quarter_academic_year=$2 WHERE semester_id=$1',[semesterId,'11990']);
					const { rows:[year] } = await db.query(`INSERT INTO "AcademicYear"(code,start_date,end_date)
						VALUES ('1990-1991','1990-09-01','1991-08-31') RETURNING academic_year_id`);
					const { rows:calendars } = await db.query(`INSERT INTO "TermCalendar"(academic_year_id,code,name_vi,name_en)
						VALUES ($1,'D2B_A','D2B A','D2B A'),($1,'D2B_B','D2B B','D2B B') RETURNING calendar_id`,[year.academic_year_id]);
					const { rows:terms } = await db.query(`INSERT INTO "Term"
						(calendar_id,code,term_order,type,name_vi,name_en,aliases,start_date,end_date,conduct_evaluated)
						VALUES ($1,'HK1',1,'regular','HK1','HK1','{}','1990-09-01','1990-12-31',true),
							($2,'HK1',1,'regular','HK1','HK1','{}','1990-09-01','1991-01-02',true),
							($1,'HE',2,'summer','HE','HE','{HK3}','1991-06-01','1991-08-01',false) RETURNING term_id`,
						calendars.map(row => row.calendar_id));
					await db.query(`INSERT INTO "ProgramCalendar"(program_id,academic_year_id,calendar_id)
						VALUES ($1,$2,$3),($4,$2,$5)`,[programmes.rows[0].program_id,year.academic_year_id,
						calendars[0].calendar_id,programmes.rows[1].program_id,calendars[1].calendar_id]);
					assert.equal(await pinTrainingScoreTerm(db,students[0],Number(semesterId)),terms[0].term_id);
					assert.equal(await pinTrainingScoreTerm(db,students[0],Number(semesterId)),terms[0].term_id);
					assert.equal(await pinTrainingScoreTerm(db,students[1],Number(semesterId)),terms[1].term_id);
					assert.equal(await pinTrainingScoreTerm(db,students[2],Number(semesterId)),null);
					const { rows:[mapping] } = await db.query(`SELECT public.d2b_reconcile_mapping($1) AS summer,
						public.d2b_due('2026-12-31')='2027-01-08T00:00:00+07'::timestamptz AS due_boundary,
						(SELECT count(*)::int FROM "TermSemesterMapping" WHERE semester_id=$2) AS mapped`,[terms[2].term_id,semesterId]);
					assert.deepEqual(mapping,{ summer:'missing_or_excluded',due_boundary:true,mapped:2 });
					await db.query('SAVEPOINT calendar_ambiguity');
					await db.query(`INSERT INTO "Semester" VALUES (1723999,'11990','1990-01-01','1990-03-01')`);
					assert.equal((await db.query('SELECT public.d2b_reconcile_mapping($1) AS status',[terms[0].term_id])).rows[0].status,'ambiguous');
					await db.query('ROLLBACK TO SAVEPOINT calendar_ambiguity; RELEASE SAVEPOINT calendar_ambiguity');
					await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
					assert.equal((await db.query('SELECT public.d2b_request_inventory($1,$2) AS inventory',
						[students[0],semesterId])).rows[0].inventory,null);
					await withTransaction(runtimePool,async client => {
						assert.ok(await bindTrainingScoreLifecycleScope(client,{ operation:'lifecycle_subject',student:students[0],semester:semesterId }));
						assert.equal((await client.query('SELECT public.d2b_request_inventory($1,$2) AS inventory',
							[students[1],semesterId])).rows[0].inventory,null);
						assert.deepEqual((await client.query('SELECT public.d2b_request_inventory($1,$2) AS inventory',
							[students[0],semesterId])).rows[0].inventory.requests,[]);
					});
					await db.query('SAVEPOINT preliminary_retry');
					const target = { student:students[0],semester:Number(semesterId) };
					await publishTrainingScorePreliminary(runtimePool,target);
					assert.equal((await http.call('GET',summary,200,{ actor:students[0] })).body.data.resultStage,'preliminary');
					await db.query('ROLLBACK TO SAVEPOINT preliminary_retry; RELEASE SAVEPOINT preliminary_retry');
					assert.equal((await http.call('GET',summary,200,{ actor:students[0] })).body.data.resultStage,'live');
					await publishTrainingScorePreliminary(runtimePool,target);
					await publishTrainingScorePreliminary(runtimePool,target);
					const after = (await http.call('GET',summary,200,{ actor:students[0] })).body.data;
					assert.deepEqual([after.resultStage,after.total],['preliminary',50]);
					assert.equal(Date.parse(after.feedbackUntil)-Date.parse(after.publishedAt),15*24*60*60*1000);
					assert.equal((await http.call('GET',summary,200,{ actor:students[1] })).body.data.resultStage,'live');
					await db.query('RESET SESSION AUTHORIZATION');
					assert.deepEqual((await db.query(`SELECT count(*)::int AS deliveries,
						bool_and(p.published_at=n.created_at AND p.feedback_until=p.published_at+interval '360 hours'
							AND p.published_at>clock_timestamp()-interval '2 minutes') AS actual_clock
						FROM "TrainingScoreResult" p JOIN "Notification" n ON n.recipient_user_id=p.student_user_id
						JOIN "NotificationDelivery" d USING(notification_id)
						WHERE p.student_user_id=$1 AND n.type='training_score_preliminary'`,[students[0]])).rows[0],
					{ deliveries:1,actual_clock:true });
					// Owner-only fixture for immutable reads and denial. The lifecycle runtime has no final writer.
					const finalFixture = `INSERT INTO "TrainingScoreResult"
						(student_user_id,semester_id,term_id,stage,policy_key,policy_revision,policy_digest,published_at,
						 feedback_until,summary,contributions,provenance)
						SELECT $1,p.semester_id,$2,s.stage,p.policy_key,p.policy_revision,p.policy_digest,
							s.published_at,'1991-01-25T14:30:00+07'::timestamptz,
							(p.summary - 'classificationDisplay') || '{"total":0,"classification":"poor","confirmedZero":true}',
							'[]','{"producer":"synthetic-final-fixture"}'
						FROM "TrainingScoreResult" p CROSS JOIN (VALUES
						  ('preliminary','1991-01-10T14:30:00+07'::timestamptz),
						  ('final','1991-01-25T14:30:00+07'::timestamptz)
						) s(stage,published_at) WHERE p.student_user_id=$3 AND p.semester_id=$4 AND p.stage='preliminary'
						ORDER BY s.published_at`;
					const finalInputs = [students[1],terms[1].term_id,students[0],semesterId];
					for (const status of ['pending_assignment','pending_review','under_review','additional_information_required','approved']) {
						await db.query('SAVEPOINT unresolved_material_request');
						await db.query(`INSERT INTO "ManagedRequest"(owner_id,kind,semester_id,external_category,external_subject,status)
							VALUES ($1,'external_recognition',$2,'fixture','Unresolved fixture Recognition',$3)`,[students[1],semesterId,status]);
						await assert.rejects(db.query(finalFixture,finalInputs),{ code:'23514',constraint:'d2b_final_unresolved' });
						await db.query('ROLLBACK TO SAVEPOINT unresolved_material_request; RELEASE SAVEPOINT unresolved_material_request');
					}
					await db.query(finalFixture,finalInputs);
					await db.query('SAVEPOINT material_after_final');
					await assert.rejects(db.query(`UPDATE "TrainingAssessmentContext" SET discipline='warning'
						WHERE student_user_id=$1 AND semester_id=$2`,[students[1],semesterId]),
					{ code:'23514',constraint:'d2b_score_final' });
					await db.query('ROLLBACK TO SAVEPOINT material_after_final; RELEASE SAVEPOINT material_after_final');
					await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
					const official = (await http.call('GET',summary + '&includeFinalAggregates=true',200,{ actor:students[1] })).body.data;
					assert.deepEqual([official.resultStage,official.total],['final',0]);
					assert.deepEqual(official.finalAggregates.annual.mean,{ numerator:'0',denominator:'1' });
					assert.equal(official.finalAggregates.degree.status,'incomplete');

					const lateStudent = 'd2b-late-activity-student';
					const late = await seedOfficialActivity('D2B-LATE',[lateStudent],'3.1.university-or-higher');
					await db.query('RESET SESSION AUTHORIZATION');
					await db.query('UPDATE "Student" SET program_id=$2 WHERE user_id=$1',[lateStudent,programmes.rows[0].program_id]);
					await db.query(`INSERT INTO "StudentSemesterFaculty"(student_user_id,semester_id,faculty_id,source_ref,certified_by_user_id)
						VALUES ($1,$2,'SEED-FAC-IT','d2b-fixture-roster',$3)`,[lateStudent,semesterId,actor]);
					assert.equal(await pinTrainingScoreTerm(db,lateStudent,Number(semesterId)),terms[0].term_id);
					await db.query('SAVEPOINT cross_term_schedule');
					const { rows:[outside] } = await db.query<{ starts:Date }>(`INSERT INTO "ActivitySchedule"
						(activity_id,starts_at,ends_at,location,is_mandatory)
						SELECT $1,(starts_at::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')-interval '48 hours',
							(starts_at::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')-interval '47 hours','Fixture',false
						FROM "Semester" WHERE semester_id=$2 RETURNING starts_at AS starts`,[late.activityId,semesterId]);
					assert.equal(await verifiedDesignatedActivitySemester(db,semesterId,late.activityId),true);
					assert.equal(await verifiedPolicyOccurrenceInSemester(db,semesterId,outside.starts.toISOString()),false);
					await db.query('ROLLBACK TO SAVEPOINT cross_term_schedule; RELEASE SAVEPOINT cross_term_schedule');
					await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
					const windows = new FacultyAppealWindowService(runtimePool,{
						currentFaculty:async () => 'SEED-FAC-IT',semesterFaculty:async () => 'SEED-FAC-IT',
						options:async () => null,manage:async () => 'denied',
					});
					const window = (activity?: string) => withTransaction(runtimePool,client =>
						windows.student(client,lateStudent,semesterId,'current',false,activity));
					assert.equal((await window(late.activityId)).state,'unconfigured');
					const verification = new ParticipationVerificationService(runtimePool,'approved_binding',normalActivityEligibility);
					await verification.confirm(reviewer,late.activityId,(await activityPreview(late.activityId)).etag,true);
					const firstWindow = await window(late.activityId);
					assert.equal(firstWindow.state,'ready');
					assert.equal(Date.parse(firstWindow.window.closesAt!)-Date.parse(firstWindow.window.opensAt!),15*24*60*60*1000);
					assert.equal((await window()).state,'unconfigured');
					await db.query('RESET SESSION AUTHORIZATION');
					await db.query('UPDATE "AttendanceList" SET revision=revision+1 WHERE activity_id=$1',[late.activityId]);
					await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
					await verification.confirm(reviewer,late.activityId,(await activityPreview(late.activityId)).etag,true);
					assert.equal((await db.query('SELECT max(version) AS version FROM "ParticipationListVersion" WHERE activity_id=$1',
						[late.activityId])).rows[0].version,2);
					assert.deepEqual(await window(late.activityId),firstWindow);
					let requestRaceScope: { student: string; activity: string } | undefined;
					if (process.env.DB03_R6D_P1_TEST === 'yes') await schoolCase.test(
						'P1 closes one verified Base and Additional award and records explicit no-award separately',async () => {
						const awarded = 'p1-positive-award', noAward = 'p1-positive-no-award';
						const scope = await seedOfficialActivity('P1-POSITIVE',[awarded,noAward],'3.1.university-or-higher');
						const evidence = new TrainingEvidenceReviewService(runtimePool,reviewedEvidencePublication());
						const closure = new ActivityScoringClosure(runtimePool);
						const occurrence = 'p1-competition', achievement = 'p1-competition-achievement';
						const recordBase = async (studentNumber: string, firstRoundCompleted: boolean) => {
							const proof: PolicyProofInput = {
								ruleKey:'3.1.university-or-higher',packageDigest:receipt.packageDigest,populationRef:receipt.populationRef,
								lane:'base_activity',unit:{ kind:'occurrence',occurrenceKind:'competition',occurrenceRef:occurrence },
								achievementRef:achievement,eligible:true,
								facts:{ 'competition.qualifyingType':verified(true),'event.organizingLevel':verified('university'),
									'competition.firstRoundCompleted':verified(firstRoundCompleted) },
								source:{ kind:'manager_review',evidenceId:studentNumber,revision:'1' },
							};
							const preview = await evidence.create(reviewer,scope,[{
								studentNumber,groupKey:'3.1',reason:'Checked the competition participation result',policyProof:proof,
							}],'base_activity');
							await evidence.confirm(reviewer,preview.previewId,preview.revision,preview.previewId,['1'],false);
						};
						const confirmActivity = async () =>
							verification.confirm(reviewer,scope.activityId,(await activityPreview(scope.activityId)).etag,true);
						await recordBase(awarded,true);
						await confirmActivity();
						await db.query('RESET SESSION AUTHORIZATION');
						for (const student of [awarded,noAward]) {
							await db.query('UPDATE "Student" SET program_id=$2 WHERE user_id=$1',[student,programmes.rows[0].program_id]);
							await db.query(`INSERT INTO "StudentSemesterFaculty"
								(student_user_id,semester_id,faculty_id,source_ref,certified_by_user_id,certified_at)
								VALUES ($1,$2,'SEED-FAC-IT','p1-positive-roster',$3,'1990-10-01')`,[student,semesterId,actor]);
							assert.equal(await pinTrainingScoreTerm(db,student,Number(semesterId)),terms[0].term_id);
							await db.query(`INSERT INTO "TrainingAssessmentContext"(student_user_id,semester_id,discipline,disability,
								suspended,expelled,evidence_ref,verified_by_user_id,handbook_status)
								VALUES ($1,$2,'none',false,false,false,'p1-positive-assessment',$3,'temporary_leave')`,[student,semesterId,reviewer]);
							await db.query(`INSERT INTO "TrainingScoreResult"(student_user_id,semester_id,term_id,stage,policy_key,
								policy_revision,policy_digest,published_at,feedback_until,summary,contributions,provenance)
								SELECT $1,semester_id,$2,'preliminary',policy_key,policy_revision,policy_digest,
									statement_timestamp()-interval '480 hours',statement_timestamp()-interval '120 hours',
									summary,contributions,'{"producer":"elapsed-feedback-fixture"}'
								FROM "TrainingScoreResult" WHERE student_user_id=$3 AND stage='preliminary'`,[student,terms[0].term_id,students[0]]);
						}
						// Age only the disposable clock fixture. All closure eligibility checks run as app_runtime.
						await db.query('ALTER TABLE "TrainingScoreActivityPublication" DISABLE TRIGGER d2b_activity_publication_immutable');
						await db.query(`UPDATE "TrainingScoreActivityPublication" SET published_at=statement_timestamp()-interval '480 hours'
							WHERE activity_id=$1`,[scope.activityId]);
						await db.query('ALTER TABLE "TrainingScoreActivityPublication" ENABLE TRIGGER d2b_activity_publication_immutable');
						await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
						const held = await closure.review(reviewer,scope.activityId);
						assert.ok('subjects' in held);
						assert.equal(held.subjects.find(row => row.studentId===noAward)?.status,'outcome_unavailable');
						await assert.rejects(closure.confirm(reviewer,scope.activityId,held.reviewToken,[noAward]),{ status:409 });
						await recordBase(noAward,false);
						await confirmActivity();
						const prize: PolicyProofInput = {
							ruleKey:'5.2.other-prize',packageDigest:receipt.packageDigest,populationRef:receipt.populationRef,lane:'reviewed_activity',
							unit:{ kind:'occurrence',occurrenceKind:'prize',occurrenceRef:'p1-competition-prize' },
							achievementRef:achievement,eligible:true,
							facts:{ 'competition.prizeLevel':verified('second'),'event.organizingLevel':verified('university') },
							source:{ kind:'manager_review',evidenceId:'p1-prize-results',revision:'1' },
						};
						const preview = await evidence.create(reviewer,scope,[{
							studentNumber:awarded,groupKey:'5.2',reason:'Checked the official competition results',policyProof:prize,
						}]);
						assert.equal(preview.items[0].proposedPoints,'3');
						const award = await evidence.confirm(reviewer,preview.previewId,preview.revision,preview.previewId,['1'],false);
						assert.equal(award.items[0].record.rawPoints,'3');
						const evaluated = await activityContributions(scope.activityId,awarded);
						assert.equal(evaluated.kind,'resolved');
						assert.deepEqual(evaluated.resolution.outcomes.filter(row => row.state==='effective').map(row => row.points).sort(),[10,3]);
						const ready = await closure.review(reviewer,scope.activityId);
						assert.ok('subjects' in ready);
						assert.deepEqual(ready.subjects.map(row => [row.studentId,row.status]),[
							[awarded,'reviewed_award'],[noAward,'requires_no_award_confirmation'],
						]);
						await assert.rejects(closure.confirm(reviewer,scope.activityId,ready.reviewToken,[awarded,noAward]),{ status:409 });
						const closed = await closure.confirm(reviewer,scope.activityId,ready.reviewToken,[noAward]);
						assert.deepEqual(await closure.confirm(reviewer,scope.activityId,ready.reviewToken,[noAward]),closed);
						assert.equal(await advanceTrainingScoreLifecycle(runtimePool,{ student:awarded,semester:Number(semesterId) },true),'final_published');
						await db.query('RESET SESSION AUTHORIZATION');
						const { rows:[result] } = await db.query(`SELECT c.no_award_students, c.official_version,
							p.provenance->'sources' AS sources, p.summary->>'total' AS total,
							(SELECT count(*)::int FROM "ActivityScoreAwardClaim" WHERE activity_id=c.activity_id) AS base_claims
							FROM "TrainingScoreActivityClosure" c JOIN "TrainingScoreResult" p ON p.semester_id=c.semester_id
							WHERE c.activity_id=$1 AND p.student_user_id=$2 AND p.stage='final'`,[scope.activityId,awarded]);
						assert.deepEqual({ ...result,sources:result.sources.map((source:{ ruleKey:string }) => source.ruleKey).sort() },{
							no_award_students:[noAward],official_version:2,sources:['3.1.university-or-higher','5.2.other-prize'],total:'50',base_claims:1,
						});
						await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
						if (process.env.DB03_R6D_P1_DISPOSABLE_RUNTIME_URL) {
							const appealScope = await seedOfficialActivity('P1-REQUEST-WRITERS',[noAward],'3.1.university-or-higher',
								'participation_only',true);
							const policyProof: PolicyProofInput = {
								ruleKey:'3.1.university-or-higher',packageDigest:receipt.packageDigest,populationRef:receipt.populationRef,
								lane:'base_activity',unit:{ kind:'occurrence',occurrenceKind:'competition',occurrenceRef:'p1-appeal-competition' },
								eligible:true,source:{ kind:'manager_review',evidenceId:'p1-appeal-proof',revision:'1' },
								facts:{ 'competition.qualifyingType':verified(true),'event.organizingLevel':verified('university'),
									'competition.firstRoundCompleted':verified(false) },
							};
							const proof = await evidence.create(reviewer,appealScope,[{
								studentNumber:noAward,groupKey:'3.1',reason:'Verified archived participation',policyProof,
							}],'base_activity');
							await evidence.confirm(reviewer,proof.previewId,proof.revision,proof.previewId,['1'],false);
							await verification.confirm(reviewer,appealScope.activityId,(await activityPreview(appealScope.activityId)).etag,true);
							await db.query('RESET SESSION AUTHORIZATION');
							await db.query('ALTER TABLE "TrainingScoreActivityPublication" DISABLE TRIGGER d2b_activity_publication_immutable');
							await db.query(`UPDATE "TrainingScoreActivityPublication" SET published_at=statement_timestamp()-interval '480 hours'
								WHERE activity_id=$1`,[appealScope.activityId]);
							await db.query('ALTER TABLE "TrainingScoreActivityPublication" ENABLE TRIGGER d2b_activity_publication_immutable');
							await db.query(`INSERT INTO "UserPermission"(user_id,permission_id,granted_by_user_id)
								SELECT $1,permission_id,$2 FROM "Permission" WHERE code IN ('appeal.submit','score.read_own')
								ON CONFLICT DO NOTHING`,[noAward,actor]);
							await db.query(`INSERT INTO "ManagerFaculty"(manager_user_id,faculty_id,assigned_by_user_id,source_ref)
								VALUES ($1,'SEED-FAC-IT',$2,'p1-request-routing-fixture') ON CONFLICT DO NOTHING`,[reviewer,actor]);
							await db.query(`INSERT INTO "OrganizationMember"(organization_id,user_id,responsibility,starts_at,scope_level)
								SELECT organization_id,$1,'P1 authorized reviewer',now()-interval '1 day','office'
								FROM "Organization" WHERE type='student_affairs_office' AND is_active ORDER BY organization_id LIMIT 1
								ON CONFLICT DO NOTHING`,[reviewer]);
							await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
							requestRaceScope = { student:noAward,activity:appealScope.activityId };
						}
					});
					if (process.env.DB03_R6D_P1_TEST === 'yes') await schoolCase.test(
						'P1 restricted runtime pins, closes a deferred no-award outcome and automatically finalizes once',async () => {
						const student = 'p1-deferred-outcome-student';
						const deferred = await seedOfficialActivity('P1-DEFERRED',[student],undefined,'outcome_deferred');
						await db.query('RESET SESSION AUTHORIZATION');
						await db.query(`UPDATE "ActivitySchedule"
						    SET starts_at=date_trunc('milliseconds',starts_at)+interval '123 microseconds',
						        ends_at=date_trunc('milliseconds',ends_at)+interval '456 microseconds'
						    WHERE activity_id=$1`,[deferred.activityId]);
						await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
						await verification.confirm(reviewer,deferred.activityId,(await activityPreview(deferred.activityId)).etag,true);
						const closure = new ActivityScoringClosure(runtimePool);
						await assert.rejects(closure.review(student,deferred.activityId),{ status:403 });
						const before = await closure.review(reviewer,deferred.activityId);
						assert.equal(before.status,'held');
						if (!('subjects' in before)) assert.fail('Expected an inventory before closure');
						assert.equal(before.subjects[0]?.status,'feedback_pending');
						await db.query('RESET SESSION AUTHORIZATION');
						await db.query('UPDATE "Student" SET program_id=$2 WHERE user_id=$1',[student,programmes.rows[0].program_id]);
						await db.query(`INSERT INTO "StudentSemesterFaculty"
							(student_user_id,semester_id,faculty_id,source_ref,certified_by_user_id,certified_at)
							VALUES ($1,$2,'SEED-FAC-IT','p1-fixture-roster',$3,'1990-10-01')`,[student,semesterId,actor]);
						await db.query(`INSERT INTO "TrainingAssessmentContext"(student_user_id,semester_id,discipline,disability,suspended,
							expelled,evidence_ref,verified_by_user_id,handbook_status)
							VALUES ($1,$2,'none',false,false,false,'p1-fixture-assessment',$3,'temporary_leave')`,[student,semesterId,reviewer]);
						await db.query('SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED; SET LOCAL SESSION AUTHORIZATION app_runtime');
						const candidate = { student,semester:Number(semesterId) };
						assert.equal((await db.query('SELECT public.p1_ready_subject($1,$2) AS readiness',[student,semesterId])).rows[0].readiness,null);
						await withTransaction(runtimePool,async client => {
							assert.ok(await bindTrainingScoreLifecycleScope(client,{ operation:'lifecycle_scan' }));
							assert.ok((await client.query('SELECT * FROM public.p1_candidates(NULL,NULL,50,true)')).rows
								.some(row => row.student===student && row.semester===candidate.semester));
						});
						await db.query('SAVEPOINT prospective_assignment');
						await advanceTrainingScoreLifecycle(runtimePool,candidate,true);
						await db.query('RESET SESSION AUTHORIZATION');
						assert.deepEqual((await db.query(`SELECT t.term_id,p.stage FROM "TrainingScoreStudentTerm" t
							JOIN "TrainingScoreResult" p USING (student_user_id,semester_id,term_id) WHERE t.student_user_id=$1`,[student])).rows,
							[{ term_id:terms[0].term_id,stage:'preliminary' }]);
						await db.query('ROLLBACK TO SAVEPOINT prospective_assignment; RELEASE SAVEPOINT prospective_assignment');
						// Keep actual pinning while installing an expired preliminary clock fixture.
						await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
						await withTransaction(runtimePool,async client => {
							assert.ok(await bindTrainingScoreLifecycleScope(client,{ operation:'lifecycle_subject',student,semester:semesterId }));
							assert.equal((await client.query('SELECT public.p1_pin_term($1,$2,$3) AS term',
								[student,semesterId,terms[0].term_id])).rows[0].term,terms[0].term_id);
						});
						await db.query('RESET SESSION AUTHORIZATION');
						await db.query(`INSERT INTO "TrainingScoreResult"
							(student_user_id,semester_id,term_id,stage,policy_key,policy_revision,policy_digest,published_at,
							 feedback_until,summary,contributions,provenance)
							SELECT $1,semester_id,$2,'preliminary',policy_key,policy_revision,policy_digest,
								statement_timestamp()-interval '480 hours',statement_timestamp()-interval '120 hours',
								summary,contributions,'{"producer":"elapsed-feedback-fixture"}'
							FROM "TrainingScoreResult" WHERE student_user_id=$3 AND stage='preliminary'`,
							[student,terms[0].term_id,students[0]]);
						await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
						await advanceTrainingScoreLifecycle(runtimePool,candidate,true);
						await db.query('RESET SESSION AUTHORIZATION; SAVEPOINT p1_manual_window');
						await db.query(`INSERT INTO "FacultyAppealWindow"(faculty_id,scoring_semester_id,opens_at,closes_at,updated_by_user_id)
							VALUES ('SEED-FAC-IT',$1,clock_timestamp()+interval '1 hour',clock_timestamp()+interval '1 day',$2)
							ON CONFLICT (faculty_id,scoring_semester_id) DO UPDATE SET opens_at=excluded.opens_at,closes_at=excluded.closes_at`,
							[semesterId,reviewer]);
						await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
						const manual = await closure.review(reviewer,deferred.activityId);
						assert.ok('subjects' in manual);
						assert.equal(manual.subjects[0]?.status,'feedback_pending');
						await db.query('RESET SESSION AUTHORIZATION; ROLLBACK TO SAVEPOINT p1_manual_window; RELEASE SAVEPOINT p1_manual_window');
						await db.query('SAVEPOINT p1_legacy_appeal');
						await db.query(`INSERT INTO "Appeal"(submitted_by_user_id,activity_id,type,issue_type,description,status)
							VALUES ($1,$2,'score_correction','missing_score','P1 pending fixture','pending_assignment')`,[student,deferred.activityId]);
						await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
						const pending = await closure.review(reviewer,deferred.activityId);
						assert.ok('subjects' in pending);
						assert.equal(pending.subjects[0]?.status,'request_pending');
						await db.query('RESET SESSION AUTHORIZATION; ROLLBACK TO SAVEPOINT p1_legacy_appeal; RELEASE SAVEPOINT p1_legacy_appeal');
						await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
						const ready = await closure.review(reviewer,deferred.activityId);
						assert.equal(ready.status,'ready');
						if (!('reviewToken' in ready)) assert.fail('Expected a review token');
						assert.equal(ready.subjects[0]?.status,'requires_no_award_confirmation');
						await assert.rejects(closure.confirm(reviewer,deferred.activityId,before.reviewToken,[student]),{ status:412 });
						await assert.rejects(closure.confirm(reviewer,deferred.activityId,ready.reviewToken,[]),{ status:409 });
						const realRuntime = process.env.DB03_R6D_P1_DISPOSABLE_RUNTIME_URL;
						if (realRuntime) {
							assert.equal(process.env.DB03_R6D_P1_DISPOSABLE,'yes');
							const runtimeUrl = new URL(realRuntime);
							assert.deepEqual([runtimeUrl.hostname,runtimeUrl.port,runtimeUrl.pathname,runtimeUrl.username],
								['127.0.0.1','15434','/myHCMUS','app_runtime']);
							const evidence = new TrainingEvidenceReviewService(runtimePool,reviewedEvidencePublication());
							const awardDraft = await evidence.create(reviewer,deferred,[{
								studentNumber:student,groupKey:'5.2',reason:'Verified the deferred competition result',
								policyProof:{ ruleKey:'5.2.other-prize',packageDigest:receipt.packageDigest,populationRef:receipt.populationRef,
									lane:'reviewed_activity',unit:{ kind:'occurrence',occurrenceKind:'prize',occurrenceRef:'p1-deferred-prize' },
									achievementRef:'p1-deferred-achievement',eligible:true,
									facts:{ 'competition.prizeLevel':verified('second'),'event.organizingLevel':verified('university') },
									source:{ kind:'manager_review',evidenceId:'p1-deferred-results',revision:'1' } },
							}]);
							assert.equal(awardDraft.items[0].disposition,'ready');
							await db.query('RESET SESSION AUTHORIZATION; COMMIT');
							fixtureCommitted = true;
							await verifyP1LifecycleConcurrency(pool,realRuntime,{
								...candidate,activity:deferred.activityId,manager:reviewer,token:ready.reviewToken,awardDraft,
								archivedSemester:archivedSemesterId,requests:requestRaceScope,
							});
							return;
						}
						if (process.env.P2_RUNTIME_URL) {
							const evidence = new TrainingEvidenceReviewService(runtimePool,reviewedEvidencePublication());
							const api = await function7Http(runtime,undefined,undefined,undefined,evidence,undefined,undefined,closure);
							try {
								const path = '/manager/training-score-evidence/activities/'+deferred.activityId+'/finalization';
								await api.call('GET',path,403,{ actor:student });
								const review = (await api.call('GET',path,200,{ actor:reviewer })).body.data;
								assert.equal(review.reviewToken,ready.reviewToken);
								await api.call('POST',path,428,{ actor:reviewer,data:{confirmed:true,noAwardStudents:[student]} });
								await api.call('POST',path,200,{ actor:reviewer,etag:'"'+ready.reviewToken+'"',data:{confirmed:true,noAwardStudents:[student]} });
							} finally { await api.close(); }
						}
						const closed = await closure.confirm(reviewer,deferred.activityId,ready.reviewToken,[student]);
						assert.deepEqual(await closure.confirm(reviewer,deferred.activityId,ready.reviewToken,[student]),closed);
						if (process.env.P2_RUNTIME_URL) {
							const { startTrainingScoreLifecycle } = await import('../../src/services/TrainingScoreLifecycle.ts');
							for (const finalize of [false,true,true]) {
								const stop = startTrainingScoreLifecycle(runtimePool,30_000,finalize);
								try { await stop.firstSweep; } finally { stop(); }
								await db.query('RESET SESSION AUTHORIZATION');
								const finals = await db.query(`SELECT FROM "TrainingScoreResult" WHERE student_user_id=$1 AND stage='final'`,[student]);
								assert.equal(finals.rowCount,finalize?1:0);
								await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
							}
							console.info('P2 HTTP closure and scheduled finalization passed');
						} else {
							await advanceTrainingScoreLifecycle(runtimePool,candidate,true);
							await advanceTrainingScoreLifecycle(runtimePool,candidate,true);
						}
						await db.query('RESET SESSION AUTHORIZATION');
						const { rows:[result] } = await db.query(`SELECT p.summary->>'total' AS total,p.provenance->>'producer' AS producer,
							(SELECT count(*)::int FROM "Notification" n JOIN "NotificationDelivery" d USING (notification_id)
							 WHERE n.recipient_user_id=p.student_user_id AND n.event_key='training-score-final:'||p.semester_id) AS deliveries,
							EXISTS (SELECT FROM "TrainingScoreActivityClosure" c WHERE c.activity_id=$2 AND c.no_award_students=ARRAY[$1]) AS closed
							FROM "TrainingScoreResult" p WHERE p.student_user_id=$1 AND p.stage='final'`,[student,deferred.activityId]);
						assert.deepEqual(result,{ total:'50',producer:'training_score_lifecycle',deliveries:1,closed:true });
						await db.query('SAVEPOINT closed_activity');
						await assert.rejects(db.query(`UPDATE "ActivitySchedule" SET starts_at=starts_at-interval '1 minute'
							WHERE activity_id=$1`,[deferred.activityId]),{ code:'23514',constraint:'p1_activity_closed' });
						await db.query('ROLLBACK TO SAVEPOINT closed_activity; RELEASE SAVEPOINT closed_activity');
						assert.equal((await db.query('UPDATE "Activity" SET title=title||\' (metadata)\' WHERE activity_id=$1',[deferred.activityId])).rowCount,1);
						await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
					});
				}
			} finally {
				await http.close();
			}
		});
		if (fixtureCommitted) return;

		async function seedOfficialActivity(activityId:string, students:string[], baseRuleKey?:string,
			unscoredMode: 'participation_only' | 'outcome_deferred' = 'participation_only', existingStudents = false, publish = false,
			source = { semesterId,receipt,projections,compiled:catalogue.compiled,boundAt }) {
			await db.query('RESET SESSION AUTHORIZATION');
			if (!existingStudents) {
				await db.query(`INSERT INTO "User"(user_id,email,password_hash,full_name,is_active,must_change_password)
				SELECT id,id||'@example.invalid','unused',id,true,false FROM unnest($1::text[]) id`,[students]);
				await db.query(`INSERT INTO "Student"(user_id,faculty_id,enrollment_year)
				SELECT id,'SEED-FAC-IT',2026 FROM unnest($1::text[]) id`,[students]);
				await db.query(`INSERT INTO "UserRole"(user_id,role_id,granted_by_user_id)
				SELECT id,role_id,$2 FROM unnest($1::text[]) id CROSS JOIN "Role" WHERE code='student'`,[students,actor]);
			}
			await db.query(`INSERT INTO "UserPermission"(user_id,permission_id,granted_by_user_id)
				SELECT $1,permission_id,$2 FROM "Permission"
				WHERE code IN ('attendance.record','score.submit','appeal.review') OR ($3 AND code='activity.manage')
				ON CONFLICT DO NOTHING`,[reviewer,actor,publish]);
			// Leave one synthetic numeric activity for the actual system clock and official review.
			const automatic = Boolean(process.env.P2_RUNTIME_URL && activityId === 'B1-3');
			const activity = await db.query(`INSERT INTO "Activity"(activity_id,organization_id,title,category_id,
				semester_id,scoring_semester_id,capacity,registration_opens_at,registration_closes_at,status,created_by_user_id,min_attended_sessions)
				SELECT $1,seed.organization_id,$1,seed.category_id,$2,$2,10,now()-interval '5 days',
					now()-interval '3 days',CASE WHEN $4 THEN 'draft' WHEN $5 THEN 'published' ELSE 'completed' END,$3,1
				FROM "Activity" seed JOIN "OrganizationMember" m USING (organization_id)
				WHERE m.user_id=$3 AND m.scope_level IS NOT NULL AND m.starts_at<=now() AND (m.ends_at IS NULL OR m.ends_at>now())
				AND seed.category_id IS NOT NULL ORDER BY seed.activity_id LIMIT 1`,[activityId,source.semesterId,reviewer,publish,automatic]);
			assert.equal(activity.rowCount,1);
			await db.query('INSERT INTO "ActivityManage"(activity_id,user_id) VALUES ($1,$2)',[activityId,reviewer]);
			if (publish && (baseRuleKey || unscoredMode === 'outcome_deferred')) {
				const section = baseRuleKey?.split('.').slice(0,2).join('.') ?? '1.6';
				await db.query(`UPDATE "Activity" SET training_policy_key=$2,training_section_key=$3,
					section_classification='confirmed',section_classification_reason='Fixture saved classification'
					WHERE activity_id=$1`,[activityId,source.receipt.policyKey,section]);
			}
			const { rows:[schedule] } = await db.query<{ id:string }>(`INSERT INTO "ActivitySchedule"
				(activity_id,starts_at,ends_at,location,is_mandatory)
				SELECT $1,instant,instant+interval '1 day','Fixture',true FROM (
					SELECT CASE WHEN $3 THEN (starts_at+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
						ELSE now()-interval '2 days' END AS instant FROM "Semester" WHERE semester_id=$2
				) scheduled RETURNING schedule_id::text AS id`,[activityId,source.semesterId,source.semesterId !== semesterId]);
			await db.query(`INSERT INTO "Registration"(activity_id,user_id,attempt_number,status,registered_at,confirmed_at)
				SELECT $1,id,1,'confirmed',now()-interval '4 days',now()-interval '4 days' FROM unnest($2::text[]) id`,[activityId,students]);
			await db.query(`INSERT INTO "RegistrationSession"(registration_id,activity_id,schedule_id)
				SELECT registration_id,activity_id,$2 FROM "Registration" WHERE activity_id=$1`,[activityId,schedule.id]);
			await db.query('INSERT INTO "AttendanceList"(activity_id,schedule_id,is_saved,revision) VALUES ($1,$2,true,1)',[activityId,schedule.id]);
			await db.query(`INSERT INTO "AttendanceListMember"(activity_id,schedule_id,registration_id,student_id)
				SELECT activity_id,$2,registration_id,user_id FROM "Registration" WHERE activity_id=$1`,[activityId,schedule.id]);
			const { rows:[completed] } = await db.query<{ now:Date }>("SELECT now()-interval '12 hours' AS now");
			if (!automatic) await writeAudit(db,{ actorUserId:reviewer,entityType:'Activity',entityId:activityId,action:'activity.transition',
				before:{ status:'ongoing' },after:{ status:'completed',completedAt:completed.now.toISOString() } });
			const tuple = source.projections.find(item => item.ruleKey === baseRuleKey);
			if (baseRuleKey) assert.ok(tuple);
			if (!publish) {
				if (tuple) {
					const rule = source.compiled.interpretation.rules[tuple.ruleKey]!.rule;
					await db.query('INSERT INTO "ActivityScore" VALUES ($1,$2,$3)',[activityId,tuple.policyVersionId,rule.metadata.points]);
				}
				await db.query(`INSERT INTO "ActivityTrainingPolicy"(activity_id,semester_id,policy_key,interpretation_revision,mode,
					base_rule_key,criterion_id,policy_version_id,approved_by_user_id,approval_ref,publication_ref,approved_at,published_at)
					VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$1||'-binding',$11,$12)`,
					[activityId,source.semesterId,source.receipt.policyKey,source.receipt.evaluator,baseRuleKey ? 'required_numeric_base' : unscoredMode,
						baseRuleKey ?? null,tuple?.criterionId ?? null,tuple?.policyVersionId ?? null,reviewer,
						tuple?.approvalRef ?? source.receipt.approvalRef,source.receipt.approvedAt,source.boundAt]);
			}
			await db.query('SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED; SET LOCAL SESSION AUTHORIZATION app_runtime');
			assert.deepEqual((await db.query(`SELECT current_user AS role,row_security_active('"TrainingEvidenceState"'::regclass) AS scoped`)).rows[0],
				{ role:'app_runtime',scoped:true });
			if (publish) {
				const { function7Http } = await import('../helpers/function7Http.ts');
				const runtime = { ...runtimePool, query: db.query.bind(db) } as unknown as Pool;
				const publisher = new ActivityPolicyPublisher(runtime);
				const http = await function7Http(runtime,undefined,undefined,undefined,undefined,undefined,publisher);
				try {
					const path = `/manager/activities/${activityId}/training-policy`;
					const options = (await http.call('GET',path,200,{ actor:reviewer })).body.data;
					assert.equal(options.state,'available');
					assert.equal(options.semesterId,semesterId);
					assert.deepEqual(new Set(options.sections.find((item:{ sectionKey:string }) => item.sectionKey === '3.1').ruleKeys),
						new Set(['3.1.university-or-higher','3.1.faculty']));
					assert.ok(!options.rules.some((item:{ ruleKey:string }) => item.ruleKey === '1.6.first-round'));
					assert.deepEqual(options.tuples,[]);
					const input: ActivityScoringPublication = { actor:reviewer,activityId,semesterId,policyKey:receipt.policyKey,
						interpretationRevision:receipt.evaluator,packageDigest:receipt.packageDigest,expectedActivityVersion:options.activityVersion,
						publicationRef:activityId+'-binding',reason:'Synthetic Activity publication',
						...(baseRuleKey ? { mode:'required_numeric_base',ruleKey:baseRuleKey } : { mode:unscoredMode }) };
					const publishTransition = async (client: PoolClient) => {
						await client.query(`UPDATE "Activity" SET status='published',version=version+1 WHERE activity_id=$1`,[activityId]);
					};
					await http.call('POST',path,403,{ actor:'SEED-STUDENT-1',data:input });
					await http.call('POST',path,409,{ actor:reviewer,data:input });
					await assert.rejects(publishActivityWithScoring(db,{ ...input,actor:'SEED-STUDENT-1' },publishTransition),{ status:403 });
					await assert.rejects(publishActivityWithScoring(db,{ ...input,semesterId:archivedSemesterId },publishTransition),
						{ code:'SCORING_CONFIGURATION_REQUIRED' });
					await assert.rejects(publishActivityWithScoring(db,{ ...input,packageDigest:'0'.repeat(64) },publishTransition),
						{ code:'SCORING_CONFIGURATION_REQUIRED' });
					await assert.rejects(publishActivityWithScoring(db,{ ...input,mode:'required_numeric_base',ruleKey:'1.6.first-round' },
						publishTransition),{ code:'VALIDATION_FAILED' });
					await assert.rejects(publishActivityWithScoring(db,input,async client => {
						await publishTransition(client);
						throw new Error('Synthetic transition failure');
					}),/Synthetic transition failure/);
					assert.equal((await db.query('SELECT status FROM "Activity" WHERE activity_id=$1',[activityId])).rows[0].status,'draft');
					assert.equal((await db.query('SELECT FROM "ActivityTrainingPolicy" WHERE activity_id=$1',[activityId])).rowCount,0);
					// The historical fixture has closed registration. The HTTP suite covers draft readiness.
					const owner = new ManagerActivityRepository(runtimePool as unknown as Pool);
					await db.query('SAVEPOINT p2_owner_rollback');
					assert.equal((await owner.publish(input, () => [])).kind, 'ok');
					await db.query('ROLLBACK TO SAVEPOINT p2_owner_rollback; RELEASE SAVEPOINT p2_owner_rollback');
					assert.equal((await db.query('SELECT status FROM "Activity" WHERE activity_id=$1',[activityId])).rows[0].status,'draft');
					assert.equal((await db.query('SELECT FROM "ActivityScore" WHERE activity_id=$1',[activityId])).rowCount,0);
					assert.equal((await db.query('SELECT FROM "ActivityTrainingPolicy" WHERE activity_id=$1',[activityId])).rowCount,0);
					assert.equal((await db.query(`SELECT FROM "AuditLog" WHERE entity_id=$1
						AND action IN ('activity.publish','training.activity.publish')`,[activityId])).rowCount,0);
					const first = await owner.publish(input, () => []);
					assert.equal(first.kind, 'ok');
					if (first.kind !== 'ok') assert.fail('UC18 publication failed');
					assert.equal(first.activity.version, input.expectedActivityVersion + 1);
					const retry = await owner.publish(input, () => assert.fail('Retry checked draft readiness'));
					assert.equal(retry.kind, 'ok');
					if (retry.kind === 'ok') assert.equal(retry.activity.version, first.activity.version);
					const audits = await db.query(`SELECT action FROM "AuditLog" WHERE entity_id=$1
						AND action IN ('activity.publish','training.activity.publish') ORDER BY action`,[activityId]);
					assert.deepEqual(audits.rows.map(row => row.action), ['activity.publish','training.activity.publish']);
					const published = await publishActivityWithScoring(db,input,async () => assert.fail('Retry wrote Activity'));
					await db.query('SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED');
					assert.deepEqual(await publishActivityWithScoring(db,input,async () => assert.fail('Replay transitioned the Activity')),published);
					await assert.rejects(publishActivityWithScoring(db,{ ...input,publicationRef:'different-reference' },publishTransition),
						{ code:'INVALID_STATE' });
					const bound = (await http.call('GET',path,200,{ actor:reviewer })).body.data;
					assert.deepEqual(bound.binding,published);
					const read = await readDeclarativeActivityConfiguration(db,{ activityId,scoringSemesterId:semesterId });
					assert.equal(read?.binding.mode,input.mode);
					assert.equal(read?.legacy?.policyVersionId,tuple?.policyVersionId);
				} finally {
					await http.close();
				}
				if (students.length) await db.query(`UPDATE "Activity" SET status='completed',version=version+1 WHERE activity_id=$1`,[activityId]);
			}
			return { kind:'activity' as const,activityId,semesterId:source.semesterId };
		}

		if (d3b) await isolated('P2 runtime binds sealed native Base and both no-Base modes with the Activity transition', async () => {
			await seedOfficialActivity('P2-NATIVE',[],'3.1.university-or-higher','participation_only',false,true);
			await seedOfficialActivity('P2-FACULTY',[],'3.1.faculty','participation_only',false,true);
			await seedOfficialActivity('P2-SURVEY',[],'2.3.social-survey','participation_only',false,true);
			await seedOfficialActivity('P2-PARTICIPATION',[],undefined,'participation_only',false,true);
			await seedOfficialActivity('P2-DEFERRED',[],undefined,'outcome_deferred',false,true);
		});

		if (d3b) await isolated('P2 exact DB03 projection isolates equal points, scope, authority and activation', async () => {
			const faculty = await readDeclarativeScoreProjection(db,resolved,'3.1.faculty','base_activity',5,true);
			const survey = await readDeclarativeScoreProjection(db,resolved,'2.3.social-survey','recognition',5,true);
			assert.ok(faculty && survey);
			assert.notEqual(faculty.criterionId,survey.criterionId);
			assert.notEqual(faculty.policyVersionId,survey.policyVersionId);
			const inspect = (binding: typeof resolved.binding) =>
				readDeclarativeScoreProjection(db,{ ...resolved,binding },'3.1.faculty','base_activity',5,true);
			assert.equal(await inspect({ ...resolved.binding,semesterId:archivedSemesterId }),null);
			assert.equal(await inspect({ ...resolved.binding,policyKey:handbookPolicyKey }),null);
			assert.equal(await inspect({ ...resolved.binding,packageDigest:'0'.repeat(64) }),null);
			assert.equal(await inspect({ ...resolved.binding,db03Projections:undefined }),null);
			const entry = projections.find(item => item.ruleKey === '3.1.faculty')!;
			assert.equal(await inspect({ ...resolved.binding,db03Projections:[entry,entry] }),null);
			assert.equal(await inspect({ ...resolved.binding,db03Projections:[{ ...entry,activationAt:'2000-01-01T00:00:00.000Z' }] }),null);
			if (initializedCurrent) assert.equal(await inspect({ ...resolved.binding,mode:'prospective' }),null);
		});

		function activityPreview(activityId:string) {
			return withTransaction(runtimePool, async client => {
				await attendanceAccess(client,reviewer,activityId,false);
				const review = await readOfficialParticipationReview(client,activityId,'approved_binding',true,false,normalActivityEligibility,false,reviewer);
				assert.deepEqual(review.blockers,[]);
				assert.ok(review.plan);
				return { ...review, etag:'"' + review.revision + '"' };
			});
		}
		function activityContributions(activityId:string,studentId:string) {
			return withTransaction(runtimePool, async client => {
				await attendanceAccess(client,reviewer,activityId,false);
				await bindF7ScoringSubjects(client,[studentId],'staff_scoring',reviewer);
				return readResolvedDeclarativeContributions(client,studentId,semesterId,receipt.populationRef);
			});
		}

		if (d3b && process.env.DB03_R6D_SCOPED_TEST === 'yes') await isolated(
			'D1 and D4 score distinct reviewed occurrences independently and hold the same achievement in either direction', async () => {
			const priorTerm = '847104';
			const scopedStudent = 'scoped-policy-student';
			const facultyId = 'SEED-FAC-IT';
			const ruleKey = '5.3.team-or-award';
			await db.query('RESET SESSION AUTHORIZATION');
			await db.query(`INSERT INTO "Semester"
				SELECT $1,'12100',starts_at-20,starts_at-1 FROM "Semester" WHERE semester_id=$2`,[priorTerm,semesterId]);
			const prior = await admitCatalogue(priorTerm,true,'d1');
			await db.query(insertBinding,[priorTerm,prior.receipt.policyKey,prior.receipt.evaluator,actor,
				prior.receipt.approvalRef,prior.binding.bindingRef,prior.receipt.approvedAt,prior.receipt.publishedAt]);
			await sealBinding(prior.binding,prior.receipt.publishedAt);
			await db.query('RESET ROLE');
			await db.query(`INSERT INTO "User"(user_id,email,password_hash,full_name,is_active,must_change_password)
				VALUES ($1,$1||'@example.invalid','unused',$1,true,false)`,[scopedStudent]);
			await db.query('INSERT INTO "Student"(user_id,faculty_id,enrollment_year) VALUES ($1,$2,2026)',[scopedStudent,facultyId]);
			await db.query(`INSERT INTO "UserPermission"(user_id,permission_id,granted_by_user_id)
				SELECT $1,permission_id,$2 FROM "Permission" WHERE code='score.submit' ON CONFLICT DO NOTHING`,[reviewer,actor]);
			await db.query(`INSERT INTO "UserRole"(user_id,role_id,granted_by_user_id)
				SELECT $1,role_id,$2 FROM "Role" WHERE code='student'`,[scopedStudent,actor]);
			await db.query(`INSERT INTO "ManagerFaculty"(manager_user_id,faculty_id,assigned_by_user_id,source_ref)
				VALUES ($1,$2,$3,'scoped-policy-fixture') ON CONFLICT DO NOTHING`,[reviewer,facultyId,actor]);
			await db.query(`INSERT INTO "StudentSemesterFaculty"(student_user_id,semester_id,faculty_id,source_ref,certified_by_user_id)
				SELECT $1,term,$2,'scoped-policy-fixture',$3 FROM unnest($4::integer[]) AS terms(term)`,
				[scopedStudent,facultyId,actor,[priorTerm,semesterId]]);
			await db.query('SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED; SET LOCAL SESSION AUTHORIZATION app_runtime');
			assert.equal((await db.query(`SELECT EXISTS (SELECT FROM public.manager_faculty_for($1) WHERE active AND faculty_id=$2) AS allowed`,
				[reviewer,facultyId])).rows[0].allowed,true);
			for (const term of [priorTerm,semesterId]) {
				assert.equal((await db.query(`SELECT faculty_id FROM public.certified_faculty_for(ARRAY[$1]::text[],$2::integer)`,
					[scopedStudent,term])).rows[0]?.faculty_id,facultyId);
			}
			const lifecycle = new TrainingEvidenceLifecycle(runtimePool,{ ...reviewedEvidencePublication(),
				faculty:async () => ({ assigned:true,revision:'1',semesterFacts:new Map([[scopedStudent,{ facultyId,revision:1 }]]) }),
			});
			const draft = async (term:string,occurrenceRef:string,achievementRef:string,expectedRevision = 0) => {
				const { rows:[occurrence] } = await db.query<{ instant:Date }>(`
					SELECT (starts_at+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh' AS instant FROM "Semester" WHERE semester_id=$1`,[term]);
				const original = term === priorTerm ? prior.receipt : receipt;
				return lifecycle.createReview(reviewer,{ kind:'faculty',facultyId,semesterId:term },[{
					rowId:'scoped',inputRows:[1],studentId:scopedStudent,group:'5.3',occurrenceRef,
					reason:'Synthetic issuer and award verification',expectedRevision,operation:expectedRevision ? 'correct' : 'confirm',
					entry:{ kind:'rule',ruleKey },policyProofInput:{
						ruleKey,packageDigest:original.packageDigest,populationRef:original.populationRef,lane:'non_activity',eligible:true,
						unit:{ kind:'occurrence',occurrenceKind:'reviewed_occurrence',occurrenceRef },achievementRef,
						occurredAt:occurrence.instant.toISOString(),facts:{},
						source:{ kind:'manager_review',evidenceId:occurrenceRef,revision:String(expectedRevision+1) },
					},
				}]);
			};
			const confirm = (review:Awaited<ReturnType<typeof draft>>) => lifecycle.confirm(reviewer,{
				reviewId:review.reviewId,revision:review.revision,confirmationKey:review.reviewId,rowIds:['scoped'],acknowledgeChanges:true,
			});
			assert.equal((await confirm(await draft(priorTerm,'d1-edition','d1-achievement'))).rows[0].record.points,15);
			const independent = await draft(semesterId,'d4-edition','d4-achievement');
			assert.equal(independent.rows[0].comparison?.reason,null);
			const priorCorrection = await draft(priorTerm,'d1-edition','d1-achievement',1);
			assert.equal((await confirm(priorCorrection)).rows[0].revision,2);
			assert.equal((await confirm(independent)).rows[0].record.points,15);
			for (const [term,achievement] of [[semesterId,'d1-achievement'],[priorTerm,'d4-achievement']]) {
				const duplicate = await draft(term,'alternate-edition',achievement);
				assert.equal(duplicate.rows[0].comparison?.reason,'CROSS_TERM_POLICY_REVIEW');
				await assert.rejects(confirm(duplicate),{ code:'EVIDENCE_CONFLICT' });
				const authoritative = await withTransaction(runtimePool,async client => {
					await bindF7ScoringSubjects(client,[scopedStudent],'staff_scoring',reviewer);
					return readResolvedDeclarativeContributions(client,scopedStudent,term,receipt.populationRef);
				});
				assert.equal(authoritative.kind,'resolved');
				assert.deepEqual([...authoritative.resolution.subtotals],[[5,15n]]);
			}
		});

		if (d3b) await isolated('D4 excludes the four Base rules from Additional options, preview and confirmation', async () => {
			const studentId = 'd4-additional-student';
			const scope = await seedOfficialActivity('D4-ADDITIONAL',[studentId]);
			const verification = new ParticipationVerificationService(runtimePool,'approved_binding',normalActivityEligibility);
			await verification.confirm(reviewer,scope.activityId,(await activityPreview(scope.activityId)).etag,true);
			const evidence = new TrainingEvidenceReviewService(runtimePool,reviewedEvidencePublication());
			const excluded = ['2.3.social-survey','3.1.university-or-higher','3.1.faculty','3.10.consultation-dialogue'];
			const options = (await evidence.listOptions(reviewer,scope)).groups.flatMap(group => group.rules.map(rule => rule.ruleKey));
			assert.ok(excluded.every(key => !options.includes(key)));
			assert.ok(options.includes('1.6.first-round'));
			const draft = (ruleKey:string) => {
				const group = catalogue.compiled.interpretation.rules[ruleKey]!.group;
				const facts = ruleKey === '2.3.social-survey' ?
					{ 'survey.completed':verified(true),'survey.qualifyingType':verified('social') } :
					ruleKey === '3.10.consultation-dialogue' ? { 'consultation.qualifyingContribution':verified(true) } :
						{ 'competition.firstRoundCompleted':verified(true),'competition.qualifyingType':verified(true),
							'event.organizingLevel':verified(ruleKey === '3.1.faculty' ? 'faculty' : 'university') };
				return evidence.create(reviewer,scope,[{ studentNumber:studentId,groupKey:group.key,reason:'Synthetic official evidence',
					policyProof:{ ruleKey,packageDigest:receipt.packageDigest,populationRef:receipt.populationRef,lane:'reviewed_activity',
						eligible:true,unit:{ kind:'occurrence',occurrenceKind:group.occurrenceKind,
							occurrenceRef:group.occurrenceKind === 'activity' ? scope.activityId : 'd4-verified-event' },
						facts,
						source:{ kind:'manager_review',evidenceId:'d4-evidence',revision:'1' } } }]);
			};
			for (const key of excluded) {
				const blocked = await draft(key);
				assert.equal(blocked.items[0].disposition,'invalid',key);
				assert.equal((await evidence.get(reviewer,blocked.previewId)).items[0].disposition,'invalid',key);
				const repaired = await evidence.repair(reviewer,blocked.previewId,blocked.revision,new Map(),new Set());
				assert.equal(repaired.revision,blocked.revision+1);
				assert.equal(repaired.items[0].disposition,'invalid',key);
				await assert.rejects(evidence.confirm(reviewer,repaired.previewId,repaired.revision,repaired.previewId,['1'],true),
					{ code:'INVALID_EVIDENCE_REVIEW' });
				await evidence.cancel(reviewer,repaired.previewId,repaired.revision);
			}
			const firstRound = await draft('1.6.first-round');
			assert.equal(firstRound.items[0].disposition,'ready');
			const committed = await evidence.confirm(reviewer,firstRound.previewId,firstRound.revision,firstRound.previewId,['1'],true);
			assert.equal(committed.items[0].record.rawPoints,'5');
		});

		function c4Requests(nonActivityAppealApproval?:NonActivityAppealApproval) {
			const key = 'c4-fixture-signing';
			const facultyId = 'SEED-FAC-IT';
			const authority = new FacultyAuthority('1');
			const recognition = new RecognitionApproval(undefined,key,async () => true);
			let scoring = true;
			const activity = new ActivityAppealApproval(async (client,manager,scope) =>
				scoring ? authority.scoreActivityAppeal(client,manager,scope) : 'denied',key);
			const routeInitial = async (client:PoolClient,head:ManagedRequest) => {
				await addRequestAssignment(client,head.id,reviewer,head.activityId ? { kind:'activity',id:head.activityId } :
					{ kind:'faculty',id:facultyId },'c4_fixture');
				return advanceRequest(client,head,'pending_review');
			};
			const workflow = new RequestWorkflowService(runtimePool,{
				routeInitial,bindScoringScope:bindRequestScoringScope,activityAppealApproval:activity,recognitionApproval:recognition,nonActivityAppealApproval,
				authorizeFiling:async (_client,_student,input) => input.subject,authorizeEdit:async () => {},
				reviewScope:async () => 'allowed',prepareReview:async () => { throw new Error('Fixture opens via the stored head'); },
			});
			const windows = new FacultyAppealWindowService(runtimePool,{ currentFaculty:async () => facultyId,
				semesterFaculty:async () => null,options:async () => null,manage:async () => 'denied' });
			const filing = new AppealFilingService(runtimePool,windows,{ activityResult:readActivityAppealResult,
				semesters:async () => null,subjects:async () => null },key,routeInitial);
			const custody = new RequestEvidenceService(runtimePool,undefined,true);
			const attachment = async (studentId:string,draftKey:string) => (await custody.stage(studentId,{ operation:'create',draftKey },
				'upload-'+draftKey,{ fileName:'proof.pdf',declaredMime:'application/pdf',bytes:Buffer.from('%PDF-1.7\n%%EOF') })).original.handle;
			const open = async (id:string) => {
				const filed = await readManagedRequest(db,id);
				assert.ok(filed);
				const head = await advanceRequest(db,filed,'under_review');
				const assignment = await currentRequestAssignment(db,head.id);
				assert.ok(assignment);
				const { rows:[{ evidence }] } = await db.query<{ evidence:string }>(`SELECT evidence_id::text AS evidence
					FROM "ManagedRequestRevisionEvidence" WHERE request_id=$1 AND revision=$2`,[head.id,head.revision]);
				return { head,assignment,evidence,id };
			};
			const act = (request:Awaited<ReturnType<typeof open>>,requestKey:string,action:RequestAction) =>
				workflow.act(reviewer,request.id,requestKey,request.head.version,action);
			return { workflow,filing,recognition,activity,attachment,open,act,routeInitial,disableScoring:() => { scoring=false; },
				enableScoring:() => { scoring=true; } };
		}

		if (d1) await isolated('D1 5.3 persists one Recognition award per verified occurrence', async () => {
			const student = 'd1-external-achievement';
			const ruleKey = '5.3.team-or-award';
			const scope = await seedOfficialActivity('D1-REFERENCE-ACTIVITY',[student],'3.1.university-or-higher');
			const fixture = c4Requests();
			const { rows:[category] } = await db.query<{ id:string }>('SELECT category_id AS id FROM "Activity" WHERE activity_id=$1',[scope.activityId]);
			const file = async (draftKey:string) => {
				const filed = await fixture.workflow.file(student,draftKey,{ draftKey,semesterId:Number(semesterId),contextToken:'fixture',
					subject:{ kind:'external_recognition',category:category.id,subject:'External city-level contest' },
					description:'Verified qualifying team membership',handles:[await fixture.attachment(student,draftKey)] });
				return fixture.open(filed.original.requestId);
			};
			const review = async (request:Awaited<ReturnType<typeof file>>, sourceReference:string) => {
				const command:Omit<RecognitionCommand,'decisionToken'> = { kind:'approve',recognition:true,
					rule:{ policyKey:receipt.policyKey,ruleKey },evidenceIds:[request.evidence],verificationBasis:'Verified competition team membership',
					entitlementBasis:'Independent city-level academic contest',ruleSelectionBasis:'Qualifying team membership',
					occurrenceVerification:{ occurredAt:request.head.submittedAt.toISOString(),sourceReference,verificationBasis:'Verified issuer' },
					recognitionProof:{ evidenceId:request.evidence,externalSubjectVerified:true,eligible:true,facts:{} } };
				const preview = await requestPreview(request,client => fixture.recognition.preview(client,request.head,request.assignment,command),true);
				assert.equal(preview.points,15);
				return { ...command,decisionToken:preview.decisionToken };
			};
			const first = await file('d1-first');
			const command = await review(first,'City academic contest: first edition');
			const approved = await fixture.act(first,'d1-approve-first',command);
			assert.equal(approved.current.status,'approved');
			assert.deepEqual((await fixture.act(first,'d1-approve-first',command)).original,approved.original);
			const repeat = await file('d1-repeat');
			await assert.rejects(review(repeat,'CITY academic contest: first edition'),{ code:'ENTITLEMENT_CONFLICT' });
			const independent = await file('d1-independent');
			assert.equal((await fixture.act(independent,'d1-approve-independent',
				await review(independent,'City academic contest: second edition'))).current.status,'approved');
			const { rows } = await db.query(`SELECT e.rule_key AS rule,s.points_awarded::int AS points,e.occurrence_ref AS occurrence,
				s.policy_version_id::text AS "policyVersionId",s.criterion_id::text AS "criterionId",
				d.basis#>>'{policyProof,unit,occurrenceKind}' AS kind,d.basis#>>'{policyProof,unit,occurrenceRef}' AS proof
				FROM "RecognitionEntitlement" e JOIN "TrainingScore" s USING (score_id)
				JOIN "ManagedRequestDecision" d ON d.effect_ref='recognition:'||s.recognition_id::text
				WHERE e.student_id=$1 ORDER BY s.score_id`,[student]);
			assert.equal(rows.length,2);
			const projection = projections.find(item => item.ruleKey === ruleKey);
			assert.ok(projection);
			assert.ok(rows.every(row => row.policyVersionId === projection.policyVersionId && row.criterionId === projection.criterionId));
			assert.ok(rows.every(row => row.rule === ruleKey && row.points === 15 && row.kind === 'reviewed_occurrence' && row.proof === row.occurrence));
			assert.notEqual(rows[0].occurrence,rows[1].occurrence);
			await db.query('RESET SESSION AUTHORIZATION');
			await db.query(`INSERT INTO "UserPermission"(user_id,permission_id,granted_by_user_id)
				SELECT $1,permission_id,$2 FROM "Permission" WHERE code='score.read_own' ON CONFLICT DO NOTHING`,[student,actor]);
			await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
			const reader = new OwnedTrainingPolicyScoreService(runtimePool,undefined,undefined,async (_db,owner,term) =>
				owner === student && term === semesterId ? 'standard-full-time' : null);
			const score = await reader.read(student,semesterId);
			assert.deepEqual([score.summary.status,score.summary.total,score.summary.provisionalTotal],['incomplete',null,30]);
			assert.deepEqual(score.items.map(item => [item.ruleKey,item.rawPoints,item.source]),
				Array.from({ length:2 },() => [ruleKey,'15','approved_recognition']));
			assert.equal(new Set(score.items.map(item => item.contributionId)).size,2);
		});
		if (r6c) await isolated('R6C 2.2 designated survey confirms one semester entitlement and supports exact Activity Appeal', async () => {
			const students = ['r6c-feedback-zero','r6c-feedback-award','r6c-feedback-program'];
			const ruleKey = '2.2.course-feedback';
			const scope = await seedOfficialActivity('R6C-FEEDBACK',students,ruleKey,'participation_only',false,d3b);
			await db.query('SAVEPOINT duplicate_survey');
			try { await assert.rejects(seedOfficialActivity('R6C-FEEDBACK-DUP',[],ruleKey),{ code:'23505' }); }
			finally { await db.query('ROLLBACK TO SAVEPOINT duplicate_survey; RELEASE SAVEPOINT duplicate_survey'); }
			await db.query('RESET SESSION AUTHORIZATION');
			await db.query(`INSERT INTO "FacultyAppealWindow"(faculty_id,scoring_semester_id,opens_at,closes_at,updated_by_user_id)
				VALUES ('SEED-FAC-IT',$1,now()-interval '1 day',now()+interval '1 day',$2)`,[semesterId,reviewer]);
			await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
			const fixture = c4Requests();
			const evidence = new TrainingEvidenceReviewService(runtimePool,reviewedEvidencePublication());
			const verification = new ParticipationVerificationService(runtimePool,'approved_binding',normalActivityEligibility);
			const prove = async (studentNumber:string,completed:number,program?:boolean,recordId?:string) => {
				const policyProof:PolicyProofInput = { ruleKey,lane:'base_activity',populationRef:receipt.populationRef,packageDigest:receipt.packageDigest,
					unit:{ kind:'semester' },eligible:true,source:{ kind:'manager_review',evidenceId:studentNumber,revision:recordId ? '2' : '1' },
					facts:{ 'academic.registeredCourses':verified(6),'academic.completedCourseFeedback':verified(completed),
						'academic.finalYear':verified(studentNumber===students[2]),...(program !== undefined && { 'academic.programFeedbackCompleted':verified(program) }) } };
				const draft = await evidence.create(reviewer,scope,[{ studentNumber,groupKey:'2.2',reason:'Verified course and program feedback',policyProof,
					...(recordId && { action:'correct',recordId,expectedRevision:1 }) }],'base_activity');
				assert.equal(draft.items[0].disposition,'ready');
				return (await evidence.confirm(reviewer,draft.previewId,draft.revision,draft.previewId,['1'],true)).items[0].record.recordId;
			};
			const zero = await prove(students[0],3);
			await prove(students[1],4);
			const program = await prove(students[2],4,false);
			const first = await activityPreview(scope.activityId);
			assert.deepEqual(first.scoring?.decisions.map(row => [row.studentId,row.state,row.points]),[
				[students[1],'effective',5],[students[2],'ineligible',null],[students[0],'effective',0],
			]);
			const initial = await verification.confirm(reviewer,scope.activityId,first.etag,true);
			assert.deepEqual(await verification.confirm(reviewer,scope.activityId,first.etag,true),initial);
			await bindF7ScoringSubjects(db,[students[0]],'staff_scoring',reviewer);
			const contribution = await readResolvedDeclarativeContributions(db,students[0],semesterId,receipt.populationRef);
			assert.equal(contribution.kind,'resolved');
			assert.deepEqual(contribution.resolution.outcomes.map(row=>row.points),[0]);
			const file = async (studentId:string,eligibility:'ELIGIBLE'|'APPROVAL_BLOCKED') => {
				const options=await fixture.filing.options(studentId,'activity_score_appeal',{ activityId:scope.activityId });
				assert.equal(options.activities?.[0].eligibilityCode,eligibility);
				const filed = await fixture.filing.submit(studentId,'feedback','activity_score_appeal',{ activityId:scope.activityId,
					contextToken:options.contextToken,draftKey:'feedback',description:'Course feedback credit missing',
					uploadHandles:[await fixture.attachment(studentId,'feedback')] });
				return fixture.open(filed.current.requestId);
			};
			const zeroOptions = await fixture.filing.options(students[0],'activity_score_appeal',{ activityId:scope.activityId });
			assert.equal(zeroOptions.activities?.[0].eligibilityCode,'BASE_AWARD_PRESENT');
			const appealed = await file(students[2],'APPROVAL_BLOCKED');
			const compare = async (request:Awaited<ReturnType<typeof file>>) =>
				requestPreview(request,client => fixture.activity.review(client,request.head,request.assignment));
			assert.equal((await compare(appealed)).decisionToken,undefined);
			await prove(students[0],4,undefined,zero);
			const native = await file(students[0],'ELIGIBLE');
			const formerlyMissing = await compare(native);
			assert.ok(formerlyMissing.decisionToken);
			await verification.confirm(reviewer,scope.activityId,(await activityPreview(scope.activityId)).etag,true);
			await assert.rejects(fixture.act(native,'stale',{ kind:'approve',decisionToken:formerlyMissing.decisionToken,
				evidenceIds:[native.evidence],verificationBasis:'Matched current survey' }),{ status:412 });
			const reflected=await compare(native);
			assert.ok(reflected.decisionToken && reflected.relatedResultRef);
			assert.equal((await fixture.act(native,'reflect',{ kind:'already_reflected',decisionToken:reflected.decisionToken,relatedResultRef:reflected.relatedResultRef,
				evidenceIds:[native.evidence],verificationBasis:'Matched current survey',reason:'Already awarded' })).current.status,'rejected');
			await prove(students[2],4,true,program);
			const missing=await compare(appealed);
			assert.ok(missing.decisionToken);
			const action={ kind:'approve' as const,decisionToken:missing.decisionToken,evidenceIds:[appealed.evidence],verificationBasis:'Matched verified program feedback' };
			const approved=await fixture.act(appealed,'approve',action);
			assert.equal(approved.current.status,'approved');
			assert.deepEqual((await fixture.act(appealed,'approve',action)).original,approved.original);
			const claims=await db.query('SELECT FROM "ActivityScoreAwardClaim" WHERE activity_id=$1',[scope.activityId]);
			assert.equal(claims.rowCount,3);
		});

		if (c4) await isolated('C4 Activity Appeal is fileable when published ineligible, and uses one exact claim in both writer orders', async () => {
			const [nativeFirst,appealFirst] = ['c4-native-first','c4-appeal-first'];
			const ruleKey = '4.2.blood-donation';
			const scope = await seedOfficialActivity('C4-APPEAL',[nativeFirst,appealFirst],ruleKey);
			await db.query('RESET SESSION AUTHORIZATION');
			await db.query(`INSERT INTO "FacultyAppealWindow"(faculty_id,scoring_semester_id,opens_at,closes_at,updated_by_user_id)
				VALUES ('SEED-FAC-IT',$1,now()-interval '1 day',now()+interval '1 day',$2)`,[semesterId,reviewer]);
			await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
			const fixture = c4Requests();
			const evidence = new TrainingEvidenceReviewService(runtimePool,reviewedEvidencePublication());
			const verification = new ParticipationVerificationService(runtimePool,'approved_binding',normalActivityEligibility);
			const prove = async (studentNumber:string,eligible:boolean,recordId?:string) => {
				const policyProof:PolicyProofInput = { ruleKey,lane:'base_activity',populationRef:receipt.populationRef,packageDigest:receipt.packageDigest,
					unit:{ kind:'occurrence',occurrenceKind:'donation',occurrenceRef:scope.activityId },eligible:true,
					source:{ kind:'manager_review',evidenceId:studentNumber,revision:recordId ? '2' : '1' },
					facts:{ 'donation.successful':verified(eligible),'donation.certificateVerified':verified(eligible) } };
				const draft = await evidence.create(reviewer,scope,[{ studentNumber,groupKey:'4.2',reason:'Checked actual certificate',policyProof,
					...(recordId && { action:'correct',recordId,expectedRevision:1 }) }],'base_activity');
				const confirmed = await evidence.confirm(reviewer,draft.previewId,draft.revision,draft.previewId,['1'],true);
				return confirmed.items[0].record.recordId;
			};
			const confirm = async () => verification.confirm(reviewer,scope.activityId,(await activityPreview(scope.activityId)).etag,true);
			const nativeRecord = await prove(nativeFirst,false);
			const appealRecord = await prove(appealFirst,false);
			await confirm();
			const file = async (studentId:string) => {
				const options = await fixture.filing.options(studentId,'activity_score_appeal',{ activityId:scope.activityId });
				assert.equal(options.activities?.[0].eligibilityCode,'APPROVAL_BLOCKED');
				assert.ok(options.contextToken);
				const filed = await fixture.filing.submit(studentId,'file-appeal','activity_score_appeal',{ activityId:scope.activityId,
					contextToken:options.contextToken,draftKey:'appeal',description:'Ordinary Base credit missing',
					uploadHandles:[await fixture.attachment(studentId,'appeal')] });
				return fixture.open(filed.original.requestId);
			};
			const native = await file(nativeFirst);
			const appeal = await file(appealFirst);
			const compare = async (request:typeof native) =>
				requestPreview(request,client => fixture.activity.review(client,request.head,request.assignment));
			assert.equal((await compare(appeal)).decisionToken,undefined);
			await prove(nativeFirst,true,nativeRecord);
			const formerlyMissing = await compare(native);
			assert.ok(formerlyMissing.decisionToken);
			await confirm();
			await assert.rejects(fixture.act(native,'old-proof',{ kind:'approve',evidenceIds:[native.evidence],
				decisionToken:formerlyMissing.decisionToken,verificationBasis:'Verified source' }),{ status:412 });
			const recorded = await compare(native);
			assert.ok(recorded.decisionToken && recorded.relatedResultRef);
			const reflected = await fixture.act(native,'reflect',{ kind:'already_reflected',decisionToken:recorded.decisionToken,
				relatedResultRef:recorded.relatedResultRef,evidenceIds:[native.evidence],reason:'Current Base award matches',verificationBasis:'Verified source' });
			assert.equal(reflected.current.status,'rejected');
			await prove(appealFirst,true,appealRecord);
			const missing = await compare(appeal);
			assert.ok(missing.decisionToken);
			const approval = { kind:'approve' as const,decisionToken:missing.decisionToken,evidenceIds:[appeal.evidence],verificationBasis:'Verified source' };
			fixture.disableScoring();
			await assert.rejects(fixture.act(appeal,'approve-appeal',approval),{ status:412 });
			fixture.enableScoring();
			const approved = await fixture.act(appeal,'approve-appeal',approval);
			assert.equal(approved.current.status,'approved');
			assert.deepEqual((await fixture.act(appeal,'approve-appeal',approval)).original,approved.original);
			const claims = () => db.query(`SELECT student_id,origin,score_id::text,appeal_id::text FROM "ActivityScoreAwardClaim"
				WHERE activity_id=$1 ORDER BY student_id`,[scope.activityId]).then(result => result.rows);
			const before = await claims();
			assert.deepEqual(before.map(row => row.origin),['internal_appeal','participation']);
			await confirm();
			assert.deepEqual(await claims(),before);
			const { rows } = await db.query(`SELECT disposition,effect_ref FROM "ManagedRequestDecision"
				WHERE request_id=ANY($1::bigint[]) ORDER BY request_id`,[[native.head.id,appeal.head.id]]);
			assert.deepEqual(rows,[{ disposition:'already_reflected',effect_ref:null },{ disposition:'approved',effect_ref:'activity-base:'+before[0].score_id }]);
		});

		if (c4) await isolated('C4 Recognition requires explicit proof, arbitrates native overlap, rolls back and replays exactly', async () => {
			const [nativeFirst,recognitionFirst] = ['c4-rec-native-first','c4-rec-recognition-first'];
			const ruleKey = '3.1.university-or-higher';
			const scope = await seedOfficialActivity('C4-COMPETITION',[nativeFirst,recognitionFirst],ruleKey);
			const fixture = c4Requests();
			const verification = new ParticipationVerificationService(runtimePool,'approved_binding',normalActivityEligibility);
			const evidence = new TrainingEvidenceReviewService(runtimePool,reviewedEvidencePublication());
			const facts = { 'competition.qualifyingType':verified(true),'event.organizingLevel':verified('university' as const) };
			const stage = async (studentNumber:string) => {
				const draft = await evidence.create(reviewer,scope,[{ studentNumber,groupKey:'3.1',reason:'Official event verified',
					policyProof:{ ruleKey,lane:'base_activity',populationRef:receipt.populationRef,packageDigest:receipt.packageDigest,eligible:true,
						unit:{ kind:'occurrence',occurrenceKind:'competition',occurrenceRef:'fixture-competition' },
						source:{ kind:'manager_review',evidenceId:studentNumber,revision:'1' },facts:{ ...facts,'competition.firstRoundCompleted':verified(true) } } }],
				'base_activity');
				await evidence.confirm(reviewer,draft.previewId,draft.revision,draft.previewId,['1'],true);
			};
			const { rows:[category] } = await db.query<{ id:string }>('SELECT category_id AS id FROM "Activity" WHERE activity_id=$1',[scope.activityId]);
			const file = async (studentId:string,draftKey:string,subject='External contest') => {
				const filed = await fixture.workflow.file(studentId,draftKey,{ draftKey,semesterId:Number(semesterId),contextToken:'fixture',
					subject:{ kind:'external_recognition',category:category.id,subject },description:'Documented external occurrence',
					handles:[await fixture.attachment(studentId,draftKey)] });
				return fixture.open(filed.original.requestId);
			};
			const review = async (request:Awaited<ReturnType<typeof file>>,ref='existing:fixture-competition',
				firstRoundCompleted?:boolean,includeProof=true) => {
				const command:Omit<RecognitionCommand,'decisionToken'> = { kind:'approve',recognition:true,
					rule:{ policyKey:receipt.policyKey,ruleKey },evidenceIds:[request.evidence],verificationBasis:'Verified source',
					entitlementBasis:'Independent eligible occurrence',ruleSelectionBasis:'Qualified competition',
					occurrenceVerification:{ occurredAt:request.head.submittedAt.toISOString(),sourceReference:ref,verificationBasis:'Verified issuer',firstRoundCompleted },
					recognitionProof:includeProof ? { evidenceId:request.evidence,externalSubjectVerified:true,eligible:true,facts } : undefined };
				const proof = await requestPreview(request,client => fixture.recognition.preview(client,request.head,request.assignment,command),true);
				assert.equal(proof.points,10);
				return { ...command,decisionToken:proof.decisionToken };
			};
			const internal = await file(recognitionFirst,'internal',scope.activityId);
			await assert.rejects(review(internal,'fixture issuer internal',true),{ status:409 });
			const recognized = await file(recognitionFirst,'recognize');
			await assert.rejects(review(recognized,undefined,true,false),{ code:'VALIDATION_FAILED' });
			await assert.rejects(review(recognized),{ code:'ENTITLEMENT_CONFLICT' });
			const command = await review(recognized,undefined,true);
			const counts = async () => (await db.query(`SELECT
				(SELECT count(*) FROM "RecognitionEntitlement" WHERE student_id=$2) AS entitlements,
				(SELECT count(*) FROM "ManagedRequestDecision" WHERE request_id=$1) AS decisions,
				(SELECT count(*) FROM "RequestReplayReceipt" WHERE request_id=$1) AS replay,
				(SELECT count(*) FROM "RequestNoticeCorrelation" WHERE request_id=$1) AS notices,
				(SELECT status FROM "ManagedRequest" WHERE request_id=$1) AS status`,[recognized.head.id,recognitionFirst])).rows[0];
			await db.query(`RESET SESSION AUTHORIZATION;
				CREATE FUNCTION pg_temp.c4_corrupt_request_audit() RETURNS trigger LANGUAGE plpgsql AS $fixture$
				BEGIN
					IF NEW.action='request.approve' AND current_setting('myhcmus.c4_fault',true)='on' THEN
						NEW.after_values := NEW.after_values - 'effectRef';
					END IF;
					RETURN NEW;
				END $fixture$;
				CREATE TRIGGER c4_corrupt_request_audit BEFORE INSERT ON "AuditLog"
					FOR EACH ROW EXECUTE FUNCTION pg_temp.c4_corrupt_request_audit();
				SET LOCAL SESSION AUTHORIZATION app_runtime; SET LOCAL myhcmus.c4_fault='on'`);
			const before = await counts();
			await assert.rejects(fixture.act(recognized,'recognize',command),{ code:'23514' });
			assert.deepEqual(await counts(),before);
			await db.query("SET LOCAL myhcmus.c4_fault='off'");
			const approved = await fixture.act(recognized,'recognize',command);
			assert.equal(approved.current.status,'approved');
			assert.deepEqual((await fixture.act(recognized,'recognize',command)).original,approved.original);
			const duplicate = await file(recognitionFirst,'duplicate');
			await assert.rejects(review(duplicate,undefined,true),{ code:'ENTITLEMENT_CONFLICT' });
			const independent = await file(recognitionFirst,'independent');
			const separate = await review(independent,'another issuer and event',true);
			assert.equal((await fixture.act(independent,'independent',separate)).current.status,'approved');
			await stage(recognitionFirst);
			await stage(nativeFirst);
			await verification.confirm(reviewer,scope.activityId,(await activityPreview(scope.activityId)).etag,true);
			const claims = await db.query('SELECT student_id FROM "ActivityScoreAwardClaim" WHERE activity_id=$1',[scope.activityId]);
			assert.deepEqual(claims.rows,[{ student_id:nativeFirst }]);
			const native = await file(nativeFirst,'overlap');
			await assert.rejects(review(native,undefined,true),{ code:'ENTITLEMENT_CONFLICT' });
		});

		if (c5) await isolated('C5 Non-Activity Appeal and UC-22 share one effective revision and preserve historical decisions', async () => {
			const students = ['c5-direct-first','c5-appeal-first'];
			const facultyId = 'SEED-FAC-IT';
			const group = '5.1';
			const initialRule = '5.1.national-medal', correctedRule = '5.1.international-medal';
			const source = 'fixture federation and prize 2026';
			const occurrenceRef = reviewedOccurrenceRef(source)!;
			await db.query('RESET SESSION AUTHORIZATION');
			await db.query(`INSERT INTO "User"(user_id,email,password_hash,full_name,is_active,must_change_password)
				SELECT id,id||'@example.invalid','unused',id,true,false FROM unnest($1::text[]) id`,[students]);
			await db.query(`INSERT INTO "Student"(user_id,faculty_id,enrollment_year)
				SELECT id,$2,2026 FROM unnest($1::text[]) id`,[students,facultyId]);
			await db.query(`INSERT INTO "UserRole"(user_id,role_id,granted_by_user_id)
				SELECT id,role_id,$2 FROM unnest($1::text[]) id CROSS JOIN "Role" WHERE code='student'`,[students,actor]);
			await db.query(`INSERT INTO "UserPermission"(user_id,permission_id,granted_by_user_id)
				SELECT $1,permission_id,$2 FROM "Permission" WHERE code IN ('appeal.review','score.submit') ON CONFLICT DO NOTHING`,[reviewer,actor]);
			await db.query(`INSERT INTO "UserPermission"(user_id,permission_id,granted_by_user_id)
				SELECT id,permission_id,$2 FROM unnest($1::text[]) id CROSS JOIN "Permission"
				WHERE code IN ('appeal.submit','score.read_own') ON CONFLICT DO NOTHING`,[students,actor]);
			await db.query(`INSERT INTO "ManagerFaculty"(manager_user_id,faculty_id,assigned_by_user_id,source_ref)
				VALUES ($1,$2,$3,'r6c followup') ON CONFLICT DO NOTHING`,[reviewer,facultyId,actor]);
			await db.query(`INSERT INTO "StudentSemesterFaculty"(student_user_id,semester_id,faculty_id,source_ref,certified_by_user_id)
				SELECT id,$2,$3,'r6c followup',$4 FROM unnest($1::text[]) id`,[students,semesterId,facultyId,actor]);
			await db.query(`INSERT INTO "FacultyAppealWindow"(faculty_id,scoring_semester_id,opens_at,closes_at,updated_by_user_id)
				VALUES ($1,$2,now()-interval '1 day',now()+interval '1 day',$3)`,[facultyId,semesterId,reviewer]);
			await db.query('SET LOCAL SESSION AUTHORIZATION app_runtime');
			assert.deepEqual((await db.query(`SELECT current_user AS role, session_user AS login,
				row_security_active('"TrainingEvidenceState"'::regclass) AS scoped`)).rows[0],
			{ role:'app_runtime',login:'app_runtime',scoped:true });
			let assigned = true;
			const faculty = async () => ({ assigned,revision:'fixture-c5',semesterFacts:new Map(students.map(id => [id,{ facultyId,revision:1 }])) });
			const publisher = { ...reviewedEvidencePublication(),faculty };
			const lifecycle = new TrainingEvidenceLifecycle(runtimePool,publisher);
			const scope = { kind:'faculty' as const,facultyId,semesterId };
			const proofDate = new Date().toISOString();
			const facts = (ruleKey:string) => ({ 'competition.prizeLevel':verified('gold' as const),
				'event.organizingLevel':verified(ruleKey === initialRule ? 'national' as const : 'international' as const) });
			const proofInput = (studentId:string,ruleKey:string,revision:number):PolicyProofInput => ({ ruleKey,lane:'non_activity',
				packageDigest:receipt.packageDigest,populationRef:receipt.populationRef,eligible:true,occurredAt:proofDate,
				unit:{ kind:'occurrence',occurrenceKind:'prize',occurrenceRef },facts:facts(ruleKey),
				source:{ kind:'manager_review',evidenceId:studentId,revision:String(revision) } });
			const direct = async (studentId:string,ruleKey:string,expectedRevision=0,operation:'correct'|'revoke'='correct') => {
				const base = { studentId,group,occurrenceRef,rowId:'1',inputRows:[1],reason:'Verified official prize record',expectedRevision,
					policyProofInput:proofInput(studentId,ruleKey,expectedRevision+1) };
				const preview = await lifecycle.createReview(reviewer,scope,[operation === 'revoke' ? { ...base,operation } :
					{ ...base,operation:expectedRevision ? 'correct' : 'confirm',entry:{ kind:'rule',ruleKey } }]);
				if (studentId === students[0] && expectedRevision === 0) {
					const insertState = (client:PoolClient,ref:string) => client.query(`
						INSERT INTO "TrainingEvidenceState"
							(record_id,student_user_id,semester_id,policy_key,interpretation_revision,group_key,occurrence_ref,current_revision)
						VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,$6,1)`,
					[studentId,semesterId,receipt.policyKey,receipt.evaluator,group,ref]);
					await assert.rejects(withTransaction(runtimePool,client => insertState(client,occurrenceRef)),{ code:'42501' });
					await assert.rejects(withTransaction(runtimePool,async client => {
						await bindF7ScoringSubjects(client,[studentId],'staff_scoring',reviewer);
						await insertState(client,'unreviewed-occurrence');
					}),{ code:'42501' });
				}
				return lifecycle.confirm(reviewer,{ reviewId:preview.reviewId,revision:1,rowIds:['1'],
					confirmationKey:preview.reviewId,acknowledgeChanges:true });
			};
			const approval = new NonActivityAppealApproval(runtimePool,{ ...publisher,subject:async (client,input) => {
				if (input.subjectRef === 'assessment:1.2' || input.subjectRef === 'assessment-context') {
					return { facultyId,group:input.subjectRef === 'assessment:1.2' ? '1.2' : 'assessment-context',revision:'fixture-c5-assessment',
						ruleKeys:['1.2.gpa-5','1.2.gpa-6.5','1.2.gpa-8','1.2.gpa-9'] };
				}
				const current = (await readTrainingEvidenceForStudents(client,input.semesterId,[input.studentId]))
					.find(item => input.subjectRef === `occurrence:${item.recordId}`);
				if (!current && input.subjectRef !== 'achievement:'+group) return null;
				return { facultyId,group,ruleKeys:[initialRule,correctedRule],revision:'fixture-c5-subject',
					occurrenceRef:current?.occurrenceRef ?? undefined,newOccurrence:!current };
			} },'fixture-c5-signing');
			const fixture = c4Requests(approval);
			const windows = new FacultyAppealWindowService(runtimePool,{ currentFaculty:async () => null,semesterFaculty:async () => facultyId,
				options:async () => null,manage:async () => 'denied' });
			const filing = new AppealFilingService(runtimePool,windows,{ activityResult:async () => null,
				semesters:async () => [{ id:semesterId,label:'Fixture term' }],subjects:async (client,student,term) => {
					if (!await bindPrivateScoringScope(client,{ operation:'student_subject',actor:student,student,semester:term })) return null;
					return readNonActivityAppealSubjects(client,student,term,false);
				} },'fixture-c5-filing',fixture.routeInitial);
			let filingNumber = 0;
			const file = async (studentId:string,claim:'missing'|'incorrect'|'revoke',recordId?:string,subjectOverride?:string) => {
				const subject = subjectOverride ?? (recordId ? `occurrence:${recordId}` : `achievement:${group}`);
				const options = await filing.options(studentId,'non_activity_score_appeal',{ semesterId,policySubjectRef:subject });
				assert.equal(options.selectedRecord?.state,claim === 'missing' ? 'missing' : 'recorded');
				assert.ok(options.contextToken);
				const draftKey = `c5-${++filingNumber}`;
				const payload = { semesterId,policySubjectRef:subject,claim,draftKey,description:'Check official prize',
					contextToken:options.contextToken,uploadHandles:[await fixture.attachment(studentId,draftKey)] };
				const request = await filing.submit(studentId,draftKey,'non_activity_score_appeal',payload);
				return fixture.open(request.current.requestId);
			};
			const preview = async (request:Awaited<ReturnType<typeof file>>,ruleKey:string,correct=false) => {
				const command:NonActivityProofReview = { evidenceIds:[request.evidence],verificationBasis:'Verified award facts',
					recordChange:{ operation:correct ? 'correct' : 'record_missing',value:{ kind:'rule',rule:{ policyKey:receipt.policyKey,ruleKey } },
						occurrenceBasis:'Verified federation and edition',occurrenceReference:correct ? undefined : source,
						policyProof:{ evidenceId:request.evidence,eligible:true,occurredAt:proofDate,facts:facts(ruleKey) } } };
				return { command,result:await requestPreview(request,client => approval.preview(client,request.head,request.assignment,command),true) };
			};
			const read = new OwnedTrainingPolicyScoreService(runtimePool,undefined,undefined,async (_client,student,term) =>
				students.includes(student) && term === semesterId ? receipt.populationRef : null);
			const effective = async (studentId:string) => (await read.contributions(studentId,semesterId)).items;

			const reflectedRequest = await file(students[0],'missing');
			const directEffect = (await direct(students[0],initialRule)).rows[0];
			const reflected = await preview(reflectedRequest,initialRule);
			assert.ok(reflected.result.relatedResultRef);
			const rejected = await fixture.act(reflectedRequest,'reflected',{ ...reflected.command,kind:'already_reflected',
				decisionToken:reflected.result.decisionToken,reason:'The exact direct award is effective',relatedResultRef:reflected.result.relatedResultRef });
			assert.equal(rejected.current.status,'rejected');
			assert.deepEqual((await effective(students[0])).map(item => [item.effectivePoints,item.source]),[['15','non_activity']]);
			assert.equal((await db.query('SELECT FROM "TrainingEvidenceEvent" WHERE record_id=$1',[directEffect.recordId])).rowCount,1);

			const filed = await file(students[1],'missing');
			const selected = await preview(filed,initialRule);
			assert.equal(selected.result.relatedResultRef,undefined);
			const command = { ...selected.command,kind:'approve' as const,decisionToken:selected.result.decisionToken };
			assigned = false;
			await assert.rejects(fixture.act(filed,'approve',command),{ status:412 });
			assigned = true;
			await db.query(`RESET SESSION AUTHORIZATION;
				CREATE FUNCTION pg_temp.c5_corrupt_request_audit() RETURNS trigger LANGUAGE plpgsql AS $fixture$
				BEGIN
					IF NEW.action='request.approve' AND current_setting('myhcmus.c5_fault',true)='on' THEN
						NEW.after_values := NEW.after_values - 'effectRef';
					END IF;
					RETURN NEW;
				END $fixture$;
				CREATE TRIGGER c5_corrupt_request_audit BEFORE INSERT ON "AuditLog"
					FOR EACH ROW EXECUTE FUNCTION pg_temp.c5_corrupt_request_audit();
				SET LOCAL SESSION AUTHORIZATION app_runtime; SET LOCAL myhcmus.c5_fault='on'`);
			const counts = () => withTransaction(runtimePool,async client => {
				await bindF7ScoringSubjects(client,[students[1]],'staff_scoring',reviewer);
				return (await client.query(`SELECT
					(SELECT count(*) FROM "TrainingEvidenceState" WHERE student_user_id=$2) AS evidence,
					(SELECT count(*) FROM "TrainingEvidenceEvent" e JOIN "TrainingEvidenceState" s USING (record_id) WHERE s.student_user_id=$2) AS events,
					(SELECT count(*) FROM "TrainingPolicyEvidence" WHERE student_user_id=$2) AS numeric,
					(SELECT count(*) FROM "AuditLog" WHERE entity_type='ManagedRequest' AND entity_id=($1::bigint)::text) AS audit,
					(SELECT count(*) FROM "ManagedRequestDecision" WHERE request_id=$1) AS decisions,
					(SELECT count(*) FROM "RequestReplayReceipt" WHERE request_id=$1) AS replays,
					(SELECT count(*) FROM "RequestNoticeCorrelation" WHERE request_id=$1) AS notices,
					(SELECT status FROM "ManagedRequest" WHERE request_id=$1) AS status`,[filed.head.id,students[1]])).rows[0];
			});
			const before = await counts();
			await assert.rejects(fixture.act(filed,'approve',command),{ code:'23514' });
			assert.deepEqual(await counts(),before);
			await db.query("SET LOCAL myhcmus.c5_fault='off'");
			const stored = await fixture.act(filed,'approve',command);
			assert.equal(stored.current.status,'approved');
			assert.deepEqual((await fixture.act(filed,'approve',command)).original,stored.original);
			const decisions = async () => (await db.query(`SELECT effect_ref,basis FROM "ManagedRequestDecision"
				WHERE request_id IN (SELECT request_id FROM "ManagedRequest" WHERE owner_id=$1) ORDER BY request_id`,[students[1]])).rows;
			const [firstDecision] = await decisions();
			const recordId = firstDecision.basis.after.recordId;
			assert.equal((await effective(students[1]))[0]?.contributionId,requestContributionRef('non_activity_score_appeal',firstDecision.effect_ref));
			assert.equal((await effective(students[1]))[0]?.source,'approved_appeal');
			await assert.rejects(direct(students[1],initialRule),{ code:'EVIDENCE_CONFLICT' });
			const correction = await file(students[1],'incorrect',recordId);
			const revised = await preview(correction,correctedRule,true);
			assert.equal(revised.result.points,20);
			assert.equal((await fixture.act(correction,'correct',{ ...revised.command,kind:'approve',decisionToken:revised.result.decisionToken })).current.status,'approved');
			const immutable = await decisions();
			assert.deepEqual(immutable[0],firstDecision);
			assert.equal(immutable[1].effect_ref,`training-evidence:${recordId}:2`);
			assert.deepEqual((await effective(students[1])).map(item => [item.effectivePoints,item.source]),[['20','approved_appeal']]);
			const staleRequest = await file(students[1],'incorrect',recordId);
			const formerlyCurrent = await preview(staleRequest,initialRule,true);
			assert.equal((await direct(students[1],initialRule,2)).rows[0].revision,3);
			await assert.rejects(fixture.act(staleRequest,'stale',{ ...formerlyCurrent.command,kind:'approve',
				decisionToken:formerlyCurrent.result.decisionToken }),{ status:412 });
			assert.deepEqual((await effective(students[1])).map(item => [item.effectivePoints,item.source]),[['15','non_activity']]);
			assert.equal((await direct(students[1],initialRule,3,'revoke')).rows[0].revision,4);
			assert.deepEqual(await effective(students[1]),[]);
			assert.deepEqual(await decisions(),immutable);

			const gpaProof:PolicyProofInput = { ruleKey:'1.2.gpa-5',lane:'non_activity',unit:{kind:'semester'},
				populationRef:receipt.populationRef,packageDigest:receipt.packageDigest,eligible:true,
				facts:{ 'academic.gpa':verified('5.5') },source:{ kind:'manager_review',evidenceId:'documented GPA',revision:'1' } };
			const gpaDraft = await lifecycle.createReview(reviewer,scope,[{ rowId:'1',inputRows:[1],studentId:students[1],group:'1.2',
				expectedRevision:0,operation:'confirm',entry:{ kind:'rule',ruleKey:gpaProof.ruleKey },reason:'Verified assessment',policyProofInput:gpaProof }]);
			await lifecycle.confirm(reviewer,{ reviewId:gpaDraft.reviewId,revision:1,confirmationKey:gpaDraft.reviewId,rowIds:['1'] });
			const measured = await file(students[1],'incorrect',undefined,'assessment:1.2');
			async function prepared(request:typeof measured,recordChange:NonActivityProofReview['recordChange']) {
				const command = { evidenceIds:[request.evidence],verificationBasis:'Checked the documented assessment',recordChange };
				const preview = await requestPreview(request,client => approval.preview(client,request.head,request.assignment,command),true);
				return { ...command,kind:'approve' as const,decisionToken:preview.decisionToken,points:preview.points };
			}
			const measuredAction = await prepared(measured,{ operation:'correct',value:{ kind:'rule',rule:{ policyKey:receipt.policyKey,ruleKey:gpaProof.ruleKey } },
				policyProof:{ evidenceId:measured.evidence,eligible:true,facts:{'academic.gpa':verified('8.5')} } });
			const { points:measuredPoints,...measuredCommand } = measuredAction;
			assert.equal(measuredPoints,10);
			assert.equal((await fixture.act(measured,'band',measuredCommand)).current.status,'approved');
			assert.deepEqual((await effective(students[1])).map(item=>[item.ruleKey,item.effectivePoints]),[['1.2.gpa-8','10']]);
			const measureHistory=await decisions();
			const revocation = await file(students[1],'revoke',undefined,'assessment:1.2');
			const { points:revokedPoints,...revokeCommand } = await prepared(revocation,{ operation:'revoke',
				policyProof:{ evidenceId:revocation.evidence,eligible:true,facts:{} } });
			assert.equal(revokedPoints,null);
			await db.query("SET LOCAL myhcmus.c5_fault='on'");
			await assert.rejects(fixture.act(revocation,'revoke',revokeCommand),{ code:'23514' });
			assert.equal((await effective(students[1]))[0]?.effectivePoints,'10');
			await db.query("SET LOCAL myhcmus.c5_fault='off'");
			const revoked = await fixture.act(revocation,'revoke',revokeCommand);
			assert.equal(revoked.current.status,'approved');
			assert.deepEqual((await fixture.act(revocation,'revoke',revokeCommand)).original,revoked.original);
			assert.deepEqual(await effective(students[1]),[]);
			assert.deepEqual((await decisions()).slice(0,measureHistory.length),measureHistory);

			const assessment = new TrainingAssessmentPublisher(runtimePool,faculty);
			const input = { actor:reviewer,studentId:students[1],facultyId,semesterId };
			const initialFacts = { discipline:'none' as const,disability:false,suspended:false,expelled:false,handbookStatus:null };
			assert.equal(await assessment.read(input),null);
			assigned=false;
			await assert.rejects(assessment.publish({ ...input,facts:initialFacts,expectedVerifiedAt:null,reason:'Initial facts' }),{ status:403 });
			assigned=true;
			const initialization = { ...input,facts:initialFacts,expectedVerifiedAt:null,reason:'Initial facts' };
			const context = await assessment.publish(initialization,'assessment-create');
			assert.deepEqual(await assessment.publish(initialization,'assessment-create'),context);
			await assert.rejects(assessment.publish({ ...input,facts:initialFacts,expectedVerifiedAt:null,reason:'Stale expected absence' }),{ status:412 });
			const correctionStatus = await file(students[1],'incorrect',undefined,'assessment-context');
			const factsAfter = { ...initialFacts,handbookStatus:'temporary_leave' as const };
			const { points:statusPoints,...statusCommand } = await prepared(correctionStatus,{ operation:'correct',
				value:{ kind:'assessment_context',facts:factsAfter },policyProof:{ evidenceId:correctionStatus.evidence,eligible:true,facts:{} } });
			assert.equal(statusPoints,null);
			assigned=false;
			await assert.rejects(fixture.act(correctionStatus,'status',statusCommand),{ status:412 });
			assigned=true;
			const resultStatus = await fixture.act(correctionStatus,'status',statusCommand);
			assert.equal(resultStatus.current.status,'approved');
			assert.deepEqual((await fixture.act(correctionStatus,'status',statusCommand)).original,resultStatus.original);
			const current = await assessment.read(input);
			assert.equal(current?.handbookStatus,'temporary_leave');
			assert.notEqual(current?.verifiedAt,context.verifiedAt);
			const staleStatus = await file(students[1],'incorrect',undefined,'assessment-context');
			const { points:_statusPoints,...staleStatusCommand } = await prepared(staleStatus,{ operation:'correct',
				value:{ kind:'assessment_context',facts:initialFacts },policyProof:{ evidenceId:staleStatus.evidence,eligible:true,facts:{} } });
			assert.ok(current);
			await assessment.publish({ ...input,facts:{ ...factsAfter,disability:true },expectedVerifiedAt:current.verifiedAt,reason:'Current revision reviewed' });
			await assert.rejects(fixture.act(staleStatus,'stale-status',staleStatusCommand),{ status:412 });
		});

		if (r6c) await isolated('R6C Activity Base confirms eligible, negative and missing proof, preserves claims and rolls back invalid native awards', async () => {
			const students = ['r6c-native-eligible','r6c-native-negative','r6c-native-missing'];
			const scope = await seedOfficialActivity('R6C-NATIVE',students,'4.2.blood-donation');
			const verification = new ParticipationVerificationService(runtimePool,'approved_binding',normalActivityEligibility);
			const evidence = new TrainingEvidenceReviewService(runtimePool,reviewedEvidencePublication());
			const proof = (certified:boolean, revision:string):PolicyProofInput => ({
				ruleKey:'4.2.blood-donation',packageDigest:receipt.packageDigest,populationRef:receipt.populationRef,lane:'base_activity',
				unit:{ kind:'occurrence',occurrenceKind:'donation',occurrenceRef:'donation-fixture' },eligible:true,
				facts:{ 'donation.successful':verified(true),'donation.certificateVerified':verified(certified) },
				source:{ kind:'manager_review',evidenceId:'donation-fixture',revision },
			});
			const inputs = [
				{ studentNumber:students[0],groupKey:'4.2',reason:'Matched the approved certificate',policyProof:proof(true,'1') },
				{ studentNumber:students[1],groupKey:'4.2',reason:'Certificate explicitly declined',policyProof:proof(false,'1') },
			];
			const staged = await evidence.create(reviewer,scope,inputs,'base_activity');
			const proofReceipt = await evidence.confirm(reviewer,staged.previewId,staged.revision,staged.previewId,['1','2'],false);
			const first = await activityPreview(scope.activityId);
			assert.equal(first.participants.length,3);
			assert.deepEqual(Object.fromEntries(first.scoring!.decisions.map(row => [row.studentId,row.state])),{
				[students[0]]:'effective',[students[1]]:'ineligible',[students[2]]:'held',
			});
			const materialized = async () => (await db.query(`SELECT
				(SELECT count(*)::int FROM "Participation" p JOIN "Registration" r USING (registration_id) WHERE r.activity_id=$1) AS participants,
				(SELECT count(*)::int FROM "ParticipationListVersion" WHERE activity_id=$1) AS versions,
				(SELECT count(*)::int FROM "ParticipationConfirmationReplay" WHERE activity_id=$1) AS replays,
				(SELECT count(*)::int FROM "AuditLog" WHERE entity_id=$1 AND action='participation.list.confirm') AS audits,
				(SELECT count(*)::int FROM "TrainingScore" t JOIN "Participation" p USING(participation_id)
					JOIN "Registration" r USING(registration_id) WHERE r.activity_id=$1) AS scores,
				(SELECT count(*)::int FROM "TrainingScoreRuleLink" WHERE activity_id=$1) AS links`,[scope.activityId])).rows[0];
			await db.query(`RESET SESSION AUTHORIZATION;
				CREATE FUNCTION pg_temp.r6c_corrupt_native_audit() RETURNS trigger LANGUAGE plpgsql AS $fixture$
				BEGIN
					IF NEW.entity_id='R6C-NATIVE' AND NEW.action='participation.list.confirm'
						AND current_setting('myhcmus.r6c_fault',true)='on' THEN
						NEW.after_values := NEW.after_values - 'baseScores';
					END IF;
					RETURN NEW;
				END
				$fixture$;
				CREATE TRIGGER r6c_corrupt_native_audit BEFORE INSERT ON "AuditLog"
					FOR EACH ROW EXECUTE FUNCTION pg_temp.r6c_corrupt_native_audit();
				SET LOCAL SESSION AUTHORIZATION app_runtime;
				SET LOCAL myhcmus.r6c_fault='on'`);
			const before = await materialized();
			await assert.rejects(verification.confirm(reviewer,scope.activityId,first.etag,true),{
				code:'23514',message:'Declarative native award requires a current proof and an audited official award',
			});
			assert.deepEqual(await materialized(),before);
			assert.equal((await db.query('SELECT FROM "ActivityScoreAwardClaim" WHERE activity_id=$1',[scope.activityId])).rowCount,0);
			await db.query("SET LOCAL myhcmus.r6c_fault='off'");
			const initial = await verification.confirm(reviewer,scope.activityId,first.etag,true);
			assert.equal(initial.awardedCredits,1);
			assert.deepEqual(await verification.confirm(reviewer,scope.activityId,first.etag,true),initial);
			assert.deepEqual(await materialized(),{ participants:3,versions:1,replays:1,audits:1,scores:1,links:1 });
			const claim = async () => (await db.query(`SELECT student_id,score_id::text,origin FROM "ActivityScoreAwardClaim"
				WHERE activity_id=$1 ORDER BY student_id`,[scope.activityId])).rows;
			const initialClaim = await claim();
			assert.equal(initialClaim.length,1);
			assert.equal(initialClaim[0].student_id,students[0]);
			assert.equal(initialClaim[0].origin,'participation');
			const current = proofReceipt.items[0].record;
			const change = async (action:'correct'|'revoke', revision:number, certified?:boolean) => {
				const draft = await evidence.create(reviewer,scope,[{
					studentNumber:students[0],groupKey:'4.2',reason:'Rechecked the archived certificate',action,
					recordId:current.recordId,expectedRevision:revision,
					...(certified !== undefined && { policyProof:proof(certified,String(revision+1)) }),
				}],'base_activity');
				assert.equal(draft.items[0].disposition,'ready');
				return evidence.confirm(reviewer,draft.previewId,draft.revision,draft.previewId,['1'],true);
			};
			const apply = async () => verification.confirm(reviewer, scope.activityId, (await activityPreview(scope.activityId)).etag,true);
			const previous = await activityPreview(scope.activityId);
			await change('correct',1,false);
			await assert.rejects(verification.confirm(reviewer,scope.activityId,previous.etag,true),{ status:412 });
			assert.equal((await apply()).excludedDependentCredits,1);
			await change('revoke',2);
			assert.equal((await apply()).summary.participantCount,3);
			await change('correct',3,true);
			assert.equal((await apply()).reactivatedCredits,1);
			assert.deepEqual(await claim(),initialClaim);
			assert.deepEqual(await materialized(),{ participants:3,versions:4,replays:4,audits:4,scores:1,links:1 });
			const result = await activityContributions(scope.activityId,students[0]);
			assert.equal(result.kind,'resolved');
			assert.deepEqual(result.resolution.outcomes.map(row => row.points),[10]);
		});

		if (r6c) await isolated('R6C Additional Awards replaces a lower prize on the same achievement across preview, commit and read', async () => {
			const studentId = 'r6c-reviewed-student';
			const scope = await seedOfficialActivity('R6C-PRIZE',[studentId]);
			const verification = new ParticipationVerificationService(runtimePool,'approved_binding',normalActivityEligibility);
			await verification.confirm(reviewer,scope.activityId,(await activityPreview(scope.activityId)).etag,true);
			const evidence = new TrainingEvidenceReviewService(runtimePool,reviewedEvidencePublication());
			const award = (higher:boolean):PolicyProofInput => ({
				ruleKey:higher ? '5.2.highest-prize' : '5.2.other-prize',packageDigest:receipt.packageDigest,populationRef:receipt.populationRef,
				lane:'reviewed_activity',unit:{ kind:'occurrence',occurrenceKind:'prize',occurrenceRef:'exact-prize' },
				achievementRef:'exact-achievement',eligible:true,
				facts:{ 'competition.prizeLevel':verified(higher ? 'first' : 'second'),'event.organizingLevel':verified('university') },
				source:{ kind:'manager_review',evidenceId:'competition-results',revision:higher ? '2' : '1' },
			});
			const input = { studentNumber:studentId,groupKey:'5.2',reason:'Checked the official competition results' };
			const preview = async (row:object, points:string) => {
				const draft = await evidence.create(reviewer,scope,[row]);
				assert.equal(draft.items[0].disposition,'ready');
				assert.equal(draft.items[0].proposedPoints,points);
				const stored = await evidence.confirm(reviewer,draft.previewId,draft.revision,draft.previewId,['1'],true);
				assert.equal(stored.items[0].record.rawPoints,points);
				assert.deepEqual(await evidence.confirm(reviewer,draft.previewId,draft.revision,draft.previewId,['1'],true),stored);
				return stored.items[0].record;
			};
			const read = async (recordId:string, ruleKey:string, points:number) => {
				const result = await activityContributions(scope.activityId,studentId);
				assert.equal(result.kind,'resolved');
				assert.deepEqual(result.resolution.outcomes,[{ id:recordId,points,state:'effective' }]);
				const page = await evidence.records(reviewer,scope,1,10,studentId);
				assert.equal(page.items.length,1);
				assert.equal(page.items[0].value?.kind,'rule');
				assert.equal(page.items[0].value.ruleKey,ruleKey);
			};
			const lower = await preview({ ...input,policyProof:award(false) },'3');
			await read(lower.recordId,'5.2.other-prize',3);
			const higher = await preview({ ...input,policyProof:award(true),action:'correct',
				recordId:lower.recordId,expectedRevision:lower.revision },'5');
			assert.equal(higher.recordId,lower.recordId);
			assert.equal(higher.revision,lower.revision+1);
			await read(lower.recordId,'5.2.highest-prize',5);

			// A materialized Recognition from another term must remain visible to the comparison.
			await db.query('RESET SESSION AUTHORIZATION');
			const recognition = await db.query(`WITH appeal AS (
				INSERT INTO "Appeal"(submitted_by_user_id,type,description,status,reviewed_by_user_id,response,reviewed_at)
				VALUES ($1,'recognition','Legacy fixture','approved',$2,'Verified',now()) RETURNING appeal_id
			), recognized AS (
				INSERT INTO "Recognition"(appeal_id,student_user_id,title,occurred_at,semester_id,criterion_id,policy_version_id,verified_by_user_id)
				SELECT appeal.appeal_id,$1,'Prior-term recognition',now(),v.semester_id,v.criterion_id,v.policy_version_id,$2
				FROM appeal CROSS JOIN (SELECT * FROM "ScoringPolicyVersion" WHERE semester_id<>$3 ORDER BY policy_version_id LIMIT 1) v
				RETURNING recognition_id,semester_id,criterion_id,policy_version_id
			)
			INSERT INTO "TrainingScore"(recognition_id,semester_id,criterion_id,policy_version_id,base_points,weighted_points,points_awarded,awarded_by_user_id)
			SELECT recognition_id,semester_id,criterion_id,policy_version_id,3,3,3,$2 FROM recognized`,[studentId,reviewer,semesterId]);
			assert.equal(recognition.rowCount,1);
			await db.query('SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED; SET LOCAL SESSION AUTHORIZATION app_runtime');
			assert.deepEqual(await activityContributions(scope.activityId,studentId),{
				kind:'unavailable',reason:'entitlement_comparison_held',
			});
			const held = await evidence.create(reviewer,scope,[{ ...input,policyProof:award(true),action:'correct',
				recordId:higher.recordId,expectedRevision:higher.revision }]);
			assert.equal(held.items[0].disposition,'conflict');
			assert.equal(held.items[0].issues[0].code,'ENTITLEMENT_REVIEW_REQUIRED');
		});
		if (process.env.DB03_R6B_PROOF_TEST === 'yes') await isolated('R6B reviewed proof, replay, correction and deferred rollback', async () => {
			await db.query('RESET SESSION AUTHORIZATION');
			// The two synthetic catalogues have different rules and must keep separate term bindings.
			const proofSemesterId = r6c || c4 || c5 ? '847103' : semesterId;
			let proofReceipt = receipt;
			if (r6c || c4 || c5) {
				await db.query(`INSERT INTO "Semester" VALUES ($1,'12099',CURRENT_DATE+730,CURRENT_DATE+910)`,[proofSemesterId]);
				const historicalFixture = await admitCatalogue(proofSemesterId,false);
				proofReceipt = historicalFixture.receipt;
				await db.query(insertBinding,[proofSemesterId,proofReceipt.policyKey,proofReceipt.evaluator,actor,
					proofReceipt.approvalRef,historicalFixture.binding.bindingRef,proofReceipt.approvedAt,proofReceipt.publishedAt]);
				await sealBinding(historicalFixture.binding,proofReceipt.publishedAt);
				await db.query('RESET ROLE');
			}
			const reviewer = 'SEED-MANAGER';
			const studentId = 'r6b-proof-student';
			const facultyId = 'SEED-FAC-IT';
			await db.query(`INSERT INTO "User"(user_id,email,password_hash,full_name,is_active,must_change_password)
				VALUES ($1,'r6b-proof@example.invalid','unused','R6B fixture',true,false)`, [studentId]);
			await db.query('INSERT INTO "Student"(user_id,faculty_id,enrollment_year) VALUES ($1,$2,2026)', [studentId,facultyId]);
			await db.query(`INSERT INTO "UserPermission"(user_id,permission_id,granted_by_user_id)
				SELECT $1,permission_id,$2 FROM "Permission" WHERE code='score.submit' ON CONFLICT DO NOTHING`, [reviewer,actor]);
			let assigned = true;
			const lifecycle = new TrainingEvidenceLifecycle(pool, { ...reviewedEvidencePublication(),
				faculty: async () => ({ assigned,revision:'1',semesterFacts:new Map([[studentId,{ facultyId,revision:1 }]]) }),
			});
			const scope = { kind:'faculty' as const, facultyId, semesterId:proofSemesterId };
			const ruleKey = 'learning.award';
			const proof = { ruleKey, packageDigest:proofReceipt.packageDigest, lane:'non_activity' as const,
				populationRef:proofReceipt.populationRef, unit:{ kind:'semester' as const },
				source:{ kind:'manager_review' as const, evidenceId:'r6b-fixture-source', revision:'1' }, facts:{}, eligible:true };
			const row = { rowId:'r6b', inputRows:[1], studentId, group:'learning', reason:'Structured Manager verification',
				expectedRevision:0, operation:'confirm' as const, entry:{ kind:'rule' as const, ruleKey }, policyProofInput:proof };
			await assert.rejects(lifecycle.createReviewInTransaction(db,reviewer,scope,[
				{ ...row, policyProofInput:{ ...proof, packageDigest:'a'.repeat(64) } },
			]), { code:'INVALID_EVIDENCE_REVIEW' });
			const draft = await lifecycle.createReviewInTransaction(db,reviewer,scope,[row]);
			const command = { reviewId:draft.reviewId, revision:1, confirmationKey:'r6b-first', rowIds:['r6b'] };
			assigned = false;
			await assert.rejects(lifecycle.confirmInTransaction(db,reviewer,command), { code:'FORBIDDEN' });
			assigned = true;
			const published = await lifecycle.confirmInTransaction(db,reviewer,command);
			assert.equal(published.rows[0].record.points,46);
			assert.deepEqual(await lifecycle.confirmInTransaction(db,reviewer,command),published);
			const correction = await lifecycle.createReviewInTransaction(db,reviewer,scope,[{ ...row,
				operation:'correct', expectedRevision:1, policyProofInput:{ ...proof, source:{ ...proof.source, revision:'2' } },
			}]);
			const corrected = await lifecycle.confirmInTransaction(db,reviewer,{ ...command, reviewId:correction.reviewId,
				confirmationKey:'r6b-corrected', acknowledgeChanges:true });
			assert.equal(corrected.rows[0].revision,2);
			assert.equal(corrected.rows[0].record.points,46);
			const resolved = await readResolvedDeclarativeContributions(db,studentId,proofSemesterId,proofReceipt.populationRef);
			assert.equal(resolved.kind,'resolved');
			assert.deepEqual([...resolved.resolution.subtotals],[[30,46n]]);
			await db.query('SET CONSTRAINTS ALL IMMEDIATE');
			await db.query('SAVEPOINT r6b_amount; SET CONSTRAINTS ALL DEFERRED');
			await db.query(`INSERT INTO "TrainingPolicyEvidence"(student_user_id,semester_id,policy_key,rule_key,
				occurrence_key,evidence_ref,reviewed_points,status,verified_by_user_id,verified_at)
				VALUES ($1,$2,$3,$4,'forged-occurrence','forged-source',46,'verified',$5,clock_timestamp())`,
			[studentId,proofSemesterId,proofReceipt.policyKey,ruleKey,reviewer]);
			await assert.rejects(db.query('SET CONSTRAINTS ALL IMMEDIATE'), { code:'23514' });
			await db.query('ROLLBACK TO SAVEPOINT r6b_amount');
			assert.equal((await db.query('SELECT count(*)::int AS n FROM "TrainingEvidenceEvent" WHERE record_id=$1',
				[published.rows[0].recordId])).rows[0].n,2);
		});
	} finally {
		if (!fixtureCommitted) await db.query('ROLLBACK');
		db.release();
	}
});
