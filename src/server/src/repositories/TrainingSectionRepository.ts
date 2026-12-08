import type { Pool } from 'pg';

/** One section as the activity form lists it (openapi `TrainingSection`). */
export interface TrainingSection {
	policyKey: string,
	sectionKey: string,
	category: number,
	title: string,
	summary: string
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
		const policy = await this.pool.query<{ policy_key: string }>(
			'SELECT policy_key FROM "TrainingPolicy" ORDER BY created_at DESC, policy_key DESC LIMIT 1');
		const policyKey = policy.rows[0]?.policy_key ?? null;
		if (!policyKey) return { policyKey: null, items: [] };
		const { rows } = await this.pool.query<{ section_key: string, category: number, title: string, summary: string }>(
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
