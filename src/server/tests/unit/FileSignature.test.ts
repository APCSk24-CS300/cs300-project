import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contentDisposition, sniffMime } from '../../src/helper/fileSignature.ts';
import { EXE, JPEG, PDF, PNG, TEXT, WEBP } from '../helpers/fileBytes.ts';

test('the type comes from the first bytes: PDF, PNG, JPEG and WEBP', () => {
	assert.equal(sniffMime(PDF()), 'application/pdf');
	assert.equal(sniffMime(PNG()), 'image/png');
	assert.equal(sniffMime(JPEG()), 'image/jpeg');
	assert.equal(sniffMime(WEBP()), 'image/webp');
});

test('a renamed executable, plain text, an empty file and a truncated signature are refused', () => {
	assert.equal(sniffMime(EXE()), null);
	assert.equal(sniffMime(TEXT()), null);
	assert.equal(sniffMime(Buffer.alloc(0)), null);
	assert.equal(sniffMime(Buffer.from('%PDF')), null, 'the PDF marker is five bytes');
	assert.equal(sniffMime(Buffer.from([0x89, 0x50, 0x4e, 0x47])), null, 'half a PNG signature');
	assert.equal(sniffMime(Buffer.from([0xff, 0xd8])), null);
});

test('RIFF alone is not WEBP, and WEBP must follow the four size bytes', () => {
	assert.equal(sniffMime(Buffer.from('RIFF\u0000\u0000\u0000\u0000WAVEfmt ')), null, 'a WAV file');
	assert.equal(sniffMime(Buffer.from('RIFFWEBP')), null, 'WEBP in the wrong place');
	assert.equal(sniffMime(WEBP()), 'image/webp');
});

test('the signature wins over a PDF marker later in the file', () => {
	assert.equal(sniffMime(Buffer.concat([Buffer.from('MZ....'), PDF()])), null);
});

test('contentDisposition: a download with an ASCII fallback and the real name encoded', () => {
	assert.equal(contentDisposition('report.pdf'), `attachment; filename="report.pdf"; filename*=UTF-8''report.pdf`);
	const vi = contentDisposition('Hướng dẫn tham gia.pdf');
	assert.match(vi, /^attachment; filename="H__ng d_n tham gia\.pdf"; filename\*=UTF-8''H%C6%B0%E1%BB%9Bng/);
	const tricky = contentDisposition('a"b;c\\d\r\ne.pdf');
	assert.ok(!/[\r\n]/.test(tricky), 'no header injection');
	assert.match(tricky, /^attachment; filename="a_b_c_d__e\.pdf"/);
});
