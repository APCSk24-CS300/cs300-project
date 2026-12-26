import type { EmailDeliveryResult, RegisteredReminderRecipient, RegistrationConfirmationRecipient } from '../types/Notification.ts';
import { registeredReminderEmailContent, registrationConfirmationEmailContent } from './registeredReminderEmailContent.ts';

const NO_REPLY_SENDER_NAME = 'Do not reply to this email';

function formatNoReplySender(raw: string): string {
	const match = /<([^<>]+)>/.exec(raw);
	const address = (match ? match[1]! : raw).trim();
	return address ? `${NO_REPLY_SENDER_NAME} <${address}>` : raw;
}

export class RegisteredReminderEmailClient {
	readonly testRecipient = process.env.ACTIVITY_REMINDER_EMAIL_TEST_RECIPIENT?.trim().toLowerCase() || undefined;

	constructor(private readonly sendRequest: typeof fetch = fetch) {}

	available(): boolean {
		return !!(process.env.RESEND_API_KEY?.trim() && process.env.ACTIVITY_REMINDER_EMAIL_FROM?.trim());
	}

	send(notificationId: string, recipient: RegisteredReminderRecipient): Promise<EmailDeliveryResult> {
		return this.deliver(notificationId, recipient, 'registered-reminder',
			registeredReminderEmailContent(recipient.title, recipient.startsAt, process.env.ACTIVITY_REMINDER_APP_URL));
	}

	sendConfirmation(notificationId: string, recipient: RegistrationConfirmationRecipient): Promise<EmailDeliveryResult> {
		return this.deliver(notificationId, recipient, 'registration-confirmation',
			registrationConfirmationEmailContent(recipient.title, process.env.ACTIVITY_REMINDER_APP_URL));
	}

	private async deliver(
		notificationId: string,
		recipient: RegistrationConfirmationRecipient,
		kind: 'registered-reminder' | 'registration-confirmation',
		content: { subject: string; text: string; html?: string }
	): Promise<EmailDeliveryResult> {
		const apiKey = process.env.RESEND_API_KEY?.trim();
		const from = process.env.ACTIVITY_REMINDER_EMAIL_FROM?.trim();
		if (!apiKey || !from) return { sent: false, error: 'Registered activity email is not configured' };
		if (this.testRecipient && recipient.email.toLowerCase() !== this.testRecipient) {
			return { sent: false, error: 'Recipient outside the reminder email test scope', retryable: false };
		}

		try {
			const response = await this.sendRequest('https://api.resend.com/emails', {
				method: 'POST',
				headers: {
					authorization: `Bearer ${apiKey}`,
					'content-type': 'application/json',
					'idempotency-key': `${kind}/${recipient.queuedAt.toISOString()}/${notificationId}`
				},
				body: JSON.stringify({ from: formatNoReplySender(from), to: [recipient.email], ...content }),
				redirect: 'error',
				signal: AbortSignal.timeout(15_000)
			});
			if (!response.ok) return { sent: false, error: `Activity email provider returned HTTP ${response.status}` };
			const receipt = await response.json() as { id?: unknown } | null;
			if (typeof receipt?.id !== 'string' || !receipt.id) {
				return { sent: false, error: 'Activity email provider returned no message ID' };
			}
			console.info('[NOTIFICATION] Activity email accepted', { kind, notificationId, providerMessageId: receipt.id });
			return { sent: true };
		} catch {
			return { sent: false, error: 'Activity email provider request failed' };
		}
	}
}
