import type { DeclarativePolicyInterpretation } from './TrainingPolicyDeclarativeModel.ts';
import type { DeclarativeCandidateContext, PolicyUnit } from './TrainingPolicyDeclarativeEvaluation.ts';
import type { VersionSnapshot } from '../repositories/ParticipationListVersionRepository.ts';
import { canonicalPolicyJson } from './TrainingPolicyJson.ts';

// Closed interpretation profile. A copied name or a changed rule set cannot opt in.
export const officialBaseKey = 'hcmus-1028-2020-handbook-b1';
export const officialBaseDigest = 'c76dd068fa317c38808f6579eca2096884304abaddcb66d32333cf76f9180ae1';

export const schoolWideBaseKey = 'hcmus-1028-2020-handbook-b1-school-wide';
export const schoolWideBaseDigest = '8a5b38f8356ca9e8b29e4bfd7b4e44dc9138741fc674b7aa8c2320708c3e91e0';

export function requiredOfficialBaseDigest(key: string) {
	if (key === officialBaseKey) return officialBaseDigest;
	if (key === schoolWideBaseKey) return schoolWideBaseDigest;
	return undefined;
}

export function usesOfficialBase(policy:DeclarativePolicyInterpretation) {
	const digest = requiredOfficialBaseDigest(policy.policyKey);
	return digest !== undefined && policy.packageDigest === digest;
}

export interface OfficialBase {
	kind:'official_base_v1';
	studentId:string;
	registrationId:string;
	activityId:string;
	semesterId:string;
	ruleKey:string;
	packageDigest:string;
	lane:'base_activity';
	unit:PolicyUnit;
	achievementRef?:never;
}

export function officialBaseIdentity(policy:DeclarativePolicyInterpretation, activityId:string, semesterId:string,
	studentId:string, ruleKey:string, snapshot:Pick<VersionSnapshot,'participants'>): OfficialBase | null {
	const capability = policy.rules[ruleKey];
	const matches = snapshot.participants.filter(row => row.student.studentNumber === studentId);
	if (!usesOfficialBase(policy) || !capability || capability.baseProjection === 'none' ||
		capability.rule.metadata.points <= 0 || matches.length !== 1 || !matches[0].student.registrationId ||
		matches[0].attendedCount <= 0 || matches[0].attendedCount !== new Set(matches[0].attendedSessionIds).size) return null;
	const { group } = capability;
	const unit:PolicyUnit = group.scope === 'semester' ? { kind:'semester' } :
		{ kind:'occurrence',occurrenceKind:group.occurrenceKind!,occurrenceRef:activityId };
	return { kind:'official_base_v1',studentId,registrationId:matches[0].student.registrationId,
		activityId,semesterId,ruleKey,packageDigest:policy.packageDigest,lane:'base_activity',unit };
}

export function matchesOfficialBase(stored:unknown, expected:OfficialBase) {
	return !!stored && canonicalPolicyJson(stored) === canonicalPolicyJson(expected);
}

export function officialBaseContext(identity:OfficialBase):DeclarativeCandidateContext {
	return { subjectRef:identity.studentId,semesterId:identity.semesterId,lane:identity.lane,unit:identity.unit,
		officialBase:identity,facts:{ 'participation.officialEligible':{ status:'verified',value:true } } };
}
