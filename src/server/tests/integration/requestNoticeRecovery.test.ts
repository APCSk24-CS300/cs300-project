import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';
import { test } from 'node:test';
import type { EmailDeliveryRequest } from '../../src/clients/EmailClient.ts';
import { startNotificationDeliveryWorker } from '../../src/jobs/notificationDeliveryWorker.ts';
import { withTransaction } from '../../src/repositories/AdminAudit.ts';
import { NotificationRepository } from '../../src/repositories/NotificationRepository.ts';
import { readManagedRequest, writeRequestNotice } from '../../src/repositories/RequestWorkflowRepository.ts';
import { NotificationService } from '../../src/services/NotificationService.ts';
import { createRequestNoticeAccess } from '../../src/services/RequestNotificationAccess.ts';
import { applyRequestsMigration, requestsDatabaseUrl, requestsFixture, requestsServices } from '../helpers/requestsPostgres.ts';

const student = 'f7-s1';
const manager = 'f7-manager';
const missed = { kind:'not_found' };

test('managed notices retain one intent and share safe delivery, recovery and retry', { skip:!requestsDatabaseUrl }, async t => {
	const { pool,close } = await requestsFixture();
	t.after(close);
	await applyRequestsMigration(pool);
	const { file,workflow,assignments,setRouting } = requestsServices(pool);
	setRouting({ scope:{ kind:'faculty',id:'F7' },managerIds:[manager] });
	const filed = await file('f1-delivery');
	const requestId = filed.current.requestId;
	const notice = async (kind: string) => {
		const { rows:[row] } = await pool.query<{ id:string; recipient:string }>(`SELECT c.notification_id::text AS id,c.recipient_user_id AS recipient
			FROM "RequestNoticeCorrelation" c WHERE c.notice_kind=$1 AND c.request_id=$2`,[kind,requestId.slice(2)]);
		assert(row);
		return row;
	};
	const filing = await notice('filed');
	const assignment = await notice('assigned');
	assert.deepEqual([filing.recipient,assignment.recipient],[student,manager]);
	await withTransaction(pool,async db => {
		const head = await readManagedRequest(db,requestId,true);
		assert(head);
		await writeRequestNotice(db,head,`${head.id}:${head.version}`,'filed',student);
	});
	assert.equal((await pool.query('SELECT FROM "NotificationDelivery"')).rowCount,2);
	const repository = new NotificationRepository(pool);
	const sent: EmailDeliveryRequest[] = [];
	const providerDeliveries = new Set<string>();
	let accepting = false;
	const email = { send:async (request: EmailDeliveryRequest) => {
		sent.push(request);
		if (!accepting) return { sent:false,error:'private upstream body' };
		assert(request.idempotencyKey);
		providerDeliveries.add(request.idempotencyKey);
		return { sent:true };
	} };
	const noAuthority = new NotificationService(repository,email);
	assert.equal(await noAuthority.processPendingEmailDeliveries(),0);
	assert.deepEqual(await noAuthority.retryEmail(student,filing.id),missed);
	assert.deepEqual(await noAuthority.resolveNotificationTarget(student,'student',filing.id),{ available:false,href:null });
	assert.equal(sent.length,0);
	const preference = new Map<string,boolean|null>([[student,true],[manager,null]]);
	let currentScope = true;
	const access = createRequestNoticeAccess(pool,async (_db,actor,scope) =>
		currentScope && [manager,'f7-other'].includes(actor) && scope.kind === 'faculty' && scope.id === 'F7' ? 'allowed' : 'denied',
	async (_db,recipient) => preference.get(recipient) ?? null);
	const service = new NotificationService(repository,email,undefined,access);
	assert.deepEqual(await service.resolveNotificationTarget(student,'student',filing.id),{ available:true,href:'/student/requests/'+requestId });
	assert.deepEqual(await service.resolveNotificationTarget(manager,'manager',assignment.id),{ available:true,href:'/manager/appeals/'+requestId });
	assert.deepEqual(await service.resolveNotificationTarget('f7-s2','student',filing.id),missed);
	currentScope = false;
	assert.deepEqual(await service.resolveNotificationTarget(manager,'manager',assignment.id),{ available:false,href:null });
	currentScope = true;

	const firstPass = await Promise.all([service.processPendingEmailDeliveries(),service.processPendingEmailDeliveries()]);
	assert.equal(firstPass[0]+firstPass[1],2);
	assert.equal(sent.length,1);
	assert.equal((await repository.getOwned(manager,assignment.id))?.delivery?.attemptCount,0);
	const failed = (await repository.getOwned(student,filing.id))?.delivery;
	assert.deepEqual([failed?.status,failed?.attemptCount,failed?.lastError],['retrying',1,'External Email Service failed']);
	assert.equal(await service.processPendingEmailDeliveries(),0);
	assert.deepEqual(await service.retryEmail('f7-s2',filing.id),missed);
	assert.deepEqual(await service.retryEmail(manager,assignment.id),missed);
	accepting = true;
	assert.equal((await service.retryEmail(student,filing.id) as {status:string}).status,'sent');
	assert.deepEqual(await service.retryEmail(student,filing.id),{ kind:'delivery_sent' });
	assert.equal(sent[0].idempotencyKey,sent[1].idempotencyKey);
	assert(!JSON.stringify(sent).includes(requestId));

	preference.set(manager,true);
	const abandoned = await repository.claimOwnedEmailDelivery(manager,assignment.id,true);
	assert(abandoned);
	// Delivery succeeded at the provider before the process lost its lease.
	await email.send({ recipientUserId:manager,message:abandoned.message,idempotencyKey:'notification-email:'+assignment.id });
	assert.equal(await service.processPendingEmailDeliveries(),0);
	await pool.query(`UPDATE "NotificationDelivery" SET claimed_until=now()-interval '1 second' WHERE notification_id=$1`,[assignment.id]);
	const restart = new NotificationService(new NotificationRepository(pool),email,undefined,access);
	const stop = startNotificationDeliveryWorker(restart,30_000);
	try {
		for (let check=0;check<100 && (await repository.getOwned(manager,assignment.id))?.delivery?.status !== 'sent';check++) {
			await setTimeout(10);
		}
		assert.equal((await repository.getOwned(manager,assignment.id))?.delivery?.attemptCount,2);
		assert.equal((await repository.getOwned(manager,assignment.id))?.delivery?.status,'sent');
	} finally { stop(); }
	assert.equal(await repository.finishEmailAttempt(assignment.id,abandoned.claimToken,{ sent:false }),null);
	assert.equal(providerDeliveries.size,2);

	const opened = await workflow.act(manager,requestId,'open',filed.current.version,{ kind:'open' });
	await pool.query(`CREATE FUNCTION reject_fixture_intent() RETURNS trigger LANGUAGE plpgsql AS
		$$BEGIN RAISE EXCEPTION 'fixture intent failure'; END$$;
		CREATE TRIGGER reject_fixture_intent BEFORE INSERT ON "NotificationDelivery" FOR EACH ROW EXECUTE FUNCTION reject_fixture_intent()`);
	await assert.rejects(workflow.act(manager,requestId,'prompt',opened.current.version,{ kind:'prompt',note:'Clarify the submission' }),/fixture intent failure/);
	assert.equal((await pool.query(`SELECT FROM "RequestInformationPrompt"`)).rowCount,0);
	assert.equal((await pool.query(`SELECT FROM "RequestNoticeCorrelation"`)).rowCount,2);
	await pool.query('DROP TRIGGER reject_fixture_intent ON "NotificationDelivery"');
	const prompted = await workflow.act(manager,requestId,'prompt',opened.current.version,{ kind:'prompt',note:'Clarify the submission' });
	assert.equal((await workflow.act(manager,requestId,'prompt',opened.current.version,{ kind:'prompt',note:'Clarify the submission' })).replayed,true);
	const prompt = await notice('prompt');
	accepting = false;
	for (let attempt=1;attempt<=3;attempt++) {
		assert.equal(await restart.processPendingEmailDeliveries(),1);
		const state = (await repository.getOwned(student,prompt.id))?.delivery;
		assert.equal(state?.attemptCount,attempt);
		assert.equal(state?.status,attempt===3 ? 'exhausted' : 'retrying');
		assert.equal(await restart.processPendingEmailDeliveries(),0);
		await pool.query(`UPDATE "NotificationDelivery" SET last_attempt_at=now()-interval '2 minutes' WHERE notification_id=$1`,[prompt.id]);
	}
	assert.deepEqual(await restart.retryEmail(student,prompt.id),{ kind:'delivery_exhausted' });
	const reloaded = await withTransaction(pool,db => readManagedRequest(db,requestId));
	assert.equal(reloaded?.status,'additional_information_required');
	assert.equal(reloaded?.version,prompted.current.version);
	assert.equal((await pool.query('SELECT FROM "NotificationDelivery"')).rowCount,3);

	const { rows:[evidence] } = await pool.query<{ id:string }>('SELECT evidence_id::text AS id FROM "ManagedRequestEvidence"');
	const { rows:[pendingPrompt] } = await pool.query<{ id:string }>('SELECT prompt_id::text AS id FROM "RequestInformationPrompt"');
	const replied = await workflow.act(student,requestId,'reply',prompted.current.version,{
		kind:'reply',promptId:pendingPrompt.id,reply:'The original evidence remains applicable',revision:{ handles:[],keep:[evidence.id] },
	});
	const edited = await workflow.act(student,requestId,'edit',replied.current.version,{
		kind:'edit',revision:{ description:'Clarified fixture submission',handles:[],keep:[evidence.id] },
	});
	const reply = await notice('reply');
	const edit = await notice('edit');
	assert.deepEqual([reply.recipient,edit.recipient],[manager,manager]);
	await pool.query(`INSERT INTO "Role"(role_id,code,name) VALUES (43,'administrator','Administrator');
		INSERT INTO "User"(user_id,email,password_hash,full_name) VALUES ('f1-admin','f1-admin@example.invalid','test','Controlled administrator');
		INSERT INTO "UserRole"(user_id,role_id,granted_by_user_id) VALUES ('f1-admin',43,'f1-admin');
		INSERT INTO "Administrator"(user_id) VALUES ('f1-admin')`);
	setRouting({ scope:{kind:'faculty',id:'F7'},managerIds:['f7-other'] });
	const assigned = await assignments.manuallyAssign('f1-admin',requestId,'reassign',{
		reason:'Fixture reassign',managerId:'f7-other',expectedVersion:edited.current.version,
	},async () => 'allowed');
	const { rows:[newAssignment] } = await pool.query<{ id:string }>(`SELECT notification_id::text AS id
		FROM "RequestNoticeCorrelation" WHERE notice_kind='assigned' AND recipient_user_id='f7-other'`);
	assert.deepEqual(await restart.resolveNotificationTarget(manager,'manager',reply.id),{ available:false,href:null });
	assert.deepEqual(await restart.resolveNotificationTarget('f7-other','manager',newAssignment.id),
		{ available:true,href:'/manager/appeals/'+requestId });
	preference.set('f7-other',true);
	accepting = true;
	const beforeReassignment = sent.length;
	await restart.processPendingEmailDeliveries();
	assert.equal(sent.length,beforeReassignment+1);
	assert.equal(sent.at(-1)?.recipientUserId,'f7-other');
	await workflow.act(student,requestId,'withdraw',assigned.current.version,{ kind:'withdraw' });
	const withdrawal = await notice('withdraw');
	assert.equal(withdrawal.recipient,'f7-other');
	assert.deepEqual(await restart.resolveNotificationTarget('f7-other','manager',withdrawal.id),{ available:false,href:null });
	await restart.processPendingEmailDeliveries();
	assert.equal((await repository.getOwned('f7-other',withdrawal.id))?.delivery?.attemptCount,0);
	assert.equal(sent.length,beforeReassignment+1);
});
