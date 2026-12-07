import type { PoolClient } from 'pg';
import { Function7Error, requireActor } from './Function7Access.ts';

export interface FacultyEvidence {
	assigned: boolean;
	currentSemesterId: string;
	historicalFaculty: ReadonlyMap<string, string>;
	/** Owner revision for the scope and student facts returned in this snapshot. */
	revision: string;
}

export interface FacultyEvidenceRequest {
	actor: string;
	facultyId: string;
	semesterId: string;
	studentIds: readonly string[];
}

/** The provider must hold its authorization facts through transaction commit. */
export type FacultyEvidenceProvider = (db: PoolClient, request: FacultyEvidenceRequest) => Promise<FacultyEvidence | null>;

export async function trainingEvidenceFacultyMemberships(
	db: PoolClient, request: FacultyEvidenceRequest, provider?: FacultyEvidenceProvider,
) {
	await requireActor(db, request.actor, 'manager', ['score.submit'], true);
	const evidence = await provider?.(db, request);
	if (!evidence?.revision.trim() || !evidence.currentSemesterId.trim()) {
		throw new Function7Error(503, 'FACULTY_EVIDENCE_UNAVAILABLE', 'Authoritative faculty evidence is unavailable');
	}
	if (!evidence.assigned) throw new Function7Error(403, 'FORBIDDEN', 'The faculty is outside your assigned scope');
	let memberships = evidence.historicalFaculty;
	if (request.semesterId === evidence.currentSemesterId) {
		const result = await db.query<{ user_id: string; faculty_id: string }>(
			'SELECT user_id, faculty_id FROM "Student" WHERE user_id = ANY($1::text[]) ORDER BY user_id FOR SHARE',
			[request.studentIds]);
		memberships = new Map(result.rows.map(row => [row.user_id, row.faculty_id]));
	}
	return { memberships, fence: JSON.stringify([evidence.revision, evidence.currentSemesterId]) };
}

export async function authorizeTrainingEvidenceFaculty(
	db: PoolClient, request: FacultyEvidenceRequest, provider?: FacultyEvidenceProvider,
): Promise<string> {
	const { memberships, fence } = await trainingEvidenceFacultyMemberships(db, request, provider);
	for (const student of request.studentIds) {
		const faculty = memberships.get(student);
		if (!faculty) throw new Function7Error(503, 'FACULTY_EVIDENCE_UNAVAILABLE', 'Student faculty cannot be verified');
		if (faculty !== request.facultyId) throw new Function7Error(403, 'FORBIDDEN', 'Student faculty is outside this scope');
	}
	return fence;
}

/** Isolated fixtures supply a controlled snapshot. Application composition supplies no default provider. */
export function controlledTrainingEvidenceFaculty(
	snapshot: (request: FacultyEvidenceRequest) => FacultyEvidence | null,
): FacultyEvidenceProvider {
	return async (_db, request) => snapshot(request);
}
