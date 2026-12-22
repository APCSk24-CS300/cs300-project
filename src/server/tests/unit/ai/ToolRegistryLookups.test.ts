import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inSection, newToolSession, ToolRegistry } from '../../../src/ai/tools/ToolRegistry.ts';
import type { AIIdentity } from '../../../src/types/AIIdentity.ts';
import type { ActivityRow } from '../../../src/repositories/AiToolViewsRepository.ts';
import { FakeToolDataStore } from '../../helpers/fakes.ts';

// The single-purpose lookups of the student assistant (specs/003 FR-010, FR-013). Identity always comes from the
// verified user; none of these tools takes a user id, and one student's rows never reach another.

const student: AIIdentity = { userId: 'S1', roles: ['student'], facultyId: 'F1' };
const other: AIIdentity = { userId: 'S2', roles: ['student'], facultyId: 'F1' };
const manager: AIIdentity = { userId: 'M1', roles: ['manager'], facultyId: null };
const NOW = Date.parse('2026-12-22T03:00:00Z');

function row(id: string, section: string | null, extra: Partial<ActivityRow> = {}): ActivityRow {
	return { activity_id: id, title: `Activity ${id}`, category: 'Community Service', organization: 'Union', description: null,
		registration_opens_at: null, registration_closes_at: null, seats_left: 5, schedule: [], category_id: 1,
		training_section_key: section, ...extra };
}

function registry(data: FakeToolDataStore) {
	return new ToolRegistry(data, () => NOW);
}

test('inSection: "2" matches 2 and its subsections, never 12, 1.2 or 2x', () => {
	assert.ok(inSection('2', '2'));
	assert.ok(inSection('2.1', '2'));
	assert.ok(inSection('2.3.4', '2'));
	assert.ok(inSection('2.3', '2.3'));
	assert.ok(!inSection('2.3', '2.1'));
	assert.ok(!inSection('12', '2'));
	assert.ok(!inSection('1.2', '2'));
	assert.ok(!inSection('2.10', '2.1'));
	assert.ok(!inSection(null, '2'));
	assert.ok(!inSection(undefined, '2'));
});

test('find_activities_by_section returns only linked activities, as cards with the display note', async () => {
	const data = new FakeToolDataStore();
	data.activities = [row('A', '1.2'), row('B', '2.1'), row('C', '12'), row('D', null), row('E', '2.3')];
	const session = newToolSession();
	const out = await registry(data).run(student, { name: 'find_activities_by_section', args: { section: '2' } }, session);
	assert.equal(out.allowed, true);
	assert.deepEqual((out.result as any).rows.map((r: any) => r.activity_id), ['B', 'E']);
	assert.deepEqual(out.activities?.map(c => c.activity_id), ['B', 'E']);
	assert.match((out.result as any).display, /2 activities are shown/);
	assert.deepEqual(session.noneLinked, []);
	assert.equal(session.sectionOf.get('B'), '2.1');
});

test('find_activities_by_section with nothing linked says so explicitly and shows nothing', async () => {
	const data = new FakeToolDataStore();
	data.activities = [row('A', '1.2'), row('D', null)];
	const session = newToolSession();
	const out = await registry(data).run(student, { name: 'find_activities_by_section', args: { section: '2' } }, session);
	assert.equal(out.allowed, true);
	assert.equal((out.result as any).no_activity_linked, true);
	assert.equal((out.result as any).count, 0);
	assert.match((out.result as any).display, /Nothing from this lookup is shown/);
	assert.deepEqual(out.activities, []);
	assert.deepEqual(session.noneLinked, ['2']);
	assert.equal(session.found.size, 0);
});

test('find_activities_by_section validates the key and is for students only', async () => {
	const data = new FakeToolDataStore();
	for (const section of ['7', '2.', 'two', '2.1.1.1', '']) {
		assert.equal((await registry(data).run(student, { name: 'find_activities_by_section', args: { section } })).allowed, false, section);
	}
	assert.equal((await registry(data).run(manager, { name: 'find_activities_by_section', args: { section: '2' } })).allowed, false);
	assert.equal(data.searches.length, 0);
});

test('find_activities_by_section on a database without section links is temporarily unavailable, not "none linked"', async () => {
	const data = new FakeToolDataStore();
	data.activities = [{ ...row('A', null), training_section_key: undefined, category_id: undefined }];
	const session = newToolSession();
	const out = await registry(data).run(student, { name: 'find_activities_by_section', args: { section: '2' } }, session);
	assert.equal((out.result as any).status, 'temporarily_unavailable');
	assert.deepEqual(session.noneLinked, []);
});

test('recommend_activities ranks for the student with reasons and takes no search words', async () => {
	const data = new FakeToolDataStore();
	data.activities = [row('A', '4.1'), row('B', null)];
	const gaps = { missingPoints: async (userId: string) => { assert.equal(userId, 'S1'); return new Map([[4, 10]]); } };
	const r = new ToolRegistry(data, () => NOW, undefined, { gaps });
	const out = await r.run(student, { name: 'recommend_activities', args: {} });
	assert.equal(out.allowed, true);
	assert.equal(out.activities?.[0]?.activity_id, 'A');
	assert.equal(out.activities?.[0]?.recommendation?.kind, 'missing_points');
	assert.match((out.result as any).rows[0].recommended_because, /Section 4/);
	assert.equal((await r.run(student, { name: 'recommend_activities', args: { query: 'x' } })).allowed, false);
	assert.equal((await r.run(manager, { name: 'recommend_activities', args: {} })).allowed, false);
});

test('get_activity: details and own status; another faculty\'s activity is not found; no card when already registered', async () => {
	const data = new FakeToolDataStore();
	data.byId = {
		OPEN: { ...row('OPEN', '2.1'), faculty_ids: null, eligibility_notes: null },
		MINE: { ...row('MINE', null), faculty_ids: ['F1'], eligibility_notes: null },
		ELSEWHERE: { ...row('ELSEWHERE', null), faculty_ids: ['F9'], eligibility_notes: null }
	};
	data.registrationStatus = { S1: { MINE: 'confirmed' } };
	const r = registry(data);
	const open = await r.run(student, { name: 'get_activity', args: { activity_id: 'OPEN' } });
	assert.equal((open.result as any).rows[0].my_registration_status, null);
	assert.ok(!('faculty_ids' in (open.result as any).rows[0]));
	assert.deepEqual(open.activities?.map(c => c.activity_id), ['OPEN']);
	const mine = await r.run(student, { name: 'get_activity', args: { activity_id: 'MINE' } });
	assert.equal((mine.result as any).rows[0].my_registration_status, 'confirmed');
	assert.deepEqual(mine.activities, []);
	assert.equal((await r.run(other, { name: 'get_activity', args: { activity_id: 'MINE' } }) as any).result.rows[0].my_registration_status, null,
		'another student never sees S1\'s status');
	assert.equal((await r.run(student, { name: 'get_activity', args: { activity_id: 'ELSEWHERE' } })).rowCount, 0);
	assert.equal((await r.run(student, { name: 'get_activity', args: { activity_id: "x' OR 1=1" } })).allowed, false);
});

test('check_registration gives the exact reason and never registers', async () => {
	const data = new FakeToolDataStore();
	const at = (id: string, extra: Partial<ActivityRow> = {}, faculties: string[] | null = null) =>
		({ ...row(id, null, extra), faculty_ids: faculties, eligibility_notes: null });
	data.byId = {
		OK: at('OK', { schedule: [{ starts_at: '2026-12-30T02:00:00Z', ends_at: '2026-12-30T03:00:00Z', location: null }] as any }),
		FULL: at('FULL', { seats_left: 0 }),
		LATER: at('LATER', { registration_opens_at: '2026-12-25T00:00:00Z' as any }),
		CLOSED: at('CLOSED', { registration_closes_at: '2026-12-21T00:00:00Z' as any }),
		DONE: at('DONE'),
		OTHER_FACULTY: at('OTHER_FACULTY', {}, ['F9']),
		CLASH: at('CLASH', { schedule: [{ starts_at: '2026-12-28T02:30:00Z', ends_at: '2026-12-28T03:30:00Z', location: null }] as any })
	};
	data.registrationStatus = { S1: { DONE: 'waitlisted' } };
	data.booked = [{ activity_id: 'B1', starts_at: new Date('2026-12-28T02:00:00Z'), ends_at: new Date('2026-12-28T03:00:00Z') }];
	const r = registry(data);
	const reason = async (id: string) => ((await r.run(student, { name: 'check_registration', args: { activity_id: id } })).result as any).rows[0];
	assert.deepEqual([await reason('OK')].map(v => [v.can_register, v.reason]), [[true, 'ok']]);
	assert.equal((await reason('FULL')).reason, 'full');
	assert.equal((await reason('LATER')).reason, 'not_open_yet');
	assert.equal((await reason('CLOSED')).reason, 'closed');
	assert.deepEqual([(await reason('DONE')).reason, (await reason('DONE')).registration_status], ['already_registered', 'waitlisted']);
	const elsewhere = await reason('OTHER_FACULTY');
	assert.deepEqual([elsewhere.reason, elsewhere.title], ['not_eligible', null]);
	assert.deepEqual([(await reason('CLASH')).reason, (await reason('CLASH')).clashes_with], ['clash', 'B1']);
	assert.equal((await reason('NOPE')).reason, 'not_found');
	const ok = await r.run(student, { name: 'check_registration', args: { activity_id: 'OK' } });
	assert.deepEqual(ok.activities?.map(c => c.activity_id), ['OK'], 'only a registrable activity becomes a card');
	assert.deepEqual((await r.run(student, { name: 'check_registration', args: { activity_id: 'FULL' } })).activities, []);
	assert.equal((await r.run(manager, { name: 'check_registration', args: { activity_id: 'OK' } })).allowed, false);
});

test('personal lookups read only the verified user and make no cards', async () => {
	const data = new FakeToolDataStore();
	data.participations = { S1: [{ activity_id: 'A', activity_title: 'Mine', category: null, result: 'verified',
		verified_at: new Date('2026-12-01T01:00:00Z'), invalidated_at: null }] };
	data.requests = { S1: [{ kind: 'activity_score_appeal', status: 'under_review', semester_id: '20261', activity_title: 'Mine',
		submitted_at: new Date('2026-12-02T01:00:00Z'), withdrawn_at: null }] };
	data.schedule = { S1: [{ activity_id: 'A', activity_title: 'Mine', category: null, starts_at: new Date('2026-12-23T01:00:00Z'),
		ends_at: new Date('2026-12-23T02:00:00Z'), location: 'Hall' }] };
	data.scoreBySection = { S1: { semester_id: '20261', status: 'available', categories: [
		{ category: 2, label: 'Regulations', maximum: '25', points: '10', missing: '15', sections: [{ section_key: '2.1', points: '10' }] }] } };
	const r = registry(data);
	for (const [name, args] of [['get_my_participation_history', {}], ['get_my_requests', {}], ['get_my_schedule', {}],
		['get_my_score_by_section', {}]] as const) {
		const mine = await r.run(student, { name, args });
		assert.equal(mine.allowed, true, name);
		assert.equal(mine.rowCount, 1, name);
		assert.equal(mine.activities, undefined, `${name} makes no cards`);
		assert.match((mine.result as any).display, /write what the student needs from it in your text/, `${name} says nothing is shown`);
		const theirs = await r.run(other, { name, args });
		const rows = (theirs.result as any).rows;
		assert.ok(rows.length === 0 || rows[0].status === 'unavailable', `${name}: S2 never gets S1's rows`);
		assert.equal((await r.run(student, { name, args: { user_id: 'S2' } })).allowed, false, `${name} refuses user_id`);
		assert.equal((await r.run(manager, { name, args })).allowed, false, `${name} is for students only`);
	}
	const req = (await r.run(student, { name: 'get_my_requests', args: {} }) as any).result.rows[0];
	assert.deepEqual(Object.keys(req).sort(), ['activity_title', 'kind', 'semester_id', 'status', 'submitted_at', 'withdrawn_at']);
	assert.equal(req.submitted_at, '2026-12-02 08:00 (Vietnam time)');
	assert.equal((await r.run(student, { name: 'get_my_requests', args: { status: 'deleted' } })).allowed, false);
});

test('get_my_schedule defaults to the next 14 days and caps the range', async () => {
	const data = new FakeToolDataStore();
	const r = registry(data);
	await r.run(student, { name: 'get_my_schedule', args: {} });
	const q = data.scheduleQueries[0]!;
	assert.equal(q.userId, 'S1');
	assert.equal(q.from.toISOString(), '2026-12-21T17:00:00.000Z', 'today in Vietnam time');
	assert.equal(q.to.getTime() - q.from.getTime(), 14 * 86_400_000);
	assert.equal((await r.run(student, { name: 'get_my_schedule', args: { from: '2026-01-01', to: '2026-12-31' } })).allowed, false);
	assert.equal((await r.run(student, { name: 'get_my_schedule', args: { from: '2026-12-10', to: '2026-12-01' } })).allowed, false);
	assert.equal((await r.run(student, { name: 'get_my_schedule', args: { from: '10/12/2026' } })).allowed, false);
});

test('get_policy_section returns the section and its subsections, with sources', async () => {
	const data = new FakeToolDataStore();
	const section = (key: string) => ({ policy_key: 'hcmus-1028-2020-handbook-v1', section_key: key, category: Number(key[0]),
		category_title: 'University regulations', title: `Section ${key}`, summary: null, rules: [] });
	data.sections = [section('2.1'), section('2.2'), section('12.1'), section('1.2')];
	const session = newToolSession();
	const out = await registry(data).run(student, { name: 'get_policy_section', args: { section: '2' } }, session);
	assert.deepEqual((out.result as any).rows.map((r: any) => r.section_key), ['2.1', '2.2']);
	assert.equal(session.sources.length, 2);
	assert.equal(out.activities, undefined);
	assert.equal((await registry(data).run(student, { name: 'get_policy_section', args: { section: 'mục 2' } })).allowed, false);
});

test('find_university_service matches by name and falls back to the whole short list', async () => {
	const data = new FakeToolDataStore();
	data.links = [{ name: 'Tuition Payment', url: 'https://hocphi.hcmus.edu.vn/' }, { name: 'Moodle', url: 'https://courses.example/' }];
	const r = registry(data);
	assert.deepEqual((await r.run(student, { name: 'find_university_service', args: { query: 'tuition' } }) as any).result.rows.map((l: any) => l.name), ['Tuition Payment']);
	assert.equal((await r.run(student, { name: 'find_university_service', args: { query: 'học phí' } })).rowCount, 2);
});

test('list_activity_categories lists the names', async () => {
	const data = new FakeToolDataStore();
	data.categories = ['Community Service', 'Sports and Recreation'];
	const out = await registry(data).run(manager, { name: 'list_activity_categories', args: {} });
	assert.deepEqual((out.result as any).rows, [{ name: 'Community Service' }, { name: 'Sports and Recreation' }]);
});

test('a missing view (migration not applied) answers "temporarily unavailable" instead of failing the question', async () => {
	const data = new FakeToolDataStore();
	data.myRequests = async () => { throw Object.assign(new Error('relation "ai_my_request_v" does not exist'), { code: '42P01' }); };
	const out = await registry(data).run(student, { name: 'get_my_requests', args: {} });
	assert.equal(out.allowed, true);
	assert.equal((out.result as any).status, 'temporarily_unavailable');
	data.fail = true;
	await assert.rejects(registry(data).run(student, { name: 'search_activities', args: { query: 'x' } }), /db down/,
		'other database errors still go to the gateway');
});

test('several activity tools in one question: found keeps tool order without duplicates and the first reason', async () => {
	const data = new FakeToolDataStore();
	data.activities = [row('A', '2.1'), row('B', null)];
	const gaps = { missingPoints: async () => new Map([[2, 5]]) };
	const r = new ToolRegistry(data, () => NOW, undefined, { gaps });
	const session = newToolSession();
	await r.run(student, { name: 'recommend_activities', args: {} }, session);
	const reason = session.found.get('A')?.recommendation;
	assert.ok(reason);
	await r.run(student, { name: 'search_activities', args: { query: 'a' } }, session);
	assert.deepEqual([...session.found.keys()].sort(), ['A', 'B']);
	assert.deepEqual(session.found.get('A')?.recommendation, reason, 'a later search keeps the reason');
});
