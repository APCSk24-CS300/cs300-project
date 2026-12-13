import type { Pool, PoolClient } from 'pg';
import { withTransaction, writeAudit } from '../repositories/AdminAudit.ts';
import { readHistoricalTrainingPolicy, trainingPolicyRetiredForWrites } from '../repositories/TrainingPolicyRepository.ts';
import { bindPrivateScoringScope, privateScoringScopeRequired } from '../repositories/PrivateScoringScope.ts';
import { Function7Error } from './Function7Access.ts';
import { authorizeTrainingEvidenceFaculty, type FacultyEvidenceProvider } from './TrainingEvidenceFaculty.ts';
import { lockTrainingPolicyOccurrences } from './TrainingEvidenceOccurrence.ts';
import type { ClassificationContext } from './TrainingPolicyEvaluator.ts';
import type { EvidenceDependencies } from './TrainingEvidenceLifecycle.ts';

type Assessment = { actor: string; studentId: string; semesterId: string; facultyId: string;
	facts: ClassificationContext; reason: string; expectedVerifiedAt: string | null };
export function isHandbookAssessmentStatus(value: unknown): value is ClassificationContext['handbookStatus'] {
	return value === undefined || value === null || value === 'temporary_leave' ||
		value === 'within_training_period_no_registered_courses' ||
		value === 'completed_program_awaiting_graduation_eligibility' || value === 'requires_review';
}
const unavailable = () => new Function7Error(503, 'EVIDENCE_WRITER_UNAVAILABLE', 'Verified publication authority is unavailable');

/** Publishes the Manager's reviewed classification facts within certified historical faculty scope. */
export class TrainingAssessmentPublisher {
	constructor(private readonly pool: Pick<Pool, 'connect'>, private readonly faculty: FacultyEvidenceProvider) {}

	async publish(input: Assessment) {
		const fact = input.facts;
		if (!input.reason.trim() || !fact || !['none', 'reprimand', 'warning'].includes(fact.discipline) ||
			![fact.disability, fact.suspended, fact.expelled].every(value => typeof value === 'boolean') ||
			!isHandbookAssessmentStatus(fact.handbookStatus)) {
			throw new Function7Error(422, 'VALIDATION_FAILED', 'Supply the reviewed assessment facts and a reason');
		}
		return withTransaction(this.pool, async db => {
			await lockTrainingPolicyOccurrences(db, [JSON.stringify(['assessment-context', input.studentId, input.semesterId])]);
			await authorizeTrainingEvidenceFaculty(db, { ...input, studentIds: [input.studentId] }, this.faculty);
			await db.query("SET LOCAL TIME ZONE 'UTC'");
			await db.query('SELECT 1 FROM "Semester" WHERE semester_id=$1 FOR SHARE', [input.semesterId]);
			const policy = await readHistoricalTrainingPolicy(db, input.semesterId);
			if (policy.kind !== 'resolved') throw unavailable();
			if (await trainingPolicyRetiredForWrites(db, policy.binding.policyKey)) {
				throw new Function7Error(409, 'SCORING_CONFIGURATION_REQUIRED', 'The bound policy is retired for new assessment decisions');
			}
			const configured = !!policy.policy.config;
			if (!configured && fact.handbookStatus !== undefined) {
				throw new Function7Error(422, 'VALIDATION_FAILED', 'Use the assessment facts for the bound semester policy');
			}
			const scoped = await privateScoringScopeRequired(db,true);
			if (!await bindPrivateScoringScope(db, { operation:'assessment', actor:input.actor,
				student:input.studentId, faculty:input.facultyId, semester:input.semesterId })) throw unavailable();
			const { rows: [before] } = await db.query(`SELECT discipline,disability,suspended,expelled,
				${configured ? 'handbook_status AS "handbookStatus",' : ''}
				evidence_ref AS "sourceRef",verified_by_user_id AS "verifiedBy",verified_at::text AS "verifiedAt"
				FROM "TrainingAssessmentContext" WHERE student_user_id=$1 AND semester_id=$2 FOR UPDATE`,
				[input.studentId, input.semesterId]);
			if ((before?.verifiedAt ?? null) !== input.expectedVerifiedAt) {
				throw new Function7Error(412, 'PRECONDITION_FAILED', 'Reload the current assessment context');
			}
			const { rows: [after] } = await db.query(`INSERT INTO "TrainingAssessmentContext"
				(student_user_id,semester_id,discipline,disability,suspended,expelled,evidence_ref,verified_by_user_id,verified_at
					${configured ? ',handbook_status' : ''})
				VALUES ($1,$2,$3,$4,$5,$6,'manual-context:'||gen_random_uuid()::text,$7,clock_timestamp()
					${configured ? ',$8' : ''})
				ON CONFLICT (student_user_id,semester_id) DO UPDATE SET discipline=excluded.discipline,
					disability=excluded.disability,suspended=excluded.suspended,expelled=excluded.expelled,
					evidence_ref=excluded.evidence_ref,verified_by_user_id=excluded.verified_by_user_id,
					verified_at=greatest(excluded.verified_at,"TrainingAssessmentContext".verified_at+interval '1 microsecond')
					${configured ? ',handbook_status=excluded.handbook_status' : ''}
				RETURNING discipline,disability,suspended,expelled,evidence_ref AS "sourceRef",
					verified_by_user_id AS "verifiedBy",verified_at::text AS "verifiedAt"
					${configured ? ',handbook_status AS "handbookStatus"' : ''}`,
				[input.studentId, input.semesterId, fact.discipline, fact.disability, fact.suspended, fact.expelled, input.actor,
					...(configured ? [fact.handbookStatus === undefined ? before?.handbookStatus ?? null : fact.handbookStatus] : [])]);
			const audited = { ...after, facultyId:input.facultyId, interpretationRevision:policy.binding.interpretationRevision };
			if (scoped) {
				await db.query('SELECT public.phase_d_record_assessment_audit($1,$2,$3,$4::jsonb,$5::jsonb)',
					[input.studentId,input.semesterId,input.reason,before ? JSON.stringify(before) : null,JSON.stringify(audited)]);
			} else {
				await writeAudit(db, { actorUserId:input.actor, entityType:'TrainingAssessmentContext',
					entityId:JSON.stringify([input.studentId,input.semesterId]), action:before ? 'training.context.correct' : 'training.context.publish',
					reason:input.reason, before, after:audited });
			}
			return after;
		});
	}
}

type ReviewedEvidenceSource = (db: PoolClient, input: Parameters<NonNullable<EvidenceDependencies['authorizePublication']>>[1]) =>
	Promise<string | null>;

/** Compose both hooks with the lifecycle; all source checks and writes use its existing transaction. */
export function reviewedEvidencePublication(source?: ReviewedEvidenceSource):
	Required<Pick<EvidenceDependencies, 'authorizePublication' | 'insertRuleEvidence'>> {
	return {
		authorizePublication: async (db, input) => {
			const ref = source ? await source(db, input) :
				`manual-review:${input.reviewId}:rows:${input.item.row.inputRows.join(',')}`;
			if (!ref?.trim()) throw unavailable();
			return ref;
		},
		insertRuleEvidence: async (db, input) => {
			const occurrence = /^function7:([0-9a-f-]{36}):([1-9]\d*)$/.exec(input.occurrenceKey);
			const review = /^function7-review:([0-9a-f-]{36}):rows:[0-9,]+$/.exec(input.submissionRef);
			if (!occurrence || !review) throw unavailable();
			const activityId = input.scope.kind === 'activity' ? input.scope.activityId : null;
			const facultyId = input.scope.kind === 'faculty' ? input.scope.facultyId : null;
			const { rows: [evidence] } = await db.query<{ id: string }>(`
				INSERT INTO "TrainingPolicyEvidence" (student_user_id,semester_id,policy_key,rule_key,activity_id,
					occurrence_key,evidence_ref,reviewed_points,status,verified_by_user_id,verified_at,measurement)
				SELECT $1,$2,$3,$4,$5,$6,$7,$8,'verified',$9,clock_timestamp(),$14
				FROM "TrainingEvidenceState" s JOIN "TrainingEvidenceReview" r ON r.review_id=$10
				WHERE s.record_id=$11 AND s.student_user_id=$1 AND s.semester_id=$2 AND s.policy_key=$3
					AND s.activity_id IS NOT DISTINCT FROM $5::text AND r.activity_id IS NOT DISTINCT FROM $5::text
					AND r.faculty_id IS NOT DISTINCT FROM $12::text AND r.semester_id=s.semester_id
					AND r.policy_key=s.policy_key AND r.interpretation_revision=s.interpretation_revision AND r.actor_user_id=$9
					AND r.receipt IS NULL AND r.expires_at>statement_timestamp()
					AND NOT coalesce((r.reviewed_rows->0->>'cancelled')::boolean,false)
					AND (s.current_revision+1=$13 OR (s.current_revision=1 AND $13=1))
					AND EXISTS (
						SELECT 1 FROM jsonb_array_elements(coalesce(r.reviewed_rows->0->'rows',r.reviewed_rows)) item
						WHERE item->'row'->>'studentId'=$1 AND item->'row'->>'group'=s.group_key
							AND item->'row'->>'occurrenceRef' IS NOT DISTINCT FROM s.occurrence_ref
							AND item->>'ruleKey'=$4 AND (item->>'points')::numeric=$8
							AND (item->'row'->'entry'->>'measurement')::numeric IS NOT DISTINCT FROM $14::numeric
							AND 'function7-review:'||r.review_id::text||':rows:'||(
								SELECT string_agg(row_number,',' ORDER BY ordinal) FROM
								jsonb_array_elements_text(item->'row'->'inputRows') WITH ORDINALITY AS refs(row_number, ordinal)
							)=$7
					)
					AND NOT EXISTS (SELECT FROM "TrainingEvidenceEvent" e WHERE e.record_id=s.record_id AND e.revision=$13)
				RETURNING evidence_id::text AS id`, [input.studentId, input.scope.semesterId, input.policyKey, input.ruleKey,
				activityId, input.occurrenceKey, input.submissionRef, input.points, input.actor, review[1], occurrence[1], facultyId, occurrence[2], input.measurement ?? null]);
			if (!evidence) throw unavailable();
			return evidence.id;
		},
	};
}
