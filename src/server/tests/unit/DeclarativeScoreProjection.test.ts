import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { PoolClient } from 'pg';
import { declarativeActivityBaseRule } from '../../src/repositories/ActivityTrainingPolicyRepository.ts';
import { declarativeCriterionCode, readDeclarativeScoreProjection } from '../../src/repositories/DeclarativeScoreProjection.ts';
import { compileTrainingPolicy } from '../../src/services/TrainingPolicyCompiler.ts';
import { allowsDeclarativePolicyLane } from '../../src/services/TrainingPolicyDeclarativeEvaluation.ts';
import { publishActivityWithScoring, type ActivityScoringPublication } from '../../src/services/ActivityPolicyPublisher.ts';

function load(name: string) {
	const compiled = compileTrainingPolicy(readFileSync(new URL(`../../../db/datasets/handbook-policy-${name}.json`, import.meta.url)));
	assert.equal(compiled.status, 'valid');
	return compiled;
}
const d4 = load('d4');
const excluded = ['2.3.social-survey', '3.1.university-or-higher', '3.1.faculty', '3.10.consultation-dialogue'];

for (const [suffix, digest] of [
	['', '7b67e3d2e43efd2aefe0d98e1ea7a27bd86f8c950c58bdda1326eeccaf0fd5d8'],
	['-school-wide', '63d786887531b6a407b7b45d5cc2fe5afc6a3198ffc55d2e3564bae23f4ed39a'],
]) {
	test(`D4${suffix} changes only the approved scoring lanes under a new catalogue identity`, () => {
		const before = load('d1' + suffix);
		const after = load('d4' + suffix);
		assert.equal(after.digest, digest);
		assert.notEqual(after.policyKey, before.policyKey);
		assert.deepEqual(after.canonicalPackage.sections, before.canonicalPackage.sections);
		assert.deepEqual(structuredClone(after.canonicalPackage.definition), structuredClone({
			...before.canonicalPackage.definition, id: after.policyKey, source: after.canonicalPackage.definition.source,
		}));
		assert.deepEqual(structuredClone(after.canonicalPackage.rules), structuredClone(before.canonicalPackage.rules.map(rule => excluded.includes(rule.ruleKey)
			? { ...rule, metadata: { ...rule.metadata, scoring: { ...rule.metadata.scoring,
				allowedLanes: rule.metadata.scoring.allowedLanes.filter(lane => lane !== 'reviewed_activity') } } }
			: rule)));
		const policy = after.interpretation;
		for (const key of excluded) {
			const rule = policy.rules[key]!;
			assert.ok(declarativeActivityBaseRule({ compiled: after }, key));
			assert.ok(allowsDeclarativePolicyLane(policy, rule, 'recognition'));
			assert.equal(allowsDeclarativePolicyLane(policy, rule, 'reviewed_activity'), false);
		}
		const firstRound = policy.rules['1.6.first-round']!;
		assert.ok(allowsDeclarativePolicyLane(policy, firstRound, 'reviewed_activity'));
		assert.ok(allowsDeclarativePolicyLane(policy, firstRound, 'recognition'));
		assert.equal(declarativeActivityBaseRule({ compiled: after }, firstRound.rule.ruleKey), null);
		const baseRules = Object.keys(policy.rules).flatMap(key => declarativeActivityBaseRule({ compiled: after }, key) ?? []);
		assert.equal(baseRules.length, 12);
		assert.deepEqual(baseRules.filter(rule => rule.sectionKey === '3.1').map(rule => rule.ruleKey),
			['3.1.faculty', '3.1.university-or-higher']);
	});
}

const activationAt = '2026-12-18T09:00:00.001234Z';
const entry = { ruleKey: '3.1.faculty', criterionId: '18', policyVersionId: '42', approvalRef: 'synthetic-fixture',
	activationAt, activatedAt: activationAt };
const bound = {
	kind: 'resolved', profile: 'declarative', compiled: d4,
	receipt: {} as never,
	binding: { semesterId: '20261', policyKey: d4.policyKey, interpretationRevision: d4.evaluator,
		packageDigest: d4.digest, populationRef: 'standard-full-time', publicationRef: 'fixture-catalogue',
		approvedByUserId: 'fixture-admin', assignedByUserId: 'fixture-admin', approvalRef: 'fixture-policy',
		bindingRef: 'fixture-binding', boundAt: '2026-12-20T09:00:00Z', mode: 'current', db03Projections: [entry] as unknown },
} as const;

test('DB03 uses a stable, exact identity for same-point variants and different terms or policy revisions', () => {
	const scope = bound.binding;
	const code = declarativeCriterionCode(scope, entry.ruleKey);
	assert.match(code, /^TP03V1-[A-Za-z0-9_-]{43}$/);
	assert.equal(code, declarativeCriterionCode({ ...scope }, entry.ruleKey));
	for (const [identity, rule] of [
		[scope, '2.3.social-survey'], [scope, '3.1.university-or-higher'],
		[{ ...scope, semesterId: '20262' }, entry.ruleKey],
		[{ ...scope, packageDigest: '0'.repeat(64) }, entry.ruleKey],
		[{ ...scope, policyKey: 'other' }, entry.ruleKey],
	] as const) assert.notEqual(code, declarativeCriterionCode(identity, rule));
});

test('Base and Recognition share one exact query, with caller-controlled row locks', async () => {
	let rowCount = 1;
	const db = { query: async (sql: string, values: unknown[]) => {
		assert.match(sql, /\(v.semester_id,v.criterion_id,v.policy_version_id\)=\(\$1,\$2,\$3\)/);
		assert.match(sql, /v.min_points=\$5 AND v.max_points=\$5/);
		assert.match(sql, /v.activation_at=\$6 AND v.activated_at=\$7/);
		assert.match(sql, /FOR SHARE OF s,c,v/);
		assert.deepEqual(values, ['20261', '18', '42', declarativeCriterionCode(bound.binding,entry.ruleKey), 5,
			activationAt, activationAt, bound.binding.boundAt, 'current']);
		return { rowCount };
	} } as Pick<PoolClient, 'query'>;
	const expected = { criterionId: '18', policyVersionId: '42', approvalRef: 'synthetic-fixture' };
	for (const lane of ['base_activity', 'recognition'] as const) {
		assert.deepEqual(await readDeclarativeScoreProjection(db,bound,entry.ruleKey,lane,5,true),expected);
	}
	for (rowCount of [0, 2]) assert.equal(await readDeclarativeScoreProjection(db,bound,entry.ruleKey,'recognition',5,true),null);
});

test('DB03 rejects absent, ambiguous, malformed or incompatible authorization without a fallback query', async () => {
	const db = { query: async () => assert.fail('Queried without exact authorization') } as Pick<PoolClient, 'query'>;
	for (const db03Projections of [undefined, [], [entry,entry], [entry,{ ...entry,ruleKey:'2.3.social-survey' }],
		[{ ...entry,activationAt:'2026-02-31T09:00:00Z' }], [{ ...entry,criterionId:'9223372036854775808' }]]) {
		assert.equal(await readDeclarativeScoreProjection(db,{ ...bound,binding:{ ...bound.binding,db03Projections } },
			entry.ruleKey,'base_activity',5,false),null);
	}
	assert.equal(await readDeclarativeScoreProjection(db,
		{ ...bound,binding:{ ...bound.binding,packageDigest:'0'.repeat(64) } },entry.ruleKey,'base_activity',5,false),null);
	assert.equal(await readDeclarativeScoreProjection(db,bound,entry.ruleKey,'base_activity',10,false),null);
	assert.equal(await readDeclarativeScoreProjection(db,bound,'1.6.first-round','base_activity',5,false),null);
});

test('Activity scoring publication requires an open transaction and unwinds its savepoint on failure', async () => {
	const input: ActivityScoringPublication = { actor:'fixture-manager',activityId:'fixture-activity',expectedActivityVersion:1,
		semesterId:'20261',policyKey:d4.policyKey,interpretationRevision:d4.evaluator,packageDigest:d4.digest,
		publicationRef:'fixture-publish',reason:'Synthetic test',mode:'participation_only' };
	const callback = async () => assert.fail('Transition ran without live authorization');
	const withoutTransaction = { query: async (sql:string) => {
		assert.equal(sql,'SAVEPOINT activity_scoring_publication');
		throw new Error('SAVEPOINT can only be used in transaction blocks');
	} } as PoolClient;
	await assert.rejects(publishActivityWithScoring(withoutTransaction,input,callback),/transaction blocks/);
	const statements: string[] = [];
	const unavailableAuthority = { query: async (sql:string) => {
		statements.push(sql);
		return sql.includes('pg_try_advisory_xact_lock_shared') ? { rows:[{ held:false }] } : { rows:[] };
	} } as PoolClient;
	await assert.rejects(publishActivityWithScoring(unavailableAuthority,input,callback),{ code:'EVIDENCE_CONFLICT' });
	assert.deepEqual(statements.slice(-2),['ROLLBACK TO SAVEPOINT activity_scoring_publication',
		'RELEASE SAVEPOINT activity_scoring_publication']);
});
