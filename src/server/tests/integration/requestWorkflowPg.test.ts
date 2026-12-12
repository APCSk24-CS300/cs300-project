import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyRequestsMigration, requestsDatabaseUrl, requestsFixture, requestsServices } from '../helpers/requestsPostgres.ts';

test('workflow records prompt and reply through scope loss, blocks scoring and enforces exact replay',
	{ skip: !requestsDatabaseUrl }, async t => {
		const { pool, close } = await requestsFixture();
		t.after(close);
		await applyRequestsMigration(pool);
		const { workflow, assignments, file, setRouting, denied, evidence } = requestsServices(pool);
		const scope = { kind: 'faculty' as const, id: 'F7' };
		setRouting({ scope, managerIds: ['f7-manager'] });
		const start = (await file('workflow')).current;
		assert.equal(start.status, 'pending_review');
		const id = start.requestId;
		await assert.rejects(workflow.act('f7-other', id, 'open', start.version, { kind: 'open' }), { code: 'NOT_FOUND' });
		await assert.rejects(workflow.act('f7-s2', id, 'withdraw', start.version, { kind: 'withdraw' }), { code: 'NOT_FOUND' });
		const opened = (await workflow.act('f7-manager', id, 'open', start.version, { kind: 'open' })).current;
		assert.equal(opened.status, 'under_review');
		const prompt = (await workflow.act('f7-manager', id, 'prompt', opened.version, { kind: 'prompt', note: 'Add proof' })).current;
		assert.equal(prompt.status, 'additional_information_required');
		await assert.rejects(workflow.act('f7-manager', id, 'approve', prompt.version, { kind: 'approve' }),
			{ code: 'SCORING_CONFIGURATION_REQUIRED' });
		await assert.rejects(workflow.act('f7-manager', id, 'stale', start.version, { kind: 'reject', reason: 'Fixture' }),
			{ code: 'PRECONDITION_FAILED' });

		const promptId = (await pool.query('SELECT prompt_id::text AS id FROM "RequestInformationPrompt"')).rows[0].id;
		const evidenceId = (await pool.query('SELECT evidence_id::text AS id FROM "ManagedRequestEvidence"')).rows[0].id;
		const due = () => pool.query(`UPDATE "ManagedRequest" SET next_routing_at=clock_timestamp()`);
		setRouting(null);
		await due();
		assert.deepEqual(await assignments.retryDue(5), { processed: 0, unavailable: 1 });
		assert.equal((await pool.query('SELECT status FROM "ManagedRequest"')).rows[0].status, prompt.status);
		setRouting({ scope, managerIds: [] });
		denied.add('f7-manager');
		await assert.rejects(workflow.act('f7-manager', id, 'open', start.version, { kind: 'open' }), { code: 'NOT_FOUND' });
		await due();
		assert.deepEqual(await assignments.retryDue(5), { processed: 1, unavailable: 0 });
		const pending = (await pool.query('SELECT status,version FROM "ManagedRequest"')).rows[0];
		assert.equal(pending.status, 'pending_assignment');
		const reply = { kind: 'reply' as const, promptId, reply: 'Fixture reply',
			revision: { handles: [], keep: [evidenceId] } };
		const answered = await workflow.act('f7-s1', id, 'reply', pending.version, reply);
		assert.equal(answered.current.status, 'pending_assignment');
		assert.equal(answered.current.revision, 2);
		assert.equal((await workflow.act('f7-s1', id, 'reply', pending.version, reply)).replayed, true);
		await assert.rejects(workflow.act('f7-s1', id, 'reply', pending.version, { ...reply, reply: 'Different' }),
			{ code: 'IDEMPOTENCY_CONFLICT' });
		const promptRow = (await pool.query('SELECT closure,reply_revision FROM "RequestInformationPrompt"')).rows[0];
		assert.deepEqual(promptRow, { closure: 'reply', reply_revision: 2 });
		assert.equal((await pool.query('SELECT description FROM "ManagedRequestRevision" WHERE revision=2')).rows[0].description,
			'Fixture description');

		setRouting({ scope, managerIds: ['f7-other'] });
		await due();
		await assignments.retryDue(5);
		const routed = (await pool.query('SELECT status,version FROM "ManagedRequest"')).rows[0];
		assert.equal(routed.status, 'pending_review');
		const reOpened = (await workflow.act('f7-other', id, 'open', routed.version, { kind: 'open' })).current;
		const rejected = await workflow.act('f7-other', id, 'reject', reOpened.version, { kind: 'reject', reason: 'Fixture decision' });
		assert.equal(rejected.current.status, 'rejected');
		assert.equal((await workflow.act('f7-other', id, 'reject', reOpened.version, { kind: 'reject', reason: 'Fixture decision' })).replayed, true);
		await assert.rejects(evidence.readManaged('f7-other', { requestId: id, evidenceId, revision: 2, bytes: true }),
			{ code: 'NOT_FOUND' });
		await pool.query(`DELETE FROM "UserPermission" WHERE user_id='f7-other'
			AND permission_id=(SELECT permission_id FROM "Permission" WHERE code='appeal.review')`);
		await assert.rejects(workflow.act('f7-other', id, 'reject', reOpened.version, { kind: 'reject', reason: 'Fixture decision' }),
			{ code: 'FORBIDDEN' });
		const count = await pool.query(`SELECT
			(SELECT count(*) FROM "NotificationDelivery" WHERE status='pending') AS delivery,
			(SELECT count(*) FROM "RequestNoticeCorrelation") AS correlation,
			(SELECT count(*) FROM "TrainingScore") AS score`);
		assert.equal(count.rows[0].delivery, count.rows[0].correlation);
		assert.equal(count.rows[0].score, '0');
	});

test('same-load concurrent assignments serialize and a required notice failure rolls back filing', { skip: !requestsDatabaseUrl }, async t => {
	const { pool, close } = await requestsFixture();
	t.after(close);
	await applyRequestsMigration(pool);
	const { file, stage, filing, workflow, setRouting } = requestsServices(pool);
	setRouting({ scope: { kind: 'faculty', id: 'F7' }, managerIds: ['f7-other', 'f7-manager'] });
	const results = await Promise.all([file('concurrent-a'), file('concurrent-b', 'f7-s2')]);
	assert.ok(results.every(result => result.current.status === 'pending_review'));
	const assignments = (await pool.query(`SELECT manager_id,count(*)::int AS count FROM "ManagedRequestAssignment"
		WHERE ended_at IS NULL GROUP BY manager_id ORDER BY manager_id`)).rows;
	assert.deepEqual(assignments, [{ manager_id: 'f7-manager', count: 1 }, { manager_id: 'f7-other', count: 1 }]);
	const staged = await stage('rollback');
	const snapshot = () => pool.query(`SELECT
		(SELECT count(*) FROM "ManagedRequest") AS requests,
		(SELECT count(*) FROM "Notification") AS notices,
		(SELECT count(*) FROM "AuditLog") AS audit,
		(SELECT count(*) FROM "RequestReplayReceipt") AS receipts`);
	const before = (await snapshot()).rows;
	await pool.query(`CREATE FUNCTION fixture_notice_failure() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN RAISE EXCEPTION 'fixture notice failure'; END $$;
		CREATE TRIGGER fixture_notice_failure BEFORE INSERT ON "NotificationDelivery"
		FOR EACH ROW EXECUTE FUNCTION fixture_notice_failure()`);
	await assert.rejects(workflow.file('f7-s1', 'rollback', filing('rollback', staged.original.handle)), /fixture notice failure/);
	assert.deepEqual((await snapshot()).rows, before);
	assert.equal((await stage('rollback')).currentState, 'staged');
	await pool.query('DROP TRIGGER fixture_notice_failure ON "NotificationDelivery"');
	const committed = await workflow.file('f7-s1', 'rollback', filing('rollback', staged.original.handle));
	const withdrawn = await workflow.act('f7-s1', committed.current.requestId, 'withdraw', committed.current.version, { kind: 'withdraw' });
	assert.equal(withdrawn.current.status, 'withdrawn');
	assert.equal((await workflow.act('f7-s1', committed.current.requestId, 'withdraw', committed.current.version, { kind: 'withdraw' })).replayed, true);
});

test('manual routing requires explicit Administrator scope, retains the prompt and safely replays',
	{ skip: !requestsDatabaseUrl }, async t => {
		const { pool, close } = await requestsFixture();
		t.after(close);
		await applyRequestsMigration(pool);
		const { file, workflow, assignments, setRouting } = requestsServices(pool);
		await pool.query(`
			INSERT INTO "Role"(role_id,code,name) VALUES (43,'administrator','Fixture Administrator');
			INSERT INTO "User"(user_id,email,password_hash,full_name)
			VALUES ('fixture-admin','routing@example.invalid','unused','Routing fixture');
			INSERT INTO "Administrator"(user_id) VALUES ('fixture-admin');
			INSERT INTO "UserRole"(user_id,role_id,granted_by_user_id) VALUES ('fixture-admin',43,'fixture-admin')`);
		const scope = { kind: 'faculty' as const, id: 'F7' };
		setRouting({ scope, managerIds: ['f7-manager'] });
		const filed = (await file('manual')).current;
		const id = filed.requestId;
		const opened = (await workflow.act('f7-manager', id, 'open', filed.version, { kind: 'open' })).current;
		const prompted = (await workflow.act('f7-manager', id, 'prompt', opened.version, { kind: 'prompt', note: 'More details' })).current;
		const evidenceId = (await pool.query('SELECT evidence_id::text AS id FROM "ManagedRequestEvidence"')).rows[0].id;
		const edited = (await workflow.act('f7-s1', id, 'edit', prompted.version, { kind: 'edit',
			revision: { description: 'Ordinary edit', handles: [], keep: [evidenceId] } })).current;
		assert.equal(edited.status, 'additional_information_required');
		const route = { expectedVersion: edited.version, managerId: 'f7-other', reason: 'Fixture transfer' };
		setRouting({ scope, managerIds: ['f7-manager', 'f7-other'] });
		await assert.rejects(assignments.manuallyAssign('f7-manager', id, 'route', route, async () => 'allowed'),
			{ code: 'FORBIDDEN' });
		await assert.rejects(assignments.manuallyAssign('fixture-admin', id, 'route', route, async () => 'denied'),
			{ code: 'NOT_FOUND' });
		const saved = await assignments.manuallyAssign('fixture-admin', id, 'route', route, async () => 'allowed');
		assert.equal(saved.original.managerId, 'f7-other');
		assert.equal(saved.version, edited.version + 1);
		assert.equal((await assignments.manuallyAssign('fixture-admin', id, 'route', route, async () => 'allowed')).replayed, true);
		await assert.rejects(assignments.manuallyAssign('fixture-admin', id, 'route', route, async () => 'denied'),
			{ code: 'NOT_FOUND' });
		assert.equal((await pool.query('SELECT status FROM "ManagedRequest"')).rows[0].status, 'additional_information_required');
		assert.deepEqual((await pool.query('SELECT manager_id, closure FROM "RequestInformationPrompt"')).rows,
			[{ manager_id: 'f7-manager', closure: null }]);
	});
