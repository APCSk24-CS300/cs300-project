import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
	allowedTransitions, canTransition, computeCancellationDeadline, nextConsecutiveSemester, parseActivityDate, publishReadiness, validateDraft
} from '../../src/helper/activityRules.ts';
import type { ActivityStatus } from '../../src/types/ManagerActivity.ts';

// The cases live in specs/007-activity-management/samples/rule-cases.json and are shared with the client suites (D-021).
const SAMPLES = new URL('../../../specs/007-activity-management/samples/', import.meta.url);
const fixtures = JSON.parse(readFileSync(new URL('rule-cases.json', SAMPLES), 'utf8'));
const csv = readFileSync(new URL('import-vectors.csv', SAMPLES), 'utf8');

type Json = Record<string, any>;
const ctx = { semesters: fixtures.semesters.map((s: Json) => ({ id: s.id, startsAt: s.startsAt })) };

/** A case applies `patch` on top of `base`; a null value removes the field. */
function build(patch: Json): Json {
	const merged: Json = { ...fixtures.base, ...patch };
	for (const [k, v] of Object.entries(patch)) if (v === null && k !== 'secondSemesterId') delete merged[k];
	return merged;
}
const summary = (errors: { field: string, code: string }[]) => errors.map(e => `${e.field}:${e.code}`).sort();

test('fixtures: the shared files are present and well formed (T013a)', () => {
	const ids = fixtures.draftCases.map((c: Json) => c.id);
	assert.equal(new Set(ids).size, ids.length, 'draftCases ids must be unique');
	const lines = csv.replace(/^﻿/, '').split(/\r?\n/).filter((l: string) => l.trim() !== '');
	assert.equal(lines[0].split(',').length, 20, 'the vectors file has the 20 documented columns');
	assert.equal(lines.length - 1, fixtures.importVectors.expectations.length, 'one data row per expectation');
});

test('validateDraft follows every draftCase of the shared fixture', () => {
	for (const c of fixtures.draftCases) {
		const errors = validateDraft(build(c.patch), ctx);
		if (c.expect.valid) assert.deepEqual(summary(errors), [], c.id);
		else assert.deepEqual(summary(errors), summary(c.expect.errors), c.id);
	}
});

test('publishReadiness follows every publishCase of the shared fixture', () => {
	for (const c of fixtures.publishCases) {
		const errors = publishReadiness(build(c.patch), ctx);
		if (c.expect.publishable) assert.deepEqual(summary(errors), [], c.id);
		else assert.deepEqual(summary(errors), summary(c.expect.errors), c.id);
	}
});

test('a draft with only a title is saveable but not publishable, and lists what is missing', () => {
	assert.deepEqual(validateDraft({ title: 'Only a title' }, ctx), []);
	const missing = summary(publishReadiness({ title: 'Only a title' }, ctx));
	for (const field of ['description', 'categoryId', 'semesterId', 'scoringSemesterId', 'registrationOpensAt', 'registrationClosesAt', 'sessions']) {
		assert.ok(missing.includes(`${field}:REQUIRED`), field);
	}
});

test('the cancellation deadline cannot be set: it is an unknown field', () => {
	const errors = validateDraft({ ...build({}), cancellationDeadline: '2026-12-01T00:00:00Z' }, ctx);
	assert.deepEqual(summary(errors), ['cancellationDeadline:INVALID_VALUE']);
});

test('transitions follow BR-ACT-06 for every transitionCase, and terminal states have none', () => {
	for (const c of fixtures.transitionCases) {
		assert.equal(canTransition(c.from as ActivityStatus, c.to as ActivityStatus), c.allowed, `${c.from} -> ${c.to}`);
	}
	assert.deepEqual(allowedTransitions('completed'), []);
	assert.deepEqual(allowedTransitions('cancelled'), []);
	assert.deepEqual(allowedTransitions('draft'), ['published', 'cancelled']);
});

test('the cancellation deadline is 72 hours before the earliest start, recalculated on a start-only change', () => {
	for (const c of fixtures.deadlineCases) {
		const got = computeCancellationDeadline(c.sessions);
		if (c.expect === null) assert.equal(got, null, c.id);
		else assert.equal(Date.parse(got as string), Date.parse(c.expect), c.id);
	}
});

test('the deadline is never after the end of the activity', () => {
	// a very short lead: start in 1 hour from the end of a 1-hour session; 72 hours before the start is earlier than the end anyway
	const d = computeCancellationDeadline([{ startsAt: '2026-12-15T09:00:00+07:00', endsAt: '2026-12-15T10:00:00+07:00' }]);
	assert.ok(Date.parse(d as string) <= Date.parse('2026-12-15T10:00:00+07:00'));
});

test('consecutive semesters follow the start dates, not the ids', () => {
	assert.equal(nextConsecutiveSemester(ctx.semesters, '20261')?.id, '20262');
	assert.equal(nextConsecutiveSemester(ctx.semesters, '20263'), null);
	assert.equal(nextConsecutiveSemester(ctx.semesters, 'missing'), null);
});

test('parseActivityDate reads typed dates as Vietnam time and keeps ISO offsets', () => {
	assert.equal(parseActivityDate('2026-12-01 08:00'), '2026-12-01T01:00:00.000Z');
	assert.equal(parseActivityDate('2026-12-01T08:00:00+07:00'), '2026-12-01T01:00:00.000Z');
	assert.equal(parseActivityDate('2026-12-01'), '2026-11-30T17:00:00.000Z');
	assert.equal(parseActivityDate('tomorrow'), null);
	assert.equal(parseActivityDate(42), null);
});
