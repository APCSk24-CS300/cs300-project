import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { test } from 'node:test';
import pg from 'pg';
import { hostedPolicySql } from '../helpers/trainingPolicySeed.ts';
import { configuredPolicyRevision, handbookPolicyKey, interpretationRevision, policyKey } from '../../src/services/TrainingPolicyInterpretation.ts';
import { readHistoricalTrainingPolicy } from '../../src/repositories/TrainingPolicyRepository.ts';
import { verifiedPolicyOccurrenceInSemester } from '../../src/repositories/SemesterRepository.ts';
import { controlledTrainingEvidenceFaculty } from '../../src/services/TrainingEvidenceFaculty.ts';
import { TrainingEvidenceLifecycle, type RuleEvidenceWrite } from '../../src/services/TrainingEvidenceLifecycle.ts';
import { lockTrainingPolicyOccurrences, trainingEvidenceLockKey } from '../../src/services/TrainingEvidenceOccurrence.ts';
import { reviewedOccurrenceRef } from '../../src/services/TrainingPolicyOccurrence.ts';
import { withTransaction } from '../../src/repositories/AdminAudit.ts';
import { reviewedEvidencePublication, TrainingAssessmentPublisher } from '../../src/services/TrainingAssessmentPublisher.ts';
import { parseEvidenceUpload, TrainingEvidenceReviewService } from '../../src/services/TrainingEvidenceReview.ts';
import { readEffectiveTrainingEvidence, readTrainingEvidenceIdentity,
	type EvidenceReviewRow, type EvidenceScope } from '../../src/repositories/TrainingEvidenceRepository.ts';

const sql = (path: string) => readFileSync(new URL('../../../' + path, import.meta.url), 'utf8');
const migration = sql('db/migrations/021_function7_training_evidence.sql');
const pending = sql('supabase/pending/20261207093000_db_021_function7_training_evidence.sql');
const owner = 'manager';
const studentId = 'student';
const scope = { kind: 'faculty', semesterId: '1', facultyId: 'A' } as const;
const historical = { kind: 'faculty', semesterId: '2', facultyId: 'B' } as const;

function donation(id: string, occurrenceRef = id, inputRows = [1]): EvidenceReviewRow {
	return { rowId: id, studentId, occurrenceRef, group: '4.1.blood', expectedRevision: 0, inputRows,
		operation: 'confirm', entry: { kind: 'rule', ruleKey: '4.1.blood' } };
}
function gpa(points: number, expectedRevision = 0): EvidenceReviewRow {
	const base = { rowId: 'gpa', studentId, group: 'gpa', expectedRevision, inputRows: [1],
		entry: { kind: 'points' as const, group: 'gpa', points } };
	return expectedRevision ? { ...base, operation: 'correct', reason: 'Reviewed GPA revision' } : { ...base, operation: 'confirm' };
}
function revoke(identity: EvidenceReviewRow, expectedRevision = 1): EvidenceReviewRow {
	return { rowId: identity.rowId, studentId, group: identity.group, occurrenceRef: identity.occurrenceRef,
		expectedRevision, inputRows: [1], operation: 'revoke', reason: 'Rechecked occurrence' };
}

async function insertRuleEvidence(db: Pick<pg.PoolClient, 'query'>, input: RuleEvidenceWrite) {
	const { rows } = await db.query(`INSERT INTO "TrainingPolicyEvidence"
		(student_user_id,semester_id,activity_id,policy_key,rule_key,occurrence_key,evidence_ref,reviewed_points,
		 status,verified_by_user_id,verified_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'verified',$9,clock_timestamp()) RETURNING evidence_id::text AS id`,
	[input.studentId, input.scope.semesterId, input.scope.kind === 'activity' ? input.scope.activityId : null,
		input.policyKey, input.ruleKey, input.occurrenceKey, input.submissionRef, input.points, input.actor]);
	return rows[0].id as string;
}

const configured = process.env.FUNCTION7_EVIDENCE_TEST_DATABASE_URL;
test('F2a evidence lifecycle on disposable PostgreSQL', { skip: !configured }, async (t) => {
	const url = new URL(configured!);
	assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname) && url.pathname === '/postgres',
		'Use a disposable loopback PostgreSQL maintenance database');
	const admin = new pg.Client({ connectionString: url.href });
	await admin.connect();
	const databases: { name: string; pool: pg.Pool }[] = [];
	async function scratch() {
		const name = 'function7_test_evidence_' + randomUUID().replaceAll('-', '');
		await admin.query('CREATE DATABASE ' + name);
		const target = new URL(url.href);
		target.pathname = '/' + name;
		const pool = new pg.Pool({ connectionString: target.href });
		databases.push({ name, pool });
		return pool;
	}
	const pool = await scratch();
	const hosted = await scratch();
	t.after(async () => {
		for (const db of databases) {
			await db.pool.end();
			await admin.query('DROP DATABASE ' + db.name);
		}
		await admin.end();
	});
	const base = sql('db/schema.sql');
	for (const [db, hostedStyle] of [[pool,false],[hosted,true]] as const) {
		await db.query(base.slice(base.indexOf('CREATE TABLE "Role"')));
		await db.query(sql('db/migrations/001_schema_migrations.sql'));
		await db.query(sql('db/migrations/002_system_admin.sql'));
		await db.query(sql('db/migrations/008_permission_model.sql'));
		if (hostedStyle) {
			await admin.query(`DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='app_runtime')
				THEN CREATE ROLE app_runtime; END IF; END $$`);
			await db.query(hostedPolicySql);
			await db.query(sql('supabase/pending/20261207092000_db_020_function7_semester_training_policy.sql'));
		} else {
			await db.query(sql('db/migrations/019_function7_training_policy.sql'));
			await db.query(sql('db/migrations/020_function7_semester_training_policy.sql'));
		}
		await db.query(`
			INSERT INTO "User" (user_id,email,password_hash,full_name) VALUES
				('manager','manager@example.invalid','test','Manager'),
				('peer','peer@example.invalid','test','Other Manager'),
				('student','student@example.invalid','test','Student');
			INSERT INTO "Faculty" (faculty_id,code,name) VALUES ('A','A','Current'),('B','B','Previous');
			INSERT INTO "Student" (user_id,faculty_id,enrollment_year) VALUES ('student','A',2024);
			INSERT INTO "Semester" (semester_id,quarter_academic_year,starts_at,ends_at) VALUES
				(1,'Q12627','2026-09-01','2026-12-31'),(2,'Q42526','2026-06-01','2026-08-31');
			INSERT INTO "SemesterTrainingPolicy" VALUES
				(1,'${policyKey}','${interpretationRevision}','manager','local:approved','local:published','2026-04-01','2026-05-01'),
				(2,'${policyKey}','${interpretationRevision}','manager','local:approved','local:published','2026-04-01','2026-05-01');
		`);
		await db.query(hostedStyle ? pending : migration);
	}
	await pool.query(`
		INSERT INTO "Role" (role_id,code,name) VALUES (41,'manager','Manager');
		INSERT INTO "Permission" (permission_id,code,description) VALUES (53,'score.submit','Submit training scores')
			ON CONFLICT (code) DO NOTHING;
		INSERT INTO "RoleAllowedPermission" (role_id,permission_code) VALUES (41,'score.submit') ON CONFLICT DO NOTHING;
		INSERT INTO "UserRole" (user_id,role_id,granted_by_user_id) VALUES ('manager',41,'manager'),('peer',41,'manager');
		INSERT INTO "UserPermission" (user_id,permission_id,granted_by_user_id)
			SELECT u.user_id,p.permission_id,'manager' FROM "User" u CROSS JOIN "Permission" p
			WHERE u.user_id IN ('manager','peer') AND p.code='score.submit';
	`);

	let assigned = true;
	let revision = 'fixture-1';
	let historicalFaculty = new Map([[studentId,'B']]);
	const faculty = controlledTrainingEvidenceFaculty(() => ({
		assigned, currentSemesterId: '1', historicalFaculty, revision,
	}));
	let certifiedPublication = true;
	const service = new TrainingEvidenceLifecycle(pool, { faculty, ...reviewedEvidencePublication(async () =>
		certifiedPublication ? 'isolated-approved-source' : null) });
	const read = (semesterId = '1') => readEffectiveTrainingEvidence(pool, studentId, semesterId);
	const review = (rows: EvidenceReviewRow[], selection: EvidenceScope = scope, actor = owner) =>
		service.createReview(actor, selection, rows);
	const command = (draft: Awaited<ReturnType<typeof review>>, key: string = draft.reviewId) => ({
		reviewId: draft.reviewId, revision: draft.revision, confirmationKey: key, rowIds: draft.rows.map(item => item.row.rowId),
		acknowledgeChanges: true,
	});
	const confirm = (draft: Awaited<ReturnType<typeof review>>) => service.confirm(owner, command(draft));
	const count = async (table: string) => Number((await pool.query('SELECT count(*) FROM "' + table + '"')).rows[0].count);

	await t.test('academic context and reviewed status require certified historical authority and audit changes', async () => {
		const facts = { discipline:'none', disability:false, suspended:false, expelled:false } as const;
		const publisher = new TrainingAssessmentPublisher(pool,faculty);
		const input = { actor:owner, studentId, semesterId:'2', facultyId:'B', facts,
			reason:'Reviewed status',expectedVerifiedAt:null };
		await assert.rejects(publisher.publish({ ...input,reason:'' }),{status:422});
		assert.equal(await count('TrainingAssessmentContext'),0);
		await assert.rejects(publisher.publish({ ...input,facultyId:'A' }),{status:403});
		await assert.rejects(publisher.publish({ ...input,actor:'no-such-manager' }),{status:401});
		const results = await Promise.allSettled([publisher.publish(input),publisher.publish(input)]);
		const result = results.find(item => item.status === 'fulfilled');
		assert.ok(result);
		assert.equal(results.find(item => item.status === 'rejected')?.reason.status,412);
		assert.equal(result.value.discipline,'none');
		assert.match(result.value.sourceRef,/^manual-context:/);
		const corrected = await publisher.publish({ ...input,facts:{ ...facts,discipline:'warning' },expectedVerifiedAt:result.value.verifiedAt });
		assert.equal(corrected.discipline,'warning');
		assert.equal((await pool.query(`SELECT count(*)::int AS n FROM "AuditLog" WHERE entity_type='TrainingAssessmentContext'`)).rows[0].n,2);
		const draft = await review([gpa(0)],historical);
		certifiedPublication = false;
		try {
			await assert.rejects(confirm(draft),{status:503});
			assert.equal((await read('2')).length,0);
		} finally { certifiedPublication = true; }
	});

	await t.test('local numbered/pending parity, preserved bindings, and RLS without runtime grants', async () => {
		assert.equal(migration, pending);
		for (const db of [pool,hosted]) {
			assert.equal((await db.query(`SELECT count(*) FROM schema_migrations WHERE name='021_function7_training_evidence'`)).rows[0].count, '1');
			assert.equal((await db.query('SELECT count(*) FROM "SemesterTrainingPolicy"')).rows[0].count, '2');
			for (const table of ['TrainingEvidenceState','TrainingEvidenceEvent','TrainingEvidenceReview']) {
				const { rows: [access] } = await db.query(`SELECT relrowsecurity AS rls,
					has_table_privilege('app_runtime',oid,'SELECT') AS readable,
					has_table_privilege('app_runtime',oid,'INSERT') AS writable FROM pg_class WHERE oid=$1::regclass`, ['"' + table + '"']);
				assert.deepEqual(access,{ rls:true, readable:false, writable:false });
			}
		}
	});

	await t.test('L01–L03 distinct occurrences, duplicate references, and conflict before writes', async () => {
		const draft = await review([donation('D1'), donation('duplicate','D1',[2]), donation('D2','D2',[3])]);
		assert.deepEqual(draft.rows[0].row.inputRows,[1,2]);
		assert.equal(draft.rows.length,2);
		await confirm(draft);
		assert.deepEqual((await read()).map(row => row.points),[5,5]);
		assert.equal((await pool.query(`SELECT count(*)::int AS n FROM "AuditLog"
			WHERE after_values->>'publicationRef'='isolated-approved-source'`)).rows[0].n,2);
		const conflicting = { ...donation('other','D1',[2]), operation:'revoke', expectedRevision:1, reason:'disputed' } as const;
		await assert.rejects(review([donation('D1'),conflicting]), /conflicting rows/);
		assert.equal(await count('TrainingEvidenceEvent'),2);
		assert.equal(await count('TrainingPolicyEvidence'),2);
	});

	await t.test('caller-owned confirmation rolls back with the caller and preserves the public receipt on retry', async () => {
		const row = donation('caller-rollback');
		const draft = await review([row]);
		const intent = command(draft);
		const client = await pool.connect();
		try {
			await assert.rejects(service.confirmInTransaction(client,owner,intent), /active READ COMMITTED transaction/);
		} finally {
			client.release();
		}
		const tables = ['TrainingEvidenceState','TrainingEvidenceEvent','TrainingPolicyEvidence','AuditLog'];
		const before = await Promise.all(tables.map(count));
		await assert.rejects(withTransaction(pool, async db => {
			const receipt = await service.confirmInTransaction(db,owner,intent);
			assert.equal((await readTrainingEvidenceIdentity(db,scope,row))?.recordId,receipt.rows[0].recordId);
			assert.equal(await readTrainingEvidenceIdentity(pool,scope,row),undefined);
			throw new Error('caller failed after confirmation');
		}), /caller failed after confirmation/);
		assert.deepEqual(await Promise.all(tables.map(count)),before);
		const receipt = await withTransaction(pool,db => service.confirmInTransaction(db,owner,intent));
		assert.deepEqual(await service.confirm(owner,intent),receipt);
		await confirm(await review([revoke(row)]));
	});

	await t.test('an external transaction and UC-22 serialize before a logical assessment exists', async () => {
		const row = gpa(0);
		const selection = historical;
		const draft = await review([row],selection);
		const external = await pool.connect();
		let publicWrite: ReturnType<typeof confirm> | undefined;
		try {
			await external.query('BEGIN');
			await lockTrainingPolicyOccurrences(external,[trainingEvidenceLockKey(selection,row)]);
			assert.equal(await readTrainingEvidenceIdentity(external,selection,row,true),undefined);
			publicWrite = confirm(draft);
			let blocked = false;
			for (let attempt = 0; attempt < 100 && !blocked; attempt++) {
				const { rows: [row] } = await external.query(`SELECT EXISTS (
					SELECT FROM pg_locks WHERE locktype='advisory' AND NOT granted
						AND pg_backend_pid()=ANY(pg_blocking_pids(pid))
				) AS blocked`);
				blocked = row.blocked;
				if (!blocked) await setTimeout(5);
			}
			assert.equal(blocked,true);
		} finally {
			await external.query('ROLLBACK');
			external.release();
			await publicWrite;
		}
		const zero = await readTrainingEvidenceIdentity(pool,selection,row);
		assert.ok(zero);
		assert.deepEqual([zero.status,zero.points,zero.revision],['confirmed',0,1]);
		await withTransaction(pool,async db => {
			const correction = await review([gpa(5,1)],selection);
			await service.confirmInTransaction(db,owner,command(correction));
			const current = await readTrainingEvidenceIdentity(db,selection,row,true);
			assert.ok(current);
			assert.deepEqual([current.recordId,current.status,current.points,current.revision],[zero.recordId,'confirmed',5,2]);
		});
		const revokeDraft = await review([revoke(row,2)],selection);
		await withTransaction(pool,db => service.confirmInTransaction(db,owner,command(revokeDraft)));
		const revoked = await readTrainingEvidenceIdentity(pool,selection,row);
		assert.ok(revoked);
		assert.deepEqual([revoked.recordId,revoked.status,revoked.points,revoked.revision],[zero.recordId,'revoked',null,3]);
	});

	await t.test('L04–L07 correction, revocation and current-only reading preserve immutable provenance', async () => {
		const first = await confirm(await review([gpa(5)]));
		const changed = await confirm(await review([gpa(10,1)]));
		assert.equal(first.rows[0].recordId, changed.rows[0].recordId);
		const history = await pool.query(`SELECT revision,previous_revision,points,audit_id FROM "TrainingEvidenceEvent"
			WHERE record_id=$1 ORDER BY revision`, [first.rows[0].recordId]);
		assert.deepEqual(history.rows.map(row => [row.revision,row.previous_revision,row.points]),[[1,null,5],[2,1,10]]);
		assert(history.rows.every(row => row.audit_id));
		await assert.rejects(pool.query('UPDATE "TrainingEvidenceEvent" SET points=0'), /immutable/);
		await assert.rejects(pool.query('UPDATE "TrainingEvidenceState" SET current_revision=1 WHERE record_id=$1',
			[first.rows[0].recordId]), /revision must advance/);
		await confirm(await review([revoke(donation('D1'))]));
		const violation = { ...donation('violation'), group:'1.1.violation', entry:{ kind:'rule',ruleKey:'1.1.violation' } } as const;
		await confirm(await review([violation]));
		await confirm(await review([revoke(violation)]));
		assert.deepEqual((await read()).map(row => row.points).sort(),[10,5]);
		const revoked = await readTrainingEvidenceIdentity(pool,scope,donation('D1'));
		assert.equal(revoked?.status,'revoked');
		await pool.query(`INSERT INTO "TrainingPolicyEvidence"
			(student_user_id,semester_id,policy_key,rule_key,occurrence_key,evidence_ref,status)
			VALUES ('student',1,$1,'4.1.blood','pending-source','fixture','pending'),
			       ('student',1,$1,'4.1.blood','rejected-source','fixture','rejected')`, [policyKey]);
		await review([donation('unconfirmed-draft')]);
		assert.equal((await read()).length,2);
		assert.equal((await pool.query(`SELECT count(*) FROM "TrainingPolicyEvidence"
			WHERE evidence_ref LIKE 'function7-review:%:rows:1,2'`)).rows[0].count,'1');
	});

	await t.test('L04/L07 typed confirmed zero and explicit unknown do not create synthetic policy evidence', async () => {
		const before = await count('TrainingPolicyEvidence');
		await confirm(await review([gpa(0,2)]));
		await confirm(await review([{ rowId:'improvement', studentId, group:'gpa-improvement', inputRows:[1],
			expectedRevision:0, operation:'confirm', entry:{ kind:'unknown',group:'gpa-improvement' } }]));
		const result = new Map((await read()).map(row => [row.group,row]));
		assert.deepEqual([result.get('gpa')?.status,result.get('gpa')?.points,result.get('gpa')?.ruleKey],['confirmed',0,null]);
		assert.deepEqual([result.get('gpa-improvement')?.status,result.get('gpa-improvement')?.points],['unknown',null]);
		assert.equal(await count('TrainingPolicyEvidence'),before);
	});

	await t.test('L11 actor-scoped authorized replay returns exactly the original receipt', async () => {
		const draft = await review([donation('replay')]);
		const intent = command(draft,'repeat-key');
		const receipt = await service.confirm(owner,intent);
		const before = await count('TrainingEvidenceEvent');
		assert.deepEqual(await service.confirm(owner,intent),receipt);
		assert.equal(await count('TrainingEvidenceEvent'),before);
		await assert.rejects(service.confirm(owner,{ ...intent,revision:2 }), /belongs to another request/);
		await assert.rejects(service.confirm('peer',intent), /not found/);
		const other = await review([donation('peer-donation')],scope,'peer');
		assert.equal((await service.confirm('peer',command(other,'repeat-key'))).rows[0].changed,true);
	});

	await t.test('L12–L13 competing existing and first-insert confirmations serialize', async () => {
		const revisions = await Promise.all([review([gpa(7,3)]), review([gpa(10,3)])]);
		const outcomes = await Promise.allSettled(revisions.map(confirm));
		assert.equal(outcomes.filter(item => item.status === 'fulfilled').length,1);
		assert.match(String(outcomes.find(item => item.status === 'rejected')?.reason), /reviewed revision/);
		const firsts = await Promise.all([review([donation('race-a','race')]), review([donation('race-b','race')])]);
		const result = await Promise.all(firsts.map(confirm));
		assert.equal(result.filter(item => item.rows[0].changed).length,1);
		assert.equal(result[0].rows[0].recordId,result[1].rows[0].recordId);
		assert.equal((await read()).filter(row => row.occurrenceRef === 'race').length,1);
	});

	await t.test('L14 partial evidence and audit failure rolls back the entire batch and receipt', async () => {
		const tables = ['TrainingEvidenceState','TrainingEvidenceEvent','TrainingPolicyEvidence','AuditLog'];
		const before = await Promise.all(tables.map(count));
		const broken = new TrainingEvidenceLifecycle(pool, { faculty, insertRuleEvidence: async (db, input) => {
			const id = await insertRuleEvidence(db,input);
			if (input.submissionRef.endsWith(':rows:2')) throw new Error('injected rule payload failure');
			return id;
		} });
		const draft = await broken.createReview(owner,scope,[donation('rollback-a'),donation('rollback-b','rollback-b',[2])]);
		await assert.rejects(broken.confirm(owner,command(draft)), /injected rule payload failure/);
		assert.deepEqual(await Promise.all(tables.map(count)),before);
		assert.deepEqual((await pool.query(`SELECT receipt,confirmation_key FROM "TrainingEvidenceReview" WHERE review_id=$1`,
			[draft.reviewId])).rows,[{ receipt:null,confirmation_key:null }]);
		assert.equal((await confirm(draft)).rows.length,2);
	});

	await t.test('L15–L19 live permission, semester-effective scope, and fail-closed providers', async () => {
		await assert.rejects(review([donation('wrong')],{ ...scope,facultyId:'B' }), /outside this scope/);
		await assert.rejects(review([donation('prior-wrong')],{ ...historical,facultyId:'A' }), /outside this scope/);
		await confirm(await review([donation('prior-ok')],historical));
		assert.equal((await read('2')).length,1);
		historicalFaculty = new Map();
		await assert.rejects(review([donation('missing-history')],historical), /cannot be verified/);
		historicalFaculty = new Map([[studentId,'B']]);
		const stale = await review([donation('stale-scope')]);
		assigned = false;
		await assert.rejects(confirm(stale), /outside your assigned scope/);
		assigned = true;
		revision = 'fixture-2';
		await assert.rejects(confirm(stale), /re-review/i);
		const revokedGrant = await review([donation('revoked-grant')]);
		await pool.query('DELETE FROM "UserPermission" WHERE user_id=$1',[owner]);
		await assert.rejects(confirm(revokedGrant), /permission/);
		await pool.query(`INSERT INTO "UserPermission" (user_id,permission_id,granted_by_user_id)
			SELECT $1,permission_id,$1 FROM "Permission" WHERE code='score.submit'`,[owner]);
		const moved = await review([donation('moved')]);
		await pool.query(`UPDATE "Student" SET faculty_id='B' WHERE user_id='student'`);
		await assert.rejects(confirm(moved), /outside this scope/);
		await pool.query(`UPDATE "Student" SET faculty_id='A' WHERE user_id='student'`);
		await assert.rejects(new TrainingEvidenceLifecycle(pool).createReview(owner,scope,[donation('missing-provider')]),
			/authoritative faculty evidence/i);
		const noWriter = new TrainingEvidenceLifecycle(pool,{ faculty });
		const draft = await noWriter.createReview(owner,scope,[donation('no-writer')]);
		await assert.rejects(noWriter.confirm(owner,command(draft)), /write boundary is unavailable/);
		assert.equal((await read()).some(row => row.occurrenceRef === 'no-writer'),false);
	});

	await t.test('UC-22 confirms manual and batch measurements and outcomes without an external source', async () => {
		const manual = new TrainingEvidenceReviewService(pool,{ faculty, ...reviewedEvidencePublication() });
		const previous = await readTrainingEvidenceIdentity(pool,historical,gpa(0));
		assert.ok(previous);
		const preview = await manual.create(owner,historical,[
			{ studentNumber:studentId,groupKey:'gpa',action:'correct',reason:'Reviewed GPA',recordId:previous.recordId,
				expectedRevision:previous.revision,value:{ kind:'measurement',measurement:6.5 } },
			{ studentNumber:studentId,value:{ kind:'status',status:'completed' } },
			{ studentNumber:studentId,groupKey:'gpa-improvement',value:{ kind:'measurement',measurement:10.1 } },
		]);
		assert.deepEqual(preview.items.map(row => [row.disposition,row.proposedPoints]),[
			['ready','7'],['ready',null],['invalid',null],
		]);
		assert.equal(preview.items[0].occurrenceCode,preview.items[0].before?.occurrenceCode);
		assert.match(preview.items[1].occurrenceCode!,/^NONACT-2-ORIENTATION-/);
		const manualReceipt = await manual.confirm(owner,preview.previewId,preview.revision,'manual-test',['1','2'],true);
		assert.equal(manualReceipt.items[1].record.occurrenceRef,null);
		assert.equal(manualReceipt.items[1].record.occurrenceCode,preview.items[1].occurrenceCode);
		assert.equal((await pool.query('SELECT measurement::text FROM "TrainingPolicyEvidence" WHERE semester_id=2 AND rule_key=$1',
			['1.2.gpa-good'])).rows[0]?.measurement,'6.5');
		const rows = await parseEvidenceUpload('manual.csv',Buffer.from(
			'studentNumber,groupKey,measurement\nstudent,gpa-improvement,0.4\n'));
		const batch = await manual.create(owner,historical,rows);
		assert.equal(batch.items[0]?.proposedPoints,'6');
		await manual.confirm(owner,batch.previewId,batch.revision,'batch-test',['1'],false);
		assert.equal((await pool.query(`SELECT count(*)::int AS n FROM "AuditLog"
			WHERE after_values->>'publicationRef' LIKE 'manual-review:%'`)).rows[0].n,3);
	});

	await t.test('UC-22 resolves verified source references across manual, CSV and XLSX reviews', async () => {
		const review = new TrainingEvidenceReviewService(pool,{ faculty, ...reviewedEvidencePublication() });
		const sourceReference = 'Local Blood Bank / Donation-001';
		const row = { studentNumber:studentId,groupKey:'4.1.blood',sourceReference,reason:'Matched issuer receipt',
			value:{ kind:'rule',ruleKey:'4.1.blood' } };
		const confirm = (draft:Awaited<ReturnType<typeof review.create>>, rows=['1']) =>
			review.confirm(owner,draft.previewId,draft.revision,draft.previewId,rows,true);
		const missingSource = await review.create(owner,scope,[{ ...row,sourceReference:undefined }]);
		assert.equal(missingSource.items[0].issues[0].code,'VERIFIED_SOURCE_REQUIRED');
		const manual = await review.create(owner,scope,[row]);
		const code = manual.items[0].occurrenceCode;
		assert.match(code!,/^NONACT-1-4-1-BLOOD-[0-9A-F]{12}$/);
		assert.equal((await review.get(owner,manual.previewId)).items[0].occurrenceCode,code);
		const original = await confirm(manual);
		assert.deepEqual(await confirm(manual),original);
		const record = original.items[0].record;
		assert.equal(record.occurrenceRef,reviewedOccurrenceRef(sourceReference));
		assert.equal(record.occurrenceCode,code);
		const legacyAlias = await review.create(owner,scope,[{ ...row,sourceReference:undefined,occurrenceRef:sourceReference }]);
		assert.equal(legacyAlias.items[0].issues[0].code,'EXISTING_EVIDENCE');
		const csv = await parseEvidenceUpload('evidence.csv',Buffer.from(
			'studentNumber,groupKey,source_reference,kind,ruleKey,reason\nstudent,4.1.blood,Local Blood Bank  /  donation-001,rule,4.1.blood,Matched issuer receipt\n'));
		const repeated = await review.create(owner,scope,csv);
		assert.equal(repeated.items[0].disposition,'unchanged');
		assert.equal((await confirm(repeated)).items[0].record.recordId,record.recordId);
		const workbook = readFileSync(new URL('../fixtures/uc22-source-references.xlsx',import.meta.url));
		const batch = await review.create(owner,scope,await parseEvidenceUpload('evidence.xlsx',workbook));
		assert.deepEqual(batch.items.map(item=>item.disposition),['unchanged','ready']);
		const batchReceipt = await confirm(batch,['1','2']);
		assert.equal(batchReceipt.items.find(item=>item.rowId==='1')?.record.recordId,record.recordId);
		assert.notEqual(batchReceipt.items.find(item=>item.rowId==='2')?.record.occurrenceCode,code);
		const duplicate = await review.create(owner,historical,[row]);
		assert.equal(duplicate.items[0].issues[0].code,'CONFLICTING_EVIDENCE');
		const { sourceReference: _reference, value: _value, ...revoke } = row;
		const revocation = await review.create(owner,scope,[{ ...revoke,action:'revoke',recordId:record.recordId,expectedRevision:record.revision }]);
		const revoked = (await confirm(revocation)).items[0].record;
		assert.equal(revoked.state,'revoked');
		assert.equal(revoked.occurrenceCode,code);
		const restore = await review.create(owner,scope,[{ ...revoke,value:row.value,action:'correct',recordId:record.recordId,expectedRevision:revoked.revision }]);
		const corrected = (await confirm(restore)).items[0].record;
		assert.equal(corrected.state,'confirmed');
		assert.equal(corrected.occurrenceRef,record.occurrenceRef);
		assert.equal(corrected.occurrenceCode,code);
		assert.equal(corrected.recordId,record.recordId);
	});
	await t.test('the additive handbook catalogue preserves old bindings and persists signed reviewed revisions', async () => {
		const historicalDraft = await service.createReview(owner,scope,[donation('pre-handbook-replay')]);
		const historicalReceipt = await service.confirm(owner,command(historicalDraft));
		const oldBindings = (await pool.query('SELECT * FROM "SemesterTrainingPolicy" ORDER BY semester_id')).rows;
		await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='phase_c_requests')
			THEN CREATE ROLE phase_c_requests; END IF; END $$`);
		const handbook = sql('db/migrations/037_handbook_training_policy.sql');
		await pool.query(handbook);
		await pool.query(handbook);
		await pool.query(sql('db/migrations/038_handbook_policy_localization.sql'));
		assert.deepEqual((await pool.query('SELECT * FROM "SemesterTrainingPolicy" ORDER BY semester_id')).rows,oldBindings);
		assert.equal((await readHistoricalTrainingPolicy(pool,'1')).kind,'resolved');
		await assert.rejects(service.createReview(owner,scope,[donation('post-handbook-legacy-write')]),{
			status:409,code:'SCORING_CONFIGURATION_REQUIRED',
		});
		assert.deepEqual(await service.confirm(owner,command(historicalDraft)),historicalReceipt);
		await pool.query(`INSERT INTO "Semester" VALUES (3,'Q22627','2027-01-01','2027-04-30');
			INSERT INTO "SemesterTrainingPolicy" VALUES
				(3,'${handbookPolicyKey}','${configuredPolicyRevision}','manager','test approval','test publication','2026-06-01','2026-07-01')`);
		const bound = await readHistoricalTrainingPolicy(pool,'3');
		assert.equal(bound.kind,'resolved');
		assert.equal(bound.policy.rules.size,75);
		assert.equal(await verifiedPolicyOccurrenceInSemester(pool,'3','2027-01-01T00:00:00+07:00'),true);
		assert.equal(await verifiedPolicyOccurrenceInSemester(pool,'1','2027-01-01T00:00:00+07:00'),false);
		assert.equal(await verifiedPolicyOccurrenceInSemester(pool,'3','2027-07-01T00:00:00+07:00'),false);
		await assert.rejects(pool.query(`UPDATE "TrainingPolicy" SET definition='{}' WHERE policy_key=$1`,[handbookPolicyKey]),
			/immutable/);
		const verifiedFaculty = controlledTrainingEvidenceFaculty(() => ({ assigned:true, currentSemesterId:'3',
			historicalFaculty:new Map(),revision:'handbook-test' }));
		const selection = { ...scope,semesterId:'3' };
		const review = new TrainingEvidenceReviewService(pool,{ faculty:verifiedFaculty,...reviewedEvidencePublication() });
		const options = await review.listOptions(owner,selection);
		const orientation = options.groups.find(group => group.groupKey === '6.4')!;
		assert.equal(orientation.identity,'occurrence');
		assert.ok(orientation.display?.vi.label);
		assert.ok(orientation.rules.every(rule => rule.display?.en.description && rule.display.vi.label));
		assert.equal(orientation.frequency,'round');
		assert.deepEqual(orientation.rules.map(rule => rule.fixedPoints).sort((a,b) => a!-b!),[-20,-10]);
		const donationGroup = options.groups.find(group => group.groupKey === '4.2')!;
		assert.equal(donationGroup.identity,'semester_assessment');
		assert.equal(donationGroup.frequency,'reviewed_semester');
		const row = { studentNumber:studentId,sourceReference:'Student Affairs / orientation round-1',
			reason:'Verified file places the outcome in term 3',value:{ kind:'rule',ruleKey:'6.4.incomplete-attendance' } };
		const draft = await review.create(owner,selection,[row]);
		assert.equal(draft.items[0].proposedPoints,'-20');
		const confirm = (item: typeof draft) => review.confirm(owner,item.previewId,item.revision,item.previewId,['1'],true);
		const receipt = await confirm(draft);
		assert.deepEqual(await confirm(draft),receipt);
		const record = receipt.items[0].record;
		assert.equal(record.rawPoints,'-20');
		assert.match(record.occurrenceCode!,/^NONACT-3-6-4-/);
		const repeated = await review.create(owner,selection,[{ ...row,sourceReference:'student affairs  /  ORIENTATION ROUND-1' }]);
		assert.equal(repeated.items[0].disposition,'unchanged');
		const displayCode = await review.create(owner,selection,[{ ...row,sourceReference:record.occurrenceCode }]);
		assert.equal(displayCode.items[0].issues[0].code,'VERIFIED_SOURCE_REQUIRED');
		const correction = await review.create(owner,selection,[{ studentNumber:studentId,action:'correct',
			recordId:record.recordId,expectedRevision:record.revision,reason:'Verified full attendance and unsuccessful assessment',
			value:{ kind:'rule',ruleKey:'6.4.failed-assessment' } }]);
		const corrected = (await confirm(correction)).items[0].record;
		assert.equal(corrected.rawPoints,'-10');
		assert.equal(corrected.occurrenceRef,record.occurrenceRef);
		assert.equal(corrected.occurrenceCode,record.occurrenceCode);
		assert.deepEqual((await pool.query('SELECT reviewed_points FROM "TrainingPolicyEvidence" WHERE policy_key=$1 ORDER BY evidence_id',
			[handbookPolicyKey])).rows.map(row => row.reviewed_points),['-20','-10']);
		const publication = new TrainingAssessmentPublisher(pool,verifiedFaculty);
		const assessment = await publication.publish({ actor:owner,studentId,semesterId:'3',facultyId:'A',
			reason:'Verified temporary leave in the assessment term',expectedVerifiedAt:null,
			facts:{ discipline:'none',disability:false,suspended:false,expelled:false,handbookStatus:'temporary_leave' } });
		assert.equal(assessment.handbookStatus,'temporary_leave');
		await assert.rejects(pool.query(`INSERT INTO "TrainingPolicyEvidence"
			(student_user_id,semester_id,policy_key,rule_key,occurrence_key,evidence_ref,reviewed_points,status,verified_by_user_id,verified_at)
			VALUES ($1,3,$2,'6.4.incomplete-attendance','bad','bad',20,'verified',$3,now())`,
			[studentId,handbookPolicyKey,owner]),{code:'23514'});
	});
});
