import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateUserRoleRows, validateUsersRows, type UserImportContext } from '../../src/services/import/validators/userValidators.ts';
import { generateTemporaryPassword, initialsOf } from '../../src/services/import/temporaryPassword.ts';

const ctx = (over: Partial<UserImportContext> = {}): UserImportContext => ({
	facultyIds: new Set(['SEED-FAC-IT', 'SEED-FAC-MCS']),
	existing: [
		{ id: 'student1', email: 'student1@example.com', role: 'student', active: true, facultyId: 'SEED-FAC-IT' },
		{ id: 'manager1', email: 'manager1@example.com', role: 'manager', active: true, facultyId: null },
		{ id: 'admin', email: 'admin@example.com', role: 'administrator', active: true, facultyId: null }
	],
	activeAdministrators: 2,
	administratorsManage: true,
	actorId: 'admin',
	...over
});

const rec = (over: Record<string, string>) => ({ email: 'new@example.com', fullname: 'New Person', role: 'student', studentnumber: '23127001', facultyid: 'SEED-FAC-IT', phonenumber: '', ...over });
const codes = (row: { errors: { field: string, code: string }[] }) => row.errors.map(e => `${e.field}:${e.code}`);

test('users: a valid student and manager are valid creates', () => {
	const rows = validateUsersRows([rec({}), rec({ email: 'm@example.com', role: 'Manager', studentnumber: '', facultyid: '' })], ctx());
	assert.deepEqual(rows.map(r => [r.status, r.action]), [['valid', 'create'], ['valid', 'create']]);
	assert.equal(rows[1].proposedValues.role, 'manager');
	assert.equal(rows[1].proposedValues.studentNumber, null);
});

test('users: every problem is reported with its code', () => {
	const rows = validateUsersRows([
		rec({ email: '', fullname: '', role: '' }),
		rec({ email: 'not-an-email', studentnumber: '23127101' }),
		rec({ email: 'student1@example.com', studentnumber: '23127102' }),
		rec({ email: 'a@example.com', studentnumber: 'student1' }),
		rec({ email: 'b@example.com', role: 'organizer', studentnumber: '23127103' }),
		rec({ email: 'c@example.com', studentnumber: '' }),
		rec({ email: 'd@example.com', facultyid: 'NOPE', studentnumber: '23127104' }),
		rec({ email: 'e@example.com', facultyid: '', studentnumber: '23127105' })
	], ctx());
	assert.deepEqual(codes(rows[0]).sort(), ['email:REQUIRED', 'fullName:REQUIRED', 'role:REQUIRED']);
	assert.deepEqual(codes(rows[1]), ['email:INVALID_FORMAT']);
	assert.deepEqual(codes(rows[2]), ['email:DUPLICATE_VALUE']);
	assert.deepEqual(codes(rows[3]), ['studentNumber:DUPLICATE_VALUE']);
	assert.deepEqual(codes(rows[4]), ['role:INVALID_ROLE']);
	assert.deepEqual(codes(rows[5]), ['studentNumber:REQUIRED']);
	assert.deepEqual(codes(rows[6]), ['facultyId:UNKNOWN_FACULTY']);
	assert.deepEqual(codes(rows[7]), ['facultyId:REQUIRED']);
	assert.ok(rows.every(r => r.status === 'invalid' && r.action === null));
});

test('users: a repeat inside the file is a duplicate, the first occurrence stays valid', () => {
	const rows = validateUsersRows([rec({}), rec({ studentnumber: '23127009' }), rec({ email: 'other@example.com' })], ctx());
	assert.deepEqual(rows.map(r => r.status), ['valid', 'invalid', 'invalid']);
	assert.deepEqual(codes(rows[1]), ['email:DUPLICATE_VALUE']);
	assert.deepEqual(codes(rows[2]), ['studentNumber:DUPLICATE_VALUE']);
});

test('user-role: updates, no-ops, unknown users and invalid roles', () => {
	const rows = validateUserRoleRows([
		{ email: 'student1@example.com', role: 'manager' },
		{ email: 'manager1@example.com', role: 'manager' },
		{ email: 'nobody@example.com', role: 'student' },
		{ email: 'student1@example.com'.replace('student1', 'manager1'), role: 'organizer' }
	].map((r, i) => (i === 3 ? { email: 'admin@example.com', role: 'organizer' } : r)), ctx());
	assert.deepEqual(rows.map(r => [r.status, r.action]), [['valid', 'update'], ['valid', 'none'], ['invalid', null], ['invalid', null]]);
	assert.deepEqual(codes(rows[2]), ['email:UNKNOWN_USER']);
	assert.deepEqual(codes(rows[3]), ['role:INVALID_ROLE']);
	assert.equal(rows[0].proposedValues.userId, 'student1');
});

test('user-role: an account listed twice is refused on every line (one role per account)', () => {
	const rows = validateUserRoleRows([
		{ email: 'student1@example.com', role: 'manager' },
		{ email: 'STUDENT1@example.com', role: 'administrator' },
		{ email: 'manager1@example.com', role: 'administrator' }
	], ctx());
	assert.deepEqual(rows.map(r => r.status), ['invalid', 'invalid', 'valid']);
	assert.deepEqual(codes(rows[0]), ['email:ROLE_POLICY_VIOLATION']);
});

test('user-role: cannot demote yourself or leave the system without an active administrator', () => {
	const self = validateUserRoleRows([{ email: 'admin@example.com', role: 'manager' }], ctx());
	assert.deepEqual(codes(self[0]), ['role:ROLE_POLICY_VIOLATION']);

	const both = ctx({
		existing: [
			{ id: 'a1', email: 'a1@example.com', role: 'administrator', active: true, facultyId: null },
			{ id: 'a2', email: 'a2@example.com', role: 'administrator', active: true, facultyId: null }
		],
		activeAdministrators: 2, administratorsManage: true, actorId: 'someone-else'
	});
	const rows = validateUserRoleRows([{ email: 'a1@example.com', role: 'manager' }, { email: 'a2@example.com', role: 'manager' }], both);
	assert.ok(rows.every(r => r.status === 'invalid'));
	assert.ok(rows[0].errors.some(e => /no active administrator/.test(e.message)));
	const one = validateUserRoleRows([{ email: 'a1@example.com', role: 'manager' }], both);
	assert.equal(one[0].status, 'valid');
});

test('user-role: a non-student cannot become a student without a faculty', () => {
	const rows = validateUserRoleRows([{ email: 'manager1@example.com', role: 'student' }], ctx());
	assert.deepEqual(codes(rows[0]), ['role:UNKNOWN_FACULTY']);
});

test('temporary password: the same rule as the create-account wizard', () => {
	assert.equal(initialsOf('Nguyễn Văn An'), 'NVA');
	assert.equal(initialsOf('Đặng Thu Mai'), 'DTM');
	assert.equal(generateTemporaryPassword({ fullName: 'Nguyễn Văn An', role: 'student', studentNumber: '23127001' }), 'KHTN@NVA7001');
	assert.equal(generateTemporaryPassword({ fullName: 'Trần Thị Bích', role: 'manager' }, () => '8203'), 'KHTN@TTB8203');
	assert.equal(generateTemporaryPassword({ fullName: 'Lê Quốc Huy', role: 'administrator' }, () => '0451'), 'KHTN@LQH0451');
	assert.equal(generateTemporaryPassword({ fullName: 'An', role: 'student', studentNumber: '12' }, n => '9'.repeat(n)), 'KHTN@A9912');
	assert.match(generateTemporaryPassword({ fullName: 'X Y', role: 'manager' }), /^KHTN@XY\d{4}$/);
});
