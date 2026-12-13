import type { Pool, PoolClient } from 'pg';
import { readRequestActor, requireRequestActor, RequestError } from '../middleware/RequireRequestAccess.ts';
import { withTransaction, writeAudit } from '../repositories/AdminAudit.ts';
import { currentSemesterCandidates, vietnamSemesterStart } from '../repositories/SemesterRepository.ts';
import { readTrainingPolicyMetadata, trainingPolicyRetiredForWrites } from '../repositories/TrainingPolicyRepository.ts';
import { loadTrainingPolicy } from './TrainingPolicyInterpretation.ts';

type Publication = {
	actor: string; semesterId: string; publicationRef: string; reason: string;
};
type ApprovedPolicy = {
	policyKey: string; interpretationRevision: string; approvalRef: string; approvedBy: string; approvedAt: string;
	applicableFromSemesterId: string; designatedSemesterId?: string;
};
/** The institutional source returns the complete verified approval set, including future designations. */
type VerifyApproval = (db: PoolClient, proposal: Readonly<Publication>) =>
	Promise<readonly ApprovedPolicy[] | null>;
const semesterId = (value: string) => /^[1-9]\d{0,9}$/.test(value) && Number(value) <= 2147483647;
const text = (value: string) => !!value.trim() && value === value.trim();

/** Compose with a separate publishing connection and the authorized approval source. */
export class SemesterPolicyPublisher {
	constructor(private readonly pool: Pick<Pool, 'connect'>, private readonly operators: ReadonlySet<string> | null,
		private readonly verifyApproval: VerifyApproval) {}

	async publish(input: Publication) {
		if (this.operators && !this.operators.has(input.actor)) throw new RequestError(403, 'FORBIDDEN', 'Policy publication authority is required');
		if (!semesterId(input.semesterId) || ![input.publicationRef, input.reason].every(text)) {
			throw new RequestError(422, 'VALIDATION_FAILED', 'Supply the semester, publication reference and reason');
		}
		return withTransaction(this.pool, async db => {
			requireRequestActor(await readRequestActor(db, input.actor), 'administrator');
			const term = await db.query('SELECT 1 FROM "Semester" WHERE semester_id=$1 FOR NO KEY UPDATE', [input.semesterId]);
			if (!term.rowCount) throw new RequestError(404, 'NOT_FOUND', 'Semester is unavailable');
			if ((await db.query('SELECT 1 FROM "SemesterTrainingPolicy" WHERE semester_id=$1', [input.semesterId])).rowCount) {
				throw new RequestError(409, 'CONFLICT', 'This semester already has a published policy');
			}
			const approvals = await this.verifyApproval(db, input);
			if (!approvals?.length || approvals.some(a =>
				![a.policyKey, a.interpretationRevision, a.approvalRef, a.approvedBy].every(text) ||
				!semesterId(a.applicableFromSemesterId) || (a.designatedSemesterId !== undefined && !semesterId(a.designatedSemesterId)) ||
				!/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(a.approvedAt) || !Number.isFinite(Date.parse(a.approvedAt)))) {
				throw new RequestError(503, 'SERVICE_UNAVAILABLE', 'Verified policy approval is unavailable');
			}
			const { rows } = await db.query<{ approval: ApprovedPolicy; approvedAt: string }>(`
				SELECT approval, (approval->>'approvedAt')::timestamptz::text AS "approvedAt"
				FROM jsonb_array_elements($2::jsonb) approval
				JOIN "Semester" first_term ON first_term.semester_id=(approval->>'applicableFromSemesterId')::int
				JOIN "Semester" target ON target.semester_id=$1
				WHERE isfinite(first_term.starts_at) AND first_term.starts_at<=target.starts_at
					AND (approval->>'designatedSemesterId' IS NULL OR (approval->>'designatedSemesterId')::int=$1)
					AND (approval->>'approvedAt')::timestamptz <= statement_timestamp()
				ORDER BY (approval->>'approvedAt')::timestamptz DESC LIMIT 2`, [input.semesterId, JSON.stringify(approvals)]);
			if (!rows[0] || rows[0].approvedAt === rows[1]?.approvedAt) {
				throw new RequestError(409, 'INVALID_STATE', 'The latest applicable verified policy approval cannot be determined');
			}
			const { policyKey, interpretationRevision, approvalRef, approvedBy, approvedAt } = rows[0].approval;
			if (await trainingPolicyRetiredForWrites(db, policyKey)) {
				throw new RequestError(409, 'INVALID_STATE', 'New semester assignments require an approved handbook policy');
			}
			const metadata = await readTrainingPolicyMetadata(db, policyKey);
			if (!metadata || !loadTrainingPolicy(policyKey, interpretationRevision, metadata)) {
				throw new RequestError(422, 'VALIDATION_FAILED', 'The reference policy and executable interpretation are incompatible');
			}
			const { rows: [published] } = await db.query<{ publishedAt: string | null; eligible: boolean; initializedCurrent: boolean }>(`
				WITH clock AS MATERIALIZED (SELECT clock_timestamp() AS published_at),
				current_terms AS MATERIALIZED (${currentSemesterCandidates}),
				eligible AS (
					SELECT s.semester_id, clock.published_at, clock.published_at>= (${vietnamSemesterStart}) AS current
					FROM "Semester" s CROSS JOIN clock
					WHERE s.semester_id=$1 AND $7::timestamptz<=clock.published_at
						AND isfinite(s.starts_at) AND isfinite(s.ends_at)
						AND (clock.published_at<(${vietnamSemesterStart}) OR
							((SELECT count(*) FROM current_terms)=1 AND EXISTS (SELECT FROM current_terms WHERE id=s.semester_id::text)))
				), publication AS (
					INSERT INTO "SemesterTrainingPolicy" (semester_id,policy_key,interpretation_revision,
						approved_by_user_id,approval_ref,publication_ref,approved_at,published_at,initialized_current)
					SELECT semester_id,$2,$3,$4,$5,$6,$7,published_at,current FROM eligible
					ON CONFLICT (semester_id) DO NOTHING RETURNING published_at,initialized_current
				)
				SELECT (SELECT published_at::text FROM publication) AS "publishedAt",
					(SELECT initialized_current FROM publication) AS "initializedCurrent", EXISTS(SELECT FROM eligible) AS eligible`,
			[input.semesterId, policyKey, interpretationRevision, approvedBy, approvalRef, input.publicationRef, approvedAt]);
			if (!published.eligible) throw new RequestError(409, 'INVALID_STATE', 'Publication requires a current or future semester and verified approval');
			if (!published.publishedAt) throw new RequestError(409, 'CONFLICT', 'This semester already has a published policy');
			const binding = {
				semesterId: input.semesterId, policyKey, interpretationRevision, approvedBy, approvedAt,
				approvalRef, publicationRef: input.publicationRef, publishedAt: published.publishedAt,
				initializedCurrent: published.initializedCurrent,
			};
			await writeAudit(db, { actorUserId: input.actor, entityType: 'SemesterTrainingPolicy', entityId: input.semesterId,
				action: 'training_policy.publish', reason: input.reason, after: binding });
			return binding;
		});
	}
}
