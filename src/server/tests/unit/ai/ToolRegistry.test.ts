import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newToolSession, ToolRegistry } from '../../../src/ai/tools/ToolRegistry.ts';
import type { AIIdentity } from '../../../src/types/AIIdentity.ts';
import { FakeToolDataStore } from '../../helpers/fakes.ts';

const student: AIIdentity = { userId: 'S1', roles: ['student'], facultyId: 'F1' };
const manager: AIIdentity = { userId: 'M1', roles: ['manager'], facultyId: null };
const admin: AIIdentity = { userId: 'A1', roles: ['administrator'], facultyId: null };

function names(r: ToolRegistry, who: AIIdentity) {
	return r.forIdentity(who).map(d => d.name).sort();
}

test('tools offered by role: student all, manager search and show, administrator none', () => {
	const r = new ToolRegistry(new FakeToolDataStore());
	assert.deepEqual(names(r, student), ['get_my_registrations', 'propose_registrations', 'search_activities', 'show_activities']);
	assert.deepEqual(names(r, manager), ['search_activities', 'show_activities']);
	assert.deepEqual(names(r, admin), []);
});

test('no tool declares a user, student or email parameter', () => {
	const r = new ToolRegistry(new FakeToolDataStore());
	for (const d of r.forIdentity(student)) {
		const keys = Object.keys((d.parameters as any).properties ?? {});
		assert.ok(!keys.some(k => /user|student|email|id$/i.test(k)), `${d.name} has ${keys.join(',')}`);
	}
});

test('search_activities uses the user and faculty from the identity and defaults to open activities, ranked for a student', async () => {
	const data = new FakeToolDataStore();
	data.activities = [{ activity_id: 'A1', title: 'Green Summer', category: 'Volunteering', organization: 'Union',
		description: null, registration_opens_at: null, registration_closes_at: null, seats_left: 3, schedule: [] }];
	const out = await new ToolRegistry(data).run(student, { name: 'search_activities', args: { query: 'green' } });
	assert.equal(out.allowed, true);
	assert.equal(out.rowCount, 1);
	assert.deepEqual(data.searches[0], { userId: 'S1', facultyId: 'F1', query: 'green', category: null, openOnly: true, limit: 100, ranking: true });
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

test('search_activities: the model gets Vietnam time, the cards get ISO times and the first session', async () => {
	const data = new FakeToolDataStore();
	data.activities = [{ activity_id: 'A9', title: 'Campus Clean-Up Day', category: 'Community', organization: 'Volunteer Network',
		description: null, registration_opens_at: null, registration_closes_at: new Date('2026-12-05T01:00:00Z'), seats_left: 100,
		schedule: [{ starts_at: '2026-12-06T01:00:00+00:00', ends_at: '2026-12-06T04:00:00+00:00', location: 'Main Hall' }] } as any];
	const out = await new ToolRegistry(data).run(student, { name: 'search_activities', args: {} });
	const row = (out.result as any).rows[0];
	assert.equal(row.registration_closes_at, '2026-12-05 08:00 (Vietnam time)');
	assert.equal(row.schedule[0].starts_at, '2026-12-06 08:00 (Vietnam time)');
	assert.equal(row.schedule[0].ends_at, '2026-12-06 11:00 (Vietnam time)');
	assert.deepEqual(out.activities, [{ activity_id: 'A9', title: 'Campus Clean-Up Day', category: 'Community',
		organization: 'Volunteer Network', seats_left: 100, registration_closes_at: '2026-12-05T01:00:00.000Z',
		starts_at: '2026-12-06T01:00:00.000Z', location: 'Main Hall',
		sessions: [{ starts_at: '2026-12-06T01:00:00.000Z', ends_at: '2026-12-06T04:00:00.000Z' }],
		recommendation: { kind: 'suggestion', text: 'Suggested to try something new' } }]);
});

test('search_activities leaves out activities that overlap a booked session, with the registration rule', async () => {
	const data = new FakeToolDataStore();
	const at = (id: string, from: string, to: string) => ({ activity_id: id, title: id, category: 'C', organization: 'O',
		description: null, registration_opens_at: null, registration_closes_at: null, seats_left: 5,
		schedule: [{ starts_at: from, ends_at: to, location: null }] });
	data.activities = [
		at('OVERLAP', '2026-12-12T02:30:00Z', '2026-12-12T03:30:00Z'),   // 09:30-10:30 VN, booked 09:00-10:00
		at('TOUCH', '2026-12-12T03:00:00Z', '2026-12-12T04:00:00Z'),     // starts when the booked one ends: fine
		at('FREE', '2026-12-13T02:00:00Z', '2026-12-13T03:00:00Z'),
		at('NO_SCHEDULE', '', '')
	];
	data.booked = [{ activity_id: 'B1', starts_at: new Date('2026-12-12T02:00:00Z'), ends_at: new Date('2026-12-12T03:00:00Z') }];
	// As a manager: the plain order (a student's open search is ranked, see recommendActivities.test.ts), same clash rule.
	const out = await new ToolRegistry(data).run(manager, { name: 'search_activities', args: { limit: 2 } });
	assert.deepEqual(data.bookedQueries, ['M1']);
	assert.deepEqual((out.result as any).rows.map((r: any) => r.activity_id), ['TOUCH', 'FREE']);
	assert.equal(data.searches[0].limit, 6, 'asks for extra rows so dropping clashes still fills the limit');
});

test('get_my_registrations: dates in Vietnam time and no activity cards', async () => {
	const data = new FakeToolDataStore();
	data.registrations = [{ activity_title: 'Green Summer', status: 'confirmed', registered_at: '2026-12-01T17:30:00Z' as any,
		confirmed_at: null, sessions_attended: 0, sessions_total: 2 }];
	const out = await new ToolRegistry(data).run(student, { name: 'get_my_registrations', args: {} });
	assert.equal((out.result as any).rows[0].registered_at, '2026-12-02 00:30 (Vietnam time)');
	assert.equal(out.activities, undefined);
});

function rowOf(id: string, seats: number | null = 5) {
	return { activity_id: id, title: `Activity ${id}`, category: 'C', organization: 'O', description: null,
		registration_opens_at: null, registration_closes_at: null, seats_left: seats, schedule: [] };
}

test('show_activities accepts only ids looked up in this question and records them in order', async () => {
	const data = new FakeToolDataStore();
	data.activities = [rowOf('A1'), rowOf('A2')];
	const r = new ToolRegistry(data);
	const session = newToolSession();
	await r.run(student, { name: 'search_activities', args: {} }, session);

	const bad = await r.run(student, { name: 'show_activities', args: { activity_ids: ['A2', 'MADE-UP'] } }, session);
	assert.equal(bad.allowed, false);
	assert.match((bad.result as any).error, /MADE-UP/);
	assert.deepEqual(session.shown, []);

	const ok = await r.run(student, { name: 'show_activities', args: { activity_ids: ['A2', 'A1', 'A2'] } }, session);
	assert.equal(ok.allowed, true);
	assert.deepEqual(session.shown, ['A2', 'A1']);
	assert.equal(data.searches.length, 1);          // display tools never query
});

test('show_activities with an empty list records an explicit choice of no cards', async () => {
	const data = new FakeToolDataStore();
	data.activities = [rowOf('A1')];
	const r = new ToolRegistry(data);
	const session = newToolSession();
	await r.run(student, { name: 'search_activities', args: {} }, session);
	assert.deepEqual(session.openFound, ['A1']);
	assert.equal(session.shownChosen, false);
	const out = await r.run(student, { name: 'show_activities', args: { activity_ids: [] } }, session);
	assert.equal(out.allowed, true);
	assert.equal(session.shownChosen, true);
	assert.deepEqual(session.shown, []);
	const missing = await r.run(student, { name: 'show_activities', args: {} }, session);
	assert.equal(missing.allowed, false, 'activity_ids is still required');
});

test('search_activities tells the model the section of each row, null when it counts toward none', async () => {
	const data = new FakeToolDataStore();
	data.activities = [{ ...rowOf('A1'), category_id: 1, training_section_key: null }, { ...rowOf('A2'), category_id: 1, training_section_key: '2.3' }, rowOf('A3')];
	const out = await new ToolRegistry(data).run(manager, { name: 'search_activities', args: {} });
	const rows = (out.result as any).rows;
	assert.deepEqual(rows.map((row: any) => row.training_section), [null, '2.3', undefined]);
	assert.ok(!('training_section' in rows[2]), 'unknown (database without the column) is left out, not shown as null');
});

test('propose_registrations: students only, looked-up open activities with seats, at most 5, registers nothing', async () => {
	const data = new FakeToolDataStore();
	data.activities = [rowOf('A1'), rowOf('FULL', 0), rowOf('A3', null)];
	const r = new ToolRegistry(data);
	const session = newToolSession();
	await r.run(student, { name: 'search_activities', args: {} }, session);

	assert.equal((await r.run(manager, { name: 'propose_registrations', args: { activity_ids: ['A1'] } }, session)).allowed, false);
	assert.equal((await r.run(student, { name: 'propose_registrations', args: { activity_ids: ['FULL'] } }, session)).allowed, false);
	assert.equal((await r.run(student, { name: 'propose_registrations', args: { activity_ids: [] } }, session)).allowed, false);
	assert.equal((await r.run(student, { name: 'propose_registrations', args: { activity_ids: ['A1', 'X'] } }, session)).allowed, false);
	assert.equal(session.proposed, null);

	const ok = await r.run(student, { name: 'propose_registrations', args: { activity_ids: ['A1', 'A3'] } }, session);
	assert.equal(ok.allowed, true);
	assert.equal((ok.result as any).status, 'waiting_for_student');
	assert.deepEqual(session.proposed, ['A1', 'A3']);
});

test('a fresh session knows no activities, so ids from history or messages are refused', async () => {
	const r = new ToolRegistry(new FakeToolDataStore());
	const out = await r.run(student, { name: 'show_activities', args: { activity_ids: ['A1'] } });
	assert.equal(out.allowed, false);
});

test('search_policy is offered to students and managers only when a policy search is configured, and runs with the query', async () => {
	const asked: { query: string, limit: number }[] = [];
	const policy = { async searchPolicy(query: string, limit: number) {
		asked.push({ query, limit });
		return [{ policy_key: 'hcmus-1028-2020-v1', section_key: '4.1', trust: 'official' as const, distance: 0.1, content: 'Voluntary blood donation (+5)' }];
	} };
	assert.ok(!names(new ToolRegistry(new FakeToolDataStore()), student).includes('search_policy'));
	const r = new ToolRegistry(new FakeToolDataStore(), Date.now, policy);
	assert.ok(names(r, student).includes('search_policy'));
	assert.ok(names(r, manager).includes('search_policy'));
	assert.deepEqual(names(r, admin), []);
	const out = await r.run(student, { name: 'search_policy', args: { query: 'hiến máu' } });
	assert.equal(out.allowed, true);
	assert.equal(out.rowCount, 1);
	assert.deepEqual(asked, [{ query: 'hiến máu', limit: 4 }]);
	assert.equal((await r.run(student, { name: 'search_policy', args: {} })).allowed, false);
	assert.equal((await r.run(student, { name: 'search_policy', args: { query: 'x', limit: 7 } })).allowed, false);
	assert.equal((await new ToolRegistry(new FakeToolDataStore()).run(student, { name: 'search_policy', args: { query: 'x' } })).allowed, false);
});


test('search_handbook is offered only when the search can read the handbook, to students and managers', async () => {
	const asked: string[] = [];
	const onlyPolicy = { searchPolicy: async () => [] };
	assert.ok(!names(new ToolRegistry(new FakeToolDataStore(), Date.now, onlyPolicy), student).includes('search_handbook'));
	assert.equal((await new ToolRegistry(new FakeToolDataStore(), Date.now, onlyPolicy)
		.run(student, { name: 'search_handbook', args: { query: 'hoãn thi' } })).allowed, false);
	const both = { ...onlyPolicy, async searchHandbook(query: string, limit: number) {
		asked.push(`${query}/${limit}`);
		return [{ source: 'stsv-2025:042#0', trust: 'official' as const, distance: 0.2, content: 'Điều 12. Hoãn thi (page 75)' }];
	} };
	const r = new ToolRegistry(new FakeToolDataStore(), Date.now, both);
	assert.ok(names(r, student).includes('search_handbook'));
	assert.ok(names(r, manager).includes('search_handbook'));
	assert.deepEqual(names(r, admin), []);
	const out = await r.run(student, { name: 'search_handbook', args: { query: 'hoãn thi', limit: 2 } });
	assert.equal(out.allowed, true);
	assert.equal(out.rowCount, 1);
	assert.deepEqual(asked, ['hoãn thi/2']);
	assert.equal((await r.run(student, { name: 'search_handbook', args: {} })).allowed, false);
});

test('score and policy providers combine without widening role or identity access', async () => {
 const data = new FakeToolDataStore();
 const calls: unknown[] = [];
 const scores = { ...data, searchActivities: data.searchActivities.bind(data),
  myRegistrations: data.myRegistrations.bind(data), myBookedSessions: data.myBookedSessions.bind(data),
  myInterestCategoryIds: data.myInterestCategoryIds.bind(data),
  myTrainingScore: async (userId: string, semesterId?: string) => {
   calls.push([userId, semesterId]);
   return { semester_id: semesterId ?? '20261', status: 'available', total: 0 };
  } };
 const registry = new ToolRegistry(scores, Date.now, { searchPolicy: async () => [] });
 assert.ok(names(registry, student).includes('get_my_training_score'));
 assert.ok(names(registry, student).includes('search_policy'));
 assert.ok(names(registry, manager).includes('search_policy'));
 assert.ok(!names(registry, manager).includes('get_my_training_score'));
 assert.deepEqual(names(registry, admin), []);
 assert.equal((await registry.run(student, { name: 'get_my_training_score', args: { semester_id: '20261' } })).allowed, true);
 assert.deepEqual(calls, [['S1', '20261']]);
 for (const [who, args] of [[manager, {}], [admin, {}], [student, { userId: 'S2' }],
  [student, { semester_id: '0' }], [student, { semester_id: '2147483648' }]] as const) {
  assert.equal((await registry.run(who, { name: 'get_my_training_score', args })).allowed, false);
 }
 assert.equal(calls.length, 1);
 assert.equal((await new ToolRegistry(data).run(student, { name: 'get_my_training_score' })).allowed, false);
 assert.equal((await new ToolRegistry(scores).run(student, { name: 'search_policy' })).allowed, false);
});
