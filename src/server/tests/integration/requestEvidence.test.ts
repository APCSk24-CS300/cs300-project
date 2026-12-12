import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express, { type RequestHandler } from 'express';
import { MAX_ATTACHMENT_BYTES } from '../../src/helper/fileSignature.ts';
import type { AdminAccess } from '../../src/middleware/RequireAdminAccess.ts';
import { createRequestEvidenceRoute } from '../../src/routes/RequestEvidenceRoute.ts';
import { validateRequestEvidence } from '../../src/services/RequestEvidenceService.ts';
import { assertMatchesContract } from '../helpers/openapiContract.ts';
import { PDF } from '../helpers/fileBytes.ts';
import { applyRequestsMigration, requestsDatabaseUrl, requestsFixture, requestsServices } from '../helpers/requestsPostgres.ts';

test('validates Requests media, structural markers, filenames and the exact upload limit', () => {
	const good = { declaredMime: 'application/pdf', fileName: 'bằng chứng.pdf', bytes: PDF() };
	assert.equal(validateRequestEvidence(good).mimeType, 'application/pdf');
	const prefix = Buffer.from('%PDF-1.7\n');
	const ending = Buffer.from('\n%%EOF\n');
	const atLimit = Buffer.concat([prefix, Buffer.alloc(MAX_ATTACHMENT_BYTES - prefix.length - ending.length), ending]);
	assert.equal(validateRequestEvidence({ ...good, bytes: atLimit }).sizeBytes, MAX_ATTACHMENT_BYTES);
	assert.throws(() => validateRequestEvidence({ ...good, bytes: Buffer.concat([atLimit, Buffer.alloc(1)]) }), { status: 413 });
	assert.throws(() => validateRequestEvidence({ ...good, fileName: 'a/secret.pdf' }), { code: 'UNSUPPORTED_FILE' });
	assert.throws(() => validateRequestEvidence({ ...good, declaredMime: 'image/png' }), { code: 'UNSUPPORTED_FILE' });
	assert.throws(() => validateRequestEvidence({ ...good, bytes: Buffer.from('%PDF-1.7\n') }), { code: 'UNSUPPORTED_FILE' });
	assert.throws(() => validateRequestEvidence({ ...good, fileName: 'not-real.png',
		declaredMime: 'image/png', bytes: Buffer.from('89504e470d0a1a0a', 'hex') }), { code: 'UNSUPPORTED_FILE' });
	const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAnsB9p20LTYAAAAASUVORK5CYII=', 'base64');
	assert.equal(validateRequestEvidence({ ...good, fileName: 'image.png', declaredMime: 'image/png', bytes: png }).mimeType, 'image/png');
});

test('private staging is replayable, scoped to draft and owner, transactional and retention-ready',
	{ skip: !requestsDatabaseUrl }, async t => {
		const { pool, close } = await requestsFixture();
		t.after(close);
		await applyRequestsMigration(pool);
		const { stage, filing, workflow, evidence, upload } = requestsServices(pool);
		const first = await stage('draft');
		const exact = await stage('draft');
		assert.deepEqual(exact.original, first.original);
		assert.equal(exact.replayed, true);
		await assert.rejects(evidence.stage('f7-s1', { operation: 'create', draftKey: 'draft' }, 'upload',
			{ ...upload, fileName: 'different.pdf' }), { code: 'IDEMPOTENCY_CONFLICT' });
		await assert.rejects(workflow.file('f7-s2', 'foreign', filing('draft', first.original.handle)), { code: 'NOT_FOUND' });
		await assert.rejects(workflow.file('f7-s1', 'wrong-draft', filing('different', first.original.handle)),
			{ code: 'PRECONDITION_FAILED' });
		assert.equal((await pool.query('SELECT count(*) FROM "ManagedRequest"')).rows[0].count, '0');
		assert.equal((await stage('draft')).currentState, 'staged');
		const filed = await workflow.file('f7-s1', 'right', filing('draft', first.original.handle));
		assert.equal((await stage('draft')).currentState, 'consumed');
		const evidenceId = (await pool.query('SELECT evidence_id::text AS id FROM "ManagedRequestEvidence"')).rows[0].id;
		const context = { requestId: filed.current.requestId, revision: 1, evidenceId, bytes: true };
		assert.deepEqual((await evidence.readManaged('f7-s1', context)).payload, upload.bytes);
		await assert.rejects(evidence.readManaged('f7-s2', context), { code: 'NOT_FOUND' });
		await assert.rejects(evidence.stage('f7-s2', { operation: 'edit', requestId: context.requestId }, 'stage', upload),
			{ code: 'NOT_FOUND' });

		const abandoned = await stage('abandoned');
		await pool.query(`UPDATE "RequestEvidenceStage" SET created_at=clock_timestamp()-interval '2 hours',
			expires_at=clock_timestamp()-interval '1 hour' WHERE handle=$1`, [abandoned.original.handle]);
		assert.equal(await evidence.cleanExpired(10), 1);
		assert.equal((await stage('abandoned')).currentState, 'expired');
		assert.deepEqual((await evidence.readManaged('f7-s1', context)).payload, upload.bytes);
		await pool.query('DELETE FROM "ManagedRequestEvidencePayload" WHERE evidence_id=$1', [evidenceId]);
		assert.equal((await evidence.readManaged('f7-s1', { ...context, bytes: false })).available, false);
		await assert.rejects(evidence.readManaged('f7-s1', context), { code: 'EVIDENCE_UNAVAILABLE' });
	});

test('isolated evidence endpoint returns canonical multipart success and errors', { skip: !requestsDatabaseUrl }, async t => {
	const { pool, close } = await requestsFixture();
	t.after(close);
	await applyRequestsMigration(pool);
	const { evidence, upload } = requestsServices(pool);
	const allowFixture: RequestHandler = (_req, res, next) => { res.locals.user = { sub: 'f7-s1' }; next(); };
	const access = { method: () => allowFixture, permission: () => [allowFixture] } as Pick<AdminAccess, 'method' | 'permission'>;
	const app = express();
	app.use('/api/v1/requests', createRequestEvidenceRoute(evidence, access));
	const server = app.listen(0, '127.0.0.1');
	await once(server, 'listening');
	t.after(() => { server.closeAllConnections(); return new Promise<void>(resolve => server.close(() => resolve())); });
	const address = server.address();
	assert.ok(address && typeof address !== 'string');
	const endpoint = `http://127.0.0.1:${address.port}/api/v1/requests/evidence-uploads`;
	const form = () => {
		const data = new FormData();
		data.set('operation', 'create');
		data.set('draftKey', 'http-draft');
		data.set('file', new Blob([new Uint8Array(upload.bytes)], { type: upload.declaredMime }), upload.fileName);
		return data;
	};
	const post = async (expected: number, body: BodyInit, key?: string) => {
		const response = await fetch(endpoint, { method: 'POST', body, headers: key ? { 'Idempotency-Key': key } : {} });
		const envelope = await response.json();
		assert.equal(response.status, expected, JSON.stringify(envelope));
		assert.equal(response.headers.get('cache-control'), 'private, no-store');
		assertMatchesContract('POST', '/requests/evidence-uploads', expected, envelope);
		return envelope;
	};
	const first = await post(201, form(), 'one');
	const retry = await post(201, form(), 'one');
	assert.deepEqual(retry.data.original, first.data.original);
	assert.equal(retry.data.replayed, true);
	assert.equal((await post(428, form())).code, 'PRECONDITION_REQUIRED');
	assert.equal((await post(415, 'not multipart', 'type')).code, 'UNSUPPORTED_MEDIA_TYPE');
	const duplicate = form();
	duplicate.append('operation', 'edit');
	assert.equal((await post(400, duplicate, 'duplicate')).code, 'VALIDATION_FAILED');
	const oversized = form();
	oversized.set('file', new Blob([Buffer.alloc(MAX_ATTACHMENT_BYTES + 1)], { type: upload.declaredMime }), upload.fileName);
	assert.equal((await post(413, oversized, 'oversize')).code, 'FILE_TOO_LARGE');
});
