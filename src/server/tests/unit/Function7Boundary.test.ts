import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPreview, fingerprint, previewEtag } from '../../src/services/Function7PreviewService.ts';

const clock = new Date('2026-12-05T00:00:00Z');
const record = { import_id: 'preview', status: 'validated' as const, version: 2, expires_at: new Date(clock.getTime() + 1),
	rows: [], impact: {}, result: null };
test('preview distinguishes a missing revision, outdated revision, expired preview and cancellation', () => {
	assert.throws(() => checkPreview(record, undefined, clock), { status: 428 });
	assert.throws(() => checkPreview(record, '"preview:1"', clock), { status: 412 });
	assert.equal(checkPreview(record, previewEtag(record), clock), undefined);
	assert.throws(() => checkPreview(record, previewEtag(record), record.expires_at), { code: 'IMPORT_EXPIRED' });
	assert.throws(() => checkPreview({ ...record, status: 'cancelled' }, previewEtag(record), clock), { code: 'INVALID_STATE' });
});

test('only the identical consumed request returns the stored receipt, even after the preview TTL', () => {
	const request = fingerprint([['1'], '']);
	const confirmed = { ...record, status: 'confirmed' as const, result: { fingerprint: request, receipt: { saved: true } } };
	assert.deepEqual(checkPreview(confirmed, previewEtag(record), record.expires_at, request), { saved: true });
	assert.throws(() => checkPreview(confirmed, previewEtag(record), clock, fingerprint([['2'], ''])), { code: 'ALREADY_CONFIRMED' });
});
