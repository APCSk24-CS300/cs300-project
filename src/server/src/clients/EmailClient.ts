export interface EmailDeliveryRequest {
	recipientUserId: string;
	message: string;
	idempotencyKey?: string;
}

export interface EmailDeliveryClient {
	available?(): boolean;
	send(request: EmailDeliveryRequest): Promise<{ sent: boolean; error?: string }>;
}

export class ExternalEmailClient implements EmailDeliveryClient {
	available(): boolean {
		return !!process.env.EXTERNAL_EMAIL_SERVICE_URL?.trim();
	}

	async send(request: EmailDeliveryRequest): Promise<{ sent: boolean; error?: string }> {
		const webhookUrl = process.env.EXTERNAL_EMAIL_SERVICE_URL?.trim();
		if (!webhookUrl) return { sent: false, error: 'External Email Service is not configured' };
		try {
			const response = await fetch(webhookUrl, {
				method: 'POST',
				headers: { 'content-type': 'application/json',...(request.idempotencyKey && { 'idempotency-key':request.idempotencyKey }) },
				...(request.idempotencyKey && { signal:AbortSignal.timeout(30_000) }),
				body: JSON.stringify({
					recipientUserId: request.recipientUserId,
					message: request.message
				})
			});
			if (!response.ok) return { sent: false, error: `External Email Service returned ${response.status}` };
			return { sent: true };
		} catch (error) {
			return { sent: false, error: error instanceof Error ? error.message : 'External Email Service failed' };
		}
	}
}
