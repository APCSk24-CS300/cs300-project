import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redact } from '../../../src/ai/guards/Redactor.ts';

test('emails become [email], including student addresses with digits', () => {
	assert.equal(redact('Write to an.nguyen@hcmus.edu.vn or 23127001@student.hcmus.edu.vn'), 'Write to [email] or [email]');
});

test('Vietnamese phone numbers in 0 and +84 forms, with or without separators, become [phone]', () => {
	for (const phone of ['0901234567', '0901 234 567', '090-123-4567', '0901.234.567', '+84 901 234 567', '+84901234567', '0084 901 234 567', '028 3835 4080']) {
		assert.equal(redact(`call ${phone} now`), 'call [phone] now', phone);
	}
});

test('international numbers become [phone]', () => {
	assert.equal(redact('US office +1 (415) 555-2671'), 'US office [phone]');
	assert.equal(redact('+44 20 7946 0958'), '[phone]');
});

test('8-digit student numbers become [student-id]; other numbers stay', () => {
	assert.equal(redact('What are the scores of 23127002?'), 'What are the scores of [student-id]?');
	assert.equal(redact('Section 4.1 gives 10 points in 2026'), 'Section 4.1 gives 10 points in 2026');
	assert.equal(redact('room 123456789012'), 'room 123456789012');
});

test('everything in one text, and the order keeps a phone number whole', () => {
	assert.equal(redact('I am 23127001, email a@b.co, phone 0912345678'), 'I am [student-id], email [email], phone [phone]');
});

test('never throws on empty or odd input', () => {
	assert.equal(redact(''), '');
	assert.equal(redact(undefined as unknown as string), '');
	assert.equal(redact('+ 0 @ . -'), '+ 0 @ . -');
});
