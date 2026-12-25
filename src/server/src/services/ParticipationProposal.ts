import type { ProposalEvidence } from '../repositories/ParticipationReviewRepository.ts';
import type { VersionParticipant } from '../repositories/ParticipationListVersionRepository.ts';
import { fingerprint } from './Function7PreviewService.ts';

const unique = (ids: string[]) => new Set(ids).size === ids.length;

export function evaluateSavedParticipation(evidence: ProposalEvidence) {
	const { registrations, sessions, activity } = evidence;
	const sessionIds = new Set(sessions.map(session => session.sessionId));
	const registrationsById = new Map(registrations.map(registration => [registration.registrationId, registration]));
	const savedSessions = sessions.filter(session => session.saved).length;
	const totalSessions = sessions.length;
	const minimum = activity.minimum;
	const threshold = minimum !== null && Number.isInteger(minimum) && minimum >= 1 && minimum <= totalSessions ? minimum : null;
	const registrationValid = registrationsById.size === registrations.length && unique(registrations.map(row => row.studentNumber))
		&& registrations.every(row => row.studentIdentity && row.studentNumber.trim() && row.confirmedAt
			&& Number.isFinite(Date.parse(row.confirmedAt)) && row.sessionIds.length > 0 && unique(row.sessionIds)
			&& row.sessionIds.every(id => sessionIds.has(id)));

	const attended = new Map<string, string[]>();
	const attendanceValid = sessionIds.size === totalSessions && sessions.every(session => {
		if (!session.valid || (!session.saved && session.members.length) || !unique(session.members.map(row => row.studentNumber))
			|| !unique(session.members.map(row => row.registrationId))) return false;
		return session.members.every(member => {
			const registration = registrationsById.get(member.registrationId);
			if (registration?.studentNumber !== member.studentNumber || !registration.sessionIds.includes(session.sessionId)) return false;
			const counted = attended.get(member.registrationId) ?? [];
			counted.push(session.sessionId);
			attended.set(member.registrationId, counted);
			return true;
		});
	});
	const blockers = [
		...(!totalSessions ? ['NO_CONFIGURED_SESSIONS'] as const : []),
		...(savedSessions < totalSessions ? ['INCOMPLETE_ATTENDANCE'] as const : []),
		...(!registrationValid ? ['REGISTRATION_EVIDENCE_UNAVAILABLE'] as const : []),
		...(threshold === null ? ['INVALID_THRESHOLD'] as const : []),
		...(!attendanceValid ? ['DATA_INTEGRITY_VIOLATION'] as const : []),
	];
	const hasProposal = blockers.length === 0;
	const mandatory = sessions.filter(session => session.mandatory).map(session => session.sessionId);
	const required = new Map(evidence.ownerEligibility?.required.map(row => [row.registrationId, row.sessionIds]));
	const evaluated = hasProposal ? registrations.map(({ registrationId, studentNumber, studentName }) => {
		const attendedSessionIds = attended.get(registrationId) ?? [];
		return { student: { registrationId, studentNumber, studentName }, attendedSessionIds, attendedCount: attendedSessionIds.length,
			eligible: threshold !== null && attendedSessionIds.length >= threshold &&
				(required.get(registrationId) ?? mandatory).every(id => attendedSessionIds.includes(id)) };
	}) : [];
	return { hasProposal, blockers, evaluated };
}

/** The comparison key omits the latest version to avoid changing when the same evidence is published. */
export const participationEvidenceKey = (evidence: ProposalEvidence) => fingerprint(['uc21-evidence-v1', evidence]);

export function matchesOfficialParticipationEvidence(evidence: ProposalEvidence, evidenceKey: string) {
	return participationEvidenceKey(evidence) === evidenceKey && evaluateSavedParticipation(evidence).hasProposal &&
		evidence.completion.length === 1 && !!evidence.completion[0].completedAt;
}

export function proposalDifferences(evaluated: ReturnType<typeof evaluateSavedParticipation>['evaluated'], confirmed: VersionParticipant[]) {
	const previous = new Map(confirmed.map(row => [row.student.studentNumber, row]));
	const counts = { participantCount: 0, addedCount: 0, removedCount: 0, unchangedCount: 0 };
	const items = evaluated.map<{
		student: VersionParticipant['student']; difference: 'added' | 'removed' | 'unchanged';
		proposedAttendedCount: number | null; confirmedAttendedCount: number | null;
	}>(row => {
		const existing = previous.get(row.student.studentNumber);
		previous.delete(row.student.studentNumber);
		let difference: 'added' | 'removed' | 'unchanged' = 'unchanged';
		if (row.eligible) {
			counts.participantCount++;
			if (existing) counts.unchangedCount++;
			else { difference = 'added'; counts.addedCount++; }
		} else if (existing) {
			difference = 'removed';
			counts.removedCount++;
		}
		return { student: row.student, difference, proposedAttendedCount: row.attendedCount,
			confirmedAttendedCount: existing?.attendedCount ?? null };
	});
	for (const row of previous.values()) {
		counts.removedCount++;
		items.push({ student: row.student, difference: 'removed', proposedAttendedCount: null, confirmedAttendedCount: row.attendedCount });
	}
	return { items, ...counts };
}
