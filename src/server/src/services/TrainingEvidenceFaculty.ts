import type { PoolClient } from 'pg';
import { Function7Error, requireActor } from './Function7Access.ts';

export type FacultyEvidence = {
	assigned: boolean;
	/** Owner revision for the scope and student facts returned in this snapshot. */
	revision: string;
} & ({
	currentSemesterId: string;
	historicalFaculty: ReadonlyMap<string, string>;
} | {
	semesterFacts: ReadonlyMap<string, { facultyId: string | null; revision: number }>;
});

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
	if (!evidence?.revision.trim()) {
		throw new Function7Error(503, 'FACULTY_EVIDENCE_UNAVAILABLE', 'Authoritative faculty evidence is unavailable');
	}
	if (!evidence.assigned) throw new Function7Error(403, 'FORBIDDEN', 'The faculty is outside your assigned scope');
	if ('semesterFacts' in evidence) {
		const entries = [...evidence.semesterFacts].sort(([left], [right]) => left.localeCompare(right));
		const memberships = new Map(entries.flatMap(([id, fact]) => fact.facultyId ? [[id, fact.facultyId] as const] : []));
		return { memberships, fence: JSON.stringify({ grant: evidence.revision, students: entries }) };
	}
	if (!evidence.currentSemesterId.trim()) {
		throw new Function7Error(503, 'FACULTY_EVIDENCE_UNAVAILABLE', 'Authoritative faculty evidence is unavailable');
	}
	let memberships = evidence.historicalFaculty;
	if (request.semesterId === evidence.currentSemesterId) {
		const result = await db.query<{ user_id: string; faculty_id: string }>(
			'SELECT user_id, faculty_id FROM "Student" WHERE user_id = ANY($1::text[]) ORDER BY user_id FOR SHARE',
			[request.studentIds]);
		memberships = new Map(result.rows.map(row => [row.user_id, row.faculty_id]));
	}
	return { memberships, fence: JSON.stringify([evidence.revision, evidence.currentSemesterId]) };
}

/** A batch may confirm only a subset of its previewed subjects. */
export function matchesFacultyFence(expected: string, current: string) {
	if (expected === current) return true;
	if (!expected.startsWith('{') || !current.startsWith('{')) return false;
	const before = JSON.parse(expected) as { grant: string; students: [string, { facultyId: string | null; revision: number }][] };
	const after = JSON.parse(current) as typeof before;
	const facts = new Map(before.students);
	return before.grant === after.grant && after.students.every(([id, fact]) =>
		facts.get(id)?.facultyId === fact.facultyId && facts.get(id)?.revision === fact.revision);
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
