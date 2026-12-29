import type { FieldError } from '../helper/adminResponses.ts';
import { IndexingFailedError } from '../ai/knowledge/KnowledgeIndexer.ts';
import type { KnowledgeIndexer } from '../ai/knowledge/KnowledgeIndexer.ts';
import { LLMError } from '../clients/LLMClient.ts';
import { UPLOAD_SOURCE_TYPES, uploadDocuments } from '../ai/knowledge/uploadDocuments.ts';
import type { UploadSourceType } from '../ai/knowledge/uploadDocuments.ts';
import type { KnowledgeSourceSummary, KnowledgeStore } from '../repositories/AiKnowledgeRepository.ts';
import type { AuditEntry } from '../repositories/AdminAudit.ts';

export const MAX_CONTENT_BYTES = 200 * 1024;
const SOURCE_ID = /^[a-z0-9][a-z0-9._-]{0,99}$/;
const FACULTY_ID = /^[A-Za-z0-9_-]{1,32}$/;
const AUDIENCES = ['public', 'student', 'manager'] as const;
const MAX_REASON = 500;
const MAX_TITLE = 200;

export type KnowledgeOutcome =
	| { kind: 'ok', sourceId: string, chunks: number, flaggedChunks: number }
	| { kind: 'invalid', errors: FieldError[] }
	/**
	 * The embedding service failed (`quota`: out of free quota, with the wait the provider asked for when it said).
	 * `saved` of `total` changed pieces were already stored before it failed; uploading again finishes the rest.
	 */
	| { kind: 'unavailable', quota: boolean, retryAfterSeconds?: number, saved: number, total: number };

/**
 * Knowledge sources uploaded by administrators (specs/003 T076, contracts/ai-admin-api.md, Knowledge): procedures, FAQ,
 * hosting rules and the venue list the manager tools read. Uploads are chunked, embedded and indexed (chunks with
 * injection text are kept but flagged and never retrieved); every change writes one AuditLog row.
 */
export class AdminAiKnowledgeService {
	private readonly store: KnowledgeStore;
	private readonly indexer: KnowledgeIndexer;
	private readonly audit: (entry: AuditEntry) => Promise<void>;
	private readonly now: () => number;

	constructor(store: KnowledgeStore, indexer: KnowledgeIndexer, audit: (entry: AuditEntry) => Promise<void>, now: () => number = Date.now) {
		this.store = store;
		this.indexer = indexer;
		this.audit = audit;
		this.now = now;
	}

	async list(query: Record<string, unknown>): Promise<{ kind: 'ok', items: KnowledgeSourceSummary[] } | { kind: 'invalid', errors: FieldError[] }> {
		const errors: FieldError[] = [];
		const type = query.sourceType;
		if (type !== undefined && type !== '' && !(UPLOAD_SOURCE_TYPES as readonly unknown[]).includes(type)) {
			errors.push({ field: 'sourceType', code: 'INVALID_VALUE', message: `Use ${UPLOAD_SOURCE_TYPES.join(', ')}` });
		}
		if (query.flagged !== undefined && query.flagged !== '' && query.flagged !== 'true' && query.flagged !== 'false') {
			errors.push({ field: 'flagged', code: 'INVALID_VALUE', message: 'Use true or false' });
		}
		if (errors.length > 0) return { kind: 'invalid', errors };
		const types = typeof type === 'string' && type !== '' ? [type] : [...UPLOAD_SOURCE_TYPES];
		return { kind: 'ok', items: this.store.listSources ? await this.store.listSources(types, query.flagged === 'true') : [] };
	}

	/**
	 * Body: <code>{ "sourceType": "hosting_rule", "sourceId": "outdoor-events-2026", "title": "…", "contentMd": "…",
	 * "audience": "manager", "facultyIds": null, "validUntil": null, "reason": "…" }</code>. The same source id replaces the
	 * earlier upload; only changed pieces are embedded again.
	 */
	async upload(body: unknown, actorUserId: string): Promise<KnowledgeOutcome> {
		const input = (body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
		const errors: FieldError[] = [];
		const allowed = ['sourceType', 'sourceId', 'title', 'contentMd', 'audience', 'facultyIds', 'validUntil', 'reason'];
		for (const field of Object.keys(input).filter(k => !allowed.includes(k))) errors.push({ field, code: 'UNKNOWN_FIELD', message: 'This field is not accepted' });
		const sourceType = input.sourceType;
		if (!(UPLOAD_SOURCE_TYPES as readonly unknown[]).includes(sourceType)) errors.push({ field: 'sourceType', code: 'INVALID_VALUE', message: `Use ${UPLOAD_SOURCE_TYPES.join(', ')}` });
		const sourceId = typeof input.sourceId === 'string' ? input.sourceId.trim() : '';
		if (!SOURCE_ID.test(sourceId)) errors.push({ field: 'sourceId', code: 'INVALID_VALUE', message: 'Use lower-case letters, digits, dots, dashes and underscores (at most 100)' });
		else if (sourceType === 'procedure' && sourceId.startsWith('stsv-')) errors.push({ field: 'sourceId', code: 'INVALID_VALUE', message: 'stsv- ids belong to the indexed handbook' });
		const title = typeof input.title === 'string' ? input.title.trim().replace(/\s+/g, ' ') : '';
		if (title === '' || title.length > MAX_TITLE) errors.push({ field: 'title', code: 'INVALID_VALUE', message: `Give a title of at most ${MAX_TITLE} characters` });
		const content = typeof input.contentMd === 'string' ? input.contentMd : '';
		if (content.trim() === '') errors.push({ field: 'contentMd', code: 'REQUIRED', message: 'Give the document text' });
		else if (Buffer.byteLength(content, 'utf8') > MAX_CONTENT_BYTES) errors.push({ field: 'contentMd', code: 'TOO_LONG', message: 'Use at most 200 KB' });
		const audience = input.audience === undefined ? (sourceType === 'hosting_rule' || sourceType === 'venue_list' ? 'manager' : 'public') : input.audience;
		if (!(AUDIENCES as readonly unknown[]).includes(audience)) errors.push({ field: 'audience', code: 'INVALID_VALUE', message: `Use ${AUDIENCES.join(', ')}` });
		let facultyIds: string[] | null = null;
		if (input.facultyIds !== undefined && input.facultyIds !== null) {
			if (Array.isArray(input.facultyIds) && input.facultyIds.length > 0 && input.facultyIds.length <= 50
				&& input.facultyIds.every(f => typeof f === 'string' && FACULTY_ID.test(f))) facultyIds = [...new Set(input.facultyIds as string[])];
			else errors.push({ field: 'facultyIds', code: 'INVALID_VALUE', message: 'Use null for every faculty, or a list of faculty ids' });
		}
		let validUntil: Date | null = null;
		if (input.validUntil !== undefined && input.validUntil !== null) {
			const d = typeof input.validUntil === 'string' ? new Date(input.validUntil) : new Date(NaN);
			if (Number.isNaN(d.getTime()) || d.getTime() <= this.now()) errors.push({ field: 'validUntil', code: 'INVALID_VALUE', message: 'Use a future ISO 8601 date, or null' });
			else validUntil = d;
		}
		const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
		if (reason === '' || reason.length > MAX_REASON) errors.push({ field: 'reason', code: 'REQUIRED', message: `Give a reason of at most ${MAX_REASON} characters` });
		if (errors.length > 0) return { kind: 'invalid', errors };

		const docs = uploadDocuments({ sourceType: sourceType as UploadSourceType, sourceId, title, contentMd: content,
			audience: audience as 'public' | 'student' | 'manager', facultyIds, validUntil, authorUserId: actorUserId });
		let report;
		try {
			report = await this.indexer.indexSource(sourceType as UploadSourceType, sourceId, docs);
		} catch (err) {
			// The embedding service failed or is out of quota; nothing was audited.
			const reason = err instanceof IndexingFailedError ? err.reason : err;
			const quota = reason instanceof LLMError && reason.kind === 'quota';
			return { kind: 'unavailable', quota,
				...(quota && reason.retryAfterSeconds !== undefined ? { retryAfterSeconds: reason.retryAfterSeconds } : {}),
				saved: err instanceof IndexingFailedError ? err.saved : 0, total: err instanceof IndexingFailedError ? err.total : docs.length };
		}
		const flaggedChunks = report.flagged;
		await this.audit({ actorUserId, entityType: 'AiKnowledgeChunk', entityId: `${sourceType}:${sourceId}`, action: 'ai.knowledge.upload', reason,
			after: { title, audience, facultyIds, validUntil: validUntil?.toISOString() ?? null, chunks: docs.length, embedded: report.embedded, flaggedChunks } });
		return { kind: 'ok', sourceId, chunks: docs.length, flaggedChunks };
	}

	async remove(sourceType: string, sourceId: string, body: unknown, actorUserId: string): Promise<{ kind: 'ok' } | { kind: 'not_found' } | { kind: 'invalid', errors: FieldError[] }> {
		if (!(UPLOAD_SOURCE_TYPES as readonly string[]).includes(sourceType) || !SOURCE_ID.test(sourceId)) return { kind: 'not_found' };
		const input = (body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
		const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
		if (reason === '' || reason.length > MAX_REASON) return { kind: 'invalid', errors: [{ field: 'reason', code: 'REQUIRED', message: `Give a reason of at most ${MAX_REASON} characters` }] };
		const changed = this.store.deactivateSource ? await this.store.deactivateSource(sourceType, sourceId) : 0;
		if (changed === 0) return { kind: 'not_found' };
		await this.audit({ actorUserId, entityType: 'AiKnowledgeChunk', entityId: `${sourceType}:${sourceId}`, action: 'ai.knowledge.delete', reason,
			before: { activeChunks: changed }, after: { activeChunks: 0 } });
		return { kind: 'ok' };
	}
}
