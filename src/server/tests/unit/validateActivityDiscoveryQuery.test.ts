import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	DISCOVERY_DEFAULT_LIMIT,
	DISCOVERY_MAX_LIMIT,
	validateActivityDiscoveryQuery,
} from '../../src/helper/validateActivityDiscoveryQuery.ts';

test('returns empty filters and default paging for an empty query', () => {
	assert.deepEqual(validateActivityDiscoveryQuery({}), {
		ok: true,
		value: {},
		paging: { page: 1, limit: DISCOVERY_DEFAULT_LIMIT },
	});
});

test('accepts and trims all supported filters with valid paging bounds', () => {
	const result = validateActivityDiscoveryQuery({
		q: '  tinh nguyen  ',
		facultyId: 'FIT_2026-1',
		date: '2028-02-29',
		location: '  Linh Trung  ',
		topic: 'neither',
		scoreCriterionId: '123456789012345678',
		registrationStatus: 'upcoming',
		category: '  Volunteer ',
		semester: '2026-2027/1',
		page: '100000',
		limit: String(DISCOVERY_MAX_LIMIT),
	});

	assert.deepEqual(result, {
		ok: true,
		value: {
			q: 'tinh nguyen',
			facultyId: 'FIT_2026-1',
			date: '2028-02-29',
			location: 'Linh Trung',
			topic: ['neither'],
			scoreCriterionId: ['123456789012345678'],
			registrationStatus: ['upcoming'],
			category: 'Volunteer',
			semester: '2026-2027/1',
		},
		paging: { page: 100000, limit: DISCOVERY_MAX_LIMIT },
	});
});

test('normalizes repeated and comma-separated discovery filters', () => {
	assert.deepEqual(validateActivityDiscoveryQuery({ topic: ['a', 'b,a'] }), {
		ok: true,
		value: { topic: ['a', 'b'] },
		paging: { page: 1, limit: DISCOVERY_DEFAULT_LIMIT },
	});
});

test('enforces string length limits, whitespace-only rejection, and rejects arrays on scalar filters', () => {
	assert.equal(validateActivityDiscoveryQuery({ q: 'x'.repeat(100), location: 'y'.repeat(80) }).ok, true);

	const tooLong = validateActivityDiscoveryQuery({ q: 'x'.repeat(101), location: 'y'.repeat(81) });
	assert.equal(tooLong.ok, false);
	if (!tooLong.ok) {
		assert.deepEqual(tooLong.errors.map((e) => [e.field, e.code]), [
			['q', 'INVALID_FILTER'],
			['location', 'INVALID_FILTER'],
		]);
	}

	const blankAndArray = validateActivityDiscoveryQuery({ q: '   ', location: ['a', 'b'] });
	assert.equal(blankAndArray.ok, false);
	if (!blankAndArray.ok) {
		assert.deepEqual(blankAndArray.errors.map((e) => [e.field, e.code]), [
			['q', 'INVALID_FILTER'],
			['location', 'INVALID_FILTER'],
		]);
	}
});

test('validates calendar dates, enums, and identifier formats', () => {
	for (const badDate of ['2026-02-29', '2026-02-30', '2026-13-01', '10-12-2026']) {
		const res = validateActivityDiscoveryQuery({ date: badDate });
		assert.equal(res.ok, false, badDate);
		if (!res.ok) assert.equal(res.errors[0]?.code, 'INVALID_DATE');
	}

	for (const topic of ['a', 'b', 'neither']) {
		assert.equal(validateActivityDiscoveryQuery({ topic }).ok, true);
	}
	for (const badTopic of ['A', 'B', 'other']) {
		const res = validateActivityDiscoveryQuery({ topic: badTopic });
		assert.equal(res.ok, false, badTopic);
		if (!res.ok) assert.equal(res.errors[0]?.code, 'INVALID_TOPIC');
	}

	for (const registrationStatus of ['upcoming', 'open', 'full', 'closed']) {
		assert.equal(validateActivityDiscoveryQuery({ registrationStatus }).ok, true);
	}
	const badStatus = validateActivityDiscoveryQuery({ registrationStatus: 'active' });
	assert.equal(badStatus.ok, false);
	if (!badStatus.ok) assert.equal(badStatus.errors[0]?.code, 'INVALID_STATUS');

	for (const [field, bad] of [
		['facultyId', 'bad!'],
		['scoreCriterionId', '1'.repeat(19)],
		['scoreCriterionId', 'abc'],
		['scoreCriterionId', '-1'],
	] as const) {
		const res = validateActivityDiscoveryQuery({ [field]: bad });
		assert.equal(res.ok, false, `${field}=${bad}`);
		if (!res.ok) assert.deepEqual([res.errors[0]?.field, res.errors[0]?.code], [field, 'INVALID_ID']);
	}
});

test('validates paging bounds and accumulates multiple simultaneous errors', () => {
	assert.equal(validateActivityDiscoveryQuery({ page: '1', limit: '1' }).ok, true);

	for (const bad of [
		{ page: '0' },
		{ page: '-1' },
		{ page: '100001' },
		{ page: '1.5' },
		{ limit: '0' },
		{ limit: '51' },
		{ limit: 'abc' },
	]) {
		const res = validateActivityDiscoveryQuery(bad);
		assert.equal(res.ok, false, JSON.stringify(bad));
		if (!res.ok) assert.equal(res.errors[0]?.code, 'INVALID_PAGING');
	}

	const multi = validateActivityDiscoveryQuery({
		date: '2026-02-30',
		topic: 'invalid',
		facultyId: 'bad!',
		limit: '99',
	});
	assert.equal(multi.ok, false);
	if (!multi.ok) {
		assert.deepEqual(multi.errors.map((e) => e.field).sort(), ['date', 'facultyId', 'limit', 'topic']);
	}
});
