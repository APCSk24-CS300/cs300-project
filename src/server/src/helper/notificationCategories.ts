const typesByCategory = {
	registrations: ['registration_confirmed', 'registration_cancelled', 'registration_rejected', 'registration.cancelled_by_manager', 'registration.promoted', 'registration.waitlist_removed', 'waitlist_promoted', 'activity_capacity_waitlisted', 'activity_capacity_cancelled'],
	activities: ['activity_changed', 'activity_schedule_changed', 'activity_cancelled'],
	reminders: ['activity_reminder', 'participation_verification_reminder', 'participation_verification_overdue'],
	announcements: ['activity_announcement'],
	requests: ['request_submitted', 'request_decision', 'request_assigned', 'request_updated', 'appeal_decision'],
	training: ['training_score_preliminary', 'training_score_final']
} as const;

export type NotificationCategory = keyof typeof typesByCategory | 'system';

export function isNotificationCategory(value: unknown): value is NotificationCategory {
	return typeof value === 'string' && (value === 'system' || Object.hasOwn(typesByCategory, value));
}

export function notificationCategoryFilter(category: NotificationCategory) {
	return category === 'system'
		? { types: Object.values(typesByCategory).flat(), exclude: true }
		: { types: typesByCategory[category], exclude: false };
}
