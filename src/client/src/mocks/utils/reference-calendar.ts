// Port of src/server/src/services/referenceCalendar.ts for the MSW handlers (the mock applies the same rules as the server).
// Keep the two in step: a rule changed there is changed here, and src/server/tests/unit/referenceCalendar.test.ts is the reference.
// Pure rules of the academic calendars (specs/011-admin-reference-data): validation, warnings, the term of a date for
// a student, and the next-year draft. No database access, so the rules are tested with the real calendars as fixtures.
export interface FieldError { field: string; code: string; message: string }

export type TermCode = 'HK1' | 'HK2' | 'HK3' | 'HE';
export type TermType = 'regular' | 'summer';

/** A term as the rules need it. Dates are Vietnam calendar days, YYYY-MM-DD. */
export interface CalendarTerm {
  termId?: string,
  code: TermCode,
  order: number,
  type: TermType,
  startDate: string,
  endDate: string | null,
  endDateConfirmed: boolean,
  conductEvaluated: boolean
}

export interface CalendarWarning {
  code: 'TERM_GAP' | 'NO_REGULAR_TERM' | 'END_DATE_UNCONFIRMED' | 'END_DATE_MISSING',
  termCode: TermCode | null,
  from: string | null,
  to: string | null,
  message: string
}

export interface YearRange { code: string, startDate: string, endDate: string }

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** True for an existing calendar day written YYYY-MM-DD. */
export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** The Vietnam calendar day (Asia/Ho_Chi_Minh, UTC+7, no daylight saving) of an instant. */
export function vnDay(instant: Date): string {
  return new Date(instant.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

const addDays = (day: string, n: number): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const overlaps = (a: CalendarTerm, b: CalendarTerm): boolean =>
  a.startDate <= (b.endDate ?? '9999-12-31') && b.startDate <= (a.endDate ?? '9999-12-31');

/**
 * The rules a calendar must meet before it is saved (the database checks them again at commit). Field names point at
 * <code>terms[i].field</code> so the admin UI can show each error next to its input.
 * @example <caption>Usage</caption>
 * validateCalendarTerms([{ code: 'HK1', order: 1, type: 'regular', startDate: '2026-09-14', endDate: '2027-01-31', endDateConfirmed: true, conductEvaluated: true }], year);
 */
export function validateCalendarTerms(terms: CalendarTerm[], year: YearRange | null): FieldError[] {
  const errors: FieldError[] = [];
  const at = (i: number, field: string) => `terms[${i}].${field}`;
  terms.forEach((t, i) => {
    if (t.endDate !== null && t.startDate >= t.endDate) errors.push({ field: at(i, 'endDate'), code: 'INVALID_RANGE', message: 'The end date must be after the start date' });
    if (t.endDate === null && t.endDateConfirmed) errors.push({ field: at(i, 'endDate'), code: 'END_DATE_REQUIRED', message: 'A confirmed term needs an end date' });
    if ((t.type === 'summer') !== (t.code === 'HE')) errors.push({ field: at(i, 'type'), code: 'INVALID_VALUE', message: 'HE is the summer term and only the summer term' });
    if (t.type === 'summer' && t.conductEvaluated) errors.push({ field: at(i, 'conductEvaluated'), code: 'INVALID_VALUE', message: 'The summer term has no conduct evaluation' });
    if (year && (t.startDate < year.startDate || t.startDate > year.endDate || (t.endDate !== null && t.endDate > year.endDate))) {
      errors.push({ field: at(i, 'startDate'), code: 'TERM_OUTSIDE_YEAR', message: `The term must lie inside the academic year ${year.code} (${year.startDate} to ${year.endDate})` });
    }
    terms.forEach((other, j) => {
      if (j <= i) return;
      if (other.code === t.code) errors.push({ field: at(j, 'code'), code: 'DUPLICATE_VALUE', message: `${t.code} appears twice` });
      if (other.order === t.order) errors.push({ field: at(j, 'order'), code: 'DUPLICATE_VALUE', message: `Order ${t.order} appears twice` });
      if (t.type === 'regular' && other.type === 'regular' && overlaps(t, other)) {
        errors.push({ field: at(j, 'startDate'), code: 'TERM_OVERLAP', message: `${other.code} overlaps ${t.code}; regular terms cannot overlap` });
      }
    });
  });
  if (terms.filter(t => t.type === 'regular').length > 3) errors.push({ field: 'terms', code: 'TOO_MANY_REGULAR_TERMS', message: 'A calendar has at most 3 regular terms' });
  if (terms.filter(t => t.type === 'summer').length > 1) errors.push({ field: 'terms', code: 'TOO_MANY_SUMMER_TERMS', message: 'A calendar has at most 1 summer term' });
  return errors;
}

/**
 * What the admin UI shows next to a calendar without blocking the save: gaps between regular terms (Tết, end-of-term
 * break), a calendar without a regular term, and end dates that are unconfirmed or missing.
 */
export function calendarWarnings(terms: CalendarTerm[]): CalendarWarning[] {
  const warnings: CalendarWarning[] = [];
  const regular = terms.filter(t => t.type === 'regular').sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (regular.length === 0) warnings.push({ code: 'NO_REGULAR_TERM', termCode: null, from: null, to: null, message: 'The calendar has no regular term yet' });
  for (let i = 1; i < regular.length; i++) {
    const previous = regular[i - 1];
    if (previous.endDate === null) continue;
    const from = addDays(previous.endDate, 1), to = addDays(regular[i].startDate, -1);
    if (from <= to) warnings.push({ code: 'TERM_GAP', termCode: regular[i].code, from, to, message: `No regular term from ${from} to ${to}` });
  }
  for (const t of [...terms].sort((a, b) => a.order - b.order)) {
    if (t.endDate === null) warnings.push({ code: 'END_DATE_MISSING', termCode: t.code, from: t.startDate, to: null, message: `${t.code} has no end date yet` });
    else if (!t.endDateConfirmed) warnings.push({ code: 'END_DATE_UNCONFIRMED', termCode: t.code, from: t.startDate, to: t.endDate, message: `Confirm the end date of ${t.code}` });
  }
  return warnings;
}

// ---------------------------------------------------------------------------------------------------------------
// Resolution of the term of a date for a student.
// ---------------------------------------------------------------------------------------------------------------
export interface ResolutionCalendar { calendarId: string, code: string, academicYearCode: string, isActive: boolean, terms: CalendarTerm[] }
export interface ResolutionMapping { programId: string, academicYearCode: string, facultyId: string | null, calendarId: string }
export interface ResolutionData { years: YearRange[], calendars: ResolutionCalendar[], mappings: ResolutionMapping[] }
export interface ResolutionStudent { programId: string | null, facultyId: string | null }
export type ScoringTermReason = 'NO_PROGRAM' | 'NO_CALENDAR' | 'OUTSIDE_TERMS' | 'END_DATE_UNKNOWN';
export interface TermAt { calendar: ResolutionCalendar, term: CalendarTerm }

/**
 * The calendar of a program for one academic year and faculty. The row with the student's faculty wins over the row
 * without one; when it exists but its calendar is inactive, the result is null (no fallback to the generic row). With
 * no faculty-specific row, the generic row is used (null when it is missing or inactive).
 */
export function calendarFor(data: ResolutionData, programId: string, facultyId: string | null, academicYearCode: string): ResolutionCalendar | null {
  const rows = data.mappings.filter(m => m.programId === programId && m.academicYearCode === academicYearCode);
  const row = (facultyId !== null ? rows.find(m => m.facultyId === facultyId) : undefined) ?? rows.find(m => m.facultyId === null);
  if (!row) return null;
  const calendar = data.calendars.find(c => c.calendarId === row.calendarId);
  return calendar && calendar.isActive ? calendar : null;
}

const contains = (t: CalendarTerm, day: string): boolean => t.startDate <= day && t.endDate !== null && day <= t.endDate;

/** Every term (regular and summer) of the student's calendars that certainly contains the day, across academic years. */
export function termsAt(data: ResolutionData, day: string, student: ResolutionStudent): TermAt[] {
  if (student.programId === null) return [];
  const found: TermAt[] = [];
  for (const year of data.years.filter(y => y.startDate <= day && day <= y.endDate)) {
    const calendar = calendarFor(data, student.programId, student.facultyId, year.code);
    for (const term of calendar?.terms ?? []) if (contains(term, day)) found.push({ calendar: calendar!, term });
  }
  return found.sort((a, b) => a.term.startDate.localeCompare(b.term.startDate));
}

/**
 * The regular, conduct-evaluated term that counts a day for a student, or why there is none. A gap, a summer-only day,
 * an unmapped program, a missing or inactive calendar, or a term whose end date is still unknown gives no term: the UI
 * shows "Term not determined" and never guesses.
 * @example <caption>Usage</caption>
 * resolveScoringTerm(data, '2027-02-10', { programId: tt, facultyId: 'SEED-FAC-IT' }); // HK2 of DA_CNTT_2627
 */
export function resolveScoringTerm(data: ResolutionData, day: string, student: ResolutionStudent): { term: TermAt | null, reason: ScoringTermReason | null } {
  if (student.programId === null) return { term: null, reason: 'NO_PROGRAM' };
  const years = data.years.filter(y => y.startDate <= day && day <= y.endDate);
  const calendars = years.map(y => calendarFor(data, student.programId!, student.facultyId, y.code)).filter((c): c is ResolutionCalendar => c !== null);
  if (calendars.length === 0) return { term: null, reason: 'NO_CALENDAR' };
  const scoring = termsAt(data, day, student).filter(t => t.term.type === 'regular' && t.term.conductEvaluated);
  if (scoring.length > 0) return { term: scoring[0], reason: null };
  const open = calendars.some(c => c.terms.some(t => t.type === 'regular' && t.endDate === null && t.startDate <= day));
  return { term: null, reason: open ? 'END_DATE_UNKNOWN' : 'OUTSIDE_TERMS' };
}

// ---------------------------------------------------------------------------------------------------------------
// "Copy from previous year".
// ---------------------------------------------------------------------------------------------------------------
/** The same day one year later (29 February becomes 28 February). */
export function nextYearDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const target = new Date(Date.UTC(y + 1, m - 1, d));
  if (target.getUTCMonth() !== m - 1) target.setUTCDate(0);
  return target.toISOString().slice(0, 10);
}

/** The next academic year code: 2026-2027 → 2027-2028. */
export function nextYearCode(code: string): string {
  const first = Number(code.slice(0, 4)) + 1;
  return `${first}-${first + 1}`;
}

/** A calendar code for the next year: DT_2627 → DT_2728; any other code gets the suffix _NEXT. */
export function nextCalendarCode(code: string): string {
  const m = /^(.*_)(\d{2})(\d{2})$/.exec(code);
  if (!m) return `${code}_NEXT`.slice(0, 40);
  const next = (n: string) => String((Number(n) + 1) % 100).padStart(2, '0');
  return `${m[1]}${next(m[2])}${next(m[3])}`;
}
