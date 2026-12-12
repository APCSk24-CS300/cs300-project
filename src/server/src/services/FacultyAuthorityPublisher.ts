import type { Pool, PoolClient } from 'pg';
import { readRequestActor, requireRequestActor, RequestError } from '../middleware/RequireRequestAccess.ts';
import { withTransaction, writeAudit } from '../repositories/AdminAudit.ts';
import { readOffice, readOfficeMemberships } from '../repositories/FacultyAuthorityRepository.ts';
import { readCurrentSemester } from '../repositories/SemesterRepository.ts';

type Publication = { actor: string; source: string; reason: string; expectedRevision: number };
type ManagerAssignment = Publication & { manager: string; faculty: string; revoke: boolean };
type SemesterFact = Publication & { student: string; semester: number; faculty: string | null };
type SemesterRoster = Omit<Publication, 'expectedRevision'> & { semester: number; student?: string };

/** Use only with the separately provisioned publication connection and explicit operator lists. */
export class FacultyAuthorityPublisher {
	constructor(private readonly pool: Pick<Pool, 'connect'>, private readonly operators: {
		managerAssignments: ReadonlySet<string> | null; academicFacts: ReadonlySet<string> | null;
	}, private readonly officeId?: string) {}

	private async authorize(db: PoolClient, input: Publication, kind: keyof typeof this.operators) {
		const allowed = this.operators[kind];
		if (allowed && !allowed.has(input.actor)) throw new RequestError(403, 'FORBIDDEN', 'Publication scope is required');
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

	async managerAssignmentStatus(actor: string, manager: string, faculty: string) {
		return withTransaction(this.pool, async db => {
			requireRequestActor(await readRequestActor(db,actor),'administrator');
			const { rows:[row] } = await db.query<{ revision: number; assigned: boolean }>(
				'SELECT revision, revoked_at IS NULL AS assigned FROM "ManagerFaculty" WHERE manager_user_id=$1 AND faculty_id=$2',
				[manager,faculty]);
			return row ?? { revision:0,assigned:false };
		});
	}

	async semesterFactStatus(actor: string, semester: number, student: string) {
		return withTransaction(this.pool, async db => {
			requireRequestActor(await readRequestActor(db,actor),'administrator');
			const { rows:[row] } = await db.query<{ revision: number; faculty: string | null }>(
				'SELECT revision, faculty_id AS faculty FROM "StudentSemesterFaculty" WHERE semester_id=$1 AND student_user_id=$2',
				[semester,student]);
			return row ?? { revision:0,faculty:null };
		});
	}

	async managerAssignment(input: ManagerAssignment) {
		return withTransaction(this.pool, async db => {
			await this.authorize(db, input, 'managerAssignments');
			if (!input.revoke && this.officeId) {
				const target = await readRequestActor(db, input.manager);
				requireRequestActor(target, 'manager');
				if (!await readOffice(db, this.officeId) ||
					!(await readOfficeMemberships(db, this.officeId, [input.manager])).length) {
					throw new RequestError(403, 'FORBIDDEN', 'Only eligible Student Affairs Managers can receive a faculty assignment');
				}
			}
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

	async certifyCurrentRoster(input: SemesterRoster) {
		return withTransaction(this.pool, async db => {
			await this.authorize(db, { ...input, expectedRevision:0 }, 'academicFacts');
			const term = await readCurrentSemester(db);
			if (term.kind !== 'resolved' || term.semester.id !== String(input.semester)) {
				throw new RequestError(409, 'INVALID_STATE', 'Choose the uniquely current semester for roster certification');
			}
			const { rows: [state] } = await db.query<{ initialized: boolean; enrolled: boolean }>(`
				SELECT EXISTS (SELECT FROM "StudentSemesterFaculty" WHERE semester_id=$1) AS initialized,
					EXISTS (SELECT FROM "Student" WHERE user_id=$2) AS enrolled`, [input.semester,input.student ?? null]);
			if (input.student ? !state.initialized || !state.enrolled : state.initialized) {
				throw new RequestError(409, 'INVALID_STATE', 'Initialize the roster once, then add individual newly enrolled students');
			}
			const { rows: [result] } = await db.query<{ count: number }>(`
				WITH certified AS (
					INSERT INTO "StudentSemesterFaculty"
						(student_user_id,semester_id,faculty_id,source_ref,certified_by_user_id)
					SELECT s.user_id,$1,s.faculty_id,$3,$4 FROM "Student" s
					WHERE ($2::text IS NULL OR s.user_id=$2)
					ON CONFLICT (student_user_id,semester_id) DO NOTHING
					RETURNING student_user_id,faculty_id,revision
				), logged AS (
					INSERT INTO "AuditLog" (actor_user_id,entity_type,entity_id,action,reason,after_values)
					SELECT $4,'StudentSemesterFaculty',jsonb_build_array(student_user_id,$1::int)::text,
						'faculty.membership.certify',$5,jsonb_build_object('student',student_user_id,'semester',$1::int,
							'faculty',faculty_id,'sourceRef',$3::text,'revision',revision)
					FROM certified RETURNING 1
				) SELECT count(*)::int FROM logged`, [input.semester,input.student ?? null,input.source.trim(),input.actor,input.reason]);
			if (!result.count) throw new RequestError(409, 'CONFLICT', 'No uncaptured roster entries are available');
			return { semester:input.semester, certifiedCount:result.count };
		});
	}

	async certifySemester(input: SemesterFact) {
		return this.writeSemesterFact(input, false);
	}

	async correctCertifiedFact(input: SemesterFact) {
		return this.writeSemesterFact(input, true);
	}

	private async writeSemesterFact(input: SemesterFact, correctionOnly: boolean) {
		return withTransaction(this.pool, async db => {
			await this.authorize(db, input, 'academicFacts');
			const args = [input.student, input.semester, input.faculty, input.source.trim(), input.actor];
			const { rows: [before] } = await db.query<{ revision: number }>(
				'SELECT * FROM "StudentSemesterFaculty" WHERE student_user_id=$1 AND semester_id=$2', args.slice(0, 2));
			if (correctionOnly && !before) throw new RequestError(404, 'NOT_FOUND', 'No certified fact exists to correct');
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
