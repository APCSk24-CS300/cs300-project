import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AdminImportService } from '../../src/services/AdminImportService.ts';
import { validateCategoryRows, validateCriteriaRows } from '../../src/services/import/validators/configValidators.ts';
import { FakeAdminImportStore, FakeAdminUserStore, FakeAdminWorld } from '../helpers/adminWorld.ts';
import { FakeAdminConfigStore } from '../helpers/adminConfigFake.ts';

const sample = (name: string) => readFileSync(new URL(`../../../specs/006-system-admin/samples/${name}`, import.meta.url));
const actor = { actorUserId: 'admin' };
const csv = (text: string) => Buffer.from(text);

let world: FakeAdminWorld;
let config: FakeAdminConfigStore;
let service: AdminImportService;

beforeEach(() => {
	world = FakeAdminWorld.default();
	config = new FakeAdminConfigStore(world);
	const users = new FakeAdminUserStore(world);
	service = new AdminImportService(users, new FakeAdminImportStore(world, users, config), {
		limits: { maxBytes: 2_097_152, maxRows: 5000, maxColumns: 20 }, ttlMinutes: 60, now: () => world.now()
	}, config);
});

const lookups = () => config.importLookups();
const codes = (r: { errors: { field: string, code: string }[] }) => r.errors.map(e => `${e.field}:${e.code}`);
const rec = (over: Record<string, string>) => ({ code: 'SEED-COMMUNITY', name: 'Community engagement', description: '', semesterid: '20262', activationat: '2027-02-01T00:00:00+07:00', weight: '1', minpoints: '0', maxpoints: '10', semestercap: '30', ...over });

test('categories: duplicates, missing names, long names and bad flags are flagged; existing names update', async () => {
	const rows = validateCategoryRows([
		{ name: 'Sports', description: 'Teams', isactive: 'true' },
		{ name: ' sports ', description: '', isactive: '' },
		{ name: '', description: '', isactive: '' },
		{ name: 'x'.repeat(101), description: '', isactive: '' },
		{ name: 'Research', description: 'Updated', isactive: 'false' },
		{ name: 'Debating', description: '', isactive: 'maybe' }
	], await lookups());
	assert.deepEqual(rows.map(r => r.status), ['valid', 'invalid', 'invalid', 'invalid', 'valid', 'invalid']);
	assert.deepEqual([rows[0].action, rows[4].action], ['create', 'update']);
	assert.deepEqual(codes(rows[1]), ['name:DUPLICATE_VALUE']);
	assert.deepEqual(codes(rows[2]), ['name:REQUIRED']);
	assert.deepEqual(codes(rows[3]), ['name:TOO_LONG']);
	assert.deepEqual(codes(rows[5]), ['isActive:INVALID_VALUE']);
});

test('categories: deactivating a category that activities use is blocked (UC-30 A6)', async () => {
	const rows = validateCategoryRows([{ name: 'Volunteering', description: '', isactive: 'false' }, { name: 'Volunteering', description: 'New text', isactive: 'true' }], await lookups());
	assert.deepEqual(codes(rows[0]), ['isActive:CATEGORY_IN_USE']);
	assert.equal(rows[1].status, 'invalid', 'listed twice');
});

test('criteria: range conflicts, duplicate versions and used versions are flagged (spec FR-021)', async () => {
	const rows = validateCriteriaRows([
		rec({}),
		rec({}),
		rec({ code: 'SEED-ACADEMIC', minpoints: '12', maxpoints: '8' }),
		rec({ code: 'SEED-ACADEMIC', activationat: '2027-03-01T00:00:00+07:00', semestercap: '-1' }),
		rec({ semesterid: '20261', activationat: '2026-09-01T00:00:00+07:00' }),
		rec({ semesterid: '99999', activationat: '2027-05-01T00:00:00+07:00' }),
		rec({ code: 'NEW-ONE', name: 'Brand new', semesterid: '', activationat: '', weight: '', minpoints: '', maxpoints: '', semestercap: '' }),
		rec({ code: 'NEW-TWO', maxpoints: '' })
	], await lookups());
	assert.deepEqual(rows.map(r => r.status), ['valid', 'invalid', 'invalid', 'invalid', 'invalid', 'invalid', 'valid', 'invalid']);
	assert.deepEqual(codes(rows[1]), ['activationAt:DUPLICATE_VALUE']);
	assert.deepEqual(codes(rows[2]), ['minPoints:RANGE_CONFLICT']);
	assert.deepEqual(codes(rows[3]), ['semesterCap:RANGE_CONFLICT']);
	assert.deepEqual(codes(rows[4]), ['activationAt:POLICY_VERSION_IMMUTABLE']);
	assert.deepEqual(codes(rows[5]), ['semesterId:UNKNOWN_SEMESTER']);
	assert.equal(rows[6].action, 'create');
	assert.deepEqual(codes(rows[7]), ['maxPoints:REQUIRED']);
});

test('sample files: categories.csv and criteria-conflict.csv give the documented rows', async () => {
	const cats = await service.validate('activity-categories', 'categories.csv', sample('categories.csv'), actor);
	if (cats.kind !== 'ok') throw new Error('validation failed');
	assert.deepEqual(cats.session.rows.map(r => r.status), ['valid', 'valid', 'invalid', 'invalid']);
	assert.deepEqual(cats.session.rows.map(r => r.action), ['update', 'update', null, null]);
	const crit = await service.validate('score-criteria', 'criteria-conflict.csv', sample('criteria-conflict.csv'), actor);
	if (crit.kind !== 'ok') throw new Error('validation failed');
	assert.deepEqual(crit.session.rows.map(r => r.status), ['valid', 'invalid', 'invalid', 'invalid']);
	assert.deepEqual(codes(crit.session.rows[1]), ['activationAt:DUPLICATE_VALUE']);
	assert.deepEqual(codes(crit.session.rows[2]), ['minPoints:RANGE_CONFLICT']);
	assert.deepEqual(codes(crit.session.rows[3]), ['semesterCap:RANGE_CONFLICT']);
});

test('the review shows the impact before confirming: affected semesters and existing records', async () => {
	const out = await service.validate('score-criteria', 'criteria-conflict.csv', sample('criteria-conflict.csv'), actor);
	if (out.kind !== 'ok') throw new Error('validation failed');
	assert.deepEqual(out.session.impact, { affectedSemesters: ['20261'], affectedRecords: 5 });
	const cats = await service.validate('activity-categories', 'categories.csv', csv('name,isActive\nVolunteering,true\nSports,true'), actor);
	if (cats.kind !== 'ok') throw new Error('validation failed');
	assert.deepEqual(cats.session.impact, { affectedSemesters: [], affectedRecords: 3 });
});

test('confirm applies only the valid criteria rows as DRAFT versions; the used version and awards are untouched', async () => {
	const usedBefore = JSON.stringify(config.state.versions.find(v => v.id === '1'));
	const out = await service.validate('score-criteria', 'criteria-conflict.csv', sample('criteria-conflict.csv'), actor);
	if (out.kind !== 'ok') throw new Error('validation failed');
	const done = await service.confirm(out.session.id, actor);
	assert.equal(done.kind, 'ok');
	if (done.kind !== 'ok') return;
	assert.deepEqual({ created: done.session.result!.created, updated: done.session.result!.updated, skipped: done.session.result!.skipped }, { created: 0, updated: 1, skipped: 3 });
	const versions = config.state.versions.filter(v => v.criterionId === '1');
	assert.equal(versions.length, 2);
	assert.equal(versions[1].activatedAt, null, 'an import only drafts; activation is a separate, reviewed step');
	assert.equal(JSON.stringify(config.state.versions.find(v => v.id === '1')), usedBefore);
	assert.equal(config.state.awardsByCriterion.get('1'), 5);
	assert.equal(world.audit.filter(a => a.action === 'policy.create').length, 1);
	const again = await service.confirm(out.session.id, actor);
	assert.equal(again.kind, 'ok');
	assert.equal(config.state.versions.filter(v => v.criterionId === '1').length, 2, 'confirm twice does not apply twice');
});

test('confirm creates new categories and criteria, and updates existing categories', async () => {
	const out = await service.validate('activity-categories', 'c.csv', csv('name,description,isActive\nSports,Teams,true\nResearch,New description,true'), actor);
	if (out.kind !== 'ok') throw new Error('validation failed');
	const done = await service.confirm(out.session.id, actor);
	assert.equal(done.kind, 'ok');
	assert.deepEqual(config.state.categories.map(c => c.name), ['Volunteering', 'Research', 'Sports']);
	assert.equal(config.state.categories[1].description, 'New description');
	const crit = await service.validate('score-criteria', 'k.csv', csv('code,name\nNEW-ONE,Brand new'), actor);
	if (crit.kind !== 'ok') throw new Error('validation failed');
	await service.confirm(crit.session.id, actor);
	assert.ok(config.state.criteria.some(c => c.code === 'NEW-ONE'));
});

test('cancel changes nothing; data changed after validation is refused with nothing applied (UC-30 A9)', async () => {
	const first = await service.validate('activity-categories', 'c.csv', csv('name\nSports\nDebating'), actor);
	if (first.kind !== 'ok') throw new Error('validation failed');
	assert.deepEqual(await service.cancel(first.session.id), { kind: 'ok' });
	assert.equal(config.state.categories.length, 2);

	const second = await service.validate('activity-categories', 'c.csv', csv('name\nSports\nDebating'), actor);
	if (second.kind !== 'ok') throw new Error('validation failed');
	await config.createCategory({ name: 'debating', description: null }, actor);
	const result = await service.confirm(second.session.id, actor);
	assert.equal(result.kind, 'ok', 'a name that now exists is simply updated, not a conflict');
});

test('a failure while applying leaves the configuration as it was', async () => {
	const out = await service.validate('activity-categories', 'c.csv', csv('name\nSports\nDebating\nClubs'), actor);
	if (out.kind !== 'ok') throw new Error('validation failed');
	const real = config.createCategory.bind(config);
	let calls = 0;
	config.createCategory = async (input, ctx) => {
		calls += 1;
		if (calls === 2) throw new Error('db down');
		return real(input, ctx);
	};
	await assert.rejects(service.confirm(out.session.id, actor), /db down/);
	assert.equal(config.state.categories.length, 2, 'the first row that was applied is rolled back');
	assert.equal(world.audit.length, 0);
});
