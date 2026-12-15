import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import type { Pool } from 'pg';
import { test } from 'node:test';
import { withTransaction } from '../../src/repositories/AdminAudit.ts';
import { claimActivityAward, inspectActivityAward } from '../../src/repositories/ActivityAwardRepository.ts';
import { readApprovedActivityBaseConfiguration, recordActivityBaseRuleLink } from '../../src/repositories/ActivityTrainingPolicyRepository.ts';
import { parseRequestId, readManagedRequest } from '../../src/repositories/RequestWorkflowRepository.ts';
import { distinctEntitlementRevision, policyKey } from '../../src/services/TrainingPolicyInterpretation.ts';
import { policyOccurrenceEntitlementRef } from '../../src/services/TrainingPolicyOccurrence.ts';
import { applyRequestsMigration, requestsDatabaseUrl, requestsFixture, requestsServices } from '../helpers/requestsPostgres.ts';

const project = new URL('../../../',import.meta.url);
const migrationSql = (name: string) => readFile(new URL('db/migrations/'+name+'.sql',project),'utf8');
const numberedNames = [
	'023_function10_requests','024_function7_internal_appeal_rule_link','025_function7_recognition_entitlement',
];

test('request identities are parsed without bigint rounding or alternate public representations', () => {
	assert.deepEqual(parseRequestId('1'), { namespace: 'appeal', id: '1' });
	assert.deepEqual(parseRequestId('m-9223372036854775807'), { namespace: 'managed', id: '9223372036854775807' });
	for (const invalid of ['01', 'm-0', 'm-9223372036854775808', '1.0', ' 1', 'M-1']) {
		assert.equal(parseRequestId(invalid), null);
	}
});

test('023 preserves a populated legacy anchor and supports independent UC-33, scoped constraints and replay',
	{ skip: !requestsDatabaseUrl }, async t => {
		const { pool, close } = await requestsFixture();
		t.after(close);
		await pool.query(`INSERT INTO "Appeal"(submitted_by_user_id,type,description,status)
			VALUES('f7-s1','recognition','Existing appeal','pending_assignment')`);
		await pool.query(`INSERT INTO "AppealEvidence"(appeal_id,storage_key,mime_type,size_bytes)
			VALUES(1,'legacy-fixture','application/pdf',42)`);
		const preserved = () => pool.query(`SELECT
			(SELECT jsonb_agg(to_jsonb(a)) FROM "Appeal" a) AS appeals,
			(SELECT jsonb_agg(to_jsonb(e)) FROM "AppealEvidence" e) AS evidence,
			(SELECT count(*) FROM "TrainingPolicyRule") AS rules,
			(SELECT count(*) FROM "Registration") AS registrations`);
		const before = (await preserved()).rows;
		await applyRequestsMigration(pool);
		const ledger = () => pool.query("SELECT applied_at FROM schema_migrations WHERE name='023_function10_requests'");
		const first = (await ledger()).rows;
		assert.equal(first.length, 1);
		assert.equal((await pool.query('SELECT count(*) FROM "ManagedRequest"')).rows[0].count, '0');
		const { stage, workflow, filing, file, evidence } = requestsServices(pool);
		assert.deepEqual(Object.keys(await evidence.readLegacyOwner('f7-s1', '1', '1', false)).sort(),
			['available', 'mimeType', 'sizeBytes', 'uploadedAt']);
		await assert.rejects(evidence.readLegacyOwner('f7-s1', '1', '1', true), { code: 'EVIDENCE_UNAVAILABLE' });
		await assert.rejects(evidence.readLegacyOwner('f7-s2', '1', '1', true), { code: 'NOT_FOUND' });
		const handle = (await stage('uc33')).original.handle;
		const created = await workflow.file('f7-s1', 'f33', { ...filing('uc33', handle),
			subject: { kind: 'non_activity_score_appeal', policySubject: 'fixture-subject', claim: 'missing' } });
		assert.match(created.current.requestId, /^m-[1-9]/);
		assert.equal(await withTransaction(pool, db => readManagedRequest(db, '1')), null);
		await file('second', 'f7-s2');
		await assert.rejects(pool.query(`UPDATE "ManagedRequest" SET owner_id='f7-s2' WHERE request_id=1`), { code: '23514' });
		await assert.rejects(pool.query(`INSERT INTO "ManagedRequestRevisionEvidence"(request_id,revision,evidence_id)
			VALUES(1,1,2)`), { code: '23503' });
		await assert.rejects(pool.query(`INSERT INTO "ManagedRequest"
			(owner_id,semester_id,kind,activity_id,registration_id,base_award_subject,status)
			VALUES('f7-s1',1,'activity_score_appeal','F7-ACT',2,'fixture','pending_assignment')`), { code: '23503' });
		await assert.rejects(pool.query(`UPDATE "ManagedRequest" SET status='approved',version=version+1 WHERE request_id=1`),
			{ code: '23514' });
		await assert.rejects(pool.query(`DELETE FROM "ManagedRequestRevision" WHERE request_id=1`), { code: '23514' });
		await assert.rejects(pool.query(`INSERT INTO "FacultyAppealWindow"
			(faculty_id,scoring_semester_id,opens_at,closes_at,updated_by_user_id)
			VALUES('F7',1,now(),now(),'f7-manager')`), { code: '23514' });
		const restricted = await withTransaction(pool, async db => {
			await db.query('SET LOCAL ROLE pg_read_all_data');
			return (await db.query('SELECT count(*) FROM "ManagedRequestEvidencePayload"')).rows[0].count;
		});
		assert.equal(restricted, '0');
		await applyRequestsMigration(pool);
		assert.deepEqual((await ledger()).rows, first);
		assert.deepEqual((await preserved()).rows, before);
		assert.equal((await pool.query('SELECT count(*) FROM "ManagedRequest"')).rows[0].count, '2');
	});

async function seedSharedLegacy(pool: Pool) {
	const activityId = 'F7-ACT';
	const rule = '1.3.2.participation';
	await pool.query(`INSERT INTO "ScoreCriterion"(code,name) VALUES ('F1','Retained Function 7 criterion');
		INSERT INTO "ScoringPolicyVersion"(criterion_id,semester_id,activation_at,activated_at,weight,min_points,max_points,semester_cap)
			VALUES (1,1,'2026-08-31T17:00Z','2026-08-01T00:00Z',1,0,20,20);
		UPDATE "Activity" SET scoring_semester_id=1,status='completed' WHERE activity_id='F7-ACT';
		INSERT INTO "ActivityScore" VALUES ('F7-ACT',1,5);
		INSERT INTO "Participation"(registration_id,verified_by_user_id) VALUES (1,'f7-manager'),(2,'f7-manager');
		INSERT INTO "Appeal"(submitted_by_user_id,activity_id,type,issue_type,description,status,reviewed_by_user_id,reviewed_at,response)
			VALUES ('f7-s2','F7-ACT','score_correction','missing_score','Retained Appeal','approved','f7-manager',now(),'Verified');
		WITH approved AS (
			INSERT INTO "Appeal"(submitted_by_user_id,type,description,status,reviewed_by_user_id,reviewed_at,response)
			VALUES ('f7-s1','recognition','Retained external award','approved','f7-manager',now(),'Verified') RETURNING appeal_id
		), detail AS (
			INSERT INTO "RecognitionRequestDetail"(appeal_id,title,occurred_at,is_internal,category,target_semester_id)
			SELECT appeal_id,'Retained external award','2026-09-10T09:00:00+07:00',false,'academic',1 FROM approved RETURNING appeal_id,title,occurred_at
		), recognized AS (
			INSERT INTO "Recognition"(appeal_id,student_user_id,title,occurred_at,semester_id,criterion_id,policy_version_id,verified_by_user_id)
			SELECT appeal_id,'f7-s1',title,occurred_at,1,1,1,'f7-manager' FROM detail RETURNING recognition_id
		) INSERT INTO "TrainingScore"(recognition_id,policy_version_id,criterion_id,semester_id,base_points,weighted_points,points_awarded,awarded_by_user_id)
			SELECT recognition_id,1,1,1,5,5,5,'f7-manager' FROM recognized`);
	await pool.query(`INSERT INTO "SemesterTrainingPolicy" VALUES
		(1,$1,$2,'f7-manager','preserved policy','fixture publication','2026-04-01','2026-05-01')`,[policyKey,distinctEntitlementRevision]);
	await pool.query(`INSERT INTO "ActivityTrainingPolicy" VALUES
		($1,1,$2,$3,'required_numeric_base',$4,1,1,'f7-manager','base-binding','base publication','2026-06-01','2026-07-01')`,
	[activityId,policyKey,distinctEntitlementRevision,rule]);
	let internalId: string | undefined;
	await withTransaction(pool,async db => {
		const config = await readApprovedActivityBaseConfiguration(db,{ activityId,scoringSemesterId:'1' },true);
		assert(config?.mode === 'required_numeric_base');
		for (const [index,studentId] of ['f7-s1','f7-s2'].entries()) {
			const result = await claimActivityAward(db,{ activityId,studentId },config.legacy,
				index ? { origin:'internal_appeal',appealId:'1' } : { origin:'participation' },async client => {
					const { rows:[score] } = await client.query<{ id:string }>(`INSERT INTO "TrainingScore"
						(participation_id,policy_version_id,criterion_id,semester_id,base_points,weighted_points,points_awarded,awarded_by_user_id)
						VALUES ($1,1,1,1,5,5,5,'f7-manager') RETURNING score_id::text AS id`,[index+1]);
					return score.id;
				});
			assert(result.kind === 'claimed');
			if (index) internalId = result.scoreId;
			else await recordActivityBaseRuleLink(db,result.scoreId,config);
		}
	});
	assert(internalId);
	return { activityId,internalId };
}

test('023–025 follow the numbered ledger and existing hosted packaging conventions',async () => {
	const directory = (path: string) => readdir(new URL(path+'/',project));
	const numbered = (await directory('db/migrations')).filter(file => /^[0-9]{3}_.*\.sql$/.test(file)).sort();
	const names = numberedNames.map(name => name+'.sql');
	const start = numbered.indexOf(names[0]);
	assert.ok(start >= 0);
	assert.deepEqual(numbered.slice(start,start+names.length),names);
	const hosted = await directory('supabase/migrations');
	const pending = await directory('supabase/pending');
	for (const name of numberedNames) {
		const matches = hosted.filter(file => file.endsWith('_'+name+'.sql'));
		assert.equal(matches.length, 1, name);
		assert(!pending.some(file => file.endsWith('_'+name+'.sql')));
		const hostedSql = await readFile(new URL(`supabase/migrations/${matches[0]}`,project),'utf8');
		assert.equal(hostedSql,await migrationSql(name));
	}
	for (const [stamp,name] of [
		['20261207092000','020_function7_semester_training_policy'],
		['20261207093000','021_function7_training_evidence'],
		['20261207094000','022_function7_activity_policy_binding'],
	]) {
		const hostedSql = await readFile(new URL(`supabase/pending/${stamp}_db_${name}.sql`,project),'utf8');
		assert.equal(hostedSql,await migrationSql(name));
	}
});

for (const populated of [false,true]) test(`023–025 preserve ${populated ? 'populated shared history' : 'fresh Requests storage'} through rollback and replay`,
	{ skip:!requestsDatabaseUrl },async t => {
	const { pool,close } = await requestsFixture();
	t.after(close);
	const legacy = populated ? await seedSharedLegacy(pool) : undefined;
	const linkAppeal = () => withTransaction(pool,async db => {
		assert(legacy);
		const config = await readApprovedActivityBaseConfiguration(db,{ activityId:legacy.activityId,scoringSemesterId:'1' });
		assert(config?.mode === 'required_numeric_base');
		await recordActivityBaseRuleLink(db,legacy.internalId,config);
	});
	if (legacy) await assert.rejects(linkAppeal(),/compatible participation claim/);
	const preserved = async () => (await pool.query(`SELECT
		ARRAY(SELECT to_jsonb(a) FROM "Appeal" a ORDER BY appeal_id) AS appeals,
		ARRAY(SELECT to_jsonb(r) FROM "Recognition" r ORDER BY recognition_id) AS recognition,
		ARRAY(SELECT to_jsonb(s) FROM "TrainingScore" s ORDER BY score_id) AS scores,
		ARRAY(SELECT to_jsonb(c) FROM "ActivityScoreAwardClaim" c ORDER BY student_id) AS claims,
		ARRAY(SELECT to_jsonb(p) FROM "Participation" p ORDER BY participation_id) AS participation`)).rows[0];
	const ledger = async () => (await pool.query(`SELECT name,applied_at FROM schema_migrations WHERE name=ANY($1::text[]) ORDER BY name`,
		[numberedNames])).rows;
	const signature = async () => (await pool.query(`SELECT to_regclass('"ManagedRequest"')::text AS head,
		to_regclass('"RecognitionEntitlement"')::text AS recognition,
		pg_get_functiondef('function7_score_rule_link_check()'::regprocedure) AS rule_link`)).rows[0];
	const before = await preserved();
	for (const name of numberedNames) {
		const sql = await migrationSql(name);
		const beforeLedger = await ledger();
		const beforeSchema = await signature();
		const failing = sql.replace(/COMMIT;\s*$/,'SELECT 1/0;\nCOMMIT;');
		assert.notEqual(failing,sql);
		const client = await pool.connect();
		try {
			await assert.rejects(client.query(failing),{ code:'22012' });
			await client.query('ROLLBACK');
		} finally { client.release(); }
		assert.deepEqual(await ledger(),beforeLedger);
		assert.deepEqual(await signature(),beforeSchema);
		assert.deepEqual(await preserved(),before);
		await pool.query(sql);
	}
	const applied = await ledger();
	assert.deepEqual(applied.map(row => row.name),numberedNames);
	assert.deepEqual(await preserved(),before);
	assert.equal((await pool.query('SELECT FROM "RecognitionEntitlement"')).rowCount,0);
	assert.equal((await pool.query('SELECT FROM "ManagedRequest"')).rowCount,0);
	if (legacy) {
		await linkAppeal();
		const claim = await withTransaction(pool,db => inspectActivityAward(db,{ activityId:legacy.activityId,studentId:'f7-s2' }));
		assert(claim.kind === 'claimed' && claim.origin === 'internal_appeal');
		await pool.query(`INSERT INTO "RecognitionEntitlement"
			(score_id,student_id,occurrence_ref,entitlement_ref,policy_key,interpretation_revision,rule_key)
			SELECT score_id,'f7-s1','external:retained',$1,$2,$3,'1.3.1.participation' FROM "TrainingScore" WHERE recognition_id IS NOT NULL`,
		[policyOccurrenceEntitlementRef('f7-s1','external:retained','1.3.1.participation'),policyKey,distinctEntitlementRevision]);
		await assert.rejects(pool.query('DELETE FROM "RecognitionEntitlement"'),{ code:'23514' });
	}
	await requestsServices(pool).file('migration-replay');
	const additive = async () => (await pool.query(`SELECT
		ARRAY(SELECT to_jsonb(r) FROM "ManagedRequest" r ORDER BY request_id) AS requests,
		ARRAY(SELECT to_jsonb(m) FROM "RecognitionEntitlement" m ORDER BY score_id) AS mappings,
		ARRAY(SELECT to_jsonb(l) FROM "TrainingScoreRuleLink" l ORDER BY score_id) AS links,
		ARRAY(SELECT to_jsonb(c) FROM "RequestNoticeCorrelation" c ORDER BY notification_id) AS notices`)).rows[0];
	const recorded = await additive();
	for (const name of numberedNames) await pool.query(await migrationSql(name));
	assert.deepEqual(await ledger(),applied);
	assert.deepEqual(await additive(),recorded);
	const restricted = await withTransaction(pool,async db => {
		await db.query('SET LOCAL ROLE pg_read_all_data');
		return (await db.query(`SELECT (SELECT count(*) FROM "ManagedRequestEvidencePayload") AS bytes,
			(SELECT count(*) FROM "RequestNoticeCorrelation") AS correlation,(SELECT count(*) FROM "RecognitionEntitlement") AS maps,
			(SELECT count(*) FROM "TrainingScoreRuleLink") AS links`)).rows[0];
	});
	assert.deepEqual(restricted,{ bytes:'0',correlation:'0',maps:'0',links:'0' });
	await assert.rejects(withTransaction(pool,async db => {
		await db.query('SET LOCAL ROLE pg_read_all_data');
		await db.query('DELETE FROM "RecognitionEntitlement"');
	}),{ code:'42501' });
});
