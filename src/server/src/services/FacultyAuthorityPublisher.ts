import type { Pool, PoolClient } from 'pg';
import { readRequestActor, requireRequestActor, RequestError } from '../middleware/RequireRequestAccess.ts';
import { withTransaction, writeAudit } from '../repositories/AdminAudit.ts';

type Publication = { actor: string; source: string; reason: string; expectedRevision: number };
type ManagerAssignment = Publication & { manager: string; faculty: string; revoke: boolean };
type SemesterFact = Publication & { student: string; semester: number; faculty: string | null };

/** Use only with the separately provisioned publication connection and explicit operator lists. */
export class FacultyAuthorityPublisher {
	constructor(private readonly pool: Pick<Pool, 'connect'>, private readonly operators: {
		managerAssignments: ReadonlySet<string>; academicFacts: ReadonlySet<string>;
	}) {}

	private async authorize(db: PoolClient, input: Publication, kind: keyof typeof this.operators) {
		if (!this.operators[kind].has(input.actor)) throw new RequestError(403, 'FORBIDDEN', 'Publication scope is required');
		requireRequestActor(await readRequestActor(db, input.actor), 'administrator');
		if (!input.source.trim() || !input.reason.trim() || !Number.isSafeInteger(input.expectedRevision) ||
			input.expectedRevision < 0) throw new RequestError(422, 'VALIDATION_FAILED', 'Supply source, reason and expected revision');
		const { rows: [lock] } = await db.query<{ held: boolean }>('SELECT pg_try_advisory_xact_lock(73002, 1) AS held');
		if (!lock.held) throw new RequestError(409, 'CONFLICT', 'Authority is in use. Retry the publication');
	}

	private expect(revision: number | undefined, input: Publication) {
		if ((revision ?? 0) !== input.expectedRevision) {
			throw new RequestError(412, 'PRECONDITION_FAILED', 'Reload the authority revision');
		}
	}

	async managerAssignment(input: ManagerAssignment) {
		return withTransaction(this.pool, async db => {
			await this.authorize(db, input, 'managerAssignments');
			const { rows: [before] } = await db.query<{ revision: number; revoked_at: Date | null }>(
				'SELECT * FROM "ManagerFaculty" WHERE manager_user_id=$1 AND faculty_id=$2', [input.manager, input.faculty]);
			this.expect(before?.revision, input);
			if ((!!before && !before.revoked_at) !== input.revoke) {
				throw new RequestError(409, 'CONFLICT', 'The requested assignment state is already in effect');
			}
			const { rows: [after] } = input.revoke
				? await db.query(`UPDATE "ManagerFaculty" SET revoked_at=clock_timestamp(),
					revoked_by_user_id=$3, revision=revision+1 WHERE manager_user_id=$1 AND faculty_id=$2 RETURNING *`,
				[input.manager, input.faculty, input.actor])
				: await db.query(`INSERT INTO "ManagerFaculty" (manager_user_id,faculty_id,assigned_by_user_id,source_ref)
					VALUES ($1,$2,$3,$4) ON CONFLICT (manager_user_id,faculty_id) DO UPDATE SET
					assigned_at=clock_timestamp(),assigned_by_user_id=$3,source_ref=$4,
					revoked_at=NULL,revoked_by_user_id=NULL,revision="ManagerFaculty".revision+1 RETURNING *`,
				[input.manager, input.faculty, input.actor, input.source.trim()]);
			await writeAudit(db, { actorUserId: input.actor, entityType: 'ManagerFaculty',
				entityId: JSON.stringify([input.manager, input.faculty]), action: input.revoke ? 'faculty.assignment.revoke' : 'faculty.assignment.grant',
				reason: input.reason, before, after: { ...after, publicationSource: input.source.trim() } });
			return after;
		});
	}

	async certifySemester(input: SemesterFact) {
		return withTransaction(this.pool, async db => {
			await this.authorize(db, input, 'academicFacts');
			const args = [input.student, input.semester, input.faculty, input.source.trim(), input.actor];
			const { rows: [before] } = await db.query<{ revision: number }>(
				'SELECT * FROM "StudentSemesterFaculty" WHERE student_user_id=$1 AND semester_id=$2', args.slice(0, 2));
			this.expect(before?.revision, input);
			const { rows: [after] } = await db.query(`INSERT INTO "StudentSemesterFaculty"
				(student_user_id,semester_id,faculty_id,source_ref,certified_by_user_id) VALUES ($1,$2,$3,$4,$5)
				ON CONFLICT (student_user_id,semester_id) DO UPDATE SET faculty_id=$3,source_ref=$4,
				certified_by_user_id=$5,certified_at=clock_timestamp(),revision="StudentSemesterFaculty".revision+1 RETURNING *`, args);
			await writeAudit(db, { actorUserId: input.actor, entityType: 'StudentSemesterFaculty',
				entityId: JSON.stringify([input.student, input.semester]), action: before ? 'faculty.membership.correct' : 'faculty.membership.certify',
				reason: input.reason, before, after });
			return after;
		});
	}
}
