import type { Pool, PoolClient } from 'pg';
import { readRequestActor, requireRequestActor, RequestError } from '../middleware/RequireRequestAccess.ts';
import { withTransaction, writeAudit } from '../repositories/AdminAudit.ts';
import { vietnamSemesterStart } from '../repositories/SemesterRepository.ts';
import { readTrainingPolicyMetadata } from '../repositories/TrainingPolicyRepository.ts';
import { loadTrainingPolicy } from './TrainingPolicyInterpretation.ts';

type Publication = {
	actor: string; semesterId: string; policyKey: string; interpretationRevision: string;
	approvalRef: string; publicationRef: string; reason: string;
};
type VerifyApproval = (db: PoolClient, proposal: Readonly<Publication>) =>
	Promise<{ approvedBy: string; approvedAt: string } | null>;

/** Compose with a separate publishing connection and the authorized approval source. */
export class SemesterPolicyPublisher {
	constructor(private readonly pool: Pick<Pool, 'connect'>, private readonly operators: ReadonlySet<string>,
		private readonly verifyApproval: VerifyApproval) {}

	async publish(input: Publication) {
		if (!this.operators.has(input.actor)) throw new RequestError(403, 'FORBIDDEN', 'Policy publication authority is required');
		if (!/^[1-9]\d{0,9}$/.test(input.semesterId) || Number(input.semesterId) > 2147483647 ||
			![input.policyKey, input.interpretationRevision, input.approvalRef, input.publicationRef, input.reason]
				.every(value => value.trim() && value === value.trim())) {
			throw new RequestError(422, 'VALIDATION_FAILED', 'Supply the exact policy, semester, approval and publication references');
		}
		return withTransaction(this.pool, async db => {
			requireRequestActor(await readRequestActor(db, input.actor), 'administrator');
			const term = await db.query('SELECT 1 FROM "Semester" WHERE semester_id=$1 FOR NO KEY UPDATE', [input.semesterId]);
			if (!term.rowCount) throw new RequestError(404, 'NOT_FOUND', 'Semester is unavailable');
			const metadata = await readTrainingPolicyMetadata(db, input.policyKey);
			if (!metadata || !loadTrainingPolicy(input.policyKey, input.interpretationRevision, metadata)) {
				throw new RequestError(422, 'VALIDATION_FAILED', 'The reference policy and executable interpretation are incompatible');
			}
			const approval = await this.verifyApproval(db, input);
			if (!approval?.approvedBy.trim() || !/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(approval.approvedAt) ||
				!Number.isFinite(Date.parse(approval.approvedAt))) {
				throw new RequestError(503, 'SERVICE_UNAVAILABLE', 'Verified policy approval is unavailable');
			}
			const { rows: [published] } = await db.query<{ publishedAt: string | null; eligible: boolean }>(`
				WITH clock AS MATERIALIZED (SELECT clock_timestamp() AS published_at),
				eligible AS (
					SELECT s.semester_id, clock.published_at FROM "Semester" s CROSS JOIN clock
					WHERE s.semester_id=$1 AND $7::timestamptz<=clock.published_at
						AND isfinite(s.starts_at) AND clock.published_at<(${vietnamSemesterStart})
				), publication AS (
					INSERT INTO "SemesterTrainingPolicy" (semester_id,policy_key,interpretation_revision,
						approved_by_user_id,approval_ref,publication_ref,approved_at,published_at)
					SELECT semester_id,$2,$3,$4,$5,$6,$7,published_at FROM eligible
					ON CONFLICT (semester_id) DO NOTHING RETURNING published_at
				)
				SELECT (SELECT published_at::text FROM publication) AS "publishedAt", EXISTS(SELECT FROM eligible) AS eligible`,
			[input.semesterId, input.policyKey, input.interpretationRevision, approval.approvedBy,
				input.approvalRef, input.publicationRef, approval.approvedAt]);
			if (!published.eligible) throw new RequestError(409, 'INVALID_STATE', 'Publication requires a verified approval and a future semester');
			if (!published.publishedAt) throw new RequestError(409, 'CONFLICT', 'This semester already has a published policy');
			const binding = {
				semesterId: input.semesterId, policyKey: input.policyKey, interpretationRevision: input.interpretationRevision,
				approvalRef: input.approvalRef, publicationRef: input.publicationRef, ...approval, publishedAt: published.publishedAt,
			};
			await writeAudit(db, { actorUserId: input.actor, entityType: 'SemesterTrainingPolicy', entityId: input.semesterId,
				action: 'training_policy.publish', reason: input.reason, after: binding });
			return binding;
		});
	}
}
