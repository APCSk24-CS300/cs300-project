import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.JWT_SECRET = 'activity-discovery-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { FakeIdentityStore, FakeSettingsSource, FakeRequestLogStore } = await import('../helpers/fakes.ts');
const { FakeRegistrationStore, fakeActivity } = await import('../helpers/registrationFakes.ts');
const activity = {
	id: 'ACT100', title: 'Volunteer Day', category: 'Community Service', organization: 'Student Union',
	startsAt: '2026-12-10T02:00:00.000Z', endsAt: '2026-12-10T05:00:00.000Z', location: 'Campus', sessionCount: 1,
	capacity: 20, confirmedCount: 4, availableSeats: 16, waitlistEnabled: false, waitlistCount: 0,
	registrationOpensAt: '2026-11-30T00:00:00.000Z', registrationClosesAt: '2026-12-08T00:00:00.000Z',
	registrationState: 'open' as const, myRegistration: null, isFollowed: false, semester: { id: 1, name: '2026-2027/1' }, topic:'A' as const, score:{basePoints:5,criterionId:'99',criterion:'Volunteer'},
};
let followed = false;
let fail = false;
let closed = false;
let hidden = false;
const store = {
	list: async (_userId: string, filters: Record<string,string>) => {
		if (fail) throw new Error('db unavailable');
		return (!filters.q || activity.title.toLowerCase().includes(filters.q.toLowerCase()) || activity.organization.toLowerCase().includes(filters.q.toLowerCase())) && (!filters.category || activity.category === filters.category) && (!filters.semester || String(activity.semester.id) === filters.semester) && (!filters.facultyId || filters.facultyId==='F1') && (!filters.date || filters.date==='2026-12-10') && (!filters.location || activity.location===filters.location) && (!filters.topic || activity.topic===filters.topic) && (!filters.scoreCriterionId || activity.score.criterionId===filters.scoreCriterionId) && (!filters.registrationStatus || activity.registrationState===filters.registrationStatus) ? [{ ...activity, isFollowed: followed }] : [];
	},
	get: async (_userId: string, id: string) => fail ? Promise.reject(new Error('db unavailable')) : id === activity.id && !hidden ? ({ ...activity, registrationState:closed?'closed':'open', isFollowed: followed, description: 'Help the campus community.', eligibilityNotes: null, eligibleFaculties: [], eligible: true, sessions: [], minSessionsRequired: null, cancellationDeadline: null, waitlistAvailable: false, semester: { ...activity.semester, startsAt: '2026-09-01', endsAt: '2027-01-15' }, score: null }) : null,
	listFollowed: async () => followed ? [{ ...activity, isFollowed: true }] : [],
    followerIds: async () => followed ? ['student'] : [],
	setFollow: async (_userId: string, id: string, value: boolean) => { if (id !== activity.id || (value&&(closed||hidden))) return false; followed = value; return true; }
};
const identityStore = new FakeIdentityStore({
	student: { roles: ['student'], facultyId: 'F1', permissions: ['registration.create','activity.discovery.read'] },
	manager: { roles: ['manager'], permissions: ['activity.discovery.read'] },
}, true);
let server: Server;
let base: string;
const originalError = console.error;
const token = (sub: string) => jwt.sign({ sub }, 'activity-discovery-test-secret');
const headers = (sub: string) => ({ Authorization: `Bearer ${token(sub)}` });

before(() => {
	console.error = () => {};
	const app = createApp({ llmClient: { generate: async () => ({ text: '' }) } as any, identityStore,
		settingsSource: new FakeSettingsSource(), requestLogStore: new FakeRequestLogStore(), activityDiscoveryStore: store, registrationStore: new FakeRegistrationStore([fakeActivity({id:'ACT100',title:'Volunteer Day',registrationOpensAt:new Date(Date.now()-86400000),registrationClosesAt:new Date(Date.now()+86400000)})]), quiet: true });
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(() => { console.error = originalError; server.close(); });

async function call(method: string, path: string, sub?: string) {
	const response = await fetch(`${base}${path}`, { method, headers: sub ? headers(sub) : undefined });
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
    assert.equal((await call('GET','/activities?q=volunteer&facultyId=F1&date=2026-12-10&location=Campus&topic=A&scoreCriterionId=99&registrationStatus=open','manager')).body.payload.data.items.length,1);
	const detail = await call('GET', '/activities/ACT100', 'student');
	assert.equal(detail.status, 200);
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
    const invalid=await call('GET','/activities?date=2026-02-30&topic=C','student');
    assert.equal(invalid.status,400);
    assert.deepEqual(invalid.body.payload.data.details.map((d:any)=>d.field).sort(),['date','topic']);
	fail = true;
	assert.equal((await call('GET', '/activities', 'student')).status, 503);
	assert.equal((await call('GET', '/activities/ACT100', 'student')).status, 503);
	fail = false;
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
