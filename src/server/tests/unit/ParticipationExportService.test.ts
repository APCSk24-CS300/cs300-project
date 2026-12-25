import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StoredVersion } from '../../src/repositories/ParticipationListVersionRepository.ts';
import { renderParticipationExport } from '../../src/services/ParticipationExportService.ts';
import { pdfSquashed, pdfTextRuns } from '../helpers/pdfText.ts';

const longName = 'Nguyễn Thị Ánh Dương Phạm Trần Đỗ Hồ Huỳnh Võ Lê Hoàng Vũ Đặng';

function version(count: number): StoredVersion {
	return {
		activityId: 'F7-ACT', title: 'Tình nguyện mùa hè', version: 2,
		confirmedAt: new Date('2026-12-04T07:35:00Z'), confirmedByName: 'Trần Thị Hồng',
		participantCount: count,
		snapshot: { participants: Array.from({ length: count }, (_, index) => ({
			student: { studentNumber: `00127${String(index).padStart(4, '0')}`, studentName: longName },
			attendedCount: 2, attendedSessionIds: ['15', '18'],
		})) },
	} as StoredVersion;
}

test('bilingual export embeds Unicode, wraps names, and repeats headers for the complete snapshot', async () => {
	for (const [language, title, header] of [
		['vi', 'Danh sách tham gia chính thức', 'Mã sinh viên'],
		['en', 'Official Participation List', 'Student number'],
	] as const) {
		const file = await renderParticipationExport(version(130), language);
		assert.equal(file.filename, 'participation-list-F7-ACT-v2.pdf');
		const runs = pdfTextRuns(file.bytes);
		assert.ok(runs.includes(title));
		assert.ok(runs.filter(text => text === header).length > 2);
		const expectedStudents = Array.from({ length: 130 }, (_, index) => `00127${String(index).padStart(4, '0')}`);
		assert.deepEqual(runs.filter(text => /^00127[0-9]{4}$/.test(text)), expectedStudents);
		const content = pdfSquashed(file.bytes);
		for (const text of [longName, 'Tình nguyện mùa hè', 'Trần Thị Hồng', '04/12/2026 14:35', '15, 18']) {
			assert.ok(content.includes(text.replace(/\s+/g, '')), text);
		}
	}
});

test('empty confirmed version includes its count and localized empty message', async () => {
	const { bytes } = await renderParticipationExport(version(0), 'vi');
	const content = pdfSquashed(bytes);
	assert.ok(content.includes('Sốngườithamgiađãxácnhận:0'));
	assert.ok(content.includes('Phiênbảnđãxácnhậnnàykhôngcóngườithamgia.'));
});
