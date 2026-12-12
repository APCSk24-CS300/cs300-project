import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// Rich content (spec 007 D-046 to D-048): the description and the announcement message are Tiptap JSON documents. The server checks the
// whole document, stores the document and its plain-text copy together, and never keeps part of a refused one.
process.env.JWT_SECRET = 'manager-rich-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { ManagerWorld } = await import('../helpers/managerWorld.ts');
const { assertMatchesContract } = await import('../helpers/openapiContract.ts');

let world: InstanceType<typeof ManagerWorld>;
let server: Server, base: string;
const realError = console.error;
const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'manager-rich-test-secret')}` });

async function call(method: string, path: string, sub: string | null, body?: unknown, headers: Record<string, string> = {}) {
	const res = await fetch(base + path, {
		method, headers: { ...(sub ? auth(sub) : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body)
	});
	const json = await res.json() as any;
	if (![405, 415, 503].includes(res.status)) assertMatchesContract(method, path, res.status, json);
	return { status: res.status, body: json };
}
const DOC = (text: string, ...marks: object[]) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text, ...(marks.length ? { marks } : {}) }] }] });
const patch = (id: string, body: unknown) => call('PATCH', `/manager/activities/${id}`, 'M1', body, { 'If-Match': '"1"' });

before(() => { console.error = () => {}; });
beforeEach(() => {
	world = ManagerWorld.default();
	server?.close();
	server = createApp({ llmClient: { generate: async () => ({ text: '' }) } as any, adminAccessStore: world.accessStore(), managerActivityStore: world, managerLookupStore: world, activityPublicStore: world, quiet: true } as any).listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(() => { console.error = realError; server.close(); });

test('create with a document: both forms are stored and returned, the plain text is written by the server', async () => {
	const doc = { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Agenda' }] }, { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Welcome', marks: [{ type: 'bold' }] }] }] }] }] };
	const res = await call('POST', '/manager/activities', 'M1', { title: 'Rich', organizationId: '1', descriptionDoc: doc });
	assert.equal(res.status, 201);
	assert.deepEqual(res.body.data.descriptionDoc, doc);
	assert.equal(res.body.data.description, 'Agenda\nWelcome');
	const read = await call('GET', `/manager/activities/${res.body.data.activityId}`, 'M1');
	assert.deepEqual(read.body.data.descriptionDoc, doc);
});

test('a plain description alone is stored as paragraphs, and an old plain-text activity reads as a document', async () => {
	const res = await call('POST', '/manager/activities', 'M1', { title: 'Plain', organizationId: '1', description: 'Line one\nLine two' });
	assert.equal(res.status, 201);
	assert.equal(res.body.data.descriptionDoc.content.length, 2);
	assert.equal(res.body.data.description, 'Line one\nLine two');
	const seeded = await call('GET', '/manager/activities/ACT-1', 'M1');
	assert.equal(seeded.body.data.descriptionDoc.content[0].content[0].text, 'Open day');
});

test('both forms at once, or a refused document, give 400 with the path and store nothing', async () => {
	const both = await call('POST', '/manager/activities', 'M1', { title: 'x', organizationId: '1', description: 'a', descriptionDoc: DOC('a') });
	assert.equal(both.status, 400);
	assert.equal(both.body.errors[0].field, 'descriptionDoc');
	const before = world.activities.size;
	const cases: [string, object, string][] = [
		['a code block', { type: 'doc', content: [{ type: 'codeBlock', content: [{ type: 'text', text: 'x' }] }] }, 'descriptionDoc.content[0].type'],
		['an http link', DOC('x', { type: 'link', attrs: { href: 'http://example.com' } }), 'descriptionDoc.content[0].content[0].marks[0].attrs.href'],
		['a javascript link', DOC('x', { type: 'link', attrs: { href: 'javascript:alert(1)' } }), 'descriptionDoc.content[0].content[0].marks[0].attrs.href'],
		['a code mark', DOC('x', { type: 'code' }), 'descriptionDoc.content[0].content[0].marks[0].type'],
		['a free colour value', DOC('x', { type: 'textColor', attrs: { color: '#ff0000' } }), 'descriptionDoc.content[0].content[0].marks[0].attrs.color'],
		['an image of no attachment', { type: 'doc', content: [{ type: 'image', attrs: { attachmentId: '5' } }] }, 'descriptionDoc.content[0].attrs.attachmentId'],
		['a heading level 4', { type: 'doc', content: [{ type: 'heading', attrs: { level: 4 }, content: [{ type: 'text', text: 'x' }] }] }, 'descriptionDoc.content[0].attrs.level']
	];
	for (const [name, descriptionDoc, field] of cases) {
		const res = await call('POST', '/manager/activities', 'M1', { title: 'x', organizationId: '1', descriptionDoc });
		assert.equal(res.status, 400, name);
		assert.equal(res.body.code, 'VALIDATION_FAILED', name);
		assert.ok(res.body.errors.some((e: any) => e.field === field), `${name}: ${JSON.stringify(res.body.errors)}`);
	}
	assert.equal(world.activities.size, before, 'nothing was stored');
});

test('update: a new document replaces the old one and the plain text; a refused one leaves the activity unchanged', async () => {
	const ok = await patch('ACT-1', { descriptionDoc: DOC('New text', { type: 'italic' }) });
	assert.equal(ok.status, 200);
	assert.equal(ok.body.data.description, 'New text');
	const bad = await call('PATCH', '/manager/activities/ACT-1', 'M1', { descriptionDoc: { type: 'doc', content: [{ type: 'table' }] } }, { 'If-Match': '"2"' });
	assert.equal(bad.status, 400);
	const again = await call('GET', '/manager/activities/ACT-1', 'M1');
	assert.equal(again.body.data.description, 'New text');
	assert.equal(again.body.data.version, 2);
	const plain = await call('PATCH', '/manager/activities/ACT-1', 'M1', { description: 'Plain again' }, { 'If-Match': '"2"' });
	assert.equal(plain.body.data.descriptionDoc.content[0].content[0].text, 'Plain again');
});

test('an image is accepted only when it is an inline image of this activity', async () => {
	const withImage = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Poster below' }] }, { type: 'image', attrs: { attachmentId: '42', alt: 'Poster' } }] };
	assert.equal((await patch('ACT-1', { descriptionDoc: withImage })).status, 400, 'unknown attachment');
	world.inlineImages.set('ACT-1', new Set(['42']));
	assert.equal((await patch('ACT-1', { descriptionDoc: withImage })).status, 200);
	world.inlineImages.set('ACT-2', new Set(['99']));
	const other = await call('PATCH', '/manager/activities/ACT-2', 'M1', { descriptionDoc: withImage }, { 'If-Match': '"1"' });
	assert.equal(other.status, 400, "another activity's attachment");
});

test('a published activity must keep a description: a blank document is refused (publish uses the plain text)', async () => {
	const res = await patch('ACT-1', { descriptionDoc: { type: 'doc', content: [{ type: 'paragraph' }] } });
	assert.equal(res.status, 400);
	assert.ok(res.body.errors.some((e: any) => e.field === 'description'));
});

test('announcements: a document is stored with its plain text; the student read returns the documents; both forms or a bad document are refused', async () => {
	const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bring your ' }, { type: 'text', text: 'student card', marks: [{ type: 'bold' }] }] }] };
	const res = await call('POST', '/manager/activities/ACT-1/announcements', 'M1', { title: 'Reminder', bodyDoc: doc });
	assert.equal(res.status, 201);
	assert.equal(res.body.data.announcement.message, 'Bring your student card');
	assert.deepEqual(res.body.data.announcement.bodyDoc, doc);
	const plain = await call('POST', '/manager/activities/ACT-1/announcements', 'M1', { title: 'Plain', message: 'Hello' });
	assert.equal(plain.body.data.announcement.bodyDoc.content[0].content[0].text, 'Hello');
	const both = await call('POST', '/manager/activities/ACT-1/announcements', 'M1', { title: 'x', message: 'a', bodyDoc: doc });
	assert.equal(both.status, 400);
	const bad = await call('POST', '/manager/activities/ACT-1/announcements', 'M1', { title: 'x', bodyDoc: { type: 'doc', content: [{ type: 'codeBlock' }] } });
	assert.equal(bad.status, 400);
	assert.equal(bad.body.errors[0].field, 'bodyDoc.content[0].type');
	const blank = await call('POST', '/manager/activities/ACT-1/announcements', 'M1', { title: 'x', bodyDoc: { type: 'doc', content: [{ type: 'paragraph' }] } });
	assert.equal(blank.status, 400);
	assert.equal(blank.body.errors[0].field, 'bodyDoc');
	assert.equal(world.announcements.length, 2);
	assert.ok(world.notifications.every(n => !n.message.includes('{') && !n.message.includes('"type"')), 'notices carry text, never the document');

	const student = await call('GET', '/activities/ACT-1', 'S1');
	assert.equal(student.status, 200);
	assert.equal(student.body.data.descriptionDoc.content[0].content[0].text, 'Open day');
	assert.deepEqual(student.body.data.announcements.find((a: any) => a.title === 'Reminder').bodyDoc, doc);
});

test('a document over 100 KB is refused', async () => {
	const big = { type: 'doc', content: Array.from({ length: 25 }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(5000) }] })) };
	const res = await call('POST', '/manager/activities', 'M1', { title: 'Big', organizationId: '1', descriptionDoc: big });
	assert.equal(res.status, 400);
	assert.equal(res.body.errors[0].code, 'TOO_LARGE');
});

test('the widened allowlist (D-091, D-092): underline, strike, a palette colour, heading 1 and a rule are stored unchanged', async () => {
	const doc = { type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Top' }] }, { type: 'horizontalRule' }, { type: 'paragraph', content: [{ type: 'text', text: 'styled', marks: [{ type: 'underline' }, { type: 'strike' }, { type: 'textColor', attrs: { color: 'teal' } }] }] }] };
	const res = await call('POST', '/manager/activities', 'M1', { title: 'Styled', organizationId: '1', descriptionDoc: doc });
	assert.equal(res.status, 201, JSON.stringify(res.body));
	assert.deepEqual(res.body.data.descriptionDoc, doc);
	assert.equal(res.body.data.description, ['Top', 'styled'].join(String.fromCharCode(10)));
});

test('text alignment (D-096): an aligned paragraph is stored unchanged; an unknown alignment refuses the whole document', async () => {
	const aligned = { type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: 'justify' }, content: [{ type: 'text', text: 'Aligned' }] }] };
	const ok = await call('POST', '/manager/activities', 'M1', { title: 'Aligned', organizationId: '1', descriptionDoc: aligned });
	assert.equal(ok.status, 201, JSON.stringify(ok.body));
	assert.deepEqual(ok.body.data.descriptionDoc, aligned);
	const refused = await call('POST', '/manager/activities', 'M1', { title: 'Refused', organizationId: '1', descriptionDoc: { type: 'doc', content: [aligned.content[0], { type: 'paragraph', attrs: { textAlign: 'end' } }] } });
	assert.equal(refused.status, 400);
	assert.equal(refused.body.errors[0].field, 'descriptionDoc.content[1].attrs.textAlign');
});

test('image alignment (D-097): justify is refused on an image and nothing is stored', async () => {
	const res = await call('POST', '/manager/activities', 'M1', { title: 'Picture', organizationId: '1', descriptionDoc: { type: 'doc', content: [{ type: 'image', attrs: { attachmentId: '12', textAlign: 'justify' } }] } });
	assert.equal(res.status, 400);
	assert.ok(res.body.errors.some((e: { field: string }) => e.field === 'descriptionDoc.content[0].attrs.textAlign'), JSON.stringify(res.body));
});
