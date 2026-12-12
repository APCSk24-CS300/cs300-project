import { createHash } from 'node:crypto';
import type { PreviewRecord } from '../repositories/Function7PreviewRepository.ts';
import { Function7Error } from './Function7Access.ts';

export const previewEtag = (preview: { import_id: string; version: number }) => `"${preview.import_id}:${preview.version}"`;

export function fingerprint(value: unknown): string {
	return createHash('sha256').update(JSON.stringify(value)).digest('base64url');
}

export function checkPreview<Receipt>(
	preview: PreviewRecord<unknown, unknown, Receipt>, ifMatch: string | undefined, now: Date, replay?: string,
): Receipt | undefined {
	if (!ifMatch) throw new Function7Error(428, 'PRECONDITION_REQUIRED', 'If-Match is required');
	if (ifMatch !== previewEtag(preview)) throw new Function7Error(412, 'PRECONDITION_FAILED', 'Reload the current preview');
	if (preview.status === 'confirmed') {
		if (replay && preview.result?.fingerprint === replay) return preview.result.receipt;
		throw new Function7Error(409, 'ALREADY_CONFIRMED', 'The preview was already confirmed');
	}
	if (preview.status === 'cancelled') throw new Function7Error(409, 'INVALID_STATE', 'The preview was cancelled');
	if (preview.expires_at <= now) throw new Function7Error(409, 'IMPORT_EXPIRED', 'Create a new preview');
}
