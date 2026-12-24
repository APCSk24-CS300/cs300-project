// Redaction of personal data before a flagged question is stored (specs/003 FR-032, design 7.1).

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// Vietnamese numbers: 0 or +84 / 0084 / (+84) then 9 or 10 digits, spaces, dots or dashes allowed between digits.
const VN_PHONE = /(?<![\w+])(?:\(\+84\)|\+84|0084|0)(?:[\s.-]?\d){9,10}(?![\d])/g;
// Other international numbers: + and a country code, then 6 to 12 more digits, optional brackets around an area code.
const INTL_PHONE = /(?<![\w+])\+\d{1,3}(?:[\s.-]?\(?\d+\)?){1,5}(?![\d])/g;
// HCMUS student numbers are 8 digits.
const STUDENT_ID = /(?<!\d)\d{8}(?!\d)/g;

const MIN_INTL_DIGITS = 8;

/**
 * Replaces emails, phone numbers and 8-digit student numbers with placeholders, so a flagged question can be kept for review without the personal data it holds (FR-032). Emails go first, so the digits of an address are not read as a phone number; phone numbers before student numbers, so a 10-digit number is never cut into an id. Never throws.
 * @param {string} text - A question, reply or history turn.
 * @returns {string} The same text with <code>[email]</code>, <code>[phone]</code> and <code>[student-id]</code> in place of the data.
 *
 * @example <caption>Usage</caption>
 * redact('Email 23127001@student.hcmus.edu.vn or call 0901 234 567, my id is 23127001');
 *
 * @example <caption>Result</caption>
 * 'Email [email] or call [phone], my id is [student-id]'
 */
export function redact(text: string): string {
	if (typeof text !== 'string' || text === '') return '';
	return text
		.replace(EMAIL, '[email]')
		.replace(VN_PHONE, '[phone]')
		.replace(INTL_PHONE, match => (match.replace(/\D/g, '').length >= MIN_INTL_DIGITS ? '[phone]' : match))
		.replace(STUDENT_ID, '[student-id]');
}
