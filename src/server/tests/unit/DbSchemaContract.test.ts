import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const REPO_ROOT = resolve(import.meta.dirname, '../../../..');
const DB_DIR = join(REPO_ROOT, 'src/db');
const MIGRATIONS_DIR = join(DB_DIR, 'migrations');

function extractCreatedTables(sql: string): string[] {
	const tables: string[] = [];
	const regex = /CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+(?:"([A-Za-z0-9_]+)"|([a-z0-9_]+))/gi;
	for (const match of sql.matchAll(regex)) {
		tables.push(match[1] ?? match[2]!);
	}
	return tables;
}

function extractExpectedTables(constraintTestSql: string): string[] {
	const block = constraintTestSql.match(/expected_tables\s+TEXT\[\]\s*:=\s*ARRAY\[([\s\S]*?)\];/);
	assert.ok(block, 'expected_tables array must exist in schema_constraints_test.sql');
	return [...block[1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
}

test('schema_constraints_test.sql expected_tables matches all 52 tables created by schema.sql bootstrap', async () => {
	const schemaSql = await readFile(join(DB_DIR, 'schema.sql'), 'utf8');
	const includePaths = [...schemaSql.matchAll(/^\\ir\s+(.+)$/gm)].map((m) => m[1]!.trim());
	assert.deepEqual(includePaths, [
		'migrations/001_schema_migrations.sql',
		'migrations/009_training_policy_runtime_role.sql',
		'migrations/010_training_policy_sections.sql',
	]);

	const bootstrapParts = [schemaSql];
	for (const rel of includePaths) {
		bootstrapParts.push(await readFile(join(DB_DIR, rel), 'utf8'));
	}
	const actualTables = [...new Set(bootstrapParts.flatMap(extractCreatedTables))].sort();
	const constraintTestSql = await readFile(join(DB_DIR, 'schema_constraints_test.sql'), 'utf8');
	const expectedTables = extractExpectedTables(constraintTestSql).sort();

	assert.equal(actualTables.length, 52);
	assert.deepEqual(expectedTables, actualTables);
});

test('RefreshToken definition in schema.sql preserves backend CHAR(60) contract (003 SC-004)', async () => {
	const schemaSql = await readFile(join(DB_DIR, 'schema.sql'), 'utf8');
	const match = schemaSql.match(/CREATE\s+TABLE\s+"RefreshToken"\s*\(([\s\S]*?)\);/);
	assert.ok(match, 'RefreshToken table must exist in schema.sql');
	const body = match[1]!.replace(/\s+/g, ' ').trim();
	assert.equal(
		body,
		"refresh_token_id CHAR(60) PRIMARY KEY CHECK (btrim(refresh_token_id) <> ''), user_id TEXT NOT NULL REFERENCES \"User\"(user_id)",
	);
});

test('schema.sql enforces canonical Role domain and seeds all 7 AppealStatus codes (001/003)', async () => {
	const schemaSql = await readFile(join(DB_DIR, 'schema.sql'), 'utf8');
	assert.match(schemaSql, /code TEXT NOT NULL UNIQUE CHECK \(code IN \('student', 'manager', 'administrator'\)\)/);
	for (const status of [
		'pending_assignment',
		'pending_review',
		'under_review',
		'additional_information_required',
		'approved',
		'rejected',
		'withdrawn',
	]) {
		assert.ok(schemaSql.includes(`('${status}',`), `Missing AppealStatus seed: ${status}`);
	}
});

test('schema_constraints_test.sql uses rollback isolation, non-colliding duplicate email fixture, and touches every expected table', async () => {
	const testSql = await readFile(join(DB_DIR, 'schema_constraints_test.sql'), 'utf8');
	assert.match(testSql, /^[\s\S]*?\bBEGIN;/);
	assert.match(testSql.trimEnd(), /ROLLBACK;$/);
	assert.ok(
		testSql.includes("VALUES (''U5'', ''u1@example.edu''"),
		'Duplicate email rejection check must use unused user_id U5 rather than colliding with U4 PK',
	);
	for (const table of extractExpectedTables(testSql)) {
		assert.ok(
			testSql.includes(`"${table}"`) || testSql.includes(` ${table} `) || testSql.includes(`'${table}'`),
			`schema_constraints_test.sql must cover ${table}`,
		);
	}
});

test('docker-init/00-myhcmus.sh references existing DB files in the documented bootstrap sequence', async () => {
	const initScript = await readFile(join(DB_DIR, 'docker-init/00-myhcmus.sh'), 'utf8');
	const referencedFiles = [...initScript.matchAll(/\/myhcmus-db\/([^\s]+)/g)].map((m) => m[1]!);
	assert.deepEqual(referencedFiles, [
		'schema.sql',
		'ai_schema.sql',
		'seed.sql',
		'hub_schema.sql',
		'registration_schema.sql',
		'migrate.sh',
		'activity_discovery_schema.sql',
		'migrate.sh',
	]);
	for (const rel of referencedFiles) {
		const content = await readFile(join(DB_DIR, rel), 'utf8');
		assert.ok(content.length > 0, `${rel} must not be empty`);
	}
});

test('all numbered migrations wrap changes in a transaction and record their exact basename in schema_migrations', async () => {
	const files = (await readdir(MIGRATIONS_DIR)).filter((name) => /^\d+_.*\.sql$/.test(name)).sort();
	assert.ok(files.length >= 25, 'Expected full migration ledger under src/db/migrations');
	for (const file of files) {
		const stem = file.replace(/\.sql$/, '');
		const sql = await readFile(join(MIGRATIONS_DIR, file), 'utf8');
		assert.match(sql, /\bBEGIN\s*;/i, `${file} must start a transaction`);
		assert.match(sql, /\bCOMMIT\s*;/i, `${file} must commit its transaction`);
		assert.ok(
			sql.includes(`'${stem}'`),
			`${file} must record its exact migration stem '${stem}' in schema_migrations`,
		);
	}
});

test('training policy sections and rules in 010 match 012 AI policy knowledge and training-score-rules.json', async () => {
	const m010 = await readFile(join(MIGRATIONS_DIR, '010_training_policy_sections.sql'), 'utf8');
	const m012 = await readFile(join(MIGRATIONS_DIR, '012_ai_policy_knowledge.sql'), 'utf8');
	const rulesJson = JSON.parse(await readFile(join(REPO_ROOT, 'docs/assets/training-score-rules.json'), 'utf8')) as {
		sections: string[];
		rules: { id: string }[];
	};

	const sectionKeys010 = [...m010.matchAll(/\('hcmus-1028-2020-v1','([^']+)',\d\)/g)].map((m) => m[1]!);
	const sectionKeys012 = [...m012.matchAll(/\('hcmus-1028-2020-v1','([^']+)','/g)].map((m) => m[1]!);
	assert.deepEqual(sectionKeys010, rulesJson.sections);
	assert.deepEqual(sectionKeys012, rulesJson.sections);

	const ruleKeys010 = new Set([...m010.matchAll(/INSERT INTO "TrainingPolicyRule"[^;]+VALUES \('hcmus-1028-2020-v1','([^']+)'/g)].map((m) => m[1]!));
	const ruleKeysJson = new Set(rulesJson.rules.map((r) => r.id));
	assert.deepEqual(ruleKeys010, ruleKeysJson);
});
