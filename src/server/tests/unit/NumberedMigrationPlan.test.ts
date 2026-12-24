import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';

const db = new URL('../../../db/', import.meta.url);
const manifestFiles = (await readdir(db))
    .filter(file => /^migration-plan-v[1-9]\d*\.tsv$/.test(file))
    .sort((a, b) =>
        Number(a.match(/\d+/)![0]) -
        Number(b.match(/\d+/)![0])
    );

assert.ok(manifestFiles.length > 0, 'No migration manifests found');

assert.deepEqual(
    manifestFiles,
    Array.from(
        { length: manifestFiles.length },
        (_, i) => `migration-plan-v${i + 1}.tsv`
    ),
    'Migration manifest versions must be contiguous'
);

const manifests = await Promise.all(
    manifestFiles.map(file =>
        readFile(new URL(file, db), 'utf8')
    )
);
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
	assertOrder([
    '035_scoped_private_scoring',
    '036_uc21_snapshot_session_eligibility',
    '037_handbook_training_policy',
    '038_handbook_policy_localization',
    '039_private_scoring_rls_reconciliation',
    '043_backend_rbac_authority',
    '044_scoring_policy_activation',
    '045_shared_publisher_runtime',
    '046_shared_requests_runtime',
    '043_required_topic_ab_sessions',
    '044_set_policy_topic_ab_mandatory',
	]);

	// D3.2-v15: admin reference data (specs/011-admin-reference-data), after the shared runtime releases.
	assertOrder([
		'044_set_policy_topic_ab_mandatory',
		'047_reference_programs_calendars',
		'048_reference_locations',
		'049_reference_organizations',
		'050_reference_seed',
		'051_reference_backfill',
	]);
	assert.deepEqual(
		plan.filter(row => row.name >= '047' && row.name < '052').map(row => `${row.phase}|${row.origins}`),
		Array(5).fill('extension|new')
	);

	// D3.2-v16: AI flag review (specs/003 FR-032, FR-033), after the reference data release.
	assertOrder(['051_reference_backfill', '052_ai_flag_history', '053_ai_admin_monitoring']);
	// D3.2-v17: student assistant lookups (specs/003 FR-010, FR-013), after the AI administration release.
	assertOrder(['053_ai_admin_monitoring', '054_ai_student_lookups']);
	assert.equal(plan.find(row => row.name === '054_ai_student_lookups')?.phase, 'extension');
	// D3.2-v18: student usage bars (specs/003 FR-018), after the student lookups.
	assertOrder(['054_ai_student_lookups', '055_ai_student_limits']);
	assert.equal(plan.find(row => row.name === '055_ai_student_limits')?.phase, 'extension');
	// D3.2-v19: accent-insensitive Activity Discovery search (#186), after the student usage bars.
	assertOrder(['055_ai_student_limits', '056_activity_discovery_fold']);
	assert.equal(plan.find(row => row.name === '056_activity_discovery_fold')?.phase, 'extension');
	assert.equal(plan.find(row => row.name === '052_ai_flag_history')?.phase, 'extension');

	assert.equal(plan.find(row => row.name === '045_shared_publisher_runtime')?.phase, 'extension');
	assertOrder([
		'039_private_scoring_rls_reconciliation',
		'043_backend_rbac_authority',
		'044_scoring_policy_activation',
		'045_shared_publisher_runtime',
		'046_shared_requests_runtime',
		'043_required_topic_ab_sessions',
		'044_set_policy_topic_ab_mandatory',
	]);
	assert.deepEqual(
		plan.filter(row => [
			'035_scoped_private_scoring',
			'036_uc21_snapshot_session_eligibility',
			'037_handbook_training_policy',
			'038_handbook_policy_localization',
			'039_private_scoring_rls_reconciliation',
			'043_required_topic_ab_sessions',
			'044_set_policy_topic_ab_mandatory',
		].includes(row.name)).map(row => row.phase),
		['extension', 'extension', 'extension', 'extension', 'extension', 'extension', 'extension']
	);
});

test('the hosted companions of the reference data release are byte-identical to the numbered files', async () => {
	const hosted = new URL('../../../supabase/migrations/', import.meta.url);
	const names = ['047_reference_programs_calendars', '048_reference_locations', '049_reference_organizations',
		'050_reference_seed', '051_reference_backfill'];
	const files = (await readdir(hosted)).filter(file => names.some(name => file.endsWith(`_${name}.sql`)));
	assert.equal(files.length, names.length, 'one hosted file per numbered migration');
	for (const name of names) {
		const file = files.find(candidate => candidate.endsWith(`_${name}.sql`))!;
		const local = await readFile(new URL('migrations/' + name + '.sql', db), 'utf8');
		const copy = await readFile(new URL(file, hosted), 'utf8');
		assert.equal(copy.replaceAll('\r\n', '\n'), local.replaceAll('\r\n', '\n'), name);
	}
});
