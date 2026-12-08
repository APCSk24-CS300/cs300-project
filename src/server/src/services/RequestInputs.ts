import { RequestError } from '../middleware/RequireRequestAccess.ts';
import { parseRequestId } from '../repositories/RequestWorkflowRepository.ts';
import type { Request } from 'express';
import type { components } from '../../../client/src/types/openapi.gen.js';

export type RequestSchemas = components['schemas'];

export function invalidRequest(message = 'Provide valid request fields'): never {
	throw new RequestError(422, 'VALIDATION_FAILED', message);
}

export function requestBody(value: unknown, keys: string[]) {
	if (!value || typeof value !== 'object' || Array.isArray(value) ||
		Object.keys(value).some(key => !keys.includes(key))) return invalidRequest();
	return value as Record<string, unknown>;
}

export function requestText(value: unknown, max = 16_000): string {
	if (typeof value !== 'string' || !value.trim() || value.length > max || value.includes('\0')) return invalidRequest();
	return value.trim();
}

export function optionalRequestText(value: unknown, max = 256) {
	return value === undefined ? undefined : requestText(value, max);
}

export function requestIdList(value: unknown, kind: 'numeric' | 'handle') {
	if (!Array.isArray(value) || value.length > 100 || new Set(value).size !== value.length ||
		value.some(id => typeof id !== 'string' || (kind === 'numeric'
			? parseRequestId(id)?.namespace !== 'appeal'
			: !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)))) return invalidRequest();
	return value as string[];
}

export function requestSemester(value: unknown) {
	if (typeof value !== 'string' || !/^[1-9]\d{0,9}$/.test(value) || Number(value) > 2147483647) return invalidRequest();
	return value;
}

export function requestKey(req: Request) {
	const key = req.get('Idempotency-Key');
	if (!key?.trim()) throw new RequestError(428, 'PRECONDITION_REQUIRED', 'Supply an idempotency key');
	return requestText(key, 512);
}

export function requestVersion(req: Request) {
	const header = req.get('If-Match');
	if (!header) throw new RequestError(428, 'PRECONDITION_REQUIRED', 'Supply the request version');
	const match = /^"([0-9]{1,10})"$/.exec(header);
	if (!match || Number(match[1]) > 2147483647) throw new RequestError(400, 'VALIDATION_FAILED', 'Supply one strong request ETag');
	return Number(match[1]);
}
