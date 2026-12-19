import type { StoredVersion } from '../repositories/ParticipationListVersionRepository.ts';
import { verificationTime } from '../helper/verificationTime.ts';
import { Function7Error } from './Function7Access.ts';
import { renderPdf } from './export/pdfReport.ts';

const copy = {
	vi: {
		title: 'Danh sách tham gia chính thức', activity: 'Hoạt động', activityId: 'Mã hoạt động',
		version: 'Phiên bản', confirmedAt: 'Thời điểm xác nhận', confirmedBy: 'Người xác nhận',
		count: 'Số người tham gia đã xác nhận', studentNumber: 'Mã sinh viên', studentName: 'Họ và tên',
		attendance: 'Số buổi có mặt', sessionIds: 'Mã buổi có mặt',
		empty: 'Phiên bản đã xác nhận này không có người tham gia.',
		page: (page: number, total: number) => `Trang ${page}/${total}`,
	},
	en: {
		title: 'Official Participation List', activity: 'Activity', activityId: 'Activity ID',
		version: 'Version', confirmedAt: 'Confirmed at', confirmedBy: 'Confirmed by',
		count: 'Confirmed participants', studentNumber: 'Student number', studentName: 'Full name',
		attendance: 'Sessions attended', sessionIds: 'Attended session IDs',
		empty: 'This confirmed version has no participants.',
		page: (page: number, total: number) => `Page ${page} of ${total}`,
	},
};

export type ParticipationExportLanguage = keyof typeof copy;

/** UC-21 A8. The caller reads and authorizes the immutable row before rendering. */
export async function renderParticipationExport(stored: StoredVersion, language: ParticipationExportLanguage) {
	const { activityId, title, version, confirmedAt, confirmedByName, confirmedByUserId, participantCount, snapshot } = stored;
	const m = copy[language];
	const actor = confirmedByName || confirmedByUserId;
	try {
		const bytes = await renderPdf({
			title: m.title,
			filters: [`${m.activity}: ${title}`, `${m.activityId}: ${activityId}`, `${m.version}: ${version}`,
				`${m.confirmedAt}: ${verificationTime(confirmedAt)}`, ...(actor ? [`${m.confirmedBy}: ${actor}`] : []),
				`${m.count}: ${participantCount}`],
			columns: [{ header: m.studentNumber, weight: 2 }, { header: m.studentName, weight: 5 },
				{ header: m.attendance, weight: 2, align: 'right' }, { header: m.sessionIds, weight: 3 }],
			rows: snapshot.participants.map(({ student, attendedCount, attendedSessionIds }) =>
				[student.studentNumber ?? '', student.studentName ?? '', String(attendedCount), attendedSessionIds.join(', ')]),
			emptyMessage: m.empty,
			pageLabel: m.page,
			// Keep Noto Sans precomposed Vietnamese glyphs so ToUnicode preserves dot-below accents.
			textFeatures: { ccmp: false },
		});
		return { bytes, filename: `participation-list-${activityId}-v${version}.pdf` };
	} catch {
		throw new Function7Error(503, 'EXPORT_FAILED', 'The Participation List PDF could not be produced');
	}
}
