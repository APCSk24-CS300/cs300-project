// Notification type codes and student-facing text of the Activity Management area (spec 007 data-model.md, D-018).
// The text is Vietnamese; tests assert the type code, the recipients and that the message names the activity.

export const NOTICE_TYPES = {
	scheduleChanged: 'activity_schedule_changed',
	cancelled: 'activity_cancelled',
	capacityWaitlisted: 'activity_capacity_waitlisted',
	capacityCancelled: 'activity_capacity_cancelled',
	announcement: 'activity_announcement'
} as const;

export type NoticeType = typeof NOTICE_TYPES[keyof typeof NOTICE_TYPES];

export function noticeMessage(type: NoticeType, title: string, announcementTitle?: string): string {
	switch (type) {
		case NOTICE_TYPES.scheduleChanged: return `Hoạt động “${title}” đã thay đổi lịch hoặc địa điểm. Vui lòng xem thông tin mới.`;
		case NOTICE_TYPES.cancelled: return `Hoạt động “${title}” đã bị hủy.`;
		case NOTICE_TYPES.capacityWaitlisted: return `Do hoạt động “${title}” giảm số lượng chỗ, đăng ký của bạn được chuyển sang danh sách chờ.`;
		case NOTICE_TYPES.capacityCancelled: return `Do hoạt động “${title}” giảm số lượng chỗ, đăng ký của bạn đã bị hủy.`;
		case NOTICE_TYPES.announcement: return `Thông báo mới từ hoạt động “${title}”: ${announcementTitle ?? ''}`.trimEnd();
	}
}
