import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import pg from 'pg';
import { hostedPolicySql, trainingPolicySeed } from '../helpers/trainingPolicySeed.ts';
import { readHistoricalTrainingPolicy, resolveHistoricalTrainingPolicy } from '../../src/repositories/TrainingPolicyRepository.ts';
import { interpretationRevision, loadTrainingPolicy, metadataFingerprint, policyKey } from '../../src/services/TrainingPolicyInterpretation.ts';
import { validateTrainingPolicyEntry } from '../../src/services/TrainingPolicyEvaluator.ts';

const sql = (file: string) => readFileSync(new URL('../../../' + file, import.meta.url), 'utf8');
const numbered = sql('db/migrations/019_function7_training_policy.sql');
const bindingSql = sql('db/migrations/020_function7_semester_training_policy.sql');
const pending = sql('supabase/pending/20261207092000_db_020_function7_semester_training_policy.sql');
const seed = trainingPolicySeed();
const base = sql('db/schema.sql');
const databaseUrl = process.env.FUNCTION7_POLICY_TEST_DATABASE_URL;

test('A38–A39 policy resolver selects only the requested approved semester and exact revision', () => {
	const previous = { semesterId:'1', policyKey, interpretationRevision, approvedBy:'owner',
		approvalRef:'approved', publicationRef:'published', approvedAt:'2025-01-01T00:00:00Z', publishedAt:'2025-01-02T00:00:00Z' };
	const next = { ...previous, semesterId:'2', interpretationRevision:'controlled-next-revision' };
	const effectiveAt = '2025-09-01T00:00:00+07:00';
	const load = (key: string, revision: string, metadata: typeof seed) => {
		const interpretation = loadTrainingPolicy(key, interpretationRevision, metadata)!;
		if (revision === interpretationRevision) return interpretation;
		const rules = new Map(interpretation.rules);
		const original = rules.get('4.1.blood')!;
		rules.set(original.key, { ...original, points:6 });
		return { ...interpretation, revision, rules };
	};
	for (const [semesterId,points] of [['1',5],['2',6],['1',5]] as const) {
		const result = resolveHistoricalTrainingPolicy(semesterId, { effectiveAt, bindings:[next,previous],metadata:seed },load);
		assert.equal(result.kind,'resolved');
		const entry = validateTrainingPolicyEntry(result.policy,{ kind:'rule',ruleKey:'4.1.blood' });
		assert.equal(entry.kind,'accepted');
		assert.equal(entry.points,points);
	}
	for (const [bindings,reason] of [[[],'missing'],[[previous,previous],'ambiguous'],
		[[{ ...previous, publicationRef:'' }],'unapproved'],[[next],'incompatible']] as const) {
		assert.deepEqual(resolveHistoricalTrainingPolicy(bindings[0]?.semesterId ?? '1', { effectiveAt,bindings,metadata:seed }),
			{ kind:'unavailable',reason });
	}
	assert.deepEqual(resolveHistoricalTrainingPolicy('1',{ effectiveAt,bindings:[{ ...previous,publishedAt:effectiveAt }],metadata:seed }),
		{ kind:'unavailable',reason:'unapproved' });
});

test('U12 PostgreSQL numbered fresh and populated upgrade, hosted parity, replay, immutability, drift and roles',
	{ skip: !databaseUrl }, async () => {
	const uri = new URL(databaseUrl!);
	assert(['127.0.0.1','localhost','[::1]'].includes(uri.hostname) && uri.pathname === '/postgres',
		'Use a disposable loopback PostgreSQL cluster with a postgres maintenance database');
	const admin = new pg.Client({ connectionString: uri.href });
	await admin.connect();
	const ids: string[] = [];
	async function scratch() {
		const name = 'function7_test_policy_' + randomUUID().replaceAll('-','');
		await admin.query('CREATE DATABASE ' + name);
		ids.push(name);
		const target = new URL(uri.href);
		target.pathname = '/' + name;
		const db = new pg.Client({ connectionString:target.href });
		await db.connect();
		return db;
	}
	const local = await scratch();
	const hosted = await scratch();
	const upgrade = await scratch();
	const populated = await scratch();
	try {
		assert.equal(bindingSql,pending);
		for (const db of [local,hosted,upgrade,populated]) {
			await db.query(base.slice(base.indexOf('CREATE TABLE "Role"')));
			await db.query(sql('db/migrations/001_schema_migrations.sql'));
		}
		await admin.query(`DO $$ BEGIN
			IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='app_runtime') THEN CREATE ROLE app_runtime; END IF;
		END $$`);
		await local.query(numbered);
		await local.query(bindingSql);
		await hosted.query(hostedPolicySql);
		await hosted.query(pending);
		await upgrade.query(hostedPolicySql);
		const fixture = `
			INSERT INTO "User" (user_id,email,password_hash,full_name) VALUES ('owner','fixture@example.invalid','test','Owner');
			INSERT INTO "Faculty" (faculty_id,code,name) VALUES ('F7','F7','Fixture');
			INSERT INTO "Student" (user_id,faculty_id,enrollment_year) VALUES ('owner','F7',2024);
			INSERT INTO "Semester" (semester_id,quarter_academic_year,starts_at,ends_at) VALUES
				(1,'Q12627','2026-09-01','2026-12-31'),(2,'Q22627','2027-01-01','2027-04-01');
		`;
		await populated.query(fixture);
		await populated.query(numbered);
		await populated.query(bindingSql);
		assert.deepEqual((await populated.query('SELECT semester_id FROM "Semester" ORDER BY semester_id')).rows,
			[{ semester_id:1 }, { semester_id:2 }]);
		assert.deepEqual(await readHistoricalTrainingPolicy(populated,'1'),{ kind:'unavailable',reason:'missing' });
		await upgrade.query(fixture);
		await upgrade.query(`INSERT INTO "TrainingPolicyEvidence"
			(student_user_id,semester_id,policy_key,rule_key,occurrence_key,evidence_ref)
			VALUES ('owner',1,'${policyKey}','4.1.blood','fixture','internal:fixture')`);
		await upgrade.query(numbered);
		await upgrade.query(bindingSql);
		assert.equal((await upgrade.query('SELECT evidence_ref FROM "TrainingPolicyEvidence"')).rows[0].evidence_ref,'internal:fixture');
		for (const db of [local,hosted,upgrade,populated]) {
			await db.query(bindingSql);
			assert.equal(+((await db.query('SELECT count(*) FROM "TrainingPolicySection"')).rows[0].count),29);
			assert.equal(+((await db.query('SELECT count(*) FROM "TrainingPolicyRule"')).rows[0].count),74);
			const metadata = {
				definition: (await db.query('SELECT definition FROM "TrainingPolicy"')).rows[0].definition,
				sections: (await db.query('SELECT section_key AS "sectionKey",category FROM "TrainingPolicySection"')).rows,
				rules: (await db.query('SELECT rule_key AS "ruleKey",section_key AS "sectionKey",metadata FROM "TrainingPolicyRule"')).rows,
			};
			assert.equal(metadataFingerprint(metadata),metadataFingerprint(seed));
			for (const table of ['TrainingPolicy','TrainingPolicySection','TrainingPolicyRule']) {
				await assert.rejects(db.query('DELETE FROM "' + table + '"'), /immutable/);
				await assert.rejects(db.query('UPDATE "' + table + '" SET policy_key=policy_key'), /immutable/);
			}
			assert.equal((await db.query(`SELECT has_table_privilege('app_runtime','"SemesterTrainingPolicy"','INSERT') AS writable`)).rows[0].writable,false);
		}
		const absence = await local.query(`SELECT to_regclass('"ActivityTopicCredit"') AS topic,
			EXISTS(SELECT FROM information_schema.columns WHERE table_name='Activity' AND column_name='training_policy_key') AS activity`);
		assert.deepEqual(absence.rows[0],{ topic:null,activity:false });
		await local.query(numbered);
		await upgrade.query(numbered);
		assert.equal((await local.query("SELECT count(*) FROM schema_migrations WHERE name LIKE '01%training_policy' OR name LIKE '020%training_policy'")).rows[0].count,'2');
		await local.query(fixture);
		assert.deepEqual(await readHistoricalTrainingPolicy(local,'1'),{ kind:'unavailable',reason:'missing' });
		const insert = `INSERT INTO "SemesterTrainingPolicy" VALUES (1,$1,$2,'owner','approved','published','2026-06-01',$3)`;
		await assert.rejects(local.query(insert,[policyKey,interpretationRevision,'2026-09-01T00:00:00+07:00']),/precede/);
		await local.query(insert,[policyKey,interpretationRevision,'2026-07-01']);
		assert.equal((await readHistoricalTrainingPolicy(local,'1')).kind,'resolved');
		assert.deepEqual(await readHistoricalTrainingPolicy(local,'2'),{ kind:'unavailable',reason:'missing' });
		await assert.rejects(local.query('UPDATE "SemesterTrainingPolicy" SET approval_ref=approval_ref'),/immutable/);
		await upgrade.query('ALTER TABLE "TrainingPolicyRule" DISABLE TRIGGER training_rule_immutable');
		await upgrade.query(`UPDATE "TrainingPolicyRule" SET metadata=jsonb_set(metadata,'{points}','6') WHERE rule_key='4.1.blood'`);
		await upgrade.query('ALTER TABLE "TrainingPolicyRule" ENABLE TRIGGER training_rule_immutable');
		await assert.rejects(upgrade.query(numbered),/incompatible published policy seed/);
		await upgrade.query('ROLLBACK');
		assert.equal((await upgrade.query('SELECT evidence_ref FROM "TrainingPolicyEvidence"')).rows[0].evidence_ref,'internal:fixture');
		await local.query('ALTER TABLE "TrainingPolicyEvidence" ADD COLUMN drift text');
		await assert.rejects(local.query(numbered),/incompatible policy columns/);
		await local.query('ROLLBACK');
	} finally {
		await Promise.all([local.end(),hosted.end(),upgrade.end(),populated.end()]);
		for (const id of ids) await admin.query('DROP DATABASE ' + id);
		await admin.end();
	}
});
