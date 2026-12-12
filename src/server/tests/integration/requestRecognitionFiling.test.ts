import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { applyRequestsMigration, requestsDatabaseUrl, requestsFixture } from '../helpers/requestsPostgres.ts';
import { requestRecognitionHttp, defaultReferences } from '../helpers/requestRecognitionHttp.ts';

const options = '/requests/filing-options?type=external_recognition';
const submission = (draftKey: string, contextToken: string, uploadHandles: string[]) => ({
	type: 'external_recognition', draftKey, contextToken, uploadHandles, subject: 'External cleanup',
	description: 'One external community-service entitlement', categoryCode: 'community',
});
const post = (body: object, key = randomUUID()): RequestInit => ({ method: 'POST',
	headers: { 'Idempotency-Key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('UC-25 stages, files under a closed appeal window, replays a lost response and flags but accepts another filing',
	{ skip: !requestsDatabaseUrl }, async t => {
		const db = await requestsFixture();
		t.after(db.close);
		await applyRequestsMigration(db.pool);
		await db.pool.query(`INSERT INTO "FacultyAppealWindow" (faculty_id,scoring_semester_id,opens_at,closes_at,updated_by_user_id)
			VALUES ('F7',1,now()-interval '2 days',now()-interval '1 day','f7-manager');
			INSERT INTO "Semester" (semester_id,quarter_academic_year,starts_at,ends_at)
			VALUES(2,'Q22627','2027-01-01','2027-03-31')`);
		const http = await requestRecognitionHttp(db.pool);
		t.after(http.close);
		const firstOptions = (await http.json(options, 200)).data;
		assert.equal(firstOptions.semesters[0].id, '1');
		await http.stage('cancelled-draft');
		assert.equal((await http.json('/requests', 200)).data.items.length, 0);
		const init = post(submission('external-1', firstOptions.contextToken, [await http.stage('external-1')]));
		const lost = await http.request('/requests', init);
		assert.equal(lost.status, 201);
		await lost.body?.cancel();
		http.setReferences({ ...defaultReferences, semester: { id: '2', label: 'Second semester' }, revision: 'fixture-2' });
		const { data: retry, response } = await http.json('/requests', 201, init);
		assert.equal(retry.replayed, true);
		assert.equal(retry.original.status, 'pending_review');
		assert.equal(response.headers.get('location'), `/api/v1/requests/${retry.original.requestId}`);
		const id = retry.original.requestId;
		const reloaded = (await http.json(`/requests/${id}`, 200)).data;
		assert.equal(reloaded.request.semesterId, '1');
		assert.equal(reloaded.revisions[0].proposedRule, null);
		assert.equal(reloaded.revisions[0].evidence[0].availability, 'available');
		assert.equal((await http.json('/requests', 200)).data.items.length, 1);
		const next = (await http.json(options + '&categoryCode=community', 200)).data;
		assert.equal(next.potentialMatches[0].requestId, id);
		const otherCategory = (await http.json(options + '&categoryCode=academic', 200)).data;
		assert.deepEqual(otherCategory.ruleChoices, next.ruleChoices);
		assert.deepEqual((await http.json(options + '&categoryCode=community', 200, {}, 'f7-s2')).data.potentialMatches, []);
		http.setManagers([]);
		const second = await http.json('/requests', 201, post({ ...submission('external-2', next.contextToken,
			[await http.stage('external-2')]), categoryCode: 'academic', proposedRule: next.ruleChoices[0].rule }));
		assert.equal(second.data.original.status, 'pending_assignment');
		assert.notEqual(second.data.original.requestId, id);
		const secondDetail = (await http.json(`/requests/${second.data.original.requestId}`, 200)).data;
		assert.equal(secondDetail.request.semesterId, '2');
		assert.deepEqual(secondDetail.revisions[0].proposedRule, next.ruleChoices[0].rule);
		assert.equal((await db.pool.query('SELECT count(*) FROM "TrainingScore"')).rows[0].count, '0');
		assert.equal((await db.pool.query('SELECT count(*) FROM "ManagedRequestAssignment" WHERE ended_at IS NULL')).rows[0].count, '1');
		assert.equal((await db.pool.query(`SELECT count(*) FROM "AuditLog" WHERE action='request.file'`)).rows[0].count, '2');
		assert.equal((await db.pool.query(`SELECT count(*) FROM "RequestNoticeCorrelation" WHERE notice_kind='filed'`)).rows[0].count, '2');
	});

test('UC-25 rejects invalid input and unavailable sources without consuming staged evidence',
	{ skip: !requestsDatabaseUrl }, async t => {
		const db = await requestsFixture();
		t.after(db.close);
		await applyRequestsMigration(db.pool);
		const http = await requestRecognitionHttp(db.pool);
		t.after(http.close);
		const context = (await http.json(options, 200)).data.contextToken;
		const initial = submission('draft', context, [await http.stage('draft')]);
		assert.equal((await http.json('/requests', 422, post({ ...initial, uploadHandles: [] }))).code, 'VALIDATION_FAILED');
		await http.json('/requests', 422, post({ ...initial, subject: 'F7-ACT' }));
		await http.json('/requests', 422, post({ ...initial, subject: 'Multiple fixture entitlements' }));
		await http.json('/requests', 422, post({ ...initial, categoryCode: 'invalid' }));
		await http.json('/requests', 422, post({ ...initial, proposedRule: { policyKey: 'fixture-policy', ruleKey: 'unoffered' } }));
		await http.json('/requests', 422, post({ ...initial, activityId: 'F7-ACT' }));
		await http.json('/requests', 503, post({ ...initial, type: 'activity_score_appeal' }));
		http.setReferences(null);
		await http.json(options, 503);
		await http.json('/requests', 503, post(initial));
		http.setReferences({ ...defaultReferences, revision: 'changed' });
		await http.json('/requests', 412, post(initial));
		const fresh = (await http.json(options, 200)).data.contextToken;
		http.setManagers(null);
		await http.json('/requests', 503, post({ ...initial, contextToken: fresh }));
		assert.equal((await http.json('/requests', 200)).data.items.length, 0);
		http.setManagers([]);
		await http.json('/requests', 201, post({ ...initial, contextToken: fresh }));
	});
