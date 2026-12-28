import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RegistrationService } from '../../src/services/RegistrationService.ts';
import { FakeRegistrationStore, fakeActivity, at, NOW } from '../helpers/registrationFakes.ts';
import type { FakeActivity } from '../helpers/registrationFakes.ts';

function setup(activities: FakeActivity[], now: Date = NOW) {
	const store = new FakeRegistrationStore(activities);
	return { store, service: new RegistrationService(store, () => now) };
}

// ---------- UC-10: browse and detail ----------

test('listOpenActivities shows published activities that have not closed, with state and own entry', async () => {
	const { store, service } = setup([
		fakeActivity({ id: 'OPEN', registrationClosesAt: at(48) }),
		fakeActivity({ id: 'SOON', registrationOpensAt: at(24), registrationClosesAt: at(72) }),
		fakeActivity({ id: 'CLOSED', registrationOpensAt: at(-72), registrationClosesAt: at(-1) }),
		fakeActivity({ id: 'DRAFT', status: 'draft' }),
		fakeActivity({ id: 'FULL', capacity: 1, registrationClosesAt: at(96) })
	]);
	store.seed({ activityId: 'FULL', userId: 'student2', status: 'confirmed' });
	store.seed({ activityId: 'OPEN', userId: 'student', status: 'confirmed' });

	const list = await service.listOpenActivities('student');
	assert.deepEqual(list.map((a) => [a.id, a.registrationState]), [['OPEN', 'open'], ['SOON', 'upcoming'], ['FULL', 'full']]);
	assert.equal(list[0]!.myRegistration?.status, 'confirmed');
	assert.equal(list[0]!.availableSeats, 9);
	assert.equal(list[2]!.availableSeats, 0);
});

test('getActivity hides drafts and never-published cancelled activities and reports eligibility and the default deadline', async () => {
	const { service } = setup([
		fakeActivity({ id: 'A', eligibleFacultyIds: ['MATH'] }),
		fakeActivity({ id: 'D', status: 'draft' }),
		fakeActivity({ id: 'C', status: 'cancelled' })
	]);
	assert.equal(await service.getActivity('D', 'student'), null);
	assert.equal(await service.getActivity('C', 'student'), null);
	assert.equal(await service.getActivity('NOPE', 'student'), null);
	const a = await service.getActivity('A', 'student');
	assert.equal(a?.eligible, false);
	assert.equal((await service.getActivity('A', 'student3'))?.eligible, true);
	// 72 hours before the first session (BR-REG-19)
	assert.equal(a?.cancellationDeadline, at(24 * 10 - 72).toISOString());
});

test('year eligibility extends the existing faculty rule for detail and registration', async () => {
 const {service}=setup([fakeActivity({id:'YEAR',eligibleYearFrom:2024,eligibleYearThrough:2024})]);
 assert.equal((await service.getActivity('YEAR','student'))?.eligible,true);
 assert.equal((await service.getActivity('YEAR','student2'))?.eligible,false);
 assert.deepEqual(await service.register('student2','YEAR',{}),{kind:'not_eligible'});
});

test('UI-009: a program without a semester 3 blocks registering and joining the waiting list of a semester-3 activity', async () => {
	const { store, service } = setup([
		fakeActivity({ id: 'HK3' }),
		fakeActivity({ id: 'HK3FULL', capacity: 1, waitlistEnabled: true })
	]);
	store.missingTerms.add('HK3/student').add('HK3FULL/student');
	store.seed({ activityId: 'HK3FULL', userId: 'student2', status: 'confirmed' });

	const detail = await service.getActivity('HK3', 'student');
	assert.equal(detail?.eligible, false);
	assert.equal(detail?.ineligibleReason, 'TERM_NOT_IN_PROGRAM');
	assert.equal((await service.getActivity('HK3FULL', 'student'))?.waitlistAvailable, false);
	assert.deepEqual(await service.register('student', 'HK3', {}), { kind: 'term_not_offered', termCode: 'HK3' });
	assert.deepEqual(await service.register('student', 'HK3FULL', { joinWaitlist: true }), { kind: 'term_not_offered', termCode: 'HK3' });
	assert.equal(store.registrations.filter((r) => r.userId === 'student').length, 0);

	// A student whose calendar has the term (or cannot be resolved) is not affected.
	const other = await service.getActivity('HK3', 'student3');
	assert.equal(other?.eligible, true);
	assert.equal(other?.ineligibleReason, null);
	assert.equal((await service.register('student3', 'HK3', {})).kind, 'ok');
});

// ---------- UC-10: register ----------

test('register confirms immediately and links the single session', async () => {
	const { store, service } = setup([fakeActivity({ id: 'A' })]);
	const r = await service.register('student', 'A', {});
	assert.equal(r.kind, 'ok');
	if (r.kind !== 'ok') return;
	assert.equal(r.result.registration.status, 'confirmed');
	assert.equal(r.result.registration.sessions.length, 1);
	assert.equal(r.result.registration.canCancel, true);
	assert.deepEqual(r.result.warnings, []);
	assert.equal(store.registrations.length, 1);
});

test('A2: registration outside the window or for a non-published activity is closed', async () => {
	const { service } = setup([
		fakeActivity({ id: 'EARLY', registrationOpensAt: at(1), registrationClosesAt: at(48) }),
		fakeActivity({ id: 'LATE', registrationOpensAt: at(-48), registrationClosesAt: at(0) }),
		fakeActivity({ id: 'ONGOING', status: 'ongoing' })
	]);
	for (const id of ['EARLY', 'LATE', 'ONGOING']) {
		assert.deepEqual(await service.register('student', id, {}), { kind: 'closed' }, id);
	}
});

test('window boundaries: open from the exact opening time, closed at the exact closing time (opensAt <= now < closesAt)', async () => {
	const { service } = setup([
		fakeActivity({ id: 'OPENS_NOW', registrationOpensAt: at(0), registrationClosesAt: at(48) }),
		fakeActivity({ id: 'CLOSES_NOW', registrationOpensAt: at(-48), registrationClosesAt: at(0) })
	]);
	assert.equal((await service.getActivity('OPENS_NOW', 'student'))?.registrationState, 'open');
	assert.equal((await service.register('student', 'OPENS_NOW', {})).kind, 'ok');
	assert.deepEqual(await service.register('student', 'CLOSES_NOW', {}), { kind: 'closed' });
});

test('unknown, draft and cancelled activities are not found', async () => {
	const { service } = setup([fakeActivity({ id: 'D', status: 'draft' }), fakeActivity({ id: 'C', status: 'cancelled' })]);
	for (const id of ['D', 'C', 'X']) assert.deepEqual(await service.register('student', id, {}), { kind: 'not_found' }, id);
});

test('A3: an ineligible faculty or a non-student cannot register', async () => {
	const { store, service } = setup([fakeActivity({ id: 'A', eligibleFacultyIds: ['MATH'] }), fakeActivity({ id: 'B' })]);
	assert.deepEqual(await service.register('student', 'A', {}), { kind: 'not_eligible' });
	assert.deepEqual(await service.register('manager', 'B', {}), { kind: 'not_eligible' });
	assert.equal((await service.register('student3', 'A', {})).kind, 'ok');
	assert.equal(store.registrations.length, 1);
});

test('A4: a second active entry is rejected; a cancelled attempt allows a new attempt', async () => {
	const { store, service } = setup([fakeActivity({ id: 'A' })]);
	store.seed({ activityId: 'A', userId: 'student', status: 'confirmed' });
	const again = await service.register('student', 'A', {});
	assert.equal(again.kind, 'already_registered');

	store.registrations[0]!.status = 'cancelled';
	const retry = await service.register('student', 'A', {});
	assert.equal(retry.kind, 'ok');
	assert.equal(retry.kind === 'ok' && retry.result.registration.attemptNumber, 2);
});

test('A5/A8: a full activity without a waiting list is full', async () => {
	const { store, service } = setup([fakeActivity({ id: 'A', capacity: 1 })]);
	store.seed({ activityId: 'A', userId: 'student2', status: 'confirmed' });
	assert.deepEqual(await service.register('student', 'A', { joinWaitlist: true }), { kind: 'full' });
});

test('A5 → UC-13: a full single-session activity with a waiting list offers it, then records FIFO entries', async () => {
	const { store, service } = setup([fakeActivity({ id: 'A', capacity: 1, waitlistEnabled: true })]);
	store.seed({ activityId: 'A', userId: 'student2', status: 'confirmed' });
	assert.deepEqual(await service.register('student', 'A', {}), { kind: 'waitlist_available' });

	const first = await service.register('student', 'A', { joinWaitlist: true });
	const second = await service.register('student4', 'A', { joinWaitlist: true });
	assert.equal(first.kind === 'ok' && first.result.registration.status, 'waitlisted');
	assert.equal(first.kind === 'ok' && first.result.registration.queuePosition, 1);
	assert.equal(second.kind === 'ok' && second.result.registration.queuePosition, 2);
	assert.equal(first.kind === 'ok' && first.result.registration.canLeaveWaitlist, true);
});

test('UC-13 A4 (US4-4): a student already waiting who asks again sees the same entry; no second row', async () => {
	const { store, service } = setup([fakeActivity({ id: 'A', capacity: 1, waitlistEnabled: true })]);
	store.seed({ activityId: 'A', userId: 'student2', status: 'confirmed' });
	const first = await service.register('student', 'A', { joinWaitlist: true });
	assert.equal(first.kind === 'ok' && first.result.registration.status, 'waitlisted');
	const rows = store.registrations.length;
	for (const input of [{ joinWaitlist: true }, {}]) {
		const again = await service.register('student', 'A', input);
		assert.equal(again.kind, 'already_registered');
		assert.equal(again.kind === 'already_registered' && again.registration.status, 'waitlisted');
		assert.equal(again.kind === 'already_registered' && again.registration.queuePosition, 1);
	}
	assert.equal(store.registrations.length, rows, 'no duplicate entry');
});

test('UC-13 A5: asking for the waiting list while a seat is free confirms instead', async () => {
	const { service } = setup([fakeActivity({ id: 'A', capacity: 2, waitlistEnabled: true })]);
	const r = await service.register('student', 'A', { joinWaitlist: true });
	assert.equal(r.kind === 'ok' && r.result.registration.status, 'confirmed');
});

test('BR-REG-26: multi-session activities never offer a waiting list', async () => {
	const sessions = [
		{ id: 's1', startsAt: at(240), endsAt: at(242), location: 'A', capacity: null },
		{ id: 's2', startsAt: at(264), endsAt: at(266), location: 'B', capacity: null }
	];
	const { store, service } = setup([fakeActivity({ id: 'M', capacity: 1, waitlistEnabled: true, sessions })]);
	store.seed({ activityId: 'M', userId: 'student2', status: 'confirmed', sessionIds: ['s1'] });
	assert.equal((await service.register('student', 'M', { sessionIds: ['s2'], joinWaitlist: true })).kind, 'ok');
	assert.equal((await service.getActivity('M', 'student'))?.waitlistAvailable, false);
});

test('A11/A12/A13: multi-session selection is required, checked, and warns below the minimum', async () => {
	const sessions = [
		{ id: 's1', startsAt: at(240), endsAt: at(242), location: 'A', capacity: null },
		{ id: 's2', startsAt: at(264), endsAt: at(266), location: 'B', capacity: null },
		{ id: 's3', startsAt: at(288), endsAt: at(290), location: 'C', capacity: null }
	];
	const { service } = setup([fakeActivity({ id: 'M', sessions, minSessionsRequired: 2 }), fakeActivity({ id: 'S' })]);
	assert.equal((await service.register('student', 'M', {})).kind, 'session_required');
	assert.equal((await service.register('student', 'M', { sessionIds: ['s1', '999'] })).kind, 'invalid_session');
	// a single-session activity rejects a foreign session id too
	assert.equal((await service.register('student', 'S', { sessionIds: ['s1'] })).kind, 'invalid_session');

	const r = await service.register('student', 'M', { sessionIds: ['s2'] });
	assert.equal(r.kind, 'ok');
	if (r.kind !== 'ok') return;
	assert.deepEqual(r.result.warnings.map((w) => w.code), ['BELOW_MIN_SESSIONS']);
	assert.deepEqual(r.result.registration.sessions.map((s) => s.id), ['s2']);
});

test('A14: a selected session at its own capacity is rejected while others stay available', async () => {
	const sessions = [
		{ id: 's1', startsAt: at(240), endsAt: at(242), location: 'A', capacity: 1 },
		{ id: 's2', startsAt: at(264), endsAt: at(266), location: 'B', capacity: null }
	];
	const { store, service } = setup([fakeActivity({ id: 'M', capacity: 10, sessions })]);
	store.seed({ activityId: 'M', userId: 'student2', status: 'confirmed', sessionIds: ['s1'] });
	const r = await service.register('student', 'M', { sessionIds: ['s1', 's2'] });
	assert.equal(r.kind, 'session_full');
	assert.deepEqual(r.kind === 'session_full' && r.fullSessions.map((s) => s.id), ['s1']);
	assert.equal((await service.register('student', 'M', { sessionIds: ['s2'] })).kind, 'ok');
});

test('session capacity is authoritative when legacy activity capacity is more restrictive', async () => {
	const { store, service } = setup([fakeActivity({ id: 'SESSION_ONLY', capacity: 1, sessions: [{ id: 's1', startsAt: at(240), endsAt: at(242), location: 'A', capacity: 3 }] })]);
	store.seed({ activityId: 'SESSION_ONLY', userId: 'student2', status: 'confirmed', sessionIds: ['s1'] });
	assert.equal((await service.register('student', 'SESSION_ONLY', {})).kind, 'ok');
});

test('A6: a schedule conflict warns first and registers after acknowledgement', async () => {
	const { store, service } = setup([
		fakeActivity({ id: 'BUSY', title: 'Morning Run', sessions: [{ id: 'b1', startsAt: at(240), endsAt: at(243), location: 'X', capacity: null }] }),
		fakeActivity({ id: 'NEW', sessions: [{ id: 'n1', startsAt: at(242), endsAt: at(245), location: 'Y', capacity: null }] })
	]);
	store.seed({ activityId: 'BUSY', userId: 'student', status: 'confirmed', sessionIds: ['b1'] });

	const first = await service.register('student', 'NEW', {});
	assert.equal(first.kind, 'schedule_conflict');
	assert.equal(first.kind === 'schedule_conflict' && first.conflicts[0]!.activityTitle, 'Morning Run');
	assert.equal(store.registrations.length, 1);

	const second = await service.register('student', 'NEW', { acknowledgeConflicts: true });
	assert.equal(second.kind, 'ok');
	assert.deepEqual(second.kind === 'ok' && second.result.warnings.map((w) => w.code), ['SCHEDULE_CONFLICT']);
});

test('back-to-back sessions do not conflict', async () => {
	const { store, service } = setup([
		fakeActivity({ id: 'B', sessions: [{ id: 'b1', startsAt: at(240), endsAt: at(242), location: 'X', capacity: null }] }),
		fakeActivity({ id: 'N', sessions: [{ id: 'n1', startsAt: at(242), endsAt: at(244), location: 'Y', capacity: null }] })
	]);
	store.seed({ activityId: 'B', userId: 'student', status: 'confirmed', sessionIds: ['b1'] });
	assert.equal((await service.register('student', 'N', {})).kind, 'ok');
});

test('A7/A8 + SC-002: 20 concurrent attempts for the last seat confirm exactly one', async () => {
	const students = Array.from({ length: 20 }, (_, i) => ({
		userId: `s${i}`, fullName: `S ${i}`, email: `s${i}@x.edu`, facultyId: 'IT', facultyName: 'IT', enrollmentYear: 2024
	}));
	const store = new FakeRegistrationStore([fakeActivity({ id: 'A', capacity: 3 })], students);
	store.seed({ activityId: 'A', userId: 's0', status: 'confirmed' });
	store.seed({ activityId: 'A', userId: 's1', status: 'confirmed' });
	const service = new RegistrationService(store, () => NOW);

	const results = await Promise.all(students.slice(2).map((s) => service.register(s.userId, 'A', {})));
	assert.equal(results.filter((r) => r.kind === 'ok').length, 1);
	assert.equal(results.filter((r) => r.kind === 'full').length, 17);
	assert.equal(store.registrations.filter((r) => r.status === 'confirmed').length, 3);
});

test('the same student racing twice gets one registration', async () => {
	const { store, service } = setup([fakeActivity({ id: 'A' })]);
	const results = await Promise.all([service.register('student', 'A', {}), service.register('student', 'A', {})]);
	assert.deepEqual(results.map((r) => r.kind).sort(), ['already_registered', 'ok']);
	assert.equal(store.registrations.length, 1);
});

test('A9: a failed save leaves nothing behind and is thrown (503)', async () => {
	const { store, service } = setup([fakeActivity({ id: 'A' })]);
	store.failNextWrite = true;
	await assert.rejects(service.register('student', 'A', {}));
	assert.equal(store.registrations.length, 0);
});

// ---------- UC-12 ----------

test('listMine returns own registrations newest first; getMine denies other students', async () => {
	const { store, service } = setup([fakeActivity({ id: 'A' }), fakeActivity({ id: 'B' })]);
	store.seed({ activityId: 'A', userId: 'student', status: 'cancelled', registeredAt: at(-100) });
	const mine = store.seed({ activityId: 'B', userId: 'student', status: 'confirmed', registeredAt: at(-10) });
	const other = store.seed({ activityId: 'A', userId: 'student2', status: 'confirmed' });

	const list = await service.listMine('student');
	assert.deepEqual(list.map((r) => [r.activityId, r.status]), [['B', 'confirmed'], ['A', 'cancelled']]);
	assert.deepEqual(await service.listMine('student4'), []);
	assert.equal((await service.getMine('student', mine.id)).kind, 'ok');
	assert.deepEqual(await service.getMine('student', other.id), { kind: 'forbidden' });
	assert.deepEqual(await service.getMine('student', '999'), { kind: 'not_found' });
});

// ---------- UC-11 ----------

test('cancelMine cancels before the deadline and releases the seat', async () => {
	const { store, service } = setup([fakeActivity({ id: 'A', capacity: 1 })]);
	const r = store.seed({ activityId: 'A', userId: 'student', status: 'confirmed' });
	const out = await service.cancelMine('student', r.id);
	assert.equal(out.kind, 'ok');
	assert.equal(out.kind === 'ok' && out.value.status, 'cancelled');
	assert.equal(out.kind === 'ok' && out.value.canCancel, false);
	assert.equal((await service.getActivity('A', 'student2'))?.availableSeats, 1);
	assert.equal(store.notifications.length, 0); // A6: nobody waiting
});

test('UC-11 A2: after the deadline (configured or default) cancellation is refused', async () => {
	const { store, service } = setup([
		fakeActivity({ id: 'DEF', sessions: [{ id: 'd1', startsAt: at(48), endsAt: at(50), location: 'X', capacity: null }] }),
		fakeActivity({ id: 'CFG', cancellationDeadline: at(-1) })
	]);
	const a = store.seed({ activityId: 'DEF', userId: 'student', status: 'confirmed' });
	const b = store.seed({ activityId: 'CFG', userId: 'student', status: 'confirmed' });
	assert.equal((await service.cancelMine('student', a.id)).kind, 'cancellation_closed');
	assert.equal((await service.cancelMine('student', b.id)).kind, 'cancellation_closed');
	assert.equal(store.registrations.every((r) => r.status === 'confirmed'), true);
});

test('UC-11 deadline boundary: cancelling one millisecond before the deadline works, at the deadline it is refused', async () => {
	const justAfterNow = new Date(NOW.getTime() + 1);
	const { store, service } = setup([
		fakeActivity({ id: 'JUST_BEFORE', cancellationDeadline: justAfterNow }),
		fakeActivity({ id: 'AT_DEADLINE', cancellationDeadline: NOW })
	]);
	const before = store.seed({ activityId: 'JUST_BEFORE', userId: 'student', status: 'confirmed' });
	const atDeadline = store.seed({ activityId: 'AT_DEADLINE', userId: 'student', status: 'confirmed' });
	assert.equal((await service.cancelMine('student', before.id)).kind, 'ok');
	assert.equal((await service.cancelMine('student', atDeadline.id)).kind, 'cancellation_closed');
	assert.equal(store.registrations.find((r) => r.id === atDeadline.id)!.status, 'confirmed');
});

test('UC-11 A3/A4: already cancelled is an invalid state; another student is forbidden', async () => {
	const { store, service } = setup([fakeActivity({ id: 'A' })]);
	const done = store.seed({ activityId: 'A', userId: 'student', status: 'cancelled' });
	const other = store.seed({ activityId: 'A', userId: 'student2', status: 'confirmed' });
	assert.equal((await service.cancelMine('student', done.id)).kind, 'invalid_state');
	assert.deepEqual(await service.cancelMine('student', other.id), { kind: 'forbidden' });
	assert.equal(store.registrations.find((r) => r.id === other.id)!.status, 'confirmed');
});

test('UC-11 A7: cancelling promotes the first eligible waiting entry in FIFO order, once', async () => {
	const { store, service } = setup([fakeActivity({ id: 'A', capacity: 1, waitlistEnabled: true, eligibleFacultyIds: ['IT'] })]);
	const confirmed = store.seed({ activityId: 'A', userId: 'student', status: 'confirmed' });
	store.seed({ activityId: 'A', userId: 'student3', status: 'waitlisted' }); // MATH: no longer eligible, keeps its place
	const second = store.seed({ activityId: 'A', userId: 'student2', status: 'waitlisted' });
	const third = store.seed({ activityId: 'A', userId: 'student4', status: 'waitlisted' });

	assert.equal((await service.cancelMine('student', confirmed.id)).kind, 'ok');
	const byId = (id: string) => store.registrations.find((r) => r.id === id)!;
	assert.equal(byId(second.id).status, 'confirmed');
	assert.equal(byId(third.id).status, 'waitlisted');
	assert.equal(store.registrations.filter((r) => r.status === 'confirmed').length, 1);
	assert.deepEqual(store.notifications.map((n) => [n.userId, n.type]), [['student2', 'registration.promoted']]);
	assert.equal((await service.getMine('student4', third.id)).kind === 'ok'
		&& (await service.getMine('student4', third.id) as { value: { queuePosition: number } }).value.queuePosition, 2);
});

// ---------- UC-13 A7 ----------

test('leaveWaitlist removes the entry without a Cancelled row and keeps the others in order', async () => {
	const { store, service } = setup([fakeActivity({ id: 'A', capacity: 1, waitlistEnabled: true })]);
	store.seed({ activityId: 'A', userId: 'student2', status: 'confirmed' });
	const first = store.seed({ activityId: 'A', userId: 'student', status: 'waitlisted' });
	const second = store.seed({ activityId: 'A', userId: 'student4', status: 'waitlisted' });
	const confirmed = store.registrations[0]!;

	assert.deepEqual(await service.leaveWaitlist('student4', first.id), { kind: 'forbidden' });
	assert.deepEqual(await service.leaveWaitlist('student', first.id), { kind: 'ok', value: null });
	assert.equal(store.registrations.some((r) => r.id === first.id), false);
	assert.equal(store.registrations.some((r) => r.status === 'cancelled'), false);
	const view = await service.getMine('student4', second.id);
	assert.equal(view.kind === 'ok' && view.value.queuePosition, 1);
	assert.equal((await service.leaveWaitlist('student2', confirmed.id)).kind, 'invalid_state');
});

// ---------- UC-14 ----------

test('managers see only assigned activities and their filtered registrations in FIFO order', async () => {
	const { store, service } = setup([
		fakeActivity({ id: 'MINE', capacity: 1, waitlistEnabled: true }),
		fakeActivity({ id: 'OTHER', managers: ['someone-else'] })
	]);
	store.seed({ activityId: 'MINE', userId: 'student3', status: 'waitlisted', registeredAt: at(-1) });
	store.seed({ activityId: 'MINE', userId: 'student2', status: 'waitlisted', registeredAt: at(-30) });
	store.seed({ activityId: 'MINE', userId: 'student', status: 'confirmed', registeredAt: at(-5) });
	store.seed({ activityId: 'MINE', userId: 'student4', status: 'cancelled' });

	assert.deepEqual((await service.listManaged('manager')).map((a) => a.id), ['MINE']);
	assert.deepEqual(await service.listForManager('manager', 'OTHER', {}), { kind: 'forbidden' });
	assert.deepEqual(await service.listForManager('manager', 'NOPE', {}), { kind: 'not_found' });

	const all = await service.listForManager('manager', 'MINE', {});
	assert.equal(all.kind, 'ok');
	if (all.kind !== 'ok') return;
	// confirmed first, then waiting list by arrival (queue), not by registration time
	assert.deepEqual(all.value.items.map((r) => [r.student.id, r.status, r.queuePosition]),
		[['student', 'confirmed', null], ['student3', 'waitlisted', 1], ['student2', 'waitlisted', 2], ['student4', 'cancelled', null]]);
	assert.deepEqual([all.value.activity.confirmedCount, all.value.activity.waitlistedCount, all.value.activity.cancelledCount], [1, 2, 1]);

	const filtered = async (f: object) => {
		const r = await service.listForManager('manager', 'MINE', f);
		return r.kind === 'ok' ? r.value.items.map((i) => i.student.id) : [];
	};
	assert.deepEqual(await filtered({ status: 'waitlisted' }), ['student3', 'student2']);
	assert.deepEqual(await filtered({ facultyId: 'MATH' }), ['student3']);
	assert.deepEqual(await filtered({ enrollmentYear: 2024 }), ['student', 'student3']);
	assert.deepEqual(await filtered({ q: 'BINH' }), ['student2']);
	assert.deepEqual(await filtered({ q: 'student4' }), ['student4']);
	assert.deepEqual(await filtered({ q: 'nobody' }), []);
});

test('manager cancellation is audited, notifies the student and promotes the waiting list', async () => {
	const { store, service } = setup([fakeActivity({ id: 'A', capacity: 1, waitlistEnabled: true }), fakeActivity({ id: 'B', managers: [] })]);
	const confirmed = store.seed({ activityId: 'A', userId: 'student', status: 'confirmed' });
	const waiting = store.seed({ activityId: 'A', userId: 'student2', status: 'waitlisted' });
	const elsewhere = store.seed({ activityId: 'B', userId: 'student', status: 'confirmed' });

	assert.deepEqual(await service.cancelByManager('manager', elsewhere.id, 'x'), { kind: 'forbidden' });
	const out = await service.cancelByManager('manager', confirmed.id, 'Duplicate account');
	assert.deepEqual(out, { kind: 'ok', value: { registrationId: confirmed.id, outcome: 'cancelled', promotedCount: 1 } });
	const byId = (id: string) => store.registrations.find((r) => r.id === id)!;
	assert.equal(byId(confirmed.id).decidedBy, 'manager');
	assert.equal(byId(waiting.id).status, 'confirmed');
	assert.equal(store.audit.length, 1);
	assert.deepEqual([store.audit[0]!.action, store.audit[0]!.reason, store.audit[0]!.before?.status, store.audit[0]!.after?.status],
		['registration.cancel', 'Duplicate account', 'confirmed', 'cancelled']);
	assert.deepEqual(store.notifications.map((n) => [n.userId, n.type]),
		[['student', 'registration.cancelled_by_manager'], ['student2', 'registration.promoted']]);

	assert.deepEqual(await service.cancelByManager('manager', confirmed.id, 'again'), { kind: 'invalid_state' });
});

test('UC-14 A4 (US5-6): a registration the student cancelled meanwhile is not overwritten by the manager', async () => {
	const { store, service } = setup([fakeActivity({ id: 'A', capacity: 5 })]);
	const row = store.seed({ activityId: 'A', userId: 'student', status: 'confirmed' });
	const mine = await service.cancelMine('student', row.id);
	assert.equal(mine.kind, 'ok');
	const before = structuredClone(store.registrations.find((r) => r.id === row.id)!);
	const audits = store.audit.length;
	assert.deepEqual(await service.cancelByManager('manager', row.id, 'Late decision'), { kind: 'invalid_state' });
	assert.deepEqual(store.registrations.find((r) => r.id === row.id), before, 'the student\'s cancellation stays as it was');
	assert.equal(store.audit.length, audits, 'no audit row for a change that did not happen');
});

test('manager can remove a waiting entry, not after the activity ended', async () => {
	const ended = fakeActivity({ id: 'E', status: 'completed',
		sessions: [{ id: 'e1', startsAt: at(-10), endsAt: at(-8), location: 'X', capacity: null }] });
	const { store, service } = setup([fakeActivity({ id: 'A', capacity: 1, waitlistEnabled: true }), ended]);
	const waiting = store.seed({ activityId: 'A', userId: 'student2', status: 'waitlisted' });
	const old = store.seed({ activityId: 'E', userId: 'student', status: 'confirmed' });

	const out = await service.cancelByManager('manager', waiting.id, 'Not attending');
	assert.equal(out.kind === 'ok' && out.value.outcome, 'removed');
	assert.equal(store.registrations.some((r) => r.id === waiting.id), false);
	assert.equal(store.audit[0]!.action, 'registration.waitlist_remove');
	assert.equal((await service.cancelByManager('manager', old.id, 'late')).kind, 'cancellation_closed');
});

// ---------- 007-activity-discovery shared detail & eligibility extensions ----------

test('canonical eligibleYears array controls detail eligibility and registration alongside faculty rules', async () => {
	const { service } = setup([
		fakeActivity({ id: 'YEARS', eligibleYears: [2024, 2025] }),
		fakeActivity({ id: 'ALL_YEARS', eligibleYears: [] }),
	]);
	assert.equal((await service.getActivity('YEARS', 'student'))?.eligible, true);
	assert.equal((await service.getActivity('YEARS', 'student2'))?.eligible, false);
	assert.deepEqual(await service.register('student2', 'YEARS', {}), { kind: 'not_eligible' });
	assert.equal((await service.getActivity('ALL_YEARS', 'student2'))?.eligible, true);
	assert.equal((await service.register('student2', 'ALL_YEARS', {})).kind, 'ok');
});

test('unlimited activity capacity (null) keeps availableSeats null and remains open regardless of confirmed count', async () => {
	const { store, service } = setup([fakeActivity({ id: 'UNLIMITED', capacity: null })]);
	store.seed({ activityId: 'UNLIMITED', userId: 'student2', status: 'confirmed' });
	store.seed({ activityId: 'UNLIMITED', userId: 'student3', status: 'confirmed' });

	const detail = await service.getActivity('UNLIMITED', 'student');
	assert.equal(detail?.capacity, null);
	assert.equal(detail?.availableSeats, null);
	assert.equal(detail?.registrationState, 'open');
	assert.equal((await service.register('student', 'UNLIMITED', {})).kind, 'ok');
});

test('cancelled activity with wasPublished true stays readable in getActivity while blocking registration', async () => {
	const { service } = setup([
		fakeActivity({ id: 'PUB-CANCEL', status: 'cancelled', wasPublished: true }),
		fakeActivity({ id: 'DRAFT-CANCEL', status: 'cancelled', wasPublished: false }),
	]);

	const pubCancelled = await service.getActivity('PUB-CANCEL', 'student');
	assert.equal(pubCancelled?.activityStatus, 'cancelled');
	assert.equal(pubCancelled?.registrationState, 'closed');
	assert.deepEqual(await service.register('student', 'PUB-CANCEL', {}), { kind: 'not_found' });
	assert.equal(await service.getActivity('DRAFT-CANCEL', 'student'), null);
});

test('program eligibility (specs/011) joins the faculty and year rules for detail and registration', async () => {
	const { service } = setup([fakeActivity({ id: 'TT_ONLY', eligibleProgramIds: ['4'] }), fakeActivity({ id: 'ANY_PROGRAM', eligibleProgramIds: [] })]);
	assert.equal((await service.getActivity('TT_ONLY', 'student'))?.eligible, true, 'the student is in program 4');
	assert.equal((await service.getActivity('TT_ONLY', 'student2'))?.eligible, false, 'no program known yet');
	assert.deepEqual(await service.register('student2', 'TT_ONLY', {}), { kind: 'not_eligible' });
	assert.equal((await service.register('student', 'TT_ONLY', {})).kind, 'ok');
	assert.equal((await service.getActivity('ANY_PROGRAM', 'student2'))?.eligible, true, 'empty means every program');
});

test('R25 uses the earliest valid session independently of selections and student deadlines', async () => {
	const session = (id:string, start:number) => ({ id, startsAt:at(start), endsAt:at(start+1), location:null, capacity:null });
	const later = session('2',24);
	for (const [sessions,allowed] of [
		[[later,session('1',1)],true], [[later,session('1',0)],false], [[later,session('1',-1)],false],
		[[],false], [[later,session('1',NaN)],false], [[{...later,endsAt:later.startsAt}],false],
	] as const) {
		const {store,service}=setup([fakeActivity({id:'A',sessions:[...sessions],cancellationDeadline:at(48)})]);
		const confirmed=store.seed({activityId:'A',userId:'student',status:'confirmed',sessionIds:['2']});
		assert.equal((await service.cancelByManager('manager',confirmed.id,'fixture')).kind,allowed?'ok':'cancellation_closed');
		assert.equal(store.audit.length,Number(allowed));
		const other=store.seed({activityId:'A',userId:'student2',status:'confirmed',sessionIds:['2']});
		assert.equal((await service.cancelMine('student2',other.id)).kind,allowed?'ok':'cancellation_closed');
	}
});

test('R25 manager scope is checked again inside the serialized write', async () => {
	const {store,service} = setup([fakeActivity({ id:'A' })]);
	const row = store.seed({activityId:'A',userId:'student',status:'confirmed'});
	let permitted = true;
	store.isManager = async () => {
		const granted = permitted;
		permitted = false;
		return granted;
	};
	assert.deepEqual(await service.cancelByManager('manager',row.id,'withdrawn scope'),{kind:'forbidden'});
	assert.equal(store.registrations[0]?.status,'confirmed');
	assert.deepEqual(store.audit,[]);
});

test('R25 keeps removal open after start while confirmed seats on an ongoing activity are protected',async () => {
	const {store,service} = setup([fakeActivity({ id:'A',status:'ongoing',sessions:[
		{id:'x',startsAt:at(-1),endsAt:at(3),location:null,capacity:1},
	] })]);
	const confirmed=store.seed({activityId:'A',userId:'student',status:'confirmed'});
	const queued=store.seed({activityId:'A',userId:'student2',status:'waitlisted'});
	assert.equal((await service.cancelByManager('manager',confirmed.id,'after first start')).kind,'cancellation_closed');
	assert.equal((await service.cancelByManager('manager',queued.id,'leave queue')).kind,'ok');
	assert.deepEqual(store.audit.map(item=>item.action),['registration.waitlist_remove']);
});
