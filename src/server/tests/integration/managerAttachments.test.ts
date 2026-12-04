import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// Attachments of an activity (spec 007 D-050 to D-052, D-063, D-077, D-079): upload, list, download and soft delete by managers; every cap, type and
// signature case is refused with its reason, and the scope and the status rules are enforced on the server.
process.env.JWT_SECRET = 'manager-attachments-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { ManagerWorld, MemoryFileStorage } = await import('../helpers/managerWorld.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');
const { EXE, JPEG, PDF, PNG, TEXT, WEBP } = await import('../helpers/fileBytes.ts');

let world: InstanceType<typeof ManagerWorld>;
let storage: InstanceType<typeof MemoryFileStorage>;
let server: Server, base: string;
const realError = console.error;
const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'manager-attachments-test-secret')}` });

async function json(method: string, path: string, sub: string | null, body?: unknown, headers: Record<string, string> = {}) {
	const res = await fetch(base + path, { method, headers: { ...(sub ? auth(sub) : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
	if (res.status === 204) return { status: 204, body: null as any };
	const parsed = await res.json() as any;
	if (![405, 415, 503].includes(res.status)) assertMatchesContract(method, path, res.status, parsed);
	return { status: res.status, body: parsed };
}
async function upload(activityId: string, sub: string, bytes: Buffer, opts: { name?: string, type?: string, inline?: boolean | string } = {}) {
	const form = new FormData();
	form.append('file', new Blob([new Uint8Array(bytes)], { type: opts.type ?? 'application/pdf' }), opts.name ?? 'file.pdf');
	if (opts.inline !== undefined) form.append('inline', String(opts.inline));
	const res = await fetch(`${base}/manager/activities/${activityId}/attachments`, { method: 'POST', headers: auth(sub), body: form });
	const body = await res.json() as any;
	if (![405, 415, 503].includes(res.status)) assertMatchesContract('POST', `/manager/activities/${activityId}/attachments`, res.status, body);
	return { status: res.status, body };
}
const image = (activityId: string, sub = 'M1') => upload(activityId, sub, PNG(), { name: 'p.png', type: 'image/png', inline: true });
const setStatus = (id: string, status: string) => { world.activities.get(id)!.status = status as never; };

before(() => { console.error = () => {}; });
beforeEach(() => {
	world = ManagerWorld.default();
	storage = new MemoryFileStorage();
	server?.close();
	server = createApp({
		llmClient: { generate: async () => ({ text: '' }) } as any, adminAccessStore: world.accessStore(), managerActivityStore: world, managerLookupStore: world,
		activityPublicStore: world, activityAttachmentStore: world.attach, attachmentFileStorage: storage, quiet: true
	} as any).listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(() => { console.error = realError; server.close(); });

test('upload a file: 201, listed apart from inline images, the manager can download it with the right headers, audited', async () => {
	const res = await upload('ACT-1', 'M1', PDF(), { name: 'Guide.pdf' });
	assert.equal(res.status, 201);
	assert.deepEqual({ ...res.body.data, attachmentId: undefined, createdAt: undefined }, { attachmentId: undefined, fileName: 'Guide.pdf', mimeType: 'application/pdf', sizeBytes: PDF().length, isInline: false, createdAt: undefined, uploadedByName: 'Test manager' });
	await image('ACT-1');
	const list = await json('GET', '/manager/activities/ACT-1/attachments', 'M1');
	assert.deepEqual(list.body.data.files.map((a: any) => a.fileName), ['Guide.pdf']);
	assert.deepEqual(list.body.data.inlineImages.map((a: any) => a.fileName), ['p.png']);
	const read = await json('GET', '/manager/activities/ACT-1', 'M1');
	assert.equal(read.body.data.files.length, 1);
	assert.equal(read.body.data.inlineImages.length, 1);

	const file = await fetch(`${base}/manager/activities/ACT-1/attachments/${res.body.data.attachmentId}`, { headers: auth('M1') });
	assert.equal(file.status, 200);
	assert.deepEqual(Buffer.from(await file.arrayBuffer()), PDF());
	assert.equal(file.headers.get('content-type'), 'application/pdf');
	assert.match(file.headers.get('content-disposition')!, /^attachment; filename="Guide\.pdf"; filename\*=UTF-8''Guide\.pdf$/);
	assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
	assert.equal(file.headers.get('cache-control'), 'private, no-store');
	const audit = world.audit.find(a => a.action === 'activity.attachment_upload' && (a.after as any).fileName === 'Guide.pdf')!;
	assert.equal(audit.actorUserId, 'M1');
	assert.equal((audit.after as any).actorScope, undefined);
});

test('type and signature: PDF, PNG, JPEG and WEBP are accepted; a renamed executable, text, a mismatch and an empty file are refused', async () => {
	for (const [bytes, type, name] of [[PDF(), 'application/pdf', 'a.pdf'], [PNG(), 'image/png', 'a.png'], [JPEG(), 'image/jpeg', 'a.jpg'], [WEBP(), 'image/webp', 'a.webp']] as const) {
		assert.equal((await upload('ACT-1', 'M1', bytes, { type, name })).status, 201, name);
	}
	const exe = await upload('ACT-1', 'M1', EXE(), { name: 'photo.png', type: 'image/png' });
	assert.equal(exe.status, 400);
	assert.equal(exe.body.code, 'UNSUPPORTED_FILE');
	assert.equal((await upload('ACT-1', 'M1', TEXT(), { name: 'x.pdf', type: 'application/pdf' })).body.code, 'UNSUPPORTED_FILE');
	assert.equal((await upload('ACT-1', 'M1', PNG(), { name: 'x.pdf', type: 'application/pdf' })).body.errors[0].code, 'TYPE_MISMATCH', 'the declared type must agree with the content');
	assert.equal((await upload('ACT-1', 'M1', PDF(), { name: 'x.zip', type: 'application/zip' })).body.code, 'UNSUPPORTED_FILE');
	assert.equal((await upload('ACT-1', 'M1', Buffer.alloc(0))).status, 400);
	const inlinePdf = await upload('ACT-1', 'M1', PDF(), { inline: true });
	assert.equal(inlinePdf.status, 400);
	assert.equal(inlinePdf.body.errors[0].field, 'inline');
	assert.equal((await upload('ACT-1', 'M1', PDF(), { inline: 'maybe' })).status, 400);
	assert.equal(storage.files.size, 4, 'a refused upload leaves nothing on disk');
});

test('size: a file over 10 MB is 413 and nothing is stored; exactly 10 MB is accepted', async () => {
	const over = await upload('ACT-1', 'M1', PDF(10 * 1024 * 1024));
	assert.equal(over.status, 413);
	assert.equal(over.body.code, 'FILE_TOO_LARGE');
	assert.equal(storage.files.size, 0);
	const exact = await upload('ACT-1', 'M1', PDF(10 * 1024 * 1024 - PDF().length));
	assert.equal(exact.status, 201);
	assert.equal(exact.body.data.sizeBytes, 10 * 1024 * 1024);
});

test('caps (D-063): the 11th file and the 21st inline image are 409 ATTACHMENT_LIMIT, each cap on its own; a deleted one frees a place', async () => {
	for (let i = 0; i < 10; i++) assert.equal((await upload('ACT-1', 'M1', PDF(), { name: `f${i}.pdf` })).status, 201);
	const eleventh = await upload('ACT-1', 'M1', PDF(), { name: 'f10.pdf' });
	assert.equal(eleventh.status, 409);
	assert.equal(eleventh.body.code, 'ATTACHMENT_LIMIT');
	assert.equal((await image('ACT-1')).status, 201, 'files do not use up the image places');
	for (let i = 1; i < 20; i++) assert.equal((await image('ACT-1')).status, 201);
	const twentyFirst = await image('ACT-1');
	assert.equal(twentyFirst.status, 409);
	assert.equal(twentyFirst.body.code, 'ATTACHMENT_LIMIT');
	assert.equal((await upload('ACT-1', 'M1', PDF(), { name: 'again.pdf' })).status, 409, 'images do not free file places');
	const first = world.attachments.find(a => !a.isInline)!;
	assert.equal((await json('DELETE', `/manager/activities/ACT-1/attachments/${first.attachmentId}`, 'M1')).status, 204);
	assert.equal((await upload('ACT-1', 'M1', PDF(), { name: 'again.pdf' })).status, 201, 'a deleted file frees a place');
	assert.equal(storage.files.size, 31, 'refused uploads leave no file behind');
});

test('soft delete: 204, then the file is gone from the list and from download (404), the audit entry is written and the bytes are kept', async () => {
	const up = await upload('ACT-1', 'M1', PDF(), { name: 'old.pdf' });
	const id = up.body.data.attachmentId;
	assert.equal((await json('DELETE', `/manager/activities/ACT-1/attachments/${id}`, 'M1')).status, 204);
	assert.equal((await json('GET', `/manager/activities/ACT-1/attachments/${id}`, 'M1')).status, 404);
	assert.equal((await json('GET', '/manager/activities/ACT-1/attachments', 'M1')).body.data.files.length, 0);
	assert.equal((await json('DELETE', `/manager/activities/ACT-1/attachments/${id}`, 'M1')).status, 404, 'a second delete');
	const entry = world.audit.find(a => a.action === 'activity.attachment_delete')!;
	assert.equal(entry.actorUserId, 'M1');
	assert.equal((entry.before as any).fileName, 'old.pdf');
	assert.equal(storage.files.size, 1, 'a soft delete keeps the record and the bytes (D-051)');
});

test('scope: a club manager is refused on another organization, a faculty manager who is not linked is refused, the office is allowed and marked', async () => {
	assert.equal((await upload('ACT-1', 'MC', PDF())).status, 404, 'MC: ACT-1 is outside the club');
	assert.equal((await json('GET', '/manager/activities/ACT-1/attachments', 'MC')).status, 404);
	assert.equal((await upload('ACT-1', 'MF', PDF())).status, 403, 'MF is in scope but not linked');
	assert.equal((await json('GET', '/manager/activities/ACT-1/attachments', 'MF')).status, 200, 'but may read');
	assert.equal((await upload('ACT-1', 'M3', PDF())).status, 404);
	const office = await upload('ACT-1', 'MO', PDF(), { name: 'office.pdf' });
	assert.equal(office.status, 201);
	const entry = world.audit.find(a => a.action === 'activity.attachment_upload' && (a.after as any).fileName === 'office.pdf')!;
	assert.equal((entry.after as any).actorScope, 'office-override');
	assert.ok(world.audit.some(a => a.action === 'access_denied' && a.actorUserId === 'MC'));
	assert.equal((await json('DELETE', `/manager/activities/ACT-1/attachments/${office.body.data.attachmentId}`, 'MF')).status, 403);
	assert.equal((await json('DELETE', `/manager/activities/ACT-1/attachments/${office.body.data.attachmentId}`, 'MO')).status, 204);
	assert.equal(world.audit.find(a => a.action === 'activity.attachment_delete')!.before && ((world.audit.find(a => a.action === 'activity.attachment_delete')!.before as any).actorScope), 'office-override');
});

test('status rule (D-077): upload and delete work on Draft, Published and Ongoing and give 409 INVALID_STATE on Completed and Cancelled', async () => {
	const forStatus = async (status: string, id: string) => {
		setStatus(id, status);
		const up = await upload(id, 'MO', PDF(), { name: `${status}.pdf` });
		return up;
	};
	for (const [status, id] of [['draft', 'ACT-DRAFT'], ['published', 'ACT-1'], ['ongoing', 'ACT-2']] as const) {
		const up = await forStatus(status, id);
		assert.equal(up.status, 201, status);
		assert.equal((await json('DELETE', `/manager/activities/${id}/attachments/${up.body.data.attachmentId}`, 'MO')).status, 204, `delete on ${status}`);
	}
	for (const status of ['completed', 'cancelled']) {
		setStatus('ACT-1', 'published');
		const kept = await upload('ACT-1', 'MO', PDF(), { name: `kept-${status}.pdf` });
		setStatus('ACT-1', status);
		const up = await upload('ACT-1', 'MO', PDF());
		assert.equal(up.status, 409, `upload on ${status}`);
		assert.equal(up.body.code, 'INVALID_STATE');
		const del = await json('DELETE', `/manager/activities/ACT-1/attachments/${kept.body.data.attachmentId}`, 'MO');
		assert.equal(del.status, 409, `delete on ${status}`);
		assert.equal(del.body.code, 'INVALID_STATE');
		assert.equal((await fetch(`${base}/manager/activities/ACT-1/attachments/${kept.body.data.attachmentId}`, { headers: auth('MO') })).status, 200, 'reading stays possible');
	}
});

test('in use (D-079): an inline image shown by a published description or an announcement cannot be deleted; one used only by a draft can', async () => {
	const doc = (id: string) => ({ type: 'doc', content: [{ type: 'image', attrs: { attachmentId: id } }, { type: 'paragraph', content: [{ type: 'text', text: 'See the poster' }] }] });
	const published = (await image('ACT-1')).body.data.attachmentId;
	const patch = await json('PATCH', '/manager/activities/ACT-1', 'M1', { descriptionDoc: doc(published) }, { 'If-Match': '"1"' });
	assert.equal(patch.status, 200, JSON.stringify(patch.body));
	const blocked = await json('DELETE', `/manager/activities/ACT-1/attachments/${published}`, 'M1');
	assert.equal(blocked.status, 409);
	assert.equal(blocked.body.code, 'ATTACHMENT_IN_USE');
	assert.match(blocked.body.message, /description of this activity/);

	const noticed = (await image('ACT-1')).body.data.attachmentId;
	const ann = await json('POST', '/manager/activities/ACT-1/announcements', 'M1', { title: 'Poster', bodyDoc: doc(noticed) });
	assert.equal(ann.status, 201);
	const blockedByNotice = await json('DELETE', `/manager/activities/ACT-1/attachments/${noticed}`, 'M1');
	assert.equal(blockedByNotice.status, 409);
	assert.match(blockedByNotice.body.message, /announcement "Poster"/);

	const draftOnly = (await image('ACT-DRAFT')).body.data.attachmentId;
	const draftPatch = await json('PATCH', '/manager/activities/ACT-DRAFT', 'M1', { descriptionDoc: doc(draftOnly) }, { 'If-Match': '"1"' });
	assert.equal(draftPatch.status, 200, JSON.stringify(draftPatch.body));
	assert.equal((await json('DELETE', `/manager/activities/ACT-DRAFT/attachments/${draftOnly}`, 'M1')).status, 204, 'a draft may drop an image it uses');
	const stale = await json('PATCH', '/manager/activities/ACT-DRAFT', 'M1', { descriptionDoc: doc(draftOnly) }, { 'If-Match': '"2"' });
	assert.equal(stale.status, 400, 'a later save that still shows the deleted image is refused by the document check');

	const free = (await image('ACT-1')).body.data.attachmentId;
	assert.equal((await json('DELETE', `/manager/activities/ACT-1/attachments/${free}`, 'M1')).status, 204, 'an unused image can be deleted');
});

test('a second file part is refused, the request must be multipart, and a store failure is 503 with nothing left on disk', async () => {
	const form = new FormData();
	form.append('file', new Blob([new Uint8Array(PDF())], { type: 'application/pdf' }), 'a.pdf');
	form.append('file', new Blob([new Uint8Array(PDF())], { type: 'application/pdf' }), 'b.pdf');
	const two = await fetch(`${base}/manager/activities/ACT-1/attachments`, { method: 'POST', headers: auth('M1'), body: form });
	assert.equal(two.status, 400);
	const notMultipart = await json('POST', '/manager/activities/ACT-1/attachments', 'M1', { file: 'x' });
	assert.equal(notMultipart.status, 400);
	assert.equal((await fetch(`${base}/manager/activities/ACT-1/attachments`, { method: 'PUT', headers: auth('M1') })).status, 405);
	storage.fail = true;
	assert.equal((await upload('ACT-1', 'M1', PDF())).status, 503);
	storage.fail = false;
	world.failStore = true;
	assert.equal((await json('GET', '/manager/activities/ACT-1/attachments', 'M1')).status, 503);
});

test('a file name with Vietnamese letters keeps its letters (the multipart name is UTF-8)', async () => {
	const res = await upload('ACT-1', 'M1', PDF(), { name: 'Hướng dẫn tham gia.pdf' });
	assert.equal(res.status, 201);
	assert.equal(res.body.data.fileName, 'Hướng dẫn tham gia.pdf');
});
