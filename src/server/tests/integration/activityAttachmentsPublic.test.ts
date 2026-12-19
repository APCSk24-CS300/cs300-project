import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// The student's download of an attachment (spec 007 D-052, D-064, D-073): the same visibility and eligibility rule as the activity read.
process.env.JWT_SECRET = 'attachments-public-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { ManagerWorld, MemoryFileStorage } = await import('../helpers/managerWorld.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');
const { PDF, PNG } = await import('../helpers/fileBytes.ts');

let world: InstanceType<typeof ManagerWorld>;
let storage: InstanceType<typeof MemoryFileStorage>;
let server: Server, base: string;
const realError = console.error;
const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'attachments-public-test-secret')}` });
let fileId: string, imageId: string, draftFileId: string;

async function seed(activityId: string, bytes: Buffer, mimeType: 'application/pdf' | 'image/png', fileName: string, isInline: boolean): Promise<string> {
	const storageKey = await storage.save(bytes);
	const out = await world.attach.create({ activityId, actorUserId: 'M1', fileName, mimeType, sizeBytes: bytes.length, isInline, storageKey });
	assert.equal(out.kind, 'ok');
	return out.kind === 'ok' ? out.attachment.attachmentId : '';
}
const get = (activityId: string, id: string, sub: string | null) => fetch(`${base}/activities/${activityId}/attachments/${id}`, { headers: sub ? auth(sub) : {} });

before(() => { console.error = () => {}; });
beforeEach(async () => {
	world = ManagerWorld.default();
	storage = new MemoryFileStorage();
	server?.close();
	server = createApp({
		llmClient: { generate: async () => ({ text: '' }) } as any, adminAccessStore: world.accessStore(), managerActivityStore: world, managerLookupStore: world,
		activityPublicStore: world, activityAttachmentStore: world.attach, attachmentFileStorage: storage, quiet: true
	} as any).listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
	fileId = await seed('ACT-1', PDF(), 'application/pdf', 'Hướng dẫn.pdf', false);
	imageId = await seed('ACT-1', PNG(), 'image/png', 'poster.png', true);
	draftFileId = await seed('ACT-DRAFT', PDF(), 'application/pdf', 'draft.pdf', false);
});
after(() => { console.error = realError; server.close(); });

test('an eligible student gets the file with the headers of D-052; the original name is in filename*', async () => {
	const res = await get('ACT-1', fileId, 'S1');
	assert.equal(res.status, 200);
	assert.deepEqual(Buffer.from(await res.arrayBuffer()), PDF());
	assert.equal(res.headers.get('content-type'), 'application/pdf');
	assert.match(res.headers.get('content-disposition')!, /^attachment; filename="H__ng d_n\.pdf"; filename\*=UTF-8''H%C6%B0%E1%BB%9Bng%20d%E1%BA%ABn\.pdf$/);
	assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
	assert.equal(res.headers.get('cache-control'), 'private, no-store');
});

test('Published, Ongoing and Completed are served (D-064); a cancelled activity is served only if it was published', async () => {
	for (const status of ['published', 'ongoing', 'completed']) {
		world.activities.get('ACT-1')!.status = status as never;
		assert.equal((await get('ACT-1', fileId, 'S1')).status, 200, status);
	}
	world.activities.get('ACT-1')!.status = 'cancelled';
	assert.equal((await get('ACT-1', fileId, 'S1')).status, 200, 'cancelled after it was published');
	world.activities.get('ACT-1')!.wasPublished = false;
	assert.equal((await get('ACT-1', fileId, 'S1')).status, 404, 'cancelled before it was published');
});

test('an inline image loads for an eligible student under the same rule and is not in the downloadable list (D-073)', async () => {
	const res = await get('ACT-1', imageId, 'S1');
	assert.equal(res.status, 200);
	assert.equal(res.headers.get('content-type'), 'image/png');
	const detail = await (await fetch(`${base}/activities/ACT-1`, { headers: auth('S1') })).json() as any;
	assertMatchesContract('GET', '/activities/ACT-1', 200, detail);
	assert.deepEqual(detail.data.files.map((f: any) => f.fileName), ['Hướng dẫn.pdf']);
	assert.ok(!JSON.stringify(detail.data.files).includes('poster.png'));
	world.activities.get('ACT-1')!.status = 'draft';
	assert.equal((await get('ACT-1', imageId, 'S1')).status, 404, 'the image of a draft is not served');
});

test('a draft, an ineligible student, a deleted file, an unknown id and another activity are all 404', async () => {
	assert.equal((await get('ACT-DRAFT', draftFileId, 'S1')).status, 404, 'a draft is never visible');
	assert.equal((await get('ACT-2', fileId, 'S1')).status, 404, 'the attachment belongs to ACT-1');
	assert.equal((await get('ACT-1', '9999', 'S1')).status, 404);
	assert.equal((await get('ACT-1', 'abc', 'S1')).status, 404);
	assert.equal((await get('ACT-1', '1; DROP TABLE', 'S1')).status, 404);
	world.activities.get('ACT-1')!.eligibility = { enrollmentYears: [], facultyIds: ['SEED-FAC-MCS'] };
	assert.equal((await get('ACT-1', fileId, 'S1')).status, 404, 'S1 is of another faculty');
	assert.equal((await get('ACT-1', fileId, 'S2')).status, 200, 'S2 is eligible');
	world.attachments.find(a => a.attachmentId === fileId)!.deleted = true;
	assert.equal((await get('ACT-1', fileId, 'S2')).status, 404, 'a deleted file is never served');
	const body = await (await get('ACT-1', fileId, 'S2')).json() as any;
	assertMatchesContract('GET', `/activities/ACT-1/attachments/${fileId}`, 404, body);
});

test('no token is 401, and the file bytes missing from storage is 404, not a crash', async () => {
	const res = await get('ACT-1', fileId, null);
	assert.equal(res.status, 401);
	assertMatchesContract('GET', `/activities/ACT-1/attachments/${fileId}`, 401, await res.json());
	storage.files.clear();
	assert.equal((await get('ACT-1', fileId, 'S1')).status, 404);
});
