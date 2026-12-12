import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ok, fail, withEtag, pageParams, paged, parseIfMatch } from '../../src/helper/adminResponses.ts';

function fakeRes() {
	const res: any = { statusCode: 200, headers: {} as Record<string, string>, body: undefined as unknown };
	res.status = (s: number) => { res.statusCode = s; return res; };
	res.set = (k: string, v: string) => { res.headers[k] = v; return res; };
	res.json = (b: unknown) => { res.body = b; return res; };
	return res;
}

test('ok sends the success envelope', () => {
	const res = fakeRes();
	ok(res, { id: '1' }, 201);
	assert.equal(res.statusCode, 201);
	assert.deepEqual(res.body, { success: true, data: { id: '1' } });
});

test('fail sends ErrorResponse and WWW-Authenticate on 401 only', () => {
	const a = fakeRes();
	fail(a, 401, 'UNAUTHENTICATED', 'Sign in');
	assert.deepEqual(a.body, { success: false, code: 'UNAUTHENTICATED', message: 'Sign in' });
	assert.equal(a.headers['WWW-Authenticate'], 'Bearer realm="api"');
	const b = fakeRes();
	fail(b, 400, 'VALIDATION_FAILED', 'Bad', [{ field: 'email', message: 'Required' }]);
	assert.deepEqual((b.body as any).errors, [{ field: 'email', message: 'Required' }]);
	assert.equal(b.headers['WWW-Authenticate'], undefined);
});

test('withEtag quotes the version', () => {
	const res = fakeRes();
	withEtag(res, 4);
	assert.equal(res.headers['ETag'], '"4"');
});

test('pageParams applies the contract defaults and limits', () => {
	assert.deepEqual(pageParams({}), { page: 1, limit: 10 });
	assert.deepEqual(pageParams({ page: '3', limit: '100' }), { page: 3, limit: 100 });
	for (const q of [{ page: '0' }, { limit: '101' }, { limit: 'abc' }, { page: '-1' }, { page: '1.5' }]) {
		assert.ok('errors' in pageParams(q), JSON.stringify(q));
	}
});

test('paged builds the Pagination object and at least one page', () => {
	assert.deepEqual(paged([1, 2], 2, 2, 5).pagination, { page: 2, limit: 2, totalItems: 5, totalPages: 3 });
	assert.equal(paged([], 1, 10, 0).pagination.totalPages, 1);
});

test('parseIfMatch is the hub helper', () => {
	assert.equal(parseIfMatch('"3"'), 3);
	assert.equal(parseIfMatch(undefined), null);
	assert.equal(parseIfMatch('abc'), 'invalid');
});
