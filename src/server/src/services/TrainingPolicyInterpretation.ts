import { createHash } from 'node:crypto';

export const policyKey = 'hcmus-1028-2020-v1';
export const interpretationRevision = 'function7-v2.1';
export const distinctEntitlementRevision = 'function7-v2.2';
export const categoryCaps = [20, 25, 20, 25, 10, 20] as const;

export interface PolicyMetadata {
	definition: Record<string, unknown>;
	sections: { sectionKey: string; category: number }[];
	rules: { ruleKey: string; sectionKey: string; metadata: Record<string, unknown> }[];
}

export interface Rule {
	key: string;
	section: string;
	category: number;
	group: string;
	scope: 'semester' | 'occurrence';
	points: number | null;
	maxPoints?: number;
	maxOccurrences?: number;
	requires?: string;
	excludesSection?: string;
	applicability: string;
	requiresSessions: boolean;
	measurement?: { minimum: number; maximumExclusive: number; strictMinimum: boolean };
	override?: 'orientation';
}

export interface AssessmentGroup {
	section: string;
	zero: boolean;
}

export interface PolicyInterpretation {
	policyKey: string;
	revision: string;
	rules: ReadonlyMap<string, Rule>;
	assessments: ReadonlyMap<string, AssessmentGroup>;
}

function normalize(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(normalize);
	if (value && typeof value === 'object') {
		return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
			.map(([key, item]) => [key, normalize(item)]));
	}
	return value;
}

export function metadataFingerprint(metadata: PolicyMetadata): string {
	const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
	return createHash('sha256').update(JSON.stringify(normalize({
		definition: metadata.definition,
		sections: [...metadata.sections].sort((a, b) => compare(a.sectionKey, b.sectionKey)),
		rules: [...metadata.rules].sort((a, b) => compare(a.ruleKey, b.ruleKey)),
	}))).digest('hex');
}

const semesterRules = new Set([
	'1.1.compliance', '1.3.3.club', '2.1.compliance', '2.4.survey', '2.5.absence',
	'3.6.club', '4.6.compliance', '4.6.violation', '5.2.attendance', '5.2.contribution',
	'5.2.peer', '6.2.orphan', '6.3.hardship',
]);

function identity(key: string, section: string) {
	if (key.startsWith('1.2.gpa-')) return { scope: 'semester', group: 'gpa' } as const;
	if (key.startsWith('1.2.improvement-')) return { scope: 'semester', group: 'gpa-improvement' } as const;
	if (section === '4.6' || section === '5.1') return { scope: 'semester', group: section } as const;
	if (semesterRules.has(key)) return { scope: 'semester', group: key === '2.5.absence' ? 'orientation' : key } as const;
	const contestant = key !== section + '.organizer' && key !== section + '.collaborator';
	if ((section === '1.3.2' || section === '3.1') && contestant) {
		return { scope: 'occurrence', group: section + '.contestant' } as const;
	}
	if (section === '1.3.1' && key !== '1.3.1.participation') {
		return { scope: 'occurrence', group: '1.3.1.prize' } as const;
	}
	return { scope: 'occurrence', group: section === '6.1' ? '6.1.commendation' : key } as const;
}

/** Resolution V2 interpretation pinned to the complete immutable upstream snapshot. */
export function loadTrainingPolicy(key: string, revision: string, metadata: PolicyMetadata): PolicyInterpretation | undefined {
	if (key !== policyKey || ![interpretationRevision, distinctEntitlementRevision].includes(revision) || metadataFingerprint(metadata) !== '0bbda1fa35b9a59175ce2dc4112bfb95327b0b301683db5b002113c4bc67b944') return;
	const rules = new Map<string, Rule>();
	const assessments = new Map<string, AssessmentGroup>();
	const categories = new Map(metadata.sections.map(section => [section.sectionKey, section.category]));
	for (const row of metadata.rules) {
		const { ruleKey, sectionKey, metadata: value } = row;
		const group = revision === distinctEntitlementRevision &&
			['1.3.2', '3.1'].includes(sectionKey) &&
			(ruleKey === sectionKey + '.organizer' || ruleKey === sectionKey + '.collaborator')
			? { scope: 'occurrence' as const, group: sectionKey + '.organizing-role' }
			: identity(ruleKey, sectionKey);
		const rule: Rule = {
			key: ruleKey, section: sectionKey, category: categories.get(sectionKey)!,
			...group, points: value.points as number | null,
			...(typeof value.maxPoints === 'number' && { maxPoints: value.maxPoints }),
			...(typeof value.maxOccurrences === 'number' && { maxOccurrences: value.maxOccurrences }),
			...(typeof value.requires === 'string' && { requires: value.requires }),
			...(typeof value.excludesSection === 'string' && { excludesSection: value.excludesSection }),
			applicability: String(value.description),
			requiresSessions: sectionKey === '3.1' && group.group === '3.1.contestant',
			...(typeof value.measurement === 'string' && typeof value.minimum === 'number' &&
				typeof value.maximumExclusive === 'number' && { measurement: {
					minimum: value.minimum, maximumExclusive: value.maximumExclusive, strictMinimum: value.strictMinimum === true,
				} }),
			...(ruleKey === '2.5.absence' && { override: 'orientation' }),
		};
		rules.set(ruleKey, rule);
		if (rule.scope === 'semester') assessments.set(rule.group, {
			section: sectionKey, zero: rule.group === 'gpa' || rule.group === 'gpa-improvement',
		});
	}
	return { policyKey: key, revision, rules, assessments };
}
