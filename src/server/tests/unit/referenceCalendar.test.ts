import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	calendarFor, calendarWarnings, nextCalendarCode, nextYearCode, nextYearDay, resolveScoringTerm, termsAt,
	validateCalendarTerms, vnDay
} from '../../src/services/referenceCalendar.ts';
import type { CalendarTerm, ResolutionData, TermCode } from '../../src/services/referenceCalendar.ts';

// The real calendars of migration 050 (Sổ tay sinh viên 2024 and 2025-2026, CV 821/KHTN-ĐT, CTĐA plan 2026-2027).
const t = (code: TermCode, order: number, startDate: string, endDate: string | null, confirmed = true): CalendarTerm => ({
	code, order, type: code === 'HE' ? 'summer' : 'regular', startDate, endDate, endDateConfirmed: confirmed, conductEvaluated: code !== 'HE'
});
const CALENDARS: Record<string, { year: string, active: boolean, terms: CalendarTerm[] }> = {
	DT_2425: { year: '2024-2025', active: true, terms: [t('HK1', 1, '2024-09-16', '2025-01-26'), t('HK2', 2, '2025-02-24', '2025-07-13'), t('HE', 3, '2025-07-14', '2025-08-31')] },
	DA_2425: { year: '2024-2025', active: true, terms: [t('HK1', 1, '2024-09-16', '2024-12-29'), t('HK2', 2, '2024-12-30', '2025-04-27'), t('HK3', 3, '2025-05-05', '2025-08-10'), t('HE', 4, '2025-07-14', '2025-08-31')] },
	DT_2526: { year: '2025-2026', active: true, terms: [t('HK1', 1, '2025-09-22', '2026-02-08'), t('HK2', 2, '2026-03-02', '2026-07-19'), t('HE', 3, '2026-07-20', '2026-09-06')] },
	DA_2526: { year: '2025-2026', active: true, terms: [t('HK1', 1, '2025-09-22', '2026-01-04'), t('HK2', 2, '2026-01-12', '2026-05-10'), t('HK3', 3, '2026-05-18', '2026-08-23')] },
	DA_CNTT_2526: { year: '2025-2026', active: false, terms: [] },
	DT_2627: { year: '2026-2027', active: true, terms: [t('HK1', 1, '2026-09-14', '2027-01-31'), t('HK2', 2, '2027-02-22', '2027-07-11'), t('HE', 3, '2027-07-12', '2027-09-05')] },
	DA_2627: { year: '2026-2027', active: true, terms: [t('HK1', 1, '2026-09-14', '2027-01-03'), t('HK2', 2, '2027-01-11', '2027-05-09'), t('HK3', 3, '2027-05-17', '2027-08-22')] },
	DA_CNTT_2627: { year: '2026-2027', active: true, terms: [t('HK1', 1, '2026-08-31', '2027-01-03', false), t('HK2', 2, '2027-01-04', '2027-05-09', false), t('HK3', 3, '2027-05-10', null, false)] }
};
const YEARS = [
	{ code: '2024-2025', startDate: '2024-09-01', endDate: '2025-08-31' },
	{ code: '2025-2026', startDate: '2025-09-04', endDate: '2026-09-06' },
	{ code: '2026-2027', startDate: '2026-08-17', endDate: '2027-09-05' }
];
const IT = 'SEED-FAC-IT', MCS = 'SEED-FAC-MCS';
function data(overrides: Partial<Record<string, CalendarTerm[]>> = {}): ResolutionData {
	const suffix = { '2024-2025': '2425', '2025-2026': '2526', '2026-2027': '2627' } as const;
	const mappings = [];
	for (const year of YEARS) {
		const s = suffix[year.code as keyof typeof suffix];
		for (const p of ['DT', 'TN']) mappings.push({ programId: p, academicYearCode: year.code, facultyId: null, calendarId: `DT_${s}` });
		for (const p of ['CLC', 'TT', 'TCTA']) mappings.push({ programId: p, academicYearCode: year.code, facultyId: null, calendarId: `DA_${s}` });
		if (year.code !== '2024-2025') for (const p of ['CLC', 'TT', 'TCTA', 'VP']) mappings.push({ programId: p, academicYearCode: year.code, facultyId: IT, calendarId: `DA_CNTT_${s}` });
	}
	return {
		years: YEARS,
		calendars: Object.entries(CALENDARS).map(([code, c]) => ({ calendarId: code, code, academicYearCode: c.year, isActive: c.active, terms: overrides[code] ?? c.terms })),
		mappings
	};
}
const dt = { programId: 'DT', facultyId: MCS }, nonIt = { programId: 'TT', facultyId: MCS }, it = { programId: 'TT', facultyId: IT };
const label = (r: ReturnType<typeof resolveScoringTerm>) => r.term ? `${r.term.term.code} ${r.term.calendar.academicYearCode}` : `null:${r.reason}`;

test('resolveScoringTerm follows each student calendar: regular terms only, no guess in gaps or with unknown ends', () => {
	const d = data();
	const table: [string, string, string, string][] = [
		// day,        DT student,              non-IT (TT, other faculty), IT (TT, Khoa CNTT)
		['2025-07-20', 'null:OUTSIDE_TERMS', 'HK3 2024-2025', 'HK3 2024-2025'], // IT: no Khoa CNTT row in 2024-2025 → generic DA_2425
		['2026-05-12', 'HK2 2025-2026', 'null:OUTSIDE_TERMS', 'null:NO_CALENDAR'], // non-IT: gap; IT: inactive DA_CNTT_2526, no fallback
		['2026-08-20', 'null:OUTSIDE_TERMS', 'HK3 2025-2026', 'null:OUTSIDE_TERMS'],
		['2026-09-02', 'null:OUTSIDE_TERMS', 'null:OUTSIDE_TERMS', 'HK1 2026-2027'],
		['2027-02-10', 'null:OUTSIDE_TERMS', 'HK2 2026-2027', 'HK2 2026-2027'], // DT: Tết gap
		['2027-07-20', 'null:OUTSIDE_TERMS', 'HK3 2026-2027', 'null:END_DATE_UNKNOWN'] // IT: HK3 end date still unknown
	];
	for (const [day, a, b, c] of table) {
		assert.deepEqual([label(resolveScoringTerm(d, day, dt)), label(resolveScoringTerm(d, day, nonIt)), label(resolveScoringTerm(d, day, it))], [a, b, c], day);
	}
	// Once the administrator fills the HK3 end date, the IT student gets HK3 before it and nothing after it.
	const filled = data({ DA_CNTT_2627: [t('HK1', 1, '2026-08-31', '2027-01-03'), t('HK2', 2, '2027-01-04', '2027-05-09'), t('HK3', 3, '2027-05-10', '2027-08-15')] });
	assert.equal(label(resolveScoringTerm(filled, '2027-07-20', it)), 'HK3 2026-2027');
	assert.equal(label(resolveScoringTerm(filled, '2027-08-20', it)), 'null:OUTSIDE_TERMS');
});

test('termsAt lists every term containing the day, summer included and across academic years', () => {
	const d = data();
	assert.deepEqual(termsAt(d, '2026-08-20', dt).map(x => `${x.calendar.code}/${x.term.code}`), ['DT_2526/HE']);
	assert.deepEqual(termsAt(d, '2025-07-20', nonIt).map(x => `${x.calendar.code}/${x.term.code}`), ['DA_2425/HK3', 'DA_2425/HE']);
	assert.deepEqual(termsAt(d, '2026-09-02', it).map(x => `${x.calendar.code}/${x.term.code}`), ['DA_CNTT_2627/HK1']);
});

test('calendarFor: faculty row first, generic row otherwise, inactive faculty row resolves to null', () => {
	const d = data();
	assert.equal(calendarFor(d, 'TT', IT, '2026-2027')?.code, 'DA_CNTT_2627');
	assert.equal(calendarFor(d, 'TT', MCS, '2026-2027')?.code, 'DA_2627');
	assert.equal(calendarFor(d, 'TT', null, '2026-2027')?.code, 'DA_2627');
	assert.equal(calendarFor(d, 'TT', IT, '2025-2026'), null);
	assert.equal(calendarFor(d, 'TT', IT, '2024-2025')?.code, 'DA_2425');
	assert.equal(calendarFor(d, 'VP', MCS, '2026-2027'), null, 'VP is offered by Khoa CNTT only');
	assert.equal(calendarFor(d, 'LK', IT, '2026-2027'), null, 'LK has no mapping yet');
	assert.equal(label(resolveScoringTerm(d, '2026-10-01', { programId: 'LK', facultyId: IT })), 'null:NO_CALENDAR');
	assert.equal(label(resolveScoringTerm(d, '2026-10-01', { programId: null, facultyId: IT })), 'null:NO_PROGRAM');
});

test('Vietnam day boundaries decide the term', () => {
	// 2027-01-31 23:30 in Vietnam is still HK1 of DT_2627; 30 minutes later it is the Tết gap.
	assert.equal(vnDay(new Date('2027-01-31T16:30:00Z')), '2027-01-31');
	assert.equal(vnDay(new Date('2027-01-31T17:00:00Z')), '2027-02-01');
	const d = data();
	assert.equal(label(resolveScoringTerm(d, vnDay(new Date('2027-01-31T16:30:00Z')), dt)), 'HK1 2026-2027');
	assert.equal(label(resolveScoringTerm(d, vnDay(new Date('2027-01-31T17:00:00Z')), dt)), 'null:OUTSIDE_TERMS');
});

test('validateCalendarTerms: regular overlap and too many terms are rejected, summer over HK3 and no summer are fine', () => {
	const year = YEARS[0];
	assert.deepEqual(validateCalendarTerms(CALENDARS.DA_2425.terms, year), [], 'DA_2425: HE over HK3');
	assert.deepEqual(validateCalendarTerms(CALENDARS.DA_2627.terms, YEARS[2]), [], 'DA_2627 has no summer term');
	assert.deepEqual(validateCalendarTerms(CALENDARS.DA_CNTT_2627.terms, YEARS[2]), [], 'unconfirmed and missing end dates are allowed');
	const codes = (terms: CalendarTerm[], y = year) => validateCalendarTerms(terms, y).map(e => e.code);
	assert.deepEqual(codes([t('HK1', 1, '2024-09-16', '2025-01-26'), t('HK2', 2, '2025-01-20', '2025-07-13')]), ['TERM_OVERLAP']);
	assert.ok(codes([t('HK1', 1, '2024-09-16', '2024-10-01'), t('HK2', 2, '2024-10-02', '2024-11-01'), t('HK3', 3, '2024-11-02', '2024-12-01'),
		{ ...t('HK3', 4, '2024-12-02', '2024-12-30') }]).includes('TOO_MANY_REGULAR_TERMS'));
	assert.ok(codes([t('HE', 1, '2025-07-01', '2025-07-10'), t('HE', 2, '2025-07-11', '2025-07-20')]).includes('TOO_MANY_SUMMER_TERMS'));
	assert.deepEqual(codes([t('HK1', 1, '2025-08-01', '2025-09-30')]), ['TERM_OUTSIDE_YEAR']);
	assert.deepEqual(codes([{ ...t('HK1', 1, '2024-09-16', null), endDateConfirmed: true }]), ['END_DATE_REQUIRED']);
	assert.deepEqual(codes([t('HK1', 1, '2024-10-01', '2024-09-20')]), ['INVALID_RANGE']);
	assert.deepEqual(codes([{ ...t('HE', 1, '2025-07-14', '2025-08-31'), conductEvaluated: true }]), ['INVALID_VALUE']);
	// Overlap across calendars and across academic years is never checked: DT_2526 HE runs into 2026-2027.
	assert.deepEqual(validateCalendarTerms(CALENDARS.DT_2526.terms, YEARS[1]), []);
});

test('calendarWarnings: gaps (Tết), no regular term, unconfirmed and missing end dates', () => {
	assert.deepEqual(calendarWarnings(CALENDARS.DT_2627.terms).map(w => `${w.code}:${w.from}:${w.to}`), ['TERM_GAP:2027-02-01:2027-02-21']);
	assert.deepEqual(calendarWarnings(CALENDARS.DA_CNTT_2627.terms).map(w => `${w.code}:${w.termCode}`),
		['END_DATE_UNCONFIRMED:HK1', 'END_DATE_UNCONFIRMED:HK2', 'END_DATE_MISSING:HK3']);
	assert.deepEqual(calendarWarnings([]).map(w => w.code), ['NO_REGULAR_TERM']);
	// DA_2425: HK1 → HK2 are adjacent (no gap); HK2 → HK3 has a one-week break; the summer overlap is not a warning.
	assert.deepEqual(calendarWarnings(CALENDARS.DA_2425.terms).map(w => `${w.code}:${w.termCode}:${w.from}:${w.to}`), ['TERM_GAP:HK3:2025-04-28:2025-05-04']);
});

test('next-year draft helpers', () => {
	assert.equal(nextYearDay('2026-09-14'), '2027-09-14');
	assert.equal(nextYearDay('2028-02-29'), '2029-02-28');
	assert.equal(nextYearCode('2026-2027'), '2027-2028');
	assert.equal(nextCalendarCode('DA_CNTT_2627'), 'DA_CNTT_2728');
	assert.equal(nextCalendarCode('DT_9900'), 'DT_0001');
	assert.equal(nextCalendarCode('CUSTOM'), 'CUSTOM_NEXT');
});
