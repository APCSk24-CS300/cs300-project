import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import type { PoolClient } from 'pg';
import { withTransaction } from '../../src/repositories/AdminAudit.ts';
import { FacultyAppealWindowService } from '../../src/services/FacultyAppealWindowService.ts';
import { applyRequestsMigration, requestsDatabaseUrl, requestsFixture } from '../helpers/requestsPostgres.ts';
import { requestRecognitionHttp } from '../helpers/requestRecognitionHttp.ts';

const optionPath = '/requests/filing-options?type=';
const activityOptions = optionPath + 'activity_score_appeal&activityId=F7-ACT';
const policyOptions = (subject: string) => optionPath + 'non_activity_score_appeal&semesterId=1&policySubjectRef=fixture:' + subject;

const write = (data: object, options: { method?:string; key?:string; etag?:string } = {}) => ({
	method:options.method ?? 'POST',body:JSON.stringify(data),headers:{'Content-Type':'application/json',
		'Idempotency-Key':options.key ?? randomUUID(),...(options.etag ? {'If-Match':options.etag} : {})},
});

async function fixture(t: TestContext, options?: Parameters<typeof requestRecognitionHttp>[1]) {
	const db = await requestsFixture();
	t.after(db.close);
	await applyRequestsMigration(db.pool);
	const http = await requestRecognitionHttp(db.pool,{ lifecycle:true,...options });
	t.after(http.close);
	return { ...db,http };
}

test('UC-26 distinguishes first publication, unavailability and a published ineligible result', {skip:!requestsDatabaseUrl}, async t => {
	const { pool,http } = await fixture(t);
	http.setOfficial('function7');
	assert.equal((await http.json(activityOptions,200)).data.activities[0].officialResult,'not_published');
	http.setOfficial('unavailable');
	assert.equal((await http.json(activityOptions,200)).data.activities[0].officialResult,'unavailable');
	http.setOfficial('not_applicable');
	assert.equal((await http.json(activityOptions,200)).data.activities[0].awardState,'not_applicable');
	http.setOfficial('ineligible');
	const reviewed = (await http.json(activityOptions,200)).data;
	assert.equal(reviewed.activities[0].officialResult,'ineligible');
	assert.deepEqual(reviewed.blockerCodes,['APPROVAL_BLOCKED']);
	await http.json(activityOptions,404,{},'f7-s3');
	const draftKey='activity-draft';
	const input={type:'activity_score_appeal',activityId:'F7-ACT',draftKey,contextToken:reviewed.contextToken,
		description:'Ordinary base award is missing',uploadHandles:[await http.stage(draftKey)]};
	await http.json('/requests',422,write({ ...input,additionalAward:true }));
	await http.json('/requests',404,write({ ...input,relatedReference:'another-result' }));
	const request=write(input);
	const filed=(await http.json('/requests',201,request)).data;
	const id=filed.original.requestId;
	assert.match(id,/^m-/);
	assert.equal(filed.current.status,'pending_review');
	const replay=(await http.json('/requests',201,request)).data;
	assert.equal(replay.replayed,true);
	assert.deepEqual(replay.original,filed.original);
	assert.deepEqual((await http.json('/requests',200)).data.items.map((item:{requestId:string})=>item.requestId),[id]);
	assert.equal((await http.json('/requests/'+id,200)).data.subjectDetails.registrationId,'1');
	assert.equal((await http.json(activityOptions,200)).data.potentialMatches[0].requestId,id);
	assert.equal((await pool.query('SELECT count(*) FROM "TrainingScore"')).rows[0].count,'0');
});

test('UC-33 files missing, correction and revocation claims with owned logical subjects', {skip:!requestsDatabaseUrl}, async t => {
	const display={en:{label:'Seminar',description:null},vi:{label:'Hội thảo',description:null}};
	const { pool,http } = await fixture(t,{ filingSubjects:async (_db,actor,term,_ownerRead,includeDisplay) =>
		actor !== 'f7-s1' || term !== '1' ? [] : [
			{ subject:{ subjectRef:'fixture:occurrence',label:'External seminar occurrence',kind:'occurrence',
				...(includeDisplay && { display }) },record:{ state:'missing' } },
			{ subject:{ subjectRef:'fixture:assessment',label:'Semester assessment',kind:'semester_assessment' },
				record:{ state:'recorded',ref:'fixture:assessment-result',revision:'1',effectivePoints:'0' } },
			{ subject:{ subjectRef:'fixture:outcome',label:'Outcome',kind:'outcome' },
				record:{ state:'revoked',ref:'fixture:revoked-outcome',revision:'2' } },
			{ subject:{ subjectRef:'fixture:status',label:'Applicable status',kind:'status' },record:{ state:'unavailable' } },
		] });
	assert.equal((await http.json(policyOptions('assessment'),200)).data.selectedRecord.effectivePoints,'0');
	assert.equal((await http.json(policyOptions('outcome'),200)).data.selectedRecord.state,'revoked');
	assert.equal((await http.json(policyOptions('status'),200)).data.availability,'unavailable');
	await http.json(policyOptions('assessment'),404,{},'f7-s2');
	const filedIds = new Set<string>();
	for (const [subject,claim] of [['occurrence','missing'],['assessment','incorrect'],['assessment','revoke']]) {
		const context=(await http.json(policyOptions(subject),200)).data;
		if (subject === 'occurrence') assert.deepEqual(
			context.policySubjects.find((item: { subjectRef: string }) => item.subjectRef === 'fixture:occurrence').display,display);
		const draftKey='draft-'+claim;
		const input={type:'non_activity_score_appeal',semesterId:'1',policySubjectRef:'fixture:'+subject,claim,
			draftKey,contextToken:context.contextToken,description:'One policy subject',uploadHandles:[await http.stage(draftKey)]};
		await http.json('/requests',412,write({...input,semesterId:'2'}));
		await http.json('/requests',404,write({...input,disputedResultRef:'foreign-result'}));
		const filed=(await http.json('/requests',201,write(input))).data;
		filedIds.add(filed.original.requestId);
		const detail=(await http.json('/requests/'+filed.original.requestId,200)).data;
		assert.equal(detail.subjectDetails.claim,claim);
		assert.equal(detail.request.activityId,null);
	}
	assert.equal(filedIds.size,3);
	assert.equal((await pool.query('SELECT count(*) FROM "Appeal"')).rows[0].count,'0');
	assert.equal((await pool.query('SELECT count(*) FROM "TrainingScore"')).rows[0].count,'0');
});

test('window, queue, opening, prompt, pending reply, routing and duplicate rejection share canonical transactions',
	{skip:!requestsDatabaseUrl}, async t => {
		const { pool,http } = await fixture(t);
		const manager='f7-manager';
		const other='f7-other';
		const admin='fixture-admin';
		const options=(await http.json(activityOptions,200)).data;
		const draftKey='lifecycle';
		const data=(await http.json('/requests',201,write({type:'activity_score_appeal',activityId:'F7-ACT',draftKey,
			contextToken:options.contextToken,description:'Missing ordinary award',uploadHandles:[await http.stage(draftKey)]}))).data;
		const id=data.original.requestId;
		const student='/requests/'+id;
		const review='/manager/appeals/'+id;
		const route='/admin/request-assignments/'+id;
		await http.json(review+'/review-context?view=open',404,{},other);
		assert.equal((await http.json('/manager/appeals',200,{},manager)).data.items[0].status,'pending_review');
		const opening=await http.json(review+'/review-context?view=open',200,{},manager);
		assert.equal(opening.data.view,'open');
		assert.equal((await http.json(student,200)).data.request.status,'pending_review');
		const opened=await http.json(review+'/open',200,write({open:true},{etag:opening.response.headers.get('etag')!}),manager);
		assert.equal(opened.data.kind,'detail');
		const evidenceId=opened.data.detail.revisions[0].evidence[0].evidenceId;
		await http.json(student+'/evidence/'+evidenceId+'?disposition=metadata',200,{},manager);
		await http.json(review+'/actions',409,write({action:'approve'},{etag:opened.response.headers.get('etag')!}),manager);
		const prompt=await http.json(review+'/actions',200,write({action:'request_information',note:'Please clarify'},
			{etag:opened.response.headers.get('etag')!}),manager);
		const window='/manager/appeal-windows/F7/1';
		assert.equal((await http.json('/manager/appeal-windows',200,{},manager)).data.faculties[0].id,'F7');
		const history=(await http.json(window,200,{},manager)).data;
		const vietnam = (offset: number) => new Date(Date.now()+7*3600000+offset).toISOString().replace('Z','+07:00');
		const close = write({ expectedVersion:history.version,opensAt:vietnam(-7200000),closesAt:vietnam(-3600000) }, { method:'PUT' });
		await http.json(window,404,close,other);
		await http.json(window,200,close,manager);
		assert.equal((await http.json(window,200,close,manager)).data.replayed,true);
		await http.json(window,412,write({expectedVersion:history.version,opensAt:vietnam(-3600000),closesAt:vietnam(3600000)},
			{method:'PUT'}),manager);
		assert.equal((await http.json(activityOptions,200)).data.availability,'closed');
		http.setManagers([]);
		await pool.query('UPDATE "ManagedRequest" SET next_routing_at=now()');
		await http.retryAssignments();
		const pending=await http.json(student,200);
		assert.equal(pending.data.request.status,'pending_assignment');
		assert.equal(pending.data.prompts[0].state,'outstanding');
		assert.equal(pending.data.actions.includes('edit'),false);
		const selection={keepEvidenceIds:[evidenceId],uploadHandles:[]};
		await http.json(student+'/revisions',409,write({description:'Late edit',evidence:selection},{etag:pending.response.headers.get('etag')!}));
		const reply=write({promptId:pending.data.prompts[0].promptId,reply:'Clarification',evidence:selection},
			{etag:pending.response.headers.get('etag')!});
		await http.json(student+'/replies',412,write({promptId:pending.data.prompts[0].promptId,reply:'Stale',evidence:selection},
			{etag:prompt.response.headers.get('etag')!}));
		await http.json(student+'/replies',200,reply);
		assert.equal((await http.json(student+'/replies',200,reply)).data.replayed,true);
		http.setManagers([other]);
		assert.equal((await http.request(route,{},admin)).status,404);
		assert.equal((await http.request(route,write({managerId:other,reason:'Removed operation'},{method:'PUT'}),admin)).status,404);
		await pool.query('UPDATE "ManagedRequest" SET next_routing_at=now()');
		await http.retryAssignments();
		await http.json(student+'/evidence/'+evidenceId+'?disposition=metadata',404,{},manager);
		const newContext=await http.json(review+'/review-context?view=open',200,{},other);
		const reviewTwo=await http.json(review+'/open',200,write({open:true},{etag:newContext.response.headers.get('etag')!}),other);
		assert.equal(reviewTwo.data.detail.prompts[0].reply,'Clarification');
		const reject=write({action:'reject',disposition:'duplicate',reason:'Same requested entitlement',
			verificationBasis:'Compared the submitted evidence',evidenceIds:[evidenceId]},{etag:reviewTwo.response.headers.get('etag')!});
		await http.json(review+'/actions',200,reject,other);
		assert.equal((await http.json(review+'/actions',200,reject,other)).data.replayed,true);
		const closed=await http.json(student,200);
		assert.equal(closed.data.decision.disposition,'duplicate');
		assert.equal(closed.data.request.status,'rejected');
		await http.json(student+'/withdrawal',409,write({confirmed:true},{etag:closed.response.headers.get('etag')!}));
	});

test('concurrent edits advance one revision, a failed evidence selection rolls back, and withdrawal retains history',
	{skip:!requestsDatabaseUrl}, async t => {
		const { http } = await fixture(t);
		const draftKey = 'revision-race';
		const options = (await http.json(activityOptions,200)).data;
		const filed = await http.json('/requests',201,write({type:'activity_score_appeal',activityId:'F7-ACT',draftKey,
			contextToken:options.contextToken,description:'Original appeal',uploadHandles:[await http.stage(draftKey)]}));
		const path = '/requests/' + filed.data.original.requestId;
		const initial = await http.json(path,200);
		const id = initial.data.revisions[0].evidence[0].evidenceId;
		const etag = initial.response.headers.get('etag')!;
		const form = new FormData();
		form.set('operation','edit');
		form.set('requestId',filed.data.original.requestId);
		form.set('file',new Blob(['%PDF-1.7\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'],{type:'application/pdf'}),'revision.pdf');
		const staged = await http.json('/requests/evidence-uploads',201,{method:'POST',body:form,headers:{'Idempotency-Key':randomUUID()}});
		const handle = staged.data.original.handle;
		const edit = (description: string, uploadHandles: string[] = [handle]) => write({description,
			contextToken:initial.data.editContextToken,evidence:{keepEvidenceIds:[id],uploadHandles}},{etag});
		await http.json(path+'/revisions',404,edit('Must roll back',[handle,randomUUID()]));
		assert.equal((await http.json(path,200)).data.revisions.length,1);
		const commands = [edit('Revision one'),edit('Revision two')];
		const responses = await Promise.all(commands.map(command => http.request(path+'/revisions',command)));
		assert.deepEqual(responses.map(response => response.status).sort(),[200,412]);
		const winner = responses.findIndex(response => response.status===200);
		assert.equal((await http.json(path+'/revisions',200,commands[winner])).data.replayed,true);
		const revised = await http.json(path,200);
		assert.equal(revised.data.revisions.length,2);
		assert.ok(revised.data.revisions[0].evidence.some((file:{file:{fileName:string}}) => file.file.fileName==='revision.pdf'));
		const withdraw = write({confirmed:true},{etag:revised.response.headers.get('etag')!});
		await http.json(path+'/withdrawal',200,withdraw);
		assert.equal((await http.json(path+'/withdrawal',200,withdraw)).data.replayed,true);
		const withdrawn = await http.json(path,200);
		assert.equal(withdrawn.data.request.status,'withdrawn');
		assert.equal(withdrawn.data.revisions.length,2);
		await http.json(path+'/evidence/'+id+'?disposition=metadata',200);
	});

test('normal server composition fails closed on appeal options, staff writes and scoring approval',
	{skip:!requestsDatabaseUrl}, async t => {
		const db = await requestsFixture();
		t.after(db.close);
		await applyRequestsMigration(db.pool);
		const http = await requestRecognitionHttp(db.pool,{configured:false,lifecycle:true});
		t.after(http.close);
		await http.json(activityOptions,503);
		await http.json(policyOptions('occurrence'),503);
		await http.json('/manager/appeals/m-1/actions',503,write({action:'approve'},{etag:'"1"'}),'f7-manager');
	await http.json('/manager/appeal-windows',503,{},'f7-manager');
		assert.equal((await http.request('/admin/request-assignments/m-1',{},'fixture-admin')).status,404);
	});

test('faculty window is unconfigured until initial save, rejects a future filing, and rechecks its close at submit',
	{skip:!requestsDatabaseUrl}, async t => {
		const { pool,http } = await fixture(t);
		const path = '/manager/appeal-windows/F7/1';
		const actor = 'f7-manager';
		await pool.query('DELETE FROM "FacultyAppealWindow"');
		assert.equal((await http.json(activityOptions,200)).data.availability,'unconfigured');
		assert.equal((await http.json(path,200,{},actor)).data.version,0);
		const localInstant = (offset: number) => new Date(Date.now()+7*3600000+offset).toISOString().replace('Z','+07:00');
		const save = (expectedVersion: number, open: number, close: number) => http.json(path,200,write({
			expectedVersion,opensAt:localInstant(open),closesAt:localInstant(close),
		},{method:'PUT'}),actor);
		assert.equal((await save(0,60000,120000)).data.current.version,1);
		assert.equal((await http.json(activityOptions,200)).data.availability,'closed');
		await save(1,-60000,60000);
		const context = (await http.json(activityOptions,200)).data;
		assert.equal(context.availability,'ready');
		const draftKey = 'closed-before-submit';
		const upload = await http.stage(draftKey);
		await save(2,-120000,-60000);
		await http.json('/requests',412,write({type:'activity_score_appeal',activityId:'F7-ACT',draftKey,
			contextToken:context.contextToken,description:'Attempt with stale window',uploadHandles:[upload]}));
		assert.equal((await http.json('/requests',200)).data.items.length,0);
	});

test('manual appeal windows include opening and exclude closing at Vietnam local midnight for each faculty scope',
	{skip:!requestsDatabaseUrl}, async t => {
		const { pool, close } = await requestsFixture();
		t.after(close);
		await applyRequestsMigration(pool);
		await pool.query(`
			INSERT INTO "Faculty" (faculty_id,code,name) VALUES ('HIST','HIST','Historical faculty');
			INSERT INTO "FacultyAppealWindow" (faculty_id,scoring_semester_id,opens_at,closes_at,updated_by_user_id,version)
			VALUES ('F7',1,'2027-01-08T00:00:00+07:00','2027-01-09T00:00:00+07:00','f7-manager',2),
				('HIST',1,'2027-01-09T00:00:00+07:00','2027-01-10T00:00:00+07:00','f7-manager',4)`);
		const windows = new FacultyAppealWindowService(pool,{
			currentFaculty:async () => 'F7',
			semesterFaculty:async () => 'HIST',
			options:async () => null,
			manage:async () => 'denied',
		});

		await withTransaction(pool,async db => {
			for (const [instant,current,historical] of [
				['2027-01-07T16:59:59.999999Z','closed','closed'],
				['2027-01-07T17:00:00Z','ready','closed'],
				['2027-01-08T16:59:59.999999Z','ready','closed'],
				['2027-01-08T17:00:00Z','closed','ready'],
				['2027-01-09T17:00:00Z','closed','closed'],
			]) {
				// Run the normal PostgreSQL predicate and locks with an exact fixture clock.
				let windowReads = 0;
				const clock = { query: (sql: string, params: unknown[]) => {
					if (sql.includes('"FacultyAppealWindow"')) windowReads++;
					return sql.includes('clock_timestamp()')
						? db.query(sql.replace('clock_timestamp()', '$3::timestamptz'), [...params,instant])
						: db.query(sql,params);
				} } as unknown as PoolClient;
				const activity = await windows.student(clock,'f7-s1','1','current',true);
				const assessment = await windows.student(clock,'f7-s1','1','scoring_semester',true);
				assert.deepEqual([activity.state,activity.window.facultyId,activity.window.version],[current,'F7',2],instant);
				assert.deepEqual([assessment.state,assessment.window.facultyId,assessment.window.version],[historical,'HIST',4],instant);
				assert.equal((await windows.student(clock,'f7-s1','2','current')).state,'unconfigured');
				assert.equal(windowReads,3);
			}
		});
	});
