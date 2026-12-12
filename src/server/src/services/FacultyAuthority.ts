import type { PoolClient } from 'pg';
import { readRequestActor, type RequestActor, type RequestReviewScopeProvider, type RequestScope } from '../middleware/RequireRequestAccess.ts';
import type { ManagedRequest } from '../repositories/RequestWorkflowRepository.ts';
import { fenceFacultyAuthority, readActivityCandidates, readCertifiedFaculties, readCurrentFaculty,
	readFacultyCandidates, readManagerFaculties, readOffice, readOfficeMemberships } from '../repositories/FacultyAuthorityRepository.ts';
import type { FacultyEvidenceProvider } from './TrainingEvidenceFaculty.ts';
import type { RequestRoutingProvider } from './RequestAssignmentService.ts';
import type { WindowAuthority } from './FacultyAppealWindowService.ts';
import { currentSemesterCandidates, resolveCurrentSemester, semesterSourceUnavailable, type SemesterReference } from '../repositories/SemesterRepository.ts';

type Permission = 'score.submit' | 'appeal.review' | 'appeal.window.manage';
type FacultyFact = { kind: 'verified'; facultyId: string; revision?: number } |
	{ kind: 'no_membership' | 'unsupported_history' | 'unavailable' };

function eligible(actor: RequestActor | null, permission: Permission) {
	return actor?.active && !actor.mustChangePassword && actor.roles.length === 1 &&
		actor.roles[0] === 'manager' && actor.permissions.includes(permission);
}

/** Controlled composition supplies the stable Student Affairs organization identity. */
export class FacultyAuthority {
	constructor(private readonly officeId: string) {
		if (!/^[1-9]\d{0,18}$/.test(officeId) || BigInt(officeId) > 9223372036854775807n) {
			throw new Error('Configure the Student Affairs organization by its stable identifier');
		}
	}

	private async officeReady(db: PoolClient) {
		return await fenceFacultyAuthority(db) && await readOffice(db, this.officeId);
	}

	async currentFaculty(db: PoolClient, student: string): Promise<FacultyFact> {
		if (!await fenceFacultyAuthority(db)) return { kind: 'unavailable' };
		const facultyId = await readCurrentFaculty(db, student);
		return facultyId ? { kind: 'verified', facultyId } : { kind: 'no_membership' };
	}

	async semesterFaculty(db: PoolClient, student: string, semester: string): Promise<FacultyFact> {
		if (!await fenceFacultyAuthority(db)) return { kind: 'unavailable' };
		const [fact] = await readCertifiedFaculties(db, semester, [student]);
		if (!fact) return { kind: 'unsupported_history' };
		return fact.faculty_id ? { kind: 'verified', facultyId: fact.faculty_id, revision: fact.revision } : { kind: 'no_membership' };
	}

	async currentSemesterFaculty(db: PoolClient, student: string) {
		if (!await fenceFacultyAuthority(db)) return { kind: 'unavailable' as const };
		try {
			const { rows } = await db.query<SemesterReference & { faculty_id: string | null; revision: number | null }>(`
				SELECT term.*, f.faculty_id, f.revision FROM (${currentSemesterCandidates}) term
				LEFT JOIN LATERAL public.certified_faculty_for(ARRAY[$1]::text[], term.id::integer) f ON true`, [student]);
			const term = resolveCurrentSemester(rows.map(({ id, code }) => ({ id, code })));
			if (term.kind !== 'resolved') return term;
			const [row] = rows;
			const faculty: FacultyFact = row.revision === null ? { kind: 'unsupported_history' } : row.faculty_id
				? { kind: 'verified', facultyId: row.faculty_id, revision: row.revision } : { kind: 'no_membership' };
			return { ...term, faculty };
		} catch (error) {
			if (semesterSourceUnavailable(error)) return { kind: 'unavailable' as const };
			throw error;
		}
	}

	private async manager(db: PoolClient, manager: string, permission: Permission) {
		if (!await this.officeReady(db)) return null;
		const actor = await readRequestActor(db, manager);
		if (!eligible(actor, permission)) return { membership: [], assignments: [] };
		const membership = await readOfficeMemberships(db, this.officeId, [manager]);
		return { membership, assignments: membership.length ? await readManagerFaculties(db, manager) : [] };
	}

	async listAssignedFaculties(db: PoolClient, manager: string, permission: Permission) {
		const result = await this.manager(db, manager, permission);
		return result?.assignments.filter(row => row.active).map(row => row.faculty_id) ?? null;
	}

	async facultyGrant(db: PoolClient, manager: string, faculty: string, permission: Permission) {
		const result = await this.manager(db, manager, permission);
		if (!result) return { kind: 'unavailable' as const };
		const assignment = result.assignments.find(row => row.faculty_id === faculty);
		if (!assignment?.active) return { kind: assignment ? 'revoked' as const : 'out_of_scope' as const };
		return { kind: 'allowed' as const, revision: JSON.stringify([assignment.revision, result.membership.map(row => row.membership_id)]) };
	}

	readonly scoreEvidence: FacultyEvidenceProvider = async (db, input) => {
		const grant = await this.facultyGrant(db, input.actor, input.facultyId, 'score.submit');
		if (grant.kind === 'unavailable') return null;
		const rows = grant.kind === 'allowed' ? await readCertifiedFaculties(db, input.semesterId, input.studentIds) : [];
		return {
			assigned: grant.kind === 'allowed', revision: grant.kind === 'allowed' ? grant.revision : 'denied',
			semesterFacts: new Map(rows.map(row => [row.student_user_id, { facultyId: row.faculty_id, revision: row.revision }]))
		};
	};

	readonly listScoringFaculties = (db: PoolClient, manager: string) => this.listAssignedFaculties(db, manager, 'score.submit');

	private facultyForRequest(db: PoolClient, head: Pick<ManagedRequest, 'kind' | 'ownerId' | 'semesterId'>) {
		return head.kind === 'non_activity_score_appeal'
			? this.semesterFaculty(db, head.ownerId, String(head.semesterId))
			: this.currentFaculty(db, head.ownerId);
	}

	private async candidates(db: PoolClient, scope: RequestScope) {
		if (scope.kind === 'activity') return await fenceFacultyAuthority(db) ? readActivityCandidates(db, scope.id) : null;
		if (!await this.officeReady(db)) return null;
		const candidates = await readFacultyCandidates(db, scope.id);
		const members = await readOfficeMemberships(db, this.officeId, candidates);
		return [...new Set(members.map(row => row.user_id))];
	}

	async eligibleReviewers(db: PoolClient, scope: RequestScope) {
		const candidates = await this.candidates(db, scope);
		if (!candidates) return null;
		const reviewers: string[] = [];
		for (const candidate of [...candidates].sort()) {
			if (eligible(await readRequestActor(db, candidate), 'appeal.review')) reviewers.push(candidate);
		}
		return reviewers;
	}

	readonly routing: RequestRoutingProvider = async (db, head) => {
		if (head.activityId) {
			const scope = { kind: 'activity' as const, id: head.activityId };
			const managerIds = await this.eligibleReviewers(db, scope);
			return managerIds && { scope, managerIds };
		}
		const fact = await this.facultyForRequest(db, head);
		if (fact.kind === 'unavailable') return null;
		if (fact.kind !== 'verified') return { scope: null, reason: fact.kind };
		const scope = { kind: 'faculty' as const, id: fact.facultyId };
		const managerIds = await this.eligibleReviewers(db, scope);
		return managerIds && { scope, managerIds };
	};

	readonly reviewScope: RequestReviewScopeProvider = async (db, manager, scope, head) => {
		if (scope.kind === 'activity') {
			if (head.activityId !== scope.id) return 'denied';
			const candidates = await this.candidates(db, scope);
			if (!candidates) return 'unavailable';
			return candidates.includes(manager) && eligible(await readRequestActor(db, manager), 'appeal.review') ? 'allowed' : 'denied';
		}
		if (head.activityId !== null) return 'denied';
		const fact = await this.facultyForRequest(db, head);
		if (fact.kind === 'unavailable') return 'unavailable';
		if (fact.kind !== 'verified' || fact.facultyId !== scope.id) return 'denied';
		const grant = await this.facultyGrant(db, manager, scope.id, 'appeal.review');
		return grant.kind === 'allowed' || grant.kind === 'unavailable' ? grant.kind : 'denied';
	};

	async scoreActivityAppeal(db: PoolClient, manager: string, scope: RequestScope) {
		if (scope.kind !== 'activity') return 'denied';
		const candidates = await this.candidates(db,scope);
		if (!candidates) return 'unavailable';
		return candidates.includes(manager) && eligible(await readRequestActor(db,manager),'score.submit')
			? 'allowed' : 'denied';
	}

	readonly windows: WindowAuthority = {
		currentFaculty: async (db, student) => {
			const fact = await this.currentFaculty(db, student);
			return fact.kind === 'verified' ? fact.facultyId : null;
		},
		semesterFaculty: async (db, student, semester) => {
			const fact = await this.semesterFaculty(db, student, semester);
			return fact.kind === 'verified' ? fact.facultyId : null;
		},
		options: async (db, manager) => {
			const ids = await this.listAssignedFaculties(db, manager, 'appeal.window.manage');
			if (!ids) return null;
			const faculties = (await db.query<{ id: string; label: string }>(
				'SELECT faculty_id AS id, name AS label FROM "Faculty" WHERE faculty_id=ANY($1) ORDER BY name', [ids])).rows;
			const semesters = ids.length ? (await db.query<{ id: string; label: string }>(
				'SELECT semester_id::text AS id, trim(quarter_academic_year) AS label FROM "Semester" ORDER BY starts_at DESC')).rows : [];
			return { faculties, semesters };
		},
		manage: async (db, manager, faculty) => {
			const grant = await this.facultyGrant(db, manager, faculty, 'appeal.window.manage');
			return grant.kind === 'allowed' || grant.kind === 'unavailable' ? grant.kind : 'denied';
		}
	};
}
