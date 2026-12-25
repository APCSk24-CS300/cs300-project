import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyRequestsMigration, requestsDatabaseUrl, requestsFixture } from '../helpers/requestsPostgres.ts';
import { requestRecognitionHttp } from '../helpers/requestRecognitionHttp.ts';
import { PDF } from '../helpers/fileBytes.ts';

test('owner reload and private evidence enforce ownership, retention availability and fresh permission',
	{ skip: !requestsDatabaseUrl }, async t => {
		const db = await requestsFixture();
		t.after(db.close);
		await applyRequestsMigration(db.pool);
		await db.pool.query(`INSERT INTO "Appeal"(submitted_by_user_id,type,description,status)
			VALUES('f7-s1','recognition','Legacy description','pending_assignment');
			INSERT INTO "AppealEvidence"(appeal_id,storage_key,mime_type,size_bytes)
			VALUES(1,'protected-legacy-key','application/pdf',40)`);
		const http = await requestRecognitionHttp(db.pool);
		t.after(http.close);
		const { data: { contextToken } } = await http.json('/requests/filing-options?type=external_recognition', 200);
		const write = { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'file-one' },
			body: JSON.stringify({ type: 'external_recognition', draftKey: 'controlled', contextToken, subject: 'External event',
				description: 'One volunteer entitlement', categoryCode: 'community', uploadHandles: [await http.stage('controlled')] }) };
		const { data: { original } } = await http.json('/requests', 201, write);
		const url = `/requests/${original.requestId}`;
		const detail = await http.json(url, 200);
		assert.equal(detail.response.headers.get('etag'), `"${original.version}"`);
		const id = detail.data.revisions[0].evidence[0].evidenceId;
		const evidence = `${url}/evidence/${id}`;
		const binary = await http.request(evidence + '?disposition=inline');
		assert.equal(binary.status, 200);
		assert.equal(binary.headers.get('content-type'), 'application/pdf');
		assert.equal(binary.headers.get('cache-control'), 'private, no-store');
		assert.match(binary.headers.get('content-disposition') ?? '', /^inline;/);
		assert.equal(binary.headers.get('x-content-type-options'), 'nosniff');
		assert.deepEqual(Buffer.from(await binary.arrayBuffer()), PDF());
		assert.equal((await http.json(evidence + '?disposition=metadata', 200)).data.availability, 'available');
		await http.json(url, 404, {}, 'f7-s2');
		await http.json(evidence, 404, {}, 'f7-s2');
		assert.equal((await http.json('/requests', 200, {}, 'f7-s2')).data.items.length, 0);
		assert.equal((await http.json('/requests/1', 200)).data.subjectDetails.source, 'legacy');
		assert.equal((await http.json('/requests/1/evidence/1?disposition=metadata', 200)).data.availability, 'unavailable');
		await http.json('/requests/1/evidence/1', 410);
		await db.pool.query('DELETE FROM "ManagedRequestEvidencePayload" WHERE evidence_id=$1', [id]);
		await http.json(evidence, 410);
		await db.pool.query(`INSERT INTO "Appeal"(submitted_by_user_id,type,description,status,submitted_at)
			SELECT 'f7-s1','recognition','Pagination fixture','pending_assignment',CURRENT_TIMESTAMP
			FROM generate_series(1,22)`);
		const first = (await http.json('/requests', 200)).data;
		const second = (await http.json('/requests?cursor=' + first.nextCursor, 200)).data;
		const ids = [...first.items, ...second.items].map(item => item.requestId);
		assert.equal(ids.length, 24);
		assert.equal(new Set(ids).size, 24);
		assert.ok(ids.includes(original.requestId));
		assert.equal(second.nextCursor, null);
		await db.pool.query(`DELETE FROM "UserPermission" WHERE user_id='f7-s1'
			AND permission_id=(SELECT permission_id FROM "Permission" WHERE code='appeal.submit')`);
		await http.json('/requests', 403, write);
		await http.json('/requests', 403);
		await http.json(url, 403);
		await http.json(evidence, 403);
	});

test('normal Requests composition fails closed with valid identity and no providers', { skip: !requestsDatabaseUrl }, async t => {
	const db = await requestsFixture();
	t.after(db.close);
	const http = await requestRecognitionHttp(db.pool, { configured: false });
	t.after(http.close);
	await http.json('/requests/filing-options?type=external_recognition', 503);
	await http.json('/requests', 503);
	await http.json('/requests/m-1', 503);
	await http.json('/requests/m-1/evidence/1', 503);
	await http.json('/requests/evidence-uploads', 503, { method: 'POST' });
	await http.json('/requests', 503, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
	await http.json('/requests', 401, {}, null);
});
