import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ManagerActivityService } from '../../src/services/ManagerActivityService.ts';
import { ManagerWorld, publicationFixture } from '../helpers/managerWorld.ts';

const SESSION = (day: number, hour = 9) => ({ startsAt: `2026-12-${day}T${String(hour).padStart(2, '0')}:00:00+07:00`, endsAt: `2026-12-${day}T${String(hour + 3).padStart(2, '0')}:00:00+07:00`, accessMode: 'offline', location: 'Hall B' });
const PUBLISHABLE = {
	description: 'Workshop for everyone', categoryId: '1', semesterId: '20261', scoringSemesterId: '20261', registrationOpensAt: '2026-12-01T08:00:00+07:00',
	registrationClosesAt: '2026-12-10T08:00:00+07:00', sessions: [SESSION(20)]
};

test('UC18 requires an explicit selection and takes actor, id and version from trusted arguments', async () => {
	const world = ManagerWorld.default();
	const service = new ManagerActivityService(world);
	const publish = (body: unknown) => service.publish('ACT-DRAFT', 1, { actorUserId: 'M1' }, body);
	for (const body of [undefined, {}, { ...publicationFixture, actor: 'M2' }, { ...publicationFixture, points: 8 },
		{ ...publicationFixture, ruleKey: 'extra' }, { ...publicationFixture, mode: 'required_numeric_base' },
		{ ...publicationFixture, packageDigest: 'bad' }, { ...publicationFixture, mode: 'unknown' }, { ...publicationFixture, mode: 'outcome_deferred' }]) {
		await assert.rejects(publish(body), { status: 422 });
	}
	for (const body of [publicationFixture,
		{ ...publicationFixture, mode: 'required_numeric_base', ruleKey: '3.1.faculty' }]) {
		assert.equal((await publish(body)).kind, 'not_publishable');
	}
	assert.equal(world.activities.get('ACT-DRAFT')?.version, 1);
	assert.equal((await service.publish('ACT-DRAFT', 1, { actorUserId: 'M2' }, publicationFixture)).kind, 'forbidden');
});

test('UC18 checks the locked draft version and retries without a second lifecycle audit', async () => {
	const world = ManagerWorld.default();
	const service = new ManagerActivityService(world);
	const manager = { actorUserId: 'M1' };
	const id = 'ACT-DRAFT';
	assert.equal((await service.update(id, PUBLISHABLE, 1, manager)).kind, 'ok');
	const publish = (version: number) => service.publish(id, version, manager, publicationFixture);
	assert.equal((await publish(1)).kind, 'precondition_failed');
	const first = await publish(2);
	assert.equal(first.kind, 'ok');
	if (first.kind === 'ok') assert.equal(first.activity.version, 3);
	assert.deepEqual(await publish(2), first);
	assert.equal(world.audit.filter(row => row.action === 'activity.publish').length, 1);
});
