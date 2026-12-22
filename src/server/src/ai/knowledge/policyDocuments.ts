import { createHash } from 'node:crypto';

/** One row of ai_training_section_v (migration 012; the handbook policy's text since migration 041). */
export interface PolicySectionRow {
	policy_key: string,
	section_key: string,
	category: number,
	title: string,
	summary: string,
	keywords: string,
	rules: { rule_key: string, description: string | null, points: number | null, unit: string | null }[],
	category_title?: string | null   // the policy's own category label (migration 041); older views have none
}

/** A chunk ready to embed and store in AiKnowledgeChunk: one per policy section (research R3), or a handbook piece. */
export interface KnowledgeDocument {
	sourceType: 'scoring_policy' | 'procedure' | 'faq' | 'hosting_rule' | 'venue_list',
	sourceId: string,            // `<policy_key>:<section_key>`, `stsv-2025:<unit>` for the handbook, or an upload's id
	chunkIndex: number,
	title: string,
	content: string,
	contentHash: string,
	audience: 'public' | 'student' | 'manager',
	trust: 'official' | 'staff_written',
	facultyIds?: string[] | null,     // uploads only; null = every faculty
	validUntil?: Date | null,         // uploads only
	authorUserId?: string | null      // uploads only: the administrator who uploaded it
}

/** Category labels of the older policy (hcmus-1028-2020-v1), used only when the view gives no category_title. */
const CATEGORY_NAMES: Record<number, string> = {
	1: 'Academic engagement',
	2: 'Compliance with university regulations',
	3: 'Political, social, cultural, sporting and crime-prevention activities',
	4: 'Citizenship and community engagement',
	5: 'Leadership, organizational and class contributions',
	6: 'Additional incentives'
};

export const sectionSourceId = (policyKey: string, sectionKey: string): string => `${policyKey}:${sectionKey}`;

/** `hcmus-1028-2020-v1:1.3.4` → both keys; null for anything else. */
export function parseSectionSourceId(sourceId: string): { policyKey: string, sectionKey: string } | null {
	const i = sourceId.lastIndexOf(':');
	if (i <= 0) return null;
	const sectionKey = sourceId.slice(i + 1);
	return /^[1-6][.][0-9]+([.][0-9]+)?$/.test(sectionKey) ? { policyKey: sourceId.slice(0, i), sectionKey } : null;
}

function points(p: number | null): string {
	if (p === null || p === undefined || !Number.isFinite(Number(p))) return '';
	const n = Number(p);
	return n > 0 ? ` (+${n})` : ` (${n})`;
}

/**
 * The text embedded for one section: key, title, category, summary, rule lines and keywords. Deterministic, so the
 * content hash only changes when the policy text changes and the indexer can skip unchanged sections.
 */
export function sectionDocument(row: PolicySectionRow): KnowledgeDocument {
	const rules = (row.rules ?? [])
		.filter(r => r.description)
		.map(r => `- ${r.description}${points(r.points)}${r.unit ? `, per ${r.unit}` : ''}`);
	const content = [
		`Training policy section ${row.section_key}: ${row.title}`,
		`Category ${row.category}: ${row.category_title?.trim() || (CATEGORY_NAMES[row.category] ?? '')}`.trim(),
		row.summary,
		...(rules.length > 0 ? ['Rules:', ...rules] : []),
		...(row.keywords?.trim() ? [`Keywords: ${row.keywords.trim()}`] : [])
	].join('\n');
	return {
		sourceType: 'scoring_policy',
		sourceId: sectionSourceId(row.policy_key, row.section_key),
		chunkIndex: 0,
		title: `${row.section_key} ${row.title}`,
		content,
		contentHash: createHash('sha256').update(content).digest('hex'),
		audience: 'public',
		trust: 'official'
	};
}
