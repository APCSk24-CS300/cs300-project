import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';

const db = new URL('../../../db/', import.meta.url);
const manifests = await Promise.all(['migration-plan-v1.tsv', 'migration-plan-v2.tsv', 'migration-plan-v3.tsv']
	.map(file => readFile(new URL(file, db), 'utf8')));
const plan = manifests.join('').trim().split(/\r?\n/)
	.map(line => {
		const [name, phase, origins, hash] = line.split('|');
		return { name, phase, origins, hash };
	});

test('the numbered release pins every artifact and recognizes the assessed histories', async () => {
	const directory = new URL('migrations/', db);
	const files = (await readdir(directory)).filter(name => /^\d{3}_.*\.sql$/.test(name));
	assert.deepEqual(plan.map(row => row.name + '.sql').sort(), files.sort());
	for (const row of plan) {
		const sql = await readFile(new URL('migrations/' + row.name + '.sql', db), 'utf8');
		assert.equal(createHash('sha256').update(sql.replaceAll('\r\n', '\n')).digest('hex'), row.hash, row.name);
	}
	assert.equal(plan.filter(row => ['both', 'f7'].includes(row.origins)).length, 41);
	assert.equal(plan.filter(row => ['both', 'dev'].includes(row.origins)).length, 43);
	assert.deepEqual(plan.filter(row => row.phase === 'base').map(row => row.name.slice(0, 3)),
		['001', '002', '003', '004', '005', '006', '007']);
});

test('the fresh and populated plans order dependencies and exclude the reviewed historical data changes', () => {
	const executable = plan.filter(row => row.phase !== 'superseded' && row.phase !== 'profile')
		.map(row => row.name);
	const assertOrder = (names: string[]) => {
		const indices = names.map(name => executable.indexOf(name));
		assert.ok(indices.every((index, offset) => index >= 0 && (offset === 0 || indices[offset - 1] < index)), names.join(', '));
	};
	assertOrder(['009_training_policy_runtime_role', '019_function7_training_policy', '020_function7_semester_training_policy',
		'021_function7_training_evidence', '022_function7_activity_policy_binding', '031_phase_d_shared_scoring',
		'032_request_reviewed_occurrences', '033_activity_policy_sections_reconciliation', '012_ai_policy_knowledge',
		'026_ai_activity_training_section', '027_ai_participated_categories', '034_policy_privilege_reconciliation']);
	assertOrder(['011_function7_verification', '017_function7_official_ai_readers', '018_function7_ai_registration_upgrade',
		'027_ai_participated_categories']);
	assert.deepEqual(plan.filter(row => row.phase === 'superseded').map(row => row.name), ['010_training_policy_sections']);
	assert.deepEqual(plan.filter(row => row.phase === 'profile').map(row => row.name), [
		'011_policy_activity_dataset', '012_hcmus_organization_dataset', '013_demo_account_organization_links',
		'014_replace_bootstrap_academic_data',
	]);
	assert.deepEqual(plan.filter(row => row.phase === 'ai').map(row => row.name), [
		'026_ai_activity_training_section', '027_ai_participated_categories',
	]);
	assert.deepEqual(plan.slice(-2).map(({ name, phase }) => [name, phase]),
		[['035_scoped_private_scoring', 'extension'], ['036_uc21_snapshot_session_eligibility', 'extension']]);
});
