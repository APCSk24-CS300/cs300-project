import type { PoolClient } from 'pg';
import { handbookPolicyKey } from '../services/TrainingPolicyInterpretation.ts';

export type PolicyTextKind = 'category' | 'section' | 'rule' | 'scoring_group' | 'assessment_group';
export type PolicyTextLocale = 'vi' | 'en';

export interface PolicyText {
	label: string;
	description: string | null;
	sourceReference: string | null;
}

export type PolicyDisplayText = Record<PolicyTextLocale, { label: string; description: string | null }>;

export interface PolicyTextCatalogue {
	get(kind: PolicyTextKind, key: string, locale: PolicyTextLocale,
		fallback?: { label?: string; description?: string }): PolicyText;
	display(kind: PolicyTextKind, key: string): PolicyDisplayText | undefined;
}

export interface PolicyTextStore {
	load(policyKey: string): Promise<PolicyTextCatalogue>;
}

interface TextRow {
	entity_kind: PolicyTextKind;
	entity_key: string;
	locale: PolicyTextLocale;
	label: string;
	description: string;
	source_reference: string;
}

const rowKey = (kind: PolicyTextKind, key: string, locale: PolicyTextLocale) =>
	JSON.stringify([kind, key, locale]);

/** Loads both display locales in one query using the caller's restricted pool or transaction. */
export class TrainingPolicyTextRepository implements PolicyTextStore {
	private readonly db: Pick<PoolClient, 'query'>;

	constructor(db: Pick<PoolClient, 'query'>) {
		this.db = db;
	}

	async load(policyKey: string): Promise<PolicyTextCatalogue> {
		const entries = new Map<string, PolicyText>();
		if (policyKey === handbookPolicyKey) {
			const { rows } = await this.db.query<TextRow>(`
				SELECT entity_kind, entity_key, locale, label, description, source_reference
				FROM public."TrainingPolicyLocalizedText" WHERE policy_key = $1
			`, [policyKey]);
			for (const row of rows) {
				entries.set(rowKey(row.entity_kind, row.entity_key, row.locale), {
					label: row.label, description: row.description, sourceReference: row.source_reference,
				});
			}
		}
		return {
			display(kind, key) {
				const vi = entries.get(rowKey(kind, key, 'vi'));
				const en = entries.get(rowKey(kind, key, 'en'));
				if (!vi || !en) return undefined;
				return { vi: { label: vi.label, description: vi.description },
					en: { label: en.label, description: en.description } };
			},
			get(kind, key, locale, fallback) {
				return entries.get(rowKey(kind, key, locale)) ?? {
					label: fallback?.label?.trim() ? fallback.label : key,
					description: fallback?.description ?? null,
					sourceReference: null,
				};
			},
		};
	}
}
