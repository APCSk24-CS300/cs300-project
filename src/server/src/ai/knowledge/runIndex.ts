import config from '../../config/config.ts';
import { getAiPool } from '../../connections/aiDb.ts';
import { GeminiEmbeddingClient } from '../../clients/EmbeddingClient.ts';
import { LLMError } from '../../clients/LLMClient.ts';
import { AiKnowledgeRepository } from '../../repositories/AiKnowledgeRepository.ts';
import { KnowledgeIndexer, type IndexReport } from './KnowledgeIndexer.ts';
import { loadHandbookDocuments } from './handbookDocuments.ts';

/**
 * Indexes the training policy, then the student handbook, with the production settings (ai_gateway pool, Gemini key).
 * Used at server start and by `npm run ai:index`. Never throws: a failure is logged without the key or Google's text,
 * and the next start carries on. Returns the policy report, or null when the policy could not be indexed.
 */
export async function runPolicyIndex(): Promise<IndexReport | null> {
	if (!config.gemini.apiKey) {
		console.error('[AI] knowledge index skipped: GEMINI_API_KEY is not set');
		return null;
	}
	const indexer = new KnowledgeIndexer(
		new AiKnowledgeRepository(getAiPool()),
		new GeminiEmbeddingClient({ apiKey: config.gemini.apiKey, backupApiKeys: config.gemini.backupApiKeys, model: config.ai.embeddingModel })
	);
	try {
		const r = await indexer.indexPolicySections();
		console.log(`[AI] knowledge index: ${r.sections} sections, ${r.embedded} embedded, ${r.unchanged} unchanged, ${r.deactivated} deactivated`);
		const h = await indexer.indexHandbook(await loadHandbookDocuments());
		console.log(`[AI] handbook index: ${h.sections} pieces, ${h.embedded} embedded, ${h.unchanged} unchanged, ${h.deactivated} deactivated`);
		return r;
	} catch (err) {
		const detail = err instanceof LLMError ? `${err.kind}: ${err.message}` : err instanceof Error ? (err as { code?: string }).code ?? err.name : 'unexpected error';
		console.error(`[AI] ${new Date().toISOString()} kind=knowledge_index_failed detail=${detail}`);
		return null;
	}
}
