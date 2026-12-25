export const NOTICE_TYPES = {
	confirmedRegistration: 'registration_confirmed',
	waitlistPromoted: 'waitlist_promoted',
	activityChanged: 'activity_schedule_changed',
	activityCancelled: 'activity_cancelled',
	announcement: 'activity_announcement',
	requestSubmitted: 'request_submitted',
	requestDecision: 'request_decision',
	requestAssigned: 'request_assigned',
	requestUpdated: 'request_updated',
	verificationReminder: 'participation_verification_reminder',
	verificationOverdue: 'participation_verification_overdue'
} as const;

export type NotificationNoticeType = typeof NOTICE_TYPES[keyof typeof NOTICE_TYPES];

export const isVerificationDeadlineNotice = (type: string) =>
	type === NOTICE_TYPES.verificationReminder || type === NOTICE_TYPES.verificationOverdue;

export function notificationEventKey(source: string, targetId: string, recipientUserId: string): string {
	return `${source}:${targetId}:${recipientUserId}`;
}
// Requests publishes this namespace with the managed head's durable change version.
export const managedRequestNoticePattern = '^request:[1-9][0-9]*:[1-9][0-9]*:';
const managedRequestNotice = new RegExp(managedRequestNoticePattern);
export const isManagedRequestNotice = (eventKey?: string | null) => !!eventKey && managedRequestNotice.test(eventKey);
