import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newToolSession, pickRecommendations, ToolRegistry } from '../../../src/ai/tools/ToolRegistry.ts';
import { missingByCategory, TrainingScoreSectionGaps } from '../../../src/ai/tools/sectionGaps.ts';
import { Function7Error } from '../../../src/services/Function7Access.ts';
import { AiToolViewsRepository, PREFERENCE_MIN_PARTICIPATIONS, type ActivityRow } from '../../../src/repositories/AiToolViewsRepository.ts';
import type { AIIdentity } from '../../../src/types/AIIdentity.ts';
import { captureErrors, FakeToolDataStore } from '../../helpers/fakes.ts';

const student: AIIdentity = { userId: 'S1', roles: ['student'], facultyId: 'F1' };
const manager: AIIdentity = { userId: 'M1', roles: ['manager'], facultyId: null };

/** An open activity in policy section `section` (e.g. '2.3') and activity category `categoryId`. */
function act(id: string, section: string | null, categoryId: number, schedule: unknown[] = []): ActivityRow {
	return { activity_id: id, title: `Activity ${id}`, category: `Cat ${categoryId}`, organization: 'Union', description: null,
		registration_opens_at: null, registration_closes_at: null, seats_left: 10, schedule,
		category_id: categoryId, training_section_key: section };
}

const gapsOf = (entries: [number, number][]) => ({ async missingPoints() { return new Map(entries); } });
const firstRandom = () => 0;   // a fixed shuffle, so the random picks are predictable

function registry(data: FakeToolDataStore, gaps = gapsOf([])) {
	return new ToolRegistry(data, Date.now, undefined, { gaps, random: firstRandom });
}

async function recommend(r: ToolRegistry, args: Record<string, unknown> = {}, session = newToolSession()) {
	const out = await r.run(student, { name: 'search_activities', args }, session);
	return { out, rows: (out.result as any).rows as any[], reasons: (out.activities ?? []).map(c => c.recommendation?.text) };
}

test('ranked search: about 70% from missing points (bigger gap, more activities), the rest from interests', async () => {
	const data = new FakeToolDataStore();
	data.activities = [
		act('S2a', '2.2', 1), act('S2b', '2.3', 1), act('S2c', '2.4', 1), act('S2d', '2.5', 1),
		act('S4a', '4.1', 1), act('S4b', '4.2', 1),
		act('P1', '5.1', 7), act('P2', null, 7), act('X1', null, 3)
	];
	data.interests = [7];
	const { out, rows, reasons } = await recommend(registry(data, gapsOf([[2, 15], [4, 5]])));
	assert.equal(out.allowed, true);
	assert.equal(out.rowCount, 5);
	assert.deepEqual(rows.map(r => r.activity_id), ['S2a', 'S2b', 'S2c', 'S4a', 'P1']);
	assert.deepEqual(reasons, [
		'Based on your missing points in Section 2', 'Based on your missing points in Section 2',
		'Based on your missing points in Section 2', 'Based on your missing points in Section 4',
		'Based on your preference'
	]);
	assert.equal(rows[0].recommended_because, 'Based on your missing points in Section 2');
	assert.deepEqual(out.activities![3].recommendation, { kind: 'missing_points', section: 4, text: 'Based on your missing points in Section 4' });
	assert.deepEqual(out.activities![4].recommendation, { kind: 'preference', text: 'Based on your preference' });
	assert.ok(!('category_id' in rows[0]) && !('recommendation' in rows[0]), 'the model gets only the line');
});

test('ranked search: a student with no missing points gets a full list from interests, then new things to try', async () => {
	const data = new FakeToolDataStore();
	data.activities = [act('P1', '2.1', 7), act('P2', '4.1', 7), act('X1', null, 3), act('X2', '1.3.4', 3), act('X3', null, 4)];
	data.interests = [7];
	const { rows, reasons } = await recommend(registry(data, gapsOf([])), { limit: 4 });
	assert.equal(rows.length, 4);
	assert.deepEqual(reasons.slice(0, 2), ['Based on your preference', 'Based on your preference']);
	assert.deepEqual(reasons.slice(2), ['Suggested to try something new', 'Suggested to try something new']);
	assert.equal(new Set(rows.map(r => r.activity_id)).size, 4);
});

test('ranked search: without interests the other 30% is random activities', async () => {
	const data = new FakeToolDataStore();
	data.activities = [act('S3a', '3.1', 1), act('S3b', '3.2', 1), act('S3c', '3.3', 1), act('S3d', '3.4', 1), act('S3e', '3.5', 1),
		act('S3f', '3.6', 1), act('S3g', '3.1', 1), act('X1', null, 2), act('X2', null, 2), act('X3', null, 2)];
	const { rows, reasons } = await recommend(registry(data, gapsOf([[3, 20]])), { limit: 10 });
	assert.equal(rows.length, 10);
	assert.deepEqual(reasons.filter(r => r?.startsWith('Based on your missing points')).length, 7);
	assert.deepEqual(reasons.filter(r => r === 'Suggested to try something new').length, 3);
	assert.equal(data.interestQueries[0], 'S1');
});

test('ranked search: when the missing-points pool runs short, interests and random fill the list to the limit', async () => {
	const data = new FakeToolDataStore();
	data.activities = [act('S2a', '2.1', 1), act('P1', null, 7), act('P2', null, 7), act('X1', null, 3), act('X2', null, 3)];
	data.interests = [7];
	const { rows, reasons } = await recommend(registry(data, gapsOf([[2, 10]])), { limit: 5 });
	assert.equal(rows.length, 5);
	assert.deepEqual(reasons, ['Based on your missing points in Section 2', 'Based on your preference', 'Based on your preference',
		'Suggested to try something new', 'Suggested to try something new']);
});

test('ranked search: when interests run short, missing points fill the rest', async () => {
	const rows = [act('S2a', '2.1', 1), act('S2b', '2.2', 1), act('S2c', '2.3', 1), act('S2d', '2.4', 1), act('S2e', '2.5', 1), act('P1', null, 7)];
	const picks = pickRecommendations(rows, new Map([[2, 10]]), new Set([7]), 6, firstRandom);
	assert.deepEqual(picks.map(p => p.row.activity_id), ['S2a', 'S2b', 'S2c', 'S2d', 'P1', 'S2e']);
});

test('ranked search: fewer candidates than asked returns each once; an activity in both pools counts once', () => {
	const rows = [act('B1', '2.1', 7), act('B2', '2.2', 7)];
	const picks = pickRecommendations(rows, new Map([[2, 10]]), new Set([7]), 5, firstRandom);
	assert.deepEqual(picks.map(p => p.row.activity_id), ['B1', 'B2']);
	assert.deepEqual(pickRecommendations([], new Map([[2, 10]]), new Set([7]), 5, firstRandom), []);
});

test('ranked search: only open, non-clashing activities of the verified student; checks its arguments', async () => {
	const data = new FakeToolDataStore();
	data.activities = [act('Clash', '2.1', 1, [{ starts_at: '2026-12-20T01:00:00Z', ends_at: '2026-12-20T03:00:00Z' }]), act('Ok', '2.2', 1)];
	data.booked = [{ activity_id: 'Mine', starts_at: new Date('2026-12-20T02:00:00Z'), ends_at: new Date('2026-12-20T04:00:00Z') }];
	const r = registry(data, gapsOf([[2, 10]]));
	const { rows } = await recommend(r);
	assert.deepEqual(rows.map(x => x.activity_id), ['Ok']);
	assert.deepEqual(data.searches, [{ userId: 'S1', facultyId: 'F1', query: null, category: null, openOnly: true, limit: 100, ranking: true }]);
	assert.equal((await recommend(r, { limit: 11 })).out.allowed, false);
	assert.equal(data.searches.length, 1);
});

test('ranked search with a filter: matches for missing points and interests first, then the other matches in order, no line', async () => {
	const data = new FakeToolDataStore();
	data.activities = [act('V1', null, 3), act('V2', null, 3), act('V3', '2.1', 3), act('V4', null, 7)];
	data.interests = [7];
	const { rows, reasons } = await recommend(registry(data, gapsOf([[2, 10]])), { query: 'volunteer', limit: 4 });
	assert.deepEqual(rows.map(x => x.activity_id), ['V3', 'V4', 'V1', 'V2']);
	assert.deepEqual(reasons, ['Based on your missing points in Section 2', 'Based on your preference', undefined, undefined]);
	assert.equal(data.searches[0].query, 'volunteer');
	assert.ok(!('recommended_because' in rows[2]));
});

test('no ranking for managers or when closed activities are asked for: the plain order, no interests read', async () => {
	const data = new FakeToolDataStore();
	data.activities = [act('A1', '2.1', 7), act('A2', null, 3)];
	data.interests = [7];
	const r = registry(data, gapsOf([[2, 10]]));
	const asManager = await r.run(manager, { name: 'search_activities', args: {} });
	assert.deepEqual((asManager.activities ?? []).map(c => [c.activity_id, c.recommendation]), [['A1', undefined], ['A2', undefined]]);
	const closedToo = await recommend(r, { open_only: false });
	assert.deepEqual(closedToo.reasons, [undefined, undefined]);
	assert.deepEqual(data.searches.map(s => s.ranking), [undefined, undefined]);
	assert.equal(data.interestQueries.length, 0);
});

test('ranked search: works without a gap source, and the cards can be shown and keep their reason', async () => {
	const data = new FakeToolDataStore();
	data.activities = [act('P1', '2.1', 7)];
	data.interests = [7];
	const r = new ToolRegistry(data);
	const session = newToolSession();
	const { reasons } = await recommend(r, {}, session);
	assert.deepEqual(reasons, ['Based on your preference']);
	await r.run(student, { name: 'search_activities', args: { query: 'activity', open_only: false } }, session);   // found again, unranked
	assert.equal(session.found.get('P1')!.recommendation?.text, 'Based on your preference');
	assert.equal((await r.run(student, { name: 'show_activities', args: { activity_ids: ['P1'] } }, session)).allowed, true);
});

test('missingByCategory: maximum minus effective points, no score yet means the whole section is missing', () => {
	const gaps = missingByCategory([
		{ category: 1, maximum: 20, effectivePoints: '20' },
		{ category: 2, maximum: 25, effectivePoints: '10' },
		{ category: 3, maximum: 20, effectivePoints: null },
		{ category: 4, maximum: 25, effectivePoints: '30' }
	]);
	assert.deepEqual([...gaps], [[2, 15], [3, 20]]);
});

test('TrainingScoreSectionGaps reads the current semester score of the verified user, and is empty when it cannot', async () => {
	const pool = { async query() { return { rows: [{ id: '12' }] }; } } as any;
	const read: string[][] = [];
	const scores = { async read(actor: string, semesterId: string) {
		read.push([actor, semesterId]);
		return { summary: { categories: [{ category: 2, maximum: 25, effectivePoints: '5' }] } };
	} };
	assert.deepEqual([...await new TrainingScoreSectionGaps(pool, scores).missingPoints('S1')], [[2, 20]]);
	assert.deepEqual(read, [['S1', '12']]);

	const denied = { async read(): Promise<never> { throw new Function7Error(403, 'FORBIDDEN', 'no'); } };
	assert.equal((await new TrainingScoreSectionGaps(pool, denied).missingPoints('S1')).size, 0);
	const noSemester = { async query() { return { rows: [] }; } } as any;
	assert.equal((await new TrainingScoreSectionGaps(noSemester, scores).missingPoints('S1')).size, 0);
});

test('AiToolViewsRepository on a database without migration 026: unranked search and no interests, not an error', async () => {
	const sql: string[] = [];
	const pg = (code: string) => Object.assign(new Error('missing'), { code });
	const pool = { async query(text: string) {
		sql.push(text);
		if (text.includes('training_section_key')) throw pg('42703');
		if (text.includes('ai_my_interest_v')) throw pg('42P01');
		return { rows: [{ activity_id: 'A1' }] };
	} } as any;
	const repo = new AiToolViewsRepository(pool);
	const { result, logs } = await captureErrors(async () => [
		await repo.searchActivities({ userId: 'S1', facultyId: null, query: null, category: null, openOnly: true, limit: 5, ranking: true }),
		await repo.myInterestCategoryIds('S1')
	]);
	assert.deepEqual(result, [[{ activity_id: 'A1' }], []]);
	assert.equal(sql.length, 4, 'the search is retried once without the new columns, the preferences once with chosen interests only');
	assert.equal(logs.length, 2);

	const down = new AiToolViewsRepository({ async query() { throw pg('57P01'); } } as any);
	await assert.rejects(down.myInterestCategoryIds('S1'));
	await assert.rejects(down.searchActivities({ userId: 'S1', facultyId: null, query: null, category: null, openOnly: true, limit: 5, ranking: true }));
});

test('preferences: chosen interests plus categories joined at least the threshold, falling back to chosen only without 027', async () => {
	const calls: { text: string, params: unknown[] }[] = [];
	const pool = (missingParticipation: boolean) => ({ async query(text: string, params: unknown[]) {
		calls.push({ text, params });
		if (missingParticipation && text.includes('ai_my_participated_category_v')) throw Object.assign(new Error('missing'), { code: '42P01' });
		return { rows: text.includes('ai_my_participated_category_v') ? [{ category_id: 3 }, { category_id: 7 }] : [{ category_id: 3 }] };
	} }) as any;
	assert.deepEqual(await new AiToolViewsRepository(pool(false)).myInterestCategoryIds('S1'), [3, 7]);
	assert.deepEqual(calls[0].params, ['S1', PREFERENCE_MIN_PARTICIPATIONS]);
	assert.match(calls[0].text, /participations >= \$2/);
	const { result } = await captureErrors(() => new AiToolViewsRepository(pool(true)).myInterestCategoryIds('S1'));
	assert.deepEqual(result, [3]);
});

test('TrainingScoreSectionGaps: a semester with no policy linked counts every section of the newest policy as missing', async () => {
	const pool = { async query(text: string) {
		return text.includes('categoryCaps') ? { rows: [{ caps: [20, 25, 20, 25, 10, 20] }] } : { rows: [{ id: '20261' }] };
	} } as any;
	// What OwnedTrainingPolicyScoreService returns without a SemesterTrainingPolicy row.
	const unlinked = { async read() { return { summary: { categories: [] } }; } };
	const { result, logs } = await captureErrors(() => new TrainingScoreSectionGaps(pool, unlinked).missingPoints('S1'));
	assert.deepEqual([...result], [[1, 20], [2, 25], [3, 20], [4, 25], [5, 10], [6, 20]]);
	assert.match(logs[0], /no training policy linked/);
	const noPolicy = { async query(text: string) { return text.includes('categoryCaps') ? { rows: [] } : { rows: [{ id: '1' }] }; } } as any;
	assert.equal((await captureErrors(() => new TrainingScoreSectionGaps(noPolicy, unlinked).missingPoints('S1'))).result.size, 0);
});
