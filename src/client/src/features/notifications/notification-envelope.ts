import { unwrap, unwrapServiceResponse, type ServiceResponseEnvelope } from '@/libs/api-client';

export type Envelope<T> = { success: boolean; data: T } | ServiceResponseEnvelope<T>;

/** Live Express responses use payload.data; the documented contract and MSW use data. */
export function unwrapNotification<T>(envelope: Envelope<T>): T {
	return 'payload' in envelope ? unwrapServiceResponse(envelope) : unwrap(envelope);
}
