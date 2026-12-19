import { randomInt } from 'node:crypto';
import type { RoleCode } from '../../types/AdminUser.ts';

export const TEMP_PASSWORD_PREFIX = 'KHTN@';

export type RandomDigits = (count: number) => string;

export const cryptoDigits: RandomDigits = (count) => Array.from({ length: count }, () => String(randomInt(0, 10))).join('');

/** "Nguyễn Văn An" becomes "NVA": diacritics removed, Đ/đ become D, empty words ignored. */
export function initialsOf(fullName: string): string {
	return fullName
		.replace(/[Đđ]/g, 'D')
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.split(/[\s-]+/)
		.filter(word => word.length > 0)
		.map(word => word[0]!.toUpperCase())
		.join('');
}

/**
 * The temporary-password rule of the create-account wizard (spec 003 GAP-C), kept identical to
 * <code>src/client/src/features/admin-users/lib/temporary-password.ts</code>: <code>KHTN@</code> + initials + suffix,
 * where the suffix is the last 4 student-number characters (left-padded with random digits) for students and 4 random
 * digits for staff. Example: "Nguyễn Văn An" with 23127001 gives KHTN@NVA7001.
 *
 * @example <caption>Usage</caption>
 * generateTemporaryPassword({ fullName: 'Trần Thị Bích', role: 'manager' }); // KHTN@TTB8203 (digits vary)
 */
export function generateTemporaryPassword(
	input: { fullName: string, role: RoleCode, studentNumber?: string | null },
	random: RandomDigits = cryptoDigits
): string {
	const initials = initialsOf(input.fullName) || 'X';
	let suffix: string;
	if (input.role === 'student') {
		const tail = (input.studentNumber ?? '').trim().slice(-4);
		suffix = tail.length < 4 ? random(4 - tail.length) + tail : tail;
	} else {
		suffix = random(4);
	}
	return `${TEMP_PASSWORD_PREFIX}${initials}${suffix}`;
}
