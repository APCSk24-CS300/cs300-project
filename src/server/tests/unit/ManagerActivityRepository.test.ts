import { publicationFixture } from '../helpers/managerWorld.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ManagerActivityRepository } from '../../src/repositories/ManagerActivityRepository.ts';

// A recording stand-in for the pool: it keeps every statement in order and answers just enough for update() to run (D-019).
const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

function recordingPool(confirmed: number, waitlistEnabled: boolean, failOn?: RegExp, auditChanges = false, draft = false) {
	const log: string[] = [];
	const activityRow = {
		activity_id: 'ACT-1', organization_id: '1', organization_name: 'Org', title: 'T', description: 'd', status: draft ? 'draft' : 'published', category_id: '1', topic: 'neither',
		semester_id: '20261', second_semester_id: null, scoring_semester_id: '20261', registration_opens_at: new Date(0), registration_closes_at: new Date(1000), cancellation_deadline: null,
		waitlist_enabled: waitlistEnabled, capacity: 10, min_attended_sessions: null, version: 1, created_at: new Date(0), updated_at: new Date(0), confirmed_count: String(confirmed), can_manage: true
	};
	let loaded = 0;
 const audits: unknown[][] = [];
 const query = async (text: string, params: unknown[] = []) => {
		const sql = squash(text);
		log.push(sql);
		if (failOn && failOn.test(sql)) throw new Error('boom');
		if (draft && sql.includes('FROM "OrganizationMember"')) return { rows: [{ organization_id: '1', scope_level: 'office' }] };
		if (draft && sql.includes('FROM "Organization" ORDER BY')) return { rows: [{ id: '1' }] };
		if (/FROM "Activity" a JOIN "Organization"/.test(sql)) {
   loaded++;
   return { rows: [{ ...activityRow, ...(auditChanges ? {
    training_policy_key: 'policy', training_section_key: '4.1',
    section_classification: loaded === 1 ? 'proposed' : 'confirmed',
    section_classification_reason: 'Reviewed section'
   } : {}) }], rowCount: 1 };
  }
  if (auditChanges && /FROM "ActivitySchedule"( s[\s\S]*?)? WHERE/.test(sql)) return { rows: [{
   schedule_id: '1', starts_at: new Date(0), ends_at: new Date(1000), location: 'Room',
   access_mode: 'onsite', access_link: null, capacity: null, is_mandatory: loaded > 1
  }], rowCount: 1 };
  if (/INSERT INTO "AuditLog"/.test(sql)) audits.push(params);
		if (/COUNT\(\*\) AS n FROM "Registration"/.test(sql)) return { rows: [{ n: String(confirmed) }], rowCount: 1 };
		if (/FROM "Registration" WHERE activity_id = \$1 AND status = 'confirmed' ORDER BY/.test(sql)) return { rows: [{ registration_id: '3', user_id: 'S3' }, { registration_id: '2', user_id: 'S2' }], rowCount: 2 };
		if (/MIN\(queue_sequence\)/.test(sql)) return { rows: [{ m: '5' }], rowCount: 1 };
		return { rows: [], rowCount: 0 };
	};
	const client = { query, release: () => { log.push('RELEASE'); } };
	return { log, audits, pool: { connect: async () => client, query } as never };
}

const input = { activityId: 'ACT-1', expectedVersion: 1, actorUserId: 'M1', next: { capacity: 1 }, deadline: null, confirmCapacityReduction: true };

test('a capacity change locks the activity row before it counts the confirmed registrations, inside one transaction (D-019)', async () => {
	const { log, pool } = recordingPool(3, true);
	const out = await new ManagerActivityRepository(pool).update(input);
	assert.equal(out.kind, 'ok');
	const begin = log.indexOf('BEGIN');
	const lock = log.findIndex(s => /FROM "Activity" a JOIN "Organization" .* FOR UPDATE OF a$/.test(s));
	const count = log.findIndex(s => /COUNT\(\*\) AS n FROM "Registration"/.test(s));
	const commit = log.indexOf('COMMIT');
	assert.ok(begin >= 0 && lock > begin, 'the lock is the first read inside BEGIN');
	assert.ok(count > lock, 'the count comes after the lock');
	assert.ok(commit > count && !log.includes('ROLLBACK'));
	assert.ok(log.includes('RELEASE'));
});

test('the displaced registrants take queue numbers below the table-wide minimum, under an advisory lock', async () => {
	const { log, pool } = recordingPool(3, true);
	await new ManagerActivityRepository(pool).update(input);
	assert.ok(log.some(s => /pg_advisory_xact_lock/.test(s)));
	assert.ok(log.some(s => /SELECT MIN\(queue_sequence\)::text AS m FROM "Registration"/.test(s)));
	assert.equal(log.filter(s => /UPDATE "Registration" SET status = 'waitlisted'/.test(s)).length, 2);
});

test('with the waiting list off the excess are cancelled, not queued', async () => {
	const { log, pool } = recordingPool(3, false);
	await new ManagerActivityRepository(pool).update(input);
	assert.equal(log.filter(s => /UPDATE "Registration" SET status = 'cancelled'/.test(s)).length, 2);
	assert.ok(!log.some(s => /status = 'waitlisted'/.test(s)));
});

test('without the confirmation nothing is changed and the transaction ends cleanly', async () => {
	const { log, pool } = recordingPool(3, true);
	const out = await new ManagerActivityRepository(pool).update({ ...input, confirmCapacityReduction: false });
	assert.deepEqual(out, { kind: 'capacity_confirmation_required', confirmedCount: 3, excessCount: 2 });
	assert.ok(!log.some(s => /^UPDATE "Activity"/.test(s)));
	assert.ok(!log.some(s => /UPDATE "Registration"/.test(s)));
});

test('a failure inside the transaction rolls back and still releases the connection', async () => {
	const { log, pool } = recordingPool(3, true, /^UPDATE "Activity" SET/);
	await assert.rejects(new ManagerActivityRepository(pool).update(input), /boom/);
	assert.ok(log.includes('ROLLBACK') && log.includes('RELEASE') && !log.includes('COMMIT'));
});


test('audit detects mandatory-session and section-classification changes together', async () => {
 const { pool, audits } = recordingPool(0, true, undefined, true);
 const result = await new ManagerActivityRepository(pool).update({ ...input, next: {} });
 assert.equal(result.kind, 'ok');
 if (result.kind !== 'ok') return;
 assert.ok(result.changed.includes('sessions'));
 assert.ok(result.changed.includes('trainingSection'));
 const audit = audits.find(params => params[3] === 'activity.update')!;
 const before = JSON.parse(audit[5] as string), after = JSON.parse(audit[6] as string);
 assert.equal(before.sessions[0].mandatory, false);
 assert.equal(after.sessions[0].mandatory, true);
 assert.equal(before.trainingSection.classification, 'proposed');
 assert.equal(after.trainingSection.classification, 'confirmed');
});

test('publication rechecks version and readiness on a locked draft and prevents generic publish', async () => {
	const { log, pool } = recordingPool(0, false, undefined, false, true);
	const repository = new ManagerActivityRepository(pool);
	const selection = { ...publicationFixture, actor: 'M1', activityId: 'ACT-1', expectedActivityVersion: 1 };
	const stale = await repository.publish({ ...selection, expectedActivityVersion: 2 }, () => assert.fail('Stale version'));
	assert.equal(stale.kind, 'precondition_failed');
	const refused = await repository.publish(selection, current => {
		assert.equal(current.status, 'draft');
		assert.ok(log.at(-1)?.includes('FROM "Semester"'));
		return [{ field: 'sessions', code: 'REQUIRED', message: 'Add a session' }];
	});
	assert.equal(refused.kind, 'not_publishable');
	assert.equal((await repository.transition('ACT-1', 'published', 1, 'M1')).kind, 'invalid_transition');
	assert.equal(log.filter(sql => sql.includes('FOR UPDATE OF a')).length, 2);
	assert.ok(!log.some(sql => sql.startsWith('UPDATE "Activity"')));
});
