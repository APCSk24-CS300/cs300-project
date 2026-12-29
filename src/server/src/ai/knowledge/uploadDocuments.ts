import { createHash } from 'node:crypto';
import { MAX_CHUNK_CHARS, pieces } from './handbookDocuments.ts';
import type { KnowledgeDocument } from './policyDocuments.ts';

export const UPLOAD_SOURCE_TYPES = ['procedure', 'faq', 'hosting_rule', 'venue_list'] as const;
export type UploadSourceType = typeof UPLOAD_SOURCE_TYPES[number];

export interface KnowledgeUpload {
	sourceType: UploadSourceType,
	sourceId: string,
	title: string,
	contentMd: string,
	audience: 'public' | 'student' | 'manager',
	facultyIds: string[] | null,
	validUntil: Date | null,
	authorUserId: string
}

/**
 * The chunks of an uploaded document (specs/003 T076): paragraphs (split at blank lines) packed into pieces of at most
 * MAX_CHUNK_CHARS, each starting with the document title so the model can cite it. Deterministic, so an unchanged upload
 * re-embeds nothing. Uploads by administrators are the Student Affairs Office's official documents.
 */
export function uploadDocuments(u: KnowledgeUpload): KnowledgeDocument[] {
	const header = u.title.trim();
	const paragraphs = u.contentMd.replace(/\r\n/g, '\n').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
	return pieces(paragraphs, MAX_CHUNK_CHARS - header.length - 1).map((text, chunkIndex) => {
		const content = `${header}\n${text}`;
		return {
			sourceType: u.sourceType, sourceId: u.sourceId, chunkIndex, title: header, content,
			contentHash: createHash('sha256').update(content).digest('hex'),
			audience: u.audience, trust: 'official',
			facultyIds: u.facultyIds, validUntil: u.validUntil, authorUserId: u.authorUserId
		};
	});
}
