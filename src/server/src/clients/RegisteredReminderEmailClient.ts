import type { EmailDeliveryResult, RegisteredReminderRecipient } from '../types/Notification.ts';

const startTime = new Intl.DateTimeFormat('en-GB', {
	dateStyle: 'full', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh'
});

export class RegisteredReminderEmailClient {
	readonly testRecipient = process.env.ACTIVITY_REMINDER_EMAIL_TEST_RECIPIENT?.trim().toLowerCase() || undefined;

	constructor(private readonly sendRequest: typeof fetch = fetch) {}

	available(): boolean {
		return !!(process.env.RESEND_API_KEY?.trim() && process.env.ACTIVITY_REMINDER_EMAIL_FROM?.trim());
	}

	async send(notificationId: string, recipient: RegisteredReminderRecipient): Promise<EmailDeliveryResult> {
		const apiKey = process.env.RESEND_API_KEY?.trim();
		const from = process.env.ACTIVITY_REMINDER_EMAIL_FROM?.trim();
		if (!apiKey || !from) return { sent: false, error: 'Registered activity email is not configured' };
		if (this.testRecipient && recipient.email.toLowerCase() !== this.testRecipient) {
			return { sent: false, error: 'Recipient outside the reminder email test scope', retryable: false };
		}

		const subject = 'myHCMUS reminder: ' + recipient.title.replace(/[\r\n]+/g, ' ').slice(0, 160);
		const text = [
			'You have a confirmed registration for this upcoming activity.',
			recipient.title,
			`Starts: ${startTime.format(recipient.startsAt)} (Vietnam time)`,
			'Open My Registrations in myHCMUS to review the activity and its sessions.'
		].join('\n\n');

		try {
			const response = await this.sendRequest('https://api.resend.com/emails', {
				method: 'POST',
				headers: {
					authorization: `Bearer ${apiKey}`,
					'content-type': 'application/json',
					'idempotency-key': `registered-reminder/${recipient.queuedAt.toISOString()}/${notificationId}`
				},
				body: JSON.stringify({ from, to: [recipient.email], subject, text }),
				redirect: 'error',
				signal: AbortSignal.timeout(15_000)
			});
			if (!response.ok) return { sent: false, error: `Reminder email provider returned HTTP ${response.status}` };
			const receipt = await response.json() as { id?: unknown } | null;
			if (typeof receipt?.id !== 'string' || !receipt.id) {
				return { sent: false, error: 'Reminder email provider returned no message ID' };
			}
			console.info('[NOTIFICATION] Registered reminder accepted', { notificationId, providerMessageId: receipt.id });
			return { sent: true };
		} catch {
			return { sent: false, error: 'Reminder email provider request failed' };
		}
	}
}
