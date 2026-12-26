import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.JWT_SECRET = 'activity-discovery-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { InvalidDiscoveryFilter } = await import('../../src/helper/validateActivityDiscoveryQuery.ts');
const { FakeIdentityStore, FakeSettingsSource, FakeRequestLogStore } = await import('../helpers/fakes.ts');
const { FakeRegistrationStore, fakeActivity } = await import('../helpers/registrationFakes.ts');
import type { ActivityDiscoverySummary } from '../../src/types/ActivityDiscovery.ts';
const activity: ActivityDiscoverySummary = {
	id: 'ACT100', title: 'Volunteer Day', category: 'Community Service', organization: 'Student Union',
	startsAt: '2026-12-10T02:00:00.000Z', endsAt: '2026-12-10T05:00:00.000Z', location: 'Campus', sessionCount: 1,
	capacity: 20, confirmedCount: 4, availableSeats: 16, waitlistEnabled: false, waitlistCount: 0,
	registrationOpensAt: '2026-11-30T00:00:00.000Z', registrationClosesAt: '2026-12-08T00:00:00.000Z',
	activityStatus: 'published' as const, registrationState: 'open' as const, myRegistration: null, isFollowed: false,
	semester: { id: 1, name: '2026-2027/1' }, semesters: [{id:1,name:'2026-2027/1'}, {id:2,name:'2026-2027/2'}], topic:'a' as const, score:{basePoints:5,criterionId:'99',criterion:'Volunteer'},
};
const registrationActivity = fakeActivity({id:'ACT100',title:'Volunteer Day',registrationOpensAt:new Date(Date.now()-86400000),registrationClosesAt:new Date(Date.now()+86400000)});
let followed = false;
let fail = false;
let closed = false;
let hidden = false;
let wasPublished = true;
let extraCatalogItems: ActivityDiscoverySummary[] = [];
// Topic, score criterion and registration status are multi-value filters (arrays); the others stay single values.
const oneOf = (wanted: unknown, actual: unknown) => wanted === undefined || (Array.isArray(wanted) ? wanted.includes(actual) : wanted === actual);
const store = {
	list: async (userId: string, filters: Record<string,any>, _activityId?: string, paging?: { offset: number; limit: number }) => {
		if (fail) throw new Error('db unavailable');
		if (filters.facultyId === 'UNKNOWN') throw new InvalidDiscoveryFilter('facultyId', 'Unknown faculty');
		const capacity=activity.capacity;
		const isVisible=activity.activityStatus==='published'||activity.activityStatus==='ongoing'||activity.activityStatus==='completed';
		const matchesSemester=!filters.semester||activity.semesters.some(s=>String(s.id)===filters.semester||s.name===filters.semester);
		const primary = isVisible && (!filters.q || activity.title.toLowerCase().includes(filters.q.toLowerCase()) || activity.organization.toLowerCase().includes(filters.q.toLowerCase())) && (!filters.category || activity.category === filters.category) && matchesSemester && (!filters.facultyId || filters.facultyId==='F1') && (!filters.date || filters.date==='2026-12-10') && (!filters.location || activity.location===filters.location) && oneOf(filters.topic,activity.topic) && oneOf(filters.scoreCriterionId,activity.score.criterionId) && oneOf(filters.registrationStatus,closed?'closed':activity.registrationState) ? [{ ...activity, capacity, availableSeats:capacity===null?null:Math.max(0,capacity-activity.confirmedCount),isFollowed: userId==='student'?followed:null }] : [];
		const all = [...primary, ...extraCatalogItems];
		return paging ? all.slice(paging.offset, paging.offset + paging.limit) : all;
	},
	get: async (userId: string, id: string) => fail ? Promise.reject(new Error('db unavailable')) : id === activity.id && !hidden && (activity.activityStatus!=='cancelled'||wasPublished) ? ({ ...activity, activityStatus:activity.activityStatus, registrationState:closed||activity.activityStatus==='cancelled'?'closed':'open', isFollowed: userId==='student'?followed:null, description: 'Help the campus community.', eligibilityNotes: null, eligibleFaculties: [], eligible: userId==='student'?true:null, eligibleEnrollmentYears: [], scoringSemester: null, sessions: [], minAttendedSessions: null, cancellationDeadline: null, waitlistAvailable: false, semester: { ...activity.semester, startsAt: '2026-09-01', endsAt: '2027-01-15' }, score: null }) : null,
	listFollowed: async () => fail ? Promise.reject(new Error('db unavailable')) : followed ? [{ ...activity, isFollowed: true }] : [],
    followerIds: async () => followed ? ['student'] : [],
	setFollow: async (_userId: string, id: string, value: boolean) => { if (fail) throw new Error('db unavailable'); if (id !== activity.id || (value&&(closed||hidden||activity.activityStatus!=='published'))) return false; followed = value; return true; }
};
const identityStore = new FakeIdentityStore({
	student: { roles: ['student'], facultyId: 'F1', permissions: ['registration.create','activity.discovery.read'] },
	manager: { roles: ['manager'], permissions: ['activity.discovery.read'] },
	admin: { roles: ['administrator'], permissions: ['users.manage'] },
}, true);
let server: Server;
let base: string;
const originalError = console.error;
const token = (sub: string) => jwt.sign({ sub }, 'activity-discovery-test-secret');
const headers = (sub: string) => ({ Authorization: `Bearer ${token(sub)}` });

before(() => {
	console.error = () => {};
	const app = createApp({ llmClient: { generate: async () => ({ text: '' }) } as any, identityStore,
		settingsSource: new FakeSettingsSource(), requestLogStore: new FakeRequestLogStore(), activityDiscoveryStore: store, registrationStore: new FakeRegistrationStore([registrationActivity]), quiet: true });
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(() => { console.error = originalError; server.close(); });

async function call(method: string, path: string, sub?: string, body?: unknown) {
	const requestHeaders = new Headers(sub ? headers(sub) : undefined);
	if (body !== undefined) requestHeaders.set('Content-Type','application/json');
	const response = await fetch(`${base}${path}`, { method, headers: requestHeaders, body: body === undefined ? undefined : JSON.stringify(body) });
	return { status: response.status, body: await response.json() as any };
}

test('activity catalog filters, shared detail, and follow state form one API flow', async () => {
	followed = false; fail = false;
	assert.equal((await call('GET', '/activities')).status, 401);
	assert.equal((await call('GET', '/activities', 'manager')).status, 200);
	const found = await call('GET', '/activities?q=volunteer&category=Community%20Service&semester=1', 'student');
	assert.equal(found.status, 200);
	assert.deepEqual(found.body.payload.data.items.map((a: any) => a.id), ['ACT100']);
	assert.equal((await call('GET', '/activities?q=unknown', 'student')).body.payload.data.items.length, 0);
    assert.equal((await call('GET','/activities?q=volunteer&facultyId=F1&date=2026-12-10&location=Campus&topic=a&scoreCriterionId=99&registrationStatus=open','manager')).body.payload.data.items.length,1);
	const detail = await call('GET', '/activities/ACT100', 'student');
	assert.equal(detail.status, 200, JSON.stringify(detail.body));
	assert.equal(detail.body.payload.data.title, 'Volunteer Day');
	assert.equal(detail.body.payload.data.registrationState, 'open');
	assert.equal((await call('POST', '/activities/ACT100/follow', 'student')).body.payload.data.isFollowed, true);
	assert.equal((await call('POST', '/activities/ACT100/follow', 'student')).body.payload.data.isFollowed, true);
	assert.equal((await call('GET', '/activities/me/followed', 'student')).body.payload.data.length, 1);
	assert.equal((await call('DELETE', '/activities/ACT100/follow', 'student')).body.payload.data.isFollowed, false);
	assert.equal((await call('GET', '/activities/ACT100', 'student')).body.payload.data.isFollowed, false);
    assert.equal((await call('POST','/activities/ACT100/follow','manager')).status,403);
	assert.equal((await call('GET', '/activities/unknown', 'student')).status, 404);
	assert.equal((await call('PUT', '/activities/ACT100/follow', 'student')).status, 405);
});

test('activity discovery rejects invalid filters and returns retryable service failures', async () => {
	assert.equal((await call('GET', `/activities?q=${'x'.repeat(101)}`, 'student')).status, 400);
    const invalid=await call('GET','/activities?date=2026-02-30&topic=invalid','student');
    assert.equal(invalid.status,400);
    assert.deepEqual(invalid.body.payload.data.details.map((d:any)=>d.field).sort(),['date','topic']);
	fail = true;
	assert.equal((await call('GET', '/activities', 'student')).status, 503);
	assert.equal((await call('GET', '/activities/ACT100', 'student')).status, 503);
	fail = false;
});

test('catalog matches lowercase topics and either semester, keeps unlimited capacity open, and excludes cancellations',async()=>{
	activity.capacity=null; activity.activityStatus='published'; closed=false;
	const secondSemester=await call('GET','/activities?semester=2026-2027%2F2&topic=a','student');
	assert.equal(secondSemester.status,200,JSON.stringify(secondSemester.body));
	assert.deepEqual(secondSemester.body.payload.data.items.map((a:any)=>a.id),['ACT100']);
	assert.equal(secondSemester.body.payload.data.items[0].capacity,null);
	assert.equal(secondSemester.body.payload.data.items[0].availableSeats,null);
	assert.equal(secondSemester.body.payload.data.items[0].registrationState,'open');
	activity.activityStatus='cancelled';
	assert.equal((await call('GET','/activities','student')).body.payload.data.items.length,0);
	registrationActivity.status='cancelled';registrationActivity.wasPublished=true;
	assert.equal((await call('GET','/activities/ACT100')).status,200);
	wasPublished=false;
	registrationActivity.wasPublished=false;
	assert.equal((await call('GET','/activities/ACT100')).status,404);
	activity.activityStatus='published';wasPublished=true;registrationActivity.status='published';registrationActivity.wasPublished=true;activity.capacity=20;
});

test('published cancellation remains readable and lets an existing follower unfollow only',async()=>{
	followed=true;activity.activityStatus='cancelled';closed=true;wasPublished=true;
	registrationActivity.status='cancelled';registrationActivity.wasPublished=true;
	const detail=await call('GET','/activities/ACT100');
	assert.equal(detail.status,200);assert.equal(detail.body.payload.data.activityStatus,'cancelled');
	assert.equal(detail.body.payload.data.registrationState,'closed');
	assert.equal((await call('POST','/activities/ACT100/follow','student')).status,409);
	assert.equal((await call('POST','/activities/ACT100/registrations','student',{})).status,404);
	assert.equal(followed,true);
	assert.equal((await call('DELETE','/activities/ACT100/follow','student')).status,200);
	assert.equal(followed,false);
	activity.activityStatus='published';closed=false;registrationActivity.status='published';registrationActivity.wasPublished=true;
});

test('closed and hidden activities reject new follows; expired sessions cannot write',async()=>{
 followed=true;closed=true;hidden=false;
 assert.equal((await call('DELETE','/activities/ACT100/follow','student')).status,200);
 assert.equal(followed,false);
 assert.equal((await call('POST','/activities/ACT100/follow','student')).status,409);
 closed=false;hidden=true;
 assert.equal((await call('POST','/activities/ACT100/follow','student')).status,404);
 hidden=false;
 const expired=jwt.sign({sub:'student',exp:Math.floor(Date.now()/1000)-1},'activity-discovery-test-secret');
 const response=await fetch(`${base}/activities/ACT100/follow`,{method:'POST',headers:{Authorization:`Bearer ${expired}`}});
 assert.equal(response.status,401);
});

test('catalog pagination defaults, bounds, and real multi-item hasMore slicing without COUNT', async () => {
	followed = false; fail = false; extraCatalogItems = [];
	const first = await call('GET', '/activities', 'student');
	assert.deepEqual(first.body.payload.data.pagination, { page: 1, limit: 12, hasMore: false });
	for (let i = 1; i <= 13; i++) {
		extraCatalogItems.push({ ...activity, id: `PAGE-${i}`, title: `Paged ${i}`, isFollowed: false });
	}
	const page1 = await call('GET', '/activities?page=1&limit=5', 'student');
	assert.equal(page1.status, 200);
	assert.equal(page1.body.payload.data.items.length, 5);
	assert.deepEqual(page1.body.payload.data.pagination, { page: 1, limit: 5, hasMore: true });
	const page3 = await call('GET', '/activities?page=3&limit=5', 'student');
	assert.equal(page3.status, 200);
	assert.equal(page3.body.payload.data.items.length, 4);
	assert.deepEqual(page3.body.payload.data.pagination, { page: 3, limit: 5, hasMore: false });
	extraCatalogItems = [];
	for (const query of ['page=0', 'limit=0', 'limit=51', 'limit=abc', 'page=-1']) {
		assert.equal((await call('GET', `/activities?${query}`, 'student')).status, 400, query);
	}
});

test('landing endpoint returns public featured and upcoming cards with fallback and 503 resilience', async () => {
	followed = false; fail = false;
	extraCatalogItems = [
		{ ...activity, id: 'act-001', title: 'Featured One', registrationState: 'open' },
		{ ...activity, id: 'act-002', title: 'Featured Two', registrationState: 'full' },
		{ ...activity, id: 'act-003', title: 'Upcoming One', registrationState: 'open' },
		{ ...activity, id: 'act-004', title: 'Upcoming Two', startsAt: null },
		{ ...activity, id: 'act-005', title: 'Upcoming Three', registrationState: 'upcoming' },
		{ ...activity, id: 'act-006', title: 'Upcoming Four', registrationState: 'open' },
	];
	const res = await call('GET', '/activities/landing');
	assert.equal(res.status, 200);
	assert.deepEqual(res.body.data.featured.map((c: any) => [c.id, c.image_url, c.registration_status]), [
		['act-001', '/images/landing/highlight-activities.png', 'open'],
		['act-002', '/images/landing/highlight-journey.png', 'closed'],
	]);
	assert.deepEqual(res.body.data.upcoming.map((c: any) => [c.id, c.image_url]), [
		['act-003', '/images/landing/activity-placeholder.png'],
		['act-005', '/images/landing/highlight-campus.png'],
		['act-006', null],
	]);
	extraCatalogItems = [];
	const fallback = await call('GET', '/activities/landing');
	assert.equal(fallback.status, 200);
	assert.deepEqual(fallback.body.data.featured.map((c: any) => c.id), ['ACT100']);
	assert.equal((await call('POST', '/activities/landing')).status, 405);
	fail = true;
	assert.equal((await call('GET', '/activities/landing')).status, 503);
	fail = false;
});

test('enforces RBAC privacy, InvalidDiscoveryFilter mapping, malformed ids, and 503 follow failures', async () => {
	followed = false; fail = false;
	const managerCatalog = await call('GET', '/activities', 'manager');
	assert.equal(managerCatalog.status, 200);
	assert.equal(managerCatalog.body.payload.data.items[0].isFollowed, null);
	assert.equal((await call('GET', '/activities', 'admin')).status, 403);
	assert.equal((await call('GET', '/activities/me/followed', 'manager')).status, 403);
	assert.equal((await call('DELETE', '/activities/ACT100/follow', 'manager')).status, 403);

	const anonDetail = await call('GET', '/activities/ACT100');
	assert.equal(anonDetail.status, 200);
	assert.equal(anonDetail.body.payload.data.myRegistration, null);
	assert.equal(anonDetail.body.payload.data.eligible, null);

	const badJwt = await fetch(`${base}/activities/ACT100`, { headers: { Authorization: 'Bearer invalid.jwt.token' } });
	assert.equal(badJwt.status, 401);

	const unknownFaculty = await call('GET', '/activities?facultyId=UNKNOWN', 'student');
	assert.equal(unknownFaculty.status, 400);
	assert.equal(unknownFaculty.body.payload.data.details[0].code, 'UNKNOWN_FILTER_VALUE');
	assert.equal(unknownFaculty.body.payload.data.details[0].field, 'facultyId');

	assert.equal((await call('POST', '/activities/bad%20id!/follow', 'student')).status, 404);
	assert.equal((await call('DELETE', '/activities/bad%20id!/follow', 'student')).status, 404);

	fail = true;
	assert.equal((await call('GET', '/activities/me/followed', 'student')).status, 503);
	assert.equal((await call('POST', '/activities/ACT100/follow', 'student')).status, 503);
	assert.equal((await call('DELETE', '/activities/ACT100/follow', 'student')).status, 503);
	fail = false;
});
