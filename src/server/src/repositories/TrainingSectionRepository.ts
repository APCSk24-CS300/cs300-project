import type { Pool } from 'pg';
import { TrainingPolicyTextRepository, type PolicyDisplayText } from './TrainingPolicyTextRepository.ts';
import { readCurrentTrainingPolicy } from './TrainingPolicyRepository.ts';

/** One section as the activity form lists it (openapi `TrainingSection`). */
export interface TrainingSection {
	policyKey: string,
	sectionKey: string,
	category: number,
	title: string,
	summary: string,
	display?: PolicyDisplayText
}

/** The section catalog of the current training policy (specs/010 FR-001). */
export interface TrainingSectionStore {
	listCurrent(): Promise<{ policyKey: string | null, items: TrainingSection[] }>,
	/** Title of one section, or null when the pair does not exist. */
	titleOf(policyKey: string, sectionKey: string): Promise<string | null>
}

/** TrainingSectionStore over TrainingPolicySection and TrainingPolicySectionText (migrations 010 and 012), main pool. */
export class TrainingSectionRepository implements TrainingSectionStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	async listCurrent(): Promise<{ policyKey: string | null, items: TrainingSection[] }> {
		const { policy } = await readCurrentTrainingPolicy(this.pool);
		if (policy?.kind !== 'resolved') return { policyKey: null, items: [] };
		const { policyKey } = policy.binding;
		if (policy.policy.config) {
			const text = await new TrainingPolicyTextRepository(this.pool).load(policyKey);
			const bySection = new Map<string, TrainingSection>();
			for (const rule of policy.policy.rules.values()) {
				if (!rule.config?.activityAward || rule.config.eligibility === 'review_required') continue;
				const existing = bySection.get(rule.section);
				if (existing) existing.summary += ' / ' + rule.applicability;
				else bySection.set(rule.section, { policyKey, sectionKey:rule.section,category:rule.category,
					title:rule.section + ' ' + rule.applicability, summary:rule.applicability, display:text.display('section',rule.section) });
			}
			return { policyKey, items:[...bySection.values()].sort((a,b) => a.sectionKey.localeCompare(b.sectionKey,undefined,{ numeric:true })) };
		}
		const { rows } = await this.pool.query<{ section_key: string, category: number, title: string, summary: string,
	display?: PolicyDisplayText }>(
			`SELECT s.section_key, s.category::int AS category, t.title, t.summary
			 FROM "TrainingPolicySection" s
			 JOIN "TrainingPolicySectionText" t USING (policy_key, section_key)
			 WHERE s.policy_key = $1
			 ORDER BY string_to_array(s.section_key, '.')::int[]`, [policyKey]);
		return { policyKey, items: rows.map(r => ({ policyKey, sectionKey: r.section_key, category: r.category, title: r.title, summary: r.summary })) };
	}

	async titleOf(policyKey: string, sectionKey: string): Promise<string | null> {
		const { rows } = await this.pool.query<{ title: string }>(
			`SELECT t.title FROM "TrainingPolicySection" s
			 JOIN "TrainingPolicySectionText" t USING (policy_key, section_key)
			 WHERE s.policy_key = $1 AND s.section_key = $2`, [policyKey, sectionKey]);
		return rows[0]?.title ?? null;
	}
}
