export interface EmailDeliveryRequest {
	recipientUserId: string;
	message: string;
}

export interface EmailDeliveryClient {
	send(request: EmailDeliveryRequest): Promise<{ sent: boolean; error?: string }>;
}

export class ExternalEmailClient implements EmailDeliveryClient {
	async send(_request: EmailDeliveryRequest): Promise<{ sent: boolean; error?: string }> {
		return { sent: false, error: 'External Email Service is not configured' };
	}
}
