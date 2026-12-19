import { distinctEntitlementRevision, type PolicyInterpretation } from './TrainingPolicyInterpretation.ts';
import { createHash } from 'node:crypto';

export const isCanonicalAchievement = (value: string) => /^achievement:[0-9a-f]{64}$/i.test(value);
export const isOccurrenceDisplayCode = (value: string) => /^NONACT-\d+-[A-Z0-9-]+-[0-9A-F]{12}$/i.test(value);

/** A reviewer supplies one stable issuer and achievement reference across both Request types. */
export function reviewedOccurrenceRef(reference: string | undefined) {
	const value = reference?.normalize('NFKC').trim();
	if (!value || value.length > 200 || /\p{Cc}/u.test(value) || isOccurrenceDisplayCode(value) || isCanonicalAchievement(value)) return;
	if (value.startsWith('existing:')) {
		const existing = value.slice('existing:'.length);
		return existing && existing.trim() === existing && !isOccurrenceDisplayCode(existing) ? existing : undefined;
	}
	return 'achievement:' + createHash('sha256').update(value.replace(/\s+/gu,' ').toLowerCase()).digest('hex');
}

export function policyOccurrenceKey(studentId: string, occurrenceRef: string) {
	return JSON.stringify([studentId, occurrenceRef]);
}

export function activityPolicyEntitlementRef(studentId: string, activityId: string, group: string, occurrenceRef = activityId) {
	return JSON.stringify([studentId, activityId, group, occurrenceRef]);
}

/** Reuse the occurrence/group identity with the verified source reference in the subject slot. */
export function policyOccurrenceEntitlementRef(studentId: string, occurrenceRef: string, group: string) {
	return activityPolicyEntitlementRef(studentId,occurrenceRef,group);
}

export function isActivityBaseReplacement(policy: PolicyInterpretation, baseRule: string, selectedRule: string) {
	if (policy.config) return false;
	const selected = policy.rules.get(selectedRule);
	return baseRule === '1.3.2.participation' && selectedRule !== baseRule && selected?.group === '1.3.2.contestant';
}

export function spansScoringSemesters(claims: readonly { semesterId: string }[]) {
	return new Set(claims.map(claim => claim.semesterId)).size > 1;
}

interface OccurrenceClaim {
	semesterId: string;
	ruleKey: string;
	section: string;
	group: string;
	entitlementRef?: string;
}

/** Compares one student's claims for one real occurrence. A reference alone never proves distinct awards. */
export function conflictsOnPolicyOccurrence(claims: readonly OccurrenceClaim[], policy?: string | PolicyInterpretation) {
	if (claims.length < 2) return false;
	if (spansScoringSemesters(claims) || new Set(claims.map(claim => claim.group)).size !== claims.length ||
		new Set(claims.map(claim => claim.ruleKey)).size !== claims.length) return true;
	if (typeof policy === 'object' && policy.config) {
		// The handbook enumerates the outcomes that can share a case. Other
		// overlaps require review rather than inheriting historical stacking.
		return claims.some((a, index) => claims.slice(index + 1).some(b => {
			const excludes = (claim: OccurrenceClaim, other: OccurrenceClaim) => {
				const exclusion = policy.rules.get(claim.ruleKey)?.config?.excludes;
				return exclusion?.scope === 'occurrence' && exclusion.sections.includes(other.section);
			};
			return !excludes(a, b) && !excludes(b, a);
		}));
	}
	const distinct = (typeof policy === 'string' ? policy : policy?.revision) === distinctEntitlementRevision;
	const trustedRefs = new Set(claims.map(claim => claim.entitlementRef));
	const trustedDistinct = claims.every(claim => claim.entitlementRef?.trim()) && trustedRefs.size === claims.length;
	if (new Set(claims.map(claim => claim.section)).size > 1 && !(distinct && trustedDistinct)) return true;
	// Reprimand and warning describe alternative deductions for the same violation.
	const exclusiveSections = distinct ? ['2.1'] : ['4.2', '4.3', '1.3.2', '3.1'];
	return exclusiveSections.some(section => claims.filter(claim => claim.section === section).length > 1);
}
