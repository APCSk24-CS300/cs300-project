import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ToolRegistry } from '../../../src/ai/tools/ToolRegistry.ts';
import type { AIIdentity } from '../../../src/types/AIIdentity.ts';
import { FakeToolDataStore } from '../../helpers/fakes.ts';

const student: AIIdentity = { userId: 'S1', roles: ['student'], facultyId: 'F1' };
const manager: AIIdentity = { userId: 'M1', roles: ['manager'], facultyId: null };
const admin: AIIdentity = { userId: 'A1', roles: ['administrator'], facultyId: null };

function names(r: ToolRegistry, who: AIIdentity) {
	return r.forIdentity(who).map(d => d.name).sort();
}

test('tools offered by role: student both, manager search only, administrator none', () => {
	const r = new ToolRegistry(new FakeToolDataStore());
	assert.deepEqual(names(r, student), ['get_my_registrations', 'search_activities']);
	assert.deepEqual(names(r, manager), ['search_activities']);
	assert.deepEqual(names(r, admin), []);
});

test('no tool declares a user, student or email parameter', () => {
	const r = new ToolRegistry(new FakeToolDataStore());
	for (const d of r.forIdentity(student)) {
		const keys = Object.keys((d.parameters as any).properties ?? {});
		assert.ok(!keys.some(k => /user|student|email|id$/i.test(k)), `${d.name} has ${keys.join(',')}`);
	}
});

test('search_activities uses the faculty from the identity and defaults to open activities, 5 rows', async () => {
	const data = new FakeToolDataStore();
	data.activities = [{ activity_id: 'A1', title: 'Green Summer', category: 'Volunteering', organization: 'Union',
		description: null, registration_opens_at: null, registration_closes_at: null, seats_left: 3, schedule: [] }];
	const out = await new ToolRegistry(data).run(student, { name: 'search_activities', args: { query: 'green' } });
	assert.equal(out.allowed, true);
	assert.equal(out.rowCount, 1);
	assert.deepEqual(data.searches[0], { facultyId: 'F1', query: 'green', category: null, openOnly: true, limit: 5 });
	assert.equal((out.result as any).count, 1);
});

test('get_my_registrations always reads the verified user, whatever the model sends', async () => {
	const data = new FakeToolDataStore();
	const r = new ToolRegistry(data);
	const sneaky = await r.run(student, { name: 'get_my_registrations', args: { user_id: 'S2' } });
	assert.equal(sneaky.allowed, false);
	assert.match(String((sneaky.result as any).error), /Unknown arguments: user_id/);
	assert.equal(data.registrationQueries.length, 0);

	const ok = await r.run(student, { name: 'get_my_registrations', args: { status: 'confirmed' } });
	assert.equal(ok.allowed, true);
	assert.deepEqual(data.registrationQueries, [{ userId: 'S1', status: 'confirmed', limit: 10 }]);
});

test('rejects tools the role was not offered, unknown tools and bad arguments without querying', async () => {
	const data = new FakeToolDataStore();
	const r = new ToolRegistry(data);
	assert.equal((await r.run(manager, { name: 'get_my_registrations', args: {} })).allowed, false);
	assert.equal((await r.run(student, { name: 'run_sql', args: { sql: 'SELECT 1' } })).allowed, false);
	assert.equal((await r.run(student, { name: 'search_activities', args: { limit: 500 } })).allowed, false);
	assert.equal((await r.run(student, { name: 'search_activities', args: { query: 'x'.repeat(101) } })).allowed, false);
	assert.equal((await r.run(student, { name: 'get_my_registrations', args: { status: 'deleted' } })).allowed, false);
	assert.equal(data.searches.length + data.registrationQueries.length, 0);
});

test('a database error is rethrown for the gateway to handle', async () => {
	const data = new FakeToolDataStore();
	data.fail = true;
	await assert.rejects(new ToolRegistry(data).run(student, { name: 'search_activities', args: {} }));
});
