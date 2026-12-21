import { bindF7ScoringSubjects } from '../repositories/PrivateScoringScope.ts';
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { withTransaction, writeAudit } from '../repositories/AdminAudit.ts';
import {
	lockTrainingEvidenceReview, readTrainingEvidenceIdentity,
	type CurrentTrainingEvidence, type EvidenceReceipt, type EvidenceReviewRow, type EvidenceScope, type ReviewedEvidenceRow, type StoredEvidenceReview,
} from '../repositories/TrainingEvidenceRepository.ts';
import { readHistoricalTrainingPolicy, trainingPolicyRetiredForWrites } from '../repositories/TrainingPolicyRepository.ts';
import { Function7Error, missing } from './Function7Access.ts';
import { authorizeTrainingEvidenceFaculty, matchesFacultyFence, type FacultyEvidenceProvider } from './TrainingEvidenceFaculty.ts';
import { validateTrainingPolicyEntry } from './TrainingPolicyEvaluator.ts';
import { findEvidenceOccurrenceConflicts } from './TrainingEvidenceOccurrence.ts';
import type { PolicyInterpretation } from './TrainingPolicyInterpretation.ts';

export interface RuleEvidenceWrite {
	actor: string;
	studentId: string;
	scope: EvidenceScope;
	policyKey: string;
	ruleKey: string;
	points: number;
	measurement?: number;
	occurrenceKey: string;
	submissionRef: string;
}

export interface EvidenceDependencies {
	faculty?: FacultyEvidenceProvider;
	/** Owner boundary. There is no default writer or runtime grant. */
	insertRuleEvidence?: (db: PoolClient, input: RuleEvidenceWrite) => Promise<string>;
	/** Certify the reviewed fact (including status, correction or revocation) before materialization. */
	authorizePublication?: (db: PoolClient, input: { actor: string; scope: EvidenceScope; reviewId: string;
		policy: PolicyInterpretation; item: ReviewedEvidenceRow }) => Promise<string>;
	/** Activity ownership and binding are revalidated within the transaction. */
	authorizeActivity?: (db: PoolClient, actor: string, scope: Extract<EvidenceScope, { kind: 'activity' }>,
		rows: readonly EvidenceReviewRow[]) => Promise<string>;
	validateActivity?: (db: PoolClient, scope: Extract<EvidenceScope, { kind:'activity' }>, rows: readonly EvidenceReviewRow[]) => Promise<ReadonlyMap<string,string>>;
}

export interface ConfirmEvidenceReview {
	reviewId: string;
	revision: number;
	confirmationKey: string;
	rowIds: readonly string[];
	acknowledgeChanges?: boolean;
}

function invalid(message: string): never {
	throw new Function7Error(422, 'INVALID_EVIDENCE_REVIEW', message);
}
function conflict(message: string): never {
	throw new Function7Error(409, 'EVIDENCE_CONFLICT', message);
}

function confirmationRowIds(command: ConfirmEvidenceReview) {
	const rowIds = [...new Set(command.rowIds)].sort();
	if (!command.confirmationKey.trim() || command.confirmationKey.length > 200 ||
		!Number.isInteger(command.revision) || command.revision < 1 || !rowIds.length || rowIds.length !== command.rowIds.length) {
		return invalid('A reviewed selection, revision and confirmation key are required');
	}
	return rowIds;
}

function identity(row: EvidenceReviewRow) {
	return JSON.stringify([row.studentId, row.group, row.occurrenceRef ?? null]);
}

function prepare(policy: PolicyInterpretation, row: EvidenceReviewRow, scope: EvidenceScope): ReviewedEvidenceRow {
	if (!row.rowId.trim() || !row.studentId.trim() || !row.group.trim() || !row.inputRows.length ||
		row.inputRows.some(ref => !Number.isInteger(ref) || ref < 1 || ref > 5000) ||
		!Number.isInteger(row.expectedRevision) || row.expectedRevision < 0 || row.expectedRevision > 2147483646) {
		return invalid('Invalid reviewed evidence identity or revision');
	}
	if (row.occurrenceRef !== undefined && (!row.occurrenceRef.trim() || row.occurrenceRef.trim() !== row.occurrenceRef ||
		row.occurrenceRef.length > 200)) return invalid('Use a normalized, stable occurrence reference');
	if (row.operation !== 'confirm' && (!row.reason.trim() || row.expectedRevision < 1)) {
		return invalid('Corrections and revocations require a reason and a reviewed revision');
	}
	const inputRows = [...new Set(row.inputRows)].sort((a, b) => a - b);
	if (row.operation === 'revoke') return { row: { ...row, inputRows }, ruleKey: null, points: null, status: 'revoked' };

	const entry = validateTrainingPolicyEntry(policy, row.entry);
	if (entry.kind !== 'accepted' || entry.group !== row.group) return invalid('Entry does not match the historical policy group');
	if (scope.kind === 'faculty' && (entry.rule?.scope === 'occurrence') !== (row.occurrenceRef !== undefined)) {
		return invalid('Occurrence reference does not match the policy identity');
	}
	if (policy.config && !row.reason?.trim()) return invalid('Record the verified source, semester and eligibility basis');
	if (scope.kind === 'activity' && (!entry.rule || entry.rule.scope !== 'occurrence' ||
		entry.rule.config && (entry.rule.config.activityAward !== true || (entry.points ?? -1) < 0))) {
		return invalid('Activity evidence requires an activity occurrence rule');
	}
	const status = row.entry.kind === 'unknown' || entry.orientation === 'unknown' ? 'unknown' : 'confirmed';
	const normalized = entry.rule && row.entry.kind !== 'measurement'
		? { kind: 'rule' as const, ruleKey: entry.rule.key, points: entry.points! } : row.entry;
	return { row: { ...row, entry: normalized, inputRows }, ruleKey: entry.rule?.key ?? null, points: entry.points, status };
}

function groupRows(rows: readonly ReviewedEvidenceRow[]) {
	const grouped = new Map<string, ReviewedEvidenceRow>();
	const ids = new Set<string>();
	for (const incoming of rows) {
		const { row } = incoming;
		if (ids.has(row.rowId)) return invalid('Reviewed row IDs must be unique');
		ids.add(row.rowId);
		const key = identity(row);
		const previous = grouped.get(key);
		if (!previous) {
			grouped.set(key, incoming);
			continue;
		}
		const intent = (item: EvidenceReviewRow) => JSON.stringify([item.operation, item.expectedRevision,
			item.reason?.trim() ?? null, item.operation === 'revoke' ? null : item.entry]);
		if (intent(previous.row) !== intent(row)) return conflict('Resolve conflicting rows for the same evidence before confirmation');
		previous.row.inputRows = [...new Set([...previous.row.inputRows, ...row.inputRows])].sort((a, b) => a - b);
	}
	return [...grouped.values()];
}

type PreparedBuilder = (db: PoolClient, scope: EvidenceScope, policy: PolicyInterpretation, prior: unknown) =>
	Promise<{ payload: unknown; rows: readonly EvidenceReviewRow[]; fence: string }>;

type PreparedRequest =
	| { operation: 'create'; scope: EvidenceScope; build: PreparedBuilder }
	| { operation: 'get'; reviewId: string }
	| { operation: 'repair'; reviewId: string; revision: number; build: PreparedBuilder }
	| { operation: 'cancel'; reviewId: string; revision: number };


export class TrainingEvidenceLifecycle {
	private readonly pool: Pick<Pool, 'connect'>;
	private readonly dependencies: EvidenceDependencies;

	constructor(pool: Pick<Pool, 'connect'>, dependencies: EvidenceDependencies = {}) {
		this.pool = pool;
		this.dependencies = dependencies;
	}

	/** Save eligible normalized rows from the internal review adapter. Parsing and repair are upstream. */
	async createReview(actor: string, scope: EvidenceScope, rows: readonly EvidenceReviewRow[]) {
		if (!rows.length || rows.length > 5000) return invalid('An evidence review requires between 1 and 5000 rows');
		return withTransaction(this.pool, db => this.createReviewInTransaction(db, actor, scope, rows));
	}

	/** Stage the required review provenance on the same transaction as confirmation. */
	async createReviewInTransaction(db: PoolClient, actor: string, scope: EvidenceScope, rows: readonly EvidenceReviewRow[]) {
		if (!rows.length || rows.length > 5000) return invalid('An evidence review requires between 1 and 5000 rows');
		const fence = await this.authorize(db, actor, scope, rows);
		const policy = await this.policy(db, scope.semesterId);
		await this.requireWriteTransaction(db);
		const reviewed = groupRows(rows.map(row => prepare(policy, row, scope)));
		const reviewId = await this.insertPreview(db, actor, scope, policy, fence, reviewed);
		return { reviewId, revision: 1, rows: reviewed };
	}

	/** Stores repairable inputs and the eligible normalized selection in the same review row. */
	async preparedReview(actor: string, request: PreparedRequest): Promise<StoredEvidenceReview> {
		return withTransaction(this.pool, async db => {
			if (request.operation === 'create') {
				await this.authorize(db, actor, request.scope, []);
				const policy = await this.policy(db, request.scope.semesterId);
				const result = await request.build(db, request.scope, policy, null);
				const rows = groupRows(result.rows.map(row => prepare(policy, row, request.scope)));
				const id = await this.insertPreview(db, actor, request.scope, policy, result.fence, [{ rows, prepared: result.payload }]);
				return (await lockTrainingEvidenceReview(db, actor, id))!;
			}
			const review = await lockTrainingEvidenceReview(db, actor, request.reviewId);
			if (!review?.prepared) return missing();
			const disclosed = (review.prepared as { items?: { before?: { studentNumber: string } }[] }).items ?? [];
			const studentIds = request.operation === 'get'
				? [...new Set(disclosed.flatMap(item => item.before ? [item.before.studentNumber] : []))].sort() : [];
			if (review.scope.kind === 'faculty') {
				await authorizeTrainingEvidenceFaculty(db, { actor, facultyId: review.scope.facultyId,
					semesterId: review.scope.semesterId, studentIds }, this.dependencies.faculty);
			} else await this.authorize(db,actor,review.scope,[]);
			if (request.operation === 'get') return review;
			if (review.revision !== request.revision) throw new Function7Error(412, 'PRECONDITION_FAILED', 'Preview revision changed');
			if (review.expired || review.cancelled || review.receipt) return conflict('The preview is closed');
			if (request.operation === 'cancel') {
				await db.query(`UPDATE "TrainingEvidenceReview" SET revision=revision+1,
					reviewed_rows=jsonb_set(reviewed_rows,'{0,cancelled}','true') WHERE review_id=$1`, [review.reviewId]);
			} else {
				const policy = await this.policy(db, review.scope.semesterId);
				if (policy.policyKey !== review.policyKey || policy.revision !== review.interpretationRevision) {
					return conflict('The historical policy differs from the reviewed binding');
				}
				const result = await request.build(db, review.scope, policy, review.prepared);
				const rows = groupRows(result.rows.map(row => prepare(policy, row, review.scope)));
				await db.query(`UPDATE "TrainingEvidenceReview" SET revision=revision+1, authorization_fence=$2, reviewed_rows=$3
					WHERE review_id=$1`, [review.reviewId, result.fence, JSON.stringify([{ rows, prepared: result.payload }])]);
			}
			return (await lockTrainingEvidenceReview(db, actor, review.reviewId))!;
		});
	}

	private async insertPreview(db: PoolClient, actor: string, scope: EvidenceScope, policy: PolicyInterpretation,
		fence: string, rows: unknown[]) {
		const reviewId = randomUUID();
		await db.query(`INSERT INTO "TrainingEvidenceReview"
			(review_id, actor_user_id, semester_id, faculty_id, activity_id, policy_key,
			 interpretation_revision, expires_at, authorization_fence, reviewed_rows)
			VALUES ($1,$2,$3,$4,$5,$6,$7,clock_timestamp()+interval '30 minutes',$8,$9)`,
		[reviewId, actor, scope.semesterId, scope.kind === 'faculty' ? scope.facultyId : null,
			scope.kind === 'activity' ? scope.activityId : null, policy.policyKey, policy.revision, fence, JSON.stringify(rows)]);
		return reviewId;
	}

	async confirm(actor: string, command: ConfirmEvidenceReview): Promise<EvidenceReceipt> {
		const rowIds = confirmationRowIds(command);
		return withTransaction(this.pool, db => this.confirmSelection(db, actor, command, rowIds));
	}

	/** Confirm a stored review on the caller's READ COMMITTED transaction. The caller owns rollback. */
	async confirmInTransaction(db: PoolClient, actor: string, command: ConfirmEvidenceReview): Promise<EvidenceReceipt> {
		return this.confirmSelection(db, actor, command, confirmationRowIds(command));
	}

	private async confirmSelection(db: PoolClient, actor: string, command: ConfirmEvidenceReview, rowIds: readonly string[]): Promise<EvidenceReceipt> {
		const fingerprint = createHash('sha256').update(JSON.stringify(
			[command.reviewId, command.revision, rowIds, command.acknowledgeChanges === true])).digest('hex');
		await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
			[JSON.stringify(['training-evidence-receipt', actor, command.confirmationKey])]);
		const review = await lockTrainingEvidenceReview(db, actor, command.reviewId);
		if (!review) return missing();
		await this.requireWriteTransaction(db);
		const requested = new Set(rowIds);
		const selected = review.rows.filter(item => requested.has(item.row.rowId));
		if (selected.length !== rowIds.length) return invalid('The selection includes an unknown review row');
		const fence = await this.authorize(db, actor, review.scope, selected.map(item => item.row));
		const { rows: [replay] } = await db.query<{ fingerprint: string; receipt: EvidenceReceipt }>(`
			SELECT request_fingerprint AS fingerprint, receipt FROM "TrainingEvidenceReview"
			WHERE actor_user_id = $1 AND confirmation_key = $2
		`, [actor, command.confirmationKey]);
		if (replay) {
			if (replay.fingerprint !== fingerprint) return conflict('The confirmation key belongs to another request');
			return replay.receipt;
		}
		if (review.revision !== command.revision) throw new Function7Error(412, 'PRECONDITION_FAILED', 'Preview revision changed');
		const authorityMatches = review.scope.kind === 'faculty' ? matchesFacultyFence(review.fence, fence) : fence === review.fence;
		if (review.receipt || review.expired || review.cancelled || !authorityMatches) {
			return conflict('Re-review the evidence against its current revision and authority');
		}
		if (selected.some(item => item.row.operation !== 'confirm') && command.acknowledgeChanges !== true) {
			return invalid('Acknowledge the reviewed corrections or revocations');
		}
		if (!this.dependencies.insertRuleEvidence) {
			throw new Function7Error(503, 'EVIDENCE_WRITER_UNAVAILABLE', 'The approved evidence write boundary is unavailable');
		}
		const policy = await this.policy(db, review.scope.semesterId);
		if (policy.policyKey !== review.policyKey || policy.revision !== review.interpretationRevision) {
			return conflict('The historical policy differs from the reviewed binding');
		}
		const receipt: EvidenceReceipt = { reviewId: review.reviewId, rows: [] };
		const prepared = selected.map(item => prepare(policy, item.row, review.scope))
			.sort((a, b) => identity(a.row) < identity(b.row) ? -1 : identity(a.row) > identity(b.row) ? 1 : 0);
		if ((await findEvidenceOccurrenceConflicts(db, policy, review.scope, prepared.map(item => item.row), true)).size) {
			return conflict('An occurrence conflicts with existing or selected evidence. Re-review the entitlement');
		}
		if (review.scope.kind === 'activity') {
			const issues = await this.dependencies.validateActivity?.(db,review.scope,prepared.map(item => item.row));
			if (!issues || issues.size) return conflict(issues?.values().next().value ?? 'Activity eligibility is unavailable');
		} else if (fence !== await this.authorize(db, actor, review.scope, prepared.map(item => item.row))) {
			return conflict('Re-review the evidence against its current faculty authority');
		}
		for (const item of prepared) {
			const publicationRef = await this.dependencies.authorizePublication?.(db, {
				actor, scope: review.scope, reviewId: review.reviewId, policy, item });
			receipt.rows.push(await this.apply(db, actor, review.scope, policy, review.reviewId, item, publicationRef));
		}
		await db.query(`UPDATE "TrainingEvidenceReview" SET confirmation_key=$2, request_fingerprint=$3, receipt=$4
			WHERE review_id=$1`, [review.reviewId, command.confirmationKey, fingerprint, JSON.stringify(receipt)]);
		return receipt;
	}

	private async authorize(db: PoolClient, actor: string, scope: EvidenceScope, rows: readonly EvidenceReviewRow[]) {
		if (scope.kind === 'faculty') {
			const studentIds = [...new Set(rows.map(row => row.studentId))].sort();
			const fence = await authorizeTrainingEvidenceFaculty(db, { actor, facultyId: scope.facultyId, semesterId: scope.semesterId, studentIds },
                this.dependencies.faculty);
            await bindF7ScoringSubjects(db,studentIds,'staff_scoring',actor);
            return fence;
		}
		if (!this.dependencies.authorizeActivity) {
			throw new Function7Error(503, 'EVIDENCE_SCOPE_UNAVAILABLE', 'The approved activity authority is unavailable');
		}
		const locked = await db.query<{ semesterId: string | null }>(
			'SELECT scoring_semester_id::text AS "semesterId" FROM "Activity" WHERE activity_id=$1 FOR UPDATE', [scope.activityId]);
		if (!locked.rowCount) return missing();
		if (locked.rows[0].semesterId !== scope.semesterId) return conflict('Activity scoring semester differs from the review');
		const fence = await this.dependencies.authorizeActivity(db, actor, scope, rows);
		if (!fence.trim()) return conflict('Activity evidence authority cannot be verified');
		return fence;
	}

	private async policy(db: PoolClient, semesterId: string) {
		await db.query('SELECT semester_id FROM "Semester" WHERE semester_id=$1 FOR SHARE', [semesterId]);
		const result = await readHistoricalTrainingPolicy(db, semesterId);
		if (result.kind !== 'resolved') {
			throw new Function7Error(503, 'SCORING_CONFIGURATION_REQUIRED', 'The approved historical policy is unavailable');
		}
		if (await trainingPolicyRetiredForWrites(db, result.binding.policyKey)) {
			throw new Function7Error(409, 'SCORING_CONFIGURATION_REQUIRED', 'The bound policy is retired for new evidence decisions');
		}
		return result.policy;
	}

	private async requireWriteTransaction(db: PoolClient) {
		// The preceding row lock retains its XID only inside an open transaction.
		const { rows: [transaction] } = await db.query<{ ready: boolean }>(`
			SELECT pg_current_xact_id_if_assigned() IS NOT NULL
				AND current_setting('transaction_isolation') = 'read committed' AS ready`);
		if (!transaction.ready) throw new Error('Evidence confirmation requires an active READ COMMITTED transaction');
	}

	private async apply(db: PoolClient, actor: string, scope: EvidenceScope, policy: PolicyInterpretation, reviewId: string,
		item: ReviewedEvidenceRow, publicationRef?: string): Promise<EvidenceReceipt['rows'][number]> {
		const { row, ruleKey, points, status } = item;
		const activityId = scope.kind === 'activity' ? scope.activityId : null;
		let current: CurrentTrainingEvidence | undefined;
		let recordId: string = randomUUID();
		const inserted = row.operation === 'confirm' && row.expectedRevision === 0 && (await db.query(`
			INSERT INTO "TrainingEvidenceState" (record_id, student_user_id, semester_id, activity_id, policy_key,
				interpretation_revision, group_key, occurrence_ref, current_revision)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,1) ON CONFLICT DO NOTHING
		`, [recordId, row.studentId, scope.semesterId, activityId, policy.policyKey, policy.revision, row.group,
			row.occurrenceRef ?? null])).rowCount === 1;
		const entry = row.operation === 'revoke' ? null : row.entry;
		if (!inserted) {
			current = await readTrainingEvidenceIdentity(db, scope, row, true);
			if (!current || current.semesterId !== scope.semesterId || current.policyKey !== policy.policyKey ||
				current.interpretationRevision !== policy.revision) return conflict('Evidence identity or policy has changed');
			recordId = current.recordId;
			const previousEntry = current.entry;
			const same = current.status === status && current.ruleKey === ruleKey && current.points === points &&
				previousEntry?.kind === entry?.kind &&
				(previousEntry?.kind !== 'orientation' || entry?.kind === 'orientation' && previousEntry.status === entry.status) &&
				(previousEntry?.kind !== 'measurement' || entry?.kind === 'measurement' && previousEntry.measurement === entry.measurement);
			if ((row.operation === 'confirm' && !same) ||
				(row.expectedRevision > 0 && current.revision !== row.expectedRevision)) {
				return conflict('Evidence differs from the reviewed revision or stable identity');
			}
			if (same) return { rowId: row.rowId, recordId, revision: current.revision, changed: false, record: current };
		}
		const previousRevision = current?.revision ?? null;
		const revision = (previousRevision ?? 0) + 1;
		let evidenceId: string | null = null;
		if (ruleKey !== null && points !== null) {
			const measurement = entry?.kind === 'measurement' ? entry.measurement : undefined;
			const occurrenceKey = 'function7:' + recordId + ':' + revision;
			const submissionRef = 'function7-review:' + reviewId + ':rows:' + row.inputRows.join(',');
			evidenceId = await this.dependencies.insertRuleEvidence!(db, { actor, studentId: row.studentId, scope,
				policyKey: policy.policyKey, ruleKey, points, measurement, occurrenceKey, submissionRef });
			const linked = await db.query(`SELECT evidence_id FROM "TrainingPolicyEvidence"
				WHERE evidence_id=$1 AND student_user_id=$2 AND semester_id=$3 AND activity_id IS NOT DISTINCT FROM $4::text
				  AND policy_key=$5 AND rule_key=$6 AND occurrence_key=$7 AND evidence_ref=$8 AND reviewed_points=$9
				  AND status='verified' AND verified_by_user_id=$10 AND measurement IS NOT DISTINCT FROM $11::numeric FOR SHARE`,
			[evidenceId, row.studentId, scope.semesterId, activityId, policy.policyKey, ruleKey, occurrenceKey, submissionRef, points, actor, measurement ?? null]);
			if (!linked.rowCount) return conflict('The evidence writer returned a payload that does not match this revision');
		}
		const reason = row.reason?.trim() ?? null;
		const auditId = await writeAudit(db, { actorUserId: actor, entityType: 'TrainingEvidenceState', entityId: recordId,
			action: 'training.evidence.' + row.operation, reason: reason ?? undefined, before: current,
			after: { revision, scope, policyKey: policy.policyKey, interpretationRevision: policy.revision, status, entry, points,
				evidenceId, studentId: row.studentId, group: row.group, occurrenceRef: row.occurrenceRef,
				...(publicationRef && { publicationRef }) } }, true);
		await db.query(`INSERT INTO "TrainingEvidenceEvent"
			(record_id, revision, previous_revision, policy_key, rule_key, evidence_id, effect_status, entry,
			 points, operation, reason, actor_user_id, review_id, input_rows, audit_id)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
		[recordId, revision, previousRevision, policy.policyKey, ruleKey, evidenceId, status, entry === null ? null : JSON.stringify(entry),
			points, row.operation, reason, actor, reviewId, row.inputRows, auditId]);
		if (current) await db.query('UPDATE "TrainingEvidenceState" SET current_revision=$2 WHERE record_id=$1', [recordId, revision]);
		return { rowId: row.rowId, recordId, revision, changed: true, record: {
			recordId, studentId: row.studentId, group: row.group, occurrenceRef: row.occurrenceRef ?? null,
			semesterId: scope.semesterId, activityId, policyKey: policy.policyKey, interpretationRevision: policy.revision,
			revision, status, entry, ruleKey, points, evidenceId,
		} };
	}
}
