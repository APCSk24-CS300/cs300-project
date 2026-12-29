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

test('v26 pins the same verification notice migration for numbered and hosted databases', async () => {
	const name = '054_verification_notice_runtime.sql';
	const [numbered, hosted] = await Promise.all([
		readFile(new URL('migrations/' + name, db), 'utf8'),
		readFile(new URL('../supabase/migrations/20261222140000_' + name, db), 'utf8'),
	]);
	assert.equal(hosted.replaceAll('\r\n','\n'), numbered.replaceAll('\r\n','\n'));
});

test('v28 ships the same student semester reader to hosted databases', async () => {
	const name = '057_student_semester_references.sql';
	assert.deepEqual(await readFile(new URL('migrations/' + name, db)),
		await readFile(new URL('../supabase/migrations/20261222160000_' + name, db)));
});

test('v27 pins the same evidence cleanup grant for numbered and hosted databases', async () => {
	const name = '055_evidence_cleanup_writer_barrier.sql';
	const [numbered, hosted] = await Promise.all([
		readFile(new URL('migrations/' + name, db)),
		readFile(new URL('../supabase/migrations/20261222150000_' + name, db)),
	]);
	assert.deepEqual(hosted, numbered);
});

test('v31 pins the same room floor migration for numbered and hosted databases', async () => {
	const name = '057_room_floor.sql';
	const [numbered, hosted] = await Promise.all([
		readFile(new URL('migrations/' + name, db)),
		readFile(new URL('../supabase/migrations/20261226100000_' + name, db)),
	]);
	assert.deepEqual(hosted, numbered);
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
	const releases = [
		['043_required_topic_ab_sessions', '044_set_policy_topic_ab_mandatory'],
		['047_reference_programs_calendars', '048_reference_locations', '049_reference_organizations',
			'050_reference_seed', '051_reference_backfill'],
		['052_ai_flag_history', '053_ai_admin_monitoring'],
		['054_ai_student_lookups'],
		['055_ai_student_limits'],
		['056_activity_discovery_fold'],
		['047_trusted_training_policy_publication'],
		['048_rule_bound_training_evidence'],
		['049_f7_declarative_scoring_effects'],
		['050_c4_request_scoring_effects'],
		['052_training_score_lifecycle'],
		['053_complete_training_score_lifecycle'],
		['054_verification_notice_runtime'],
		['055_evidence_cleanup_writer_barrier'],
		['057_student_semester_references'],
		['058_official_base_lineage'],
		['059_activity_lifecycle_evidence'],
		['057_room_floor'],
	];
	assert.equal(manifests.length, 32);
	assert.equal(plan.length, 90);
	assertOrder(['035_scoped_private_scoring', '036_uc21_snapshot_session_eligibility',
		'037_handbook_training_policy', '038_handbook_policy_localization', '039_private_scoring_rls_reconciliation',
		'043_backend_rbac_authority', '044_scoring_policy_activation', '045_shared_publisher_runtime',
		'046_shared_requests_runtime', ...releases.flat()]);
	for (const [index, names] of releases.entries()) {
		assert.deepEqual(manifests[13 + index].trim().split(/\r?\n/).map(line => line.split('|').slice(0, 3)),
			names.map(name => [name, 'extension', 'new']));
	}
	assert.equal(plan.find(row => row.name === '045_shared_publisher_runtime')?.phase, 'extension');
	assert.equal(plan.at(-1)?.phase, 'extension');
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

test('048 adds identical deferred proof guards on both migration tracks', async () => {
	const numbered = await readFile(new URL('migrations/048_rule_bound_training_evidence.sql', db), 'utf8');
	const hosted = await readFile(new URL('../supabase/migrations/20261217150300_048_rule_bound_training_evidence.sql', db), 'utf8');
	assert.equal(hosted.replaceAll('\r\n','\n'), numbered.replaceAll('\r\n','\n'));
	assert.equal(numbered.match(/DEFERRABLE INITIALLY DEFERRED/g)?.length, 5);
	assert.match(numbered,/training-policy-declarative-1/);
});

test('049 follows rule-bound proof on both tracks and is included in the numbered runner', async () => {
	const file = '049_f7_declarative_scoring_effects.sql';
	const numbered = await readFile(new URL('migrations/' + file,db),'utf8');
	const hosted = await readFile(new URL('../supabase/migrations/20261217150400_' + file,db),'utf8');
	assert.equal(hosted.replaceAll('\r\n','\n'), numbered.replaceAll('\r\n','\n'));
	assert.match(numbered,/CREATE CONSTRAINT TRIGGER declarative_native_award_lineage[\s\S]*?DEFERRABLE INITIALLY DEFERRED/);
	assert.match(numbered,/CREATE POLICY declarative_activity_occurrence_write[\s\S]*?scope\.claim->>'operation'='staff_scoring'[\s\S]*?phase_d_live_manager\(manager\.user_id,'score\.submit'\)/);
	assert.doesNotMatch(numbered,/DROP TRIGGER declarative_(?:recognition|decision)_lineage/);
	assert.match(await readFile(new URL('migrate.sh',db),'utf8'),/migration-plan-v22\.tsv/);
});

test('050 preserves deferred Request lineage on both tracks and admits v23 receipts', async () => {
	const file = '050_c4_request_scoring_effects.sql';
	const numbered = await readFile(new URL('migrations/' + file,db),'utf8');
	const hosted = await readFile(new URL('../supabase/migrations/20261217150500_' + file,db),'utf8');
	assert.equal(hosted.replaceAll('\r\n','\n'),numbered.replaceAll('\r\n','\n'));
	assert.equal(numbered.match(/DEFERRABLE INITIALLY DEFERRED/g)?.length,2);
	assert.match(numbered,/head\.kind NOT IN \('external_recognition','activity_score_appeal','non_activity_score_appeal'\)/);
	assert.match(numbered,/Declarative Non-Activity Appeal requires exact UC-22 evidence lineage/);
	assert.match(numbered,/s\.group_key<>'2\.2'/);
	assert.match(await readFile(new URL('migrate.sh',db),'utf8'),/migration-plan-v23\.tsv/);
	assert.match(await readFile(new URL('migration-plan-preflight.sql',db),'utf8'),/2\[0-9\]\|3\[012\]/);
	assert.match(await readFile(new URL('migration-plan-extension.sql',db),'utf8'),/d3\.2-v23/);
});

test('A2 follows the 046 baseline on both tracks and preflight compares the original column set', async () => {
	const hosted = new URL('../supabase/migrations/', db);
	const hostedFiles = (await readdir(hosted)).sort();
	const numbered = (await readFile(new URL('migrations/047_trusted_training_policy_publication.sql', db), 'utf8')).replaceAll('\r\n', '\n');
	const companion = hostedFiles.find(name => name.endsWith('047_trusted_training_policy_publication.sql'));
	assert.ok(companion);
	assert.ok(hostedFiles.indexOf(companion) > hostedFiles.indexOf('20261217150100_046_shared_requests_runtime.sql'));
	const hostedSQL = (await readFile(new URL(companion, hosted), 'utf8')).replaceAll('\r\n', '\n');
	const schemaAndRoutines = (sql: string) => sql.slice(sql.indexOf('ALTER TABLE public."TrainingPolicy"'),
		sql.indexOf('REVOKE ALL ON FUNCTION public.guard_training_policy_catalogue_v1()'))
		.replace(/-- Hosted receipt boundary BEGIN\n[\s\S]*?-- Hosted receipt boundary END\n/, '');
	assert.equal(schemaAndRoutines(hostedSQL), schemaAndRoutines(numbered));
	for (const sql of [numbered, hostedSQL]) {
		assert.match(sql, /CREATE FUNCTION public\.read_training_policy_binding_seal_v1\(term_id integer\)/);
		assert.doesNotMatch(sql, /CREATE FUNCTION public\.(?:publish_training_policy_v1|bind_training_policy_v1|training_policy_command_v1)\(/);
		assert.doesNotMatch(sql, /GRANT\s+[^;]*\b(?:INSERT|UPDATE|DELETE|TRUNCATE)\b[^;]*TO training_policy_publisher;/i);
	}
	const preflight = await readFile(new URL('migration-plan-preflight.sql', db), 'utf8');
	assert.match(preflight, /SELECT policy_key,section_key,category\s+FROM public\."TrainingPolicySection"/);
	assert.match(preflight, /to_jsonb\(s\)->>'storage_profile','0'/);
	const runner = await readFile(new URL('migrate.sh', db), 'utf8');
	assert.match(runner, /migration-plan-v20\.tsv/);
});
