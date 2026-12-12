import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { imageIdsIn, isHttpsUrl, textToDoc, toPlainText, validateRichDocument } from '../../src/helper/richDocument.ts';

// The same vectors are run against the mock in the client (C/src/mocks/utils/rich-document.test.ts), so server and mock accept and refuse alike.
const file = JSON.parse(readFileSync(new URL('../../../specs/007-activity-management/samples/rich-doc-cases.json', import.meta.url), 'utf8')) as {
	cases: { name: string, valid: boolean, doc: unknown, imageIds?: string[], plainText?: string, firstPath?: string }[]
};

for (const c of file.cases) {
	test(`${c.valid ? 'accepts' : 'refuses'}: ${c.name}`, () => {
		const out = validateRichDocument(c.doc, { imageIds: new Set(c.imageIds ?? []) });
		if (c.valid) {
			assert.equal(out.ok, true, out.ok ? '' : JSON.stringify(out.issues));
			if (out.ok && c.plainText !== undefined) assert.equal(out.plainText, c.plainText);
		} else {
			assert.equal(out.ok, false, 'must be refused');
			if (!out.ok) assert.equal(out.issues[0]!.path, c.firstPath);
		}
	});
}

test('a refused document reports at most ten issues and the input is not changed', () => {
	const doc = { type: 'doc', content: Array.from({ length: 30 }, () => ({ type: 'codeBlock' })) };
	const before = JSON.stringify(doc);
	const out = validateRichDocument(doc);
	assert.equal(out.ok, false);
	if (!out.ok) assert.equal(out.issues.length, 10);
	assert.equal(JSON.stringify(doc), before);
});

test('without a list of inline images, every image is refused (a new activity has none)', () => {
	const out = validateRichDocument({ type: 'doc', content: [{ type: 'image', attrs: { attachmentId: '5' } }] });
	assert.equal(out.ok, false);
});

test('text to document and back: one paragraph per line, blank lines kept', () => {
	const doc = textToDoc('First line\n\nThird line');
	assert.equal(doc.content.length, 3);
	assert.deepEqual(doc.content[1], { type: 'paragraph' });
	assert.equal(toPlainText(doc), 'First line\n\nThird line');
	assert.equal(validateRichDocument(doc).ok, true);
	assert.equal(textToDoc('a\r\nb').content.length, 2);
	assert.equal(toPlainText(textToDoc('   ')), '');
});

test('imageIdsIn finds images at any depth', () => {
	const doc = { type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'image', attrs: { attachmentId: '7' } }] }] }, { type: 'image', attrs: { attachmentId: '8' } }] };
	assert.deepEqual(imageIdsIn(doc as never).sort(), ['7', '8']);
	assert.deepEqual(imageIdsIn(null), []);
});

test('isHttpsUrl accepts https only', () => {
	assert.equal(isHttpsUrl('https://example.com'), true);
	for (const bad of ['http://example.com', 'HTTP://example.com', 'javascript:alert(1)', 'data:text/html,x', '//example.com', '/x', 'ftp://example.com', '', 'https://', 'https://a b.com', 5, null]) {
		assert.equal(isHttpsUrl(bad), false, String(bad));
	}
});
