import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Pool, PoolClient } from 'pg';
import { TrainingPolicyTextRepository, type PolicyTextKind, type PolicyTextLocale } from '../../src/repositories/TrainingPolicyTextRepository.ts';
import { TrainingSectionRepository } from '../../src/repositories/TrainingSectionRepository.ts';
import { handbookPolicyKey, policyKey } from '../../src/services/TrainingPolicyInterpretation.ts';

const read = (path: string) => readFileSync(new URL('../../../db/' + path, import.meta.url), 'utf8');
const dataset = JSON.parse(read('datasets/handbook-policy-text.vi-en.json'));
const handbook = JSON.parse(read('migrations/037_handbook_training_policy.sql').split('$handbook$')[1]);
const entries = dataset.entries as {
	entityKind: PolicyTextKind; entityKey: string; locale: PolicyTextLocale;
	label: string; description: string; sourceReference: string;
}[];

test('seed exactly matches the bilingual dataset and covers the installed policy identifiers', () => {
	const seed = JSON.parse(read('migrations/038_handbook_policy_localization.sql').split('$localized$')[1]);
	const policy = handbook;
	assert.equal(dataset.policyKey, policy.definition.id);
	assert.equal(dataset.interpretationRevision, policy.definition.evaluator);
	assert.deepEqual(seed, entries);
	const ids = entries.map(row => JSON.stringify([row.entityKind, row.entityKey, row.locale]));
	assert.equal(ids.length, 410);
	assert.equal(new Set(ids).size, ids.length);
	const expected = {
		category: new Set(policy.definition.categories.map((row: { category: number }) => String(row.category))),
		section: new Set(policy.sections.map((row: { sectionKey: string }) => row.sectionKey)),
		rule: new Set(policy.rules.map((row: { ruleKey: string }) => row.ruleKey)),
		scoring_group: new Set(policy.rules.map((row: { metadata: { scoring: { group: string } } }) => row.metadata.scoring.group)),
		assessment_group: new Set(Object.keys(policy.definition.assessmentGroups)),
	};
	for (const locale of ['vi', 'en']) {
		for (const [kind, keys] of Object.entries(expected)) {
			assert.deepEqual(new Set(entries.filter(row => row.locale === locale && row.entityKind === kind)
				.map(row => row.entityKey)), keys);
		}
	}
});

test('one query serves both locales and missing, legacy and unknown keys use caller fallback', async () => {
	const calls: unknown[][] = [];
	const query = (async (sql: string, values: string[]) => {
		calls.push(values);
		assert.match(sql, /WHERE policy_key = \$1/);
		return { rows: entries.map(row => ({
			entity_kind: row.entityKind, entity_key: row.entityKey, locale: row.locale,
			label: row.label, description: row.description, source_reference: row.sourceReference,
		})) };
	}) as PoolClient['query'];
	const reader = new TrainingPolicyTextRepository({ query });
	const text = await reader.load(handbookPolicyKey);
	for (const row of entries) {
		assert.deepEqual(text.get(row.entityKind, row.entityKey, row.locale), {
			label: row.label, description: row.description, sourceReference: row.sourceReference,
		});
	}
	assert.equal(text.get('rule', 'unknown', 'en').label, 'unknown');
	assert.deepEqual(text.get('rule', 'unknown', 'vi', { label: 'Existing', description: 'Details' }),
		{ label: 'Existing', description: 'Details', sourceReference: null });
	for (const key of [policyKey, 'unknown']) {
		const other = await reader.load(key);
		assert.equal(other.get('category', '1', 'vi', { label: 'Existing' }).label, 'Existing');
	}
	assert.deepEqual(calls, [[handbookPolicyKey]]);
});

test('the picker keeps only eligible Activity sections and bulk-loads their display text', async () => {
	const queries: string[] = [];
	const query = (async (sql: string) => {
		queries.push(sql);
		if (sql.includes('current_terms')) {
			return { rows:[{ id:'20261',code:'Q12627',effectiveAt:'2026-09-01T00:00:00+07:00',
				binding:{ semesterId:'20261',policyKey:handbookPolicyKey,interpretationRevision:dataset.interpretationRevision,
					approvedBy:'manager',approvalRef:'approval',publicationRef:'publication',
					approvedAt:'2026-08-01T00:00:00Z',publishedAt:'2026-08-02T00:00:00Z' },metadata:handbook }] };
		}
		return { rows:entries.filter(row=>row.entityKind==='section').map(row=>({
			entity_kind:row.entityKind,entity_key:row.entityKey,locale:row.locale,label:row.label,
			description:row.description,source_reference:row.sourceReference,
		})) };
	}) as PoolClient['query'];
	const data = await new TrainingSectionRepository({ query } as Pool).listCurrent();
	assert.equal(data.policyKey,handbookPolicyKey);
	assert.ok(data.items.find(item=>item.sectionKey==='1.9')?.display?.vi.label);
	assert.ok(!data.items.some(item=>item.sectionKey==='1.2' || item.sectionKey==='6.4'));
	assert.equal(queries.length,2);
	assert.match(queries[1],/TrainingPolicyLocalizedText/);
});

test('a handbook database error is propagated rather than hidden as missing text', async () => {
	const denied = Object.assign(new Error('permission denied'),{ code:'42501' });
	const query = (async () => { throw denied; }) as PoolClient['query'];
	await assert.rejects(new TrainingPolicyTextRepository({query}).load(handbookPolicyKey),{ code:'42501' });
});
