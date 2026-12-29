import { compiledDisplay } from './PolicySelectorDisplay.ts';
import type { Pool, PoolClient } from 'pg';
import { withTransaction, writeAudit } from '../repositories/AdminAudit.ts';
import { declarativeActivityBaseRule, readActivityBinding } from '../repositories/ActivityTrainingPolicyRepository.ts';
import { readDeclarativeScoreProjection } from '../repositories/DeclarativeScoreProjection.ts';
import { fenceFacultyAuthority } from '../repositories/FacultyAuthorityRepository.ts';
import { verifiedDesignatedActivitySemester } from '../repositories/SemesterRepository.ts';
import type { PolicyLocalization } from './TrainingPolicyDeclarativeModel.ts';
import { readDeclarativeWorkflowPolicy, trainingPolicyRetiredForWrites } from '../repositories/TrainingPolicyRepository.ts';
import { fingerprint } from './Function7PreviewService.ts';
import { attendanceAccess, Function7Error } from './Function7Access.ts';

export type ActivityScoringPublication = {
	actor: string; activityId: string; expectedActivityVersion: number; semesterId: string;
	policyKey: string; interpretationRevision: string; packageDigest: string;
	publicationRef: string; reason: string;
} & ({ mode: 'participation_only' | 'outcome_deferred'; ruleKey?: never } |
	{ mode: 'required_numeric_base'; ruleKey: string });

const noBaseModes = ['participation_only', 'outcome_deferred'] as const;
const text = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 200 &&
	value === value.trim() && !value.includes('\0');

async function designatedPolicy(db: PoolClient, semesterId: string) {
	const policy = await readDeclarativeWorkflowPolicy(db, semesterId);
	return policy?.kind === 'resolved' && !await trainingPolicyRetiredForWrites(db, policy.binding.policyKey) ? policy : null;
}

async function publicationActivity(db: PoolClient, activityId: string) {
	const { rows: [activity] } = await db.query<{ semester: string | null; semesterName: string | null; categoryId: string | null;
		classificationPolicy: string | null; sectionKey: string | null; hasScoringHistory: boolean }>(`
		SELECT a.scoring_semester_id::text AS semester, a.category_id::text AS "categoryId",
			btrim(s.quarter_academic_year) AS "semesterName", a.training_policy_key AS "classificationPolicy",
			CASE WHEN a.section_classification IN ('confirmed','proposed') THEN a.training_section_key END AS "sectionKey",
			(EXISTS (SELECT FROM "ParticipationListVersion" WHERE activity_id=$1)
			OR EXISTS (SELECT FROM "ActivityScoreAwardClaim" WHERE activity_id=$1)
			OR EXISTS (SELECT FROM "ActivityAwardCandidate" WHERE activity_id=$1)
			OR EXISTS (SELECT FROM "ActivityScore" WHERE activity_id=$1)) AS "hasScoringHistory"
		FROM "Activity" a LEFT JOIN "Semester" s ON s.semester_id=a.scoring_semester_id WHERE a.activity_id=$1`, [activityId]);
	return activity;
}

type Binding = NonNullable<Awaited<ReturnType<typeof readActivityBinding>>>;
const receipt = (binding: Binding) => ({
	activityId: binding.activityId, semesterId: binding.semesterId, policyKey: binding.policyKey,
	interpretationRevision: binding.interpretationRevision, mode: binding.mode, ruleKey: binding.baseRuleKey,
	publicationRef: binding.publicationRef, publishedAt: new Date(binding.publishedAt).toISOString(),
});

export class ActivityPolicyPublisher {
	constructor(private readonly pool: Pick<Pool, 'connect'>) {}

	options(actor: string, activityId: string) {
		return withTransaction(this.pool, async db => {
			await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
			const head = await attendanceAccess(db, actor, activityId, false, 'activity.manage');
			if (head.officeOverride) throw new Function7Error(403, 'FORBIDDEN', 'Explicit Activity assignment is required');
			const activity = await publicationActivity(db, activityId);
			const binding = await readActivityBinding(db, { activityId, scoringSemesterId: activity.semester });
			if (binding) {
				// Read-only labels from the exact admitted semester policy. Keep the publication receipt unchanged.
				const policy = binding.baseRuleKey ? await readDeclarativeWorkflowPolicy(db, binding.semesterId) : null;
				const exact = policy?.kind === 'resolved' && policy.binding.policyKey === binding.policyKey &&
				    policy.binding.interpretationRevision === binding.interpretationRevision ? policy : null;
				const rule = exact && binding.baseRuleKey ? declarativeActivityBaseRule(exact, binding.baseRuleKey) : null;
				const ruleDisplay = rule && exact ? compiledDisplay(exact.compiled, 'rule', rule.ruleKey) : undefined;
				return { state: 'bound' as const, binding: receipt(binding),
				    ...(rule && ruleDisplay ? { criterionCode: rule.sectionKey, ruleDisplay } : {}) };
			}
			if (head.status !== 'draft' || activity.hasScoringHistory) return { state: 'closed' as const };
			if (!activity.semester || !activity.semesterName || !activity.categoryId) return { state: 'save_required' as const };
			const policy = await designatedPolicy(db, activity.semester);
			if (!policy) return { state: 'unavailable' as const };

			const rules: { ruleKey: string; sectionKey: string; points: number;
				vi?: PolicyLocalization['vi']; en?: PolicyLocalization['en'] }[] = [];
			const labels = policy.compiled.canonicalPackage.definition.localization;
			for (const ruleKey of Object.keys(policy.compiled.interpretation.rules)) {
				const rule = declarativeActivityBaseRule(policy, ruleKey);
				if (!rule || !await readDeclarativeScoreProjection(db, policy, ruleKey, 'base_activity', rule.metadata.points, false)) continue;
				const label = labels.find(item => item.kind === 'rule' && item.key === ruleKey);
				rules.push({ ruleKey, sectionKey: rule.sectionKey, points: rule.metadata.points, vi: label?.vi, en: label?.en });
			}
			const sections = policy.compiled.canonicalPackage.sections.flatMap(({ sectionKey, category }) => {
				const ruleKeys = rules.filter(rule => rule.sectionKey === sectionKey).map(rule => rule.ruleKey);
				const label = labels.find(item => item.kind === 'section' && item.key === sectionKey);
				return ruleKeys.length ? [{ sectionKey, category, ruleKeys, vi: label?.vi, en: label?.en, categoryDisplay:compiledDisplay(policy.compiled,'category',String(category)) }] : [];
			});
			const { semesterId, policyKey, interpretationRevision, packageDigest } = policy.binding;
			return { state: 'available' as const, semesterId, semesterName: activity.semesterName, activityVersion: head.version,
				policyKey, interpretationRevision, packageDigest, rules, sections, noBaseModes: ["participation_only" as const],
				suggestedRuleKeys: activity.classificationPolicy === policyKey
					? rules.filter(rule => rule.sectionKey === activity.sectionKey).map(rule => rule.ruleKey) : [],
				tuples: [] };
		});
	}
}

export function validateActivityPublication(input: ActivityScoringPublication): void {
	const numeric = input.mode === 'required_numeric_base';
	if (![input.activityId, input.policyKey, input.interpretationRevision, input.publicationRef, input.reason].every(text) ||
		!Number.isSafeInteger(input.expectedActivityVersion) || input.expectedActivityVersion < 1 ||
		!/^[1-9]\d{0,9}$/.test(input.semesterId) || Number(input.semesterId) > 2147483647 ||
		!/^[a-f0-9]{64}$/.test(input.packageDigest) ||
		(numeric ? !text(input.ruleKey) : !noBaseModes.includes(input.mode) || input.ruleKey !== undefined)) {
		throw new Function7Error(422, 'VALIDATION_FAILED', 'Supply a valid Activity scoring selection');
	}
}

/** Call inside UC18's open write transaction. The callback performs the existing Activity publish transition. */
export async function publishActivityWithScoring(db: PoolClient, input: ActivityScoringPublication,
	publishActivity: (db: PoolClient) => Promise<void>) {
	validateActivityPublication(input);

	// A savepoint requires an open transaction and keeps callback and binding writes inseparable.
	await db.query('SAVEPOINT activity_scoring_publication');
	try {
		const result = await publishInTransaction(db, input, publishActivity);
		await db.query('RELEASE SAVEPOINT activity_scoring_publication');
		return result;
	} catch (error) {
		await db.query('ROLLBACK TO SAVEPOINT activity_scoring_publication');
		await db.query('RELEASE SAVEPOINT activity_scoring_publication');
		throw error;
	}
}

async function publishInTransaction(db: PoolClient, input: ActivityScoringPublication, publishActivity: (db: PoolClient) => Promise<void>) {
	await db.query('SELECT 1 FROM "Activity" WHERE activity_id=$1 FOR UPDATE', [input.activityId]);
	if (!await fenceFacultyAuthority(db)) throw new Function7Error(409, 'EVIDENCE_CONFLICT', 'Activity authority is changing');
	const head = await attendanceAccess(db, input.actor, input.activityId, true, 'activity.manage');
	if (head.officeOverride) throw new Function7Error(403, 'FORBIDDEN', 'Explicit Activity assignment is required');
	const activity = await publicationActivity(db, input.activityId);
	const bindingInput = { activityId: input.activityId, scoringSemesterId: activity.semester };
	const existing = await readActivityBinding(db, bindingInput);
	const requestFingerprint = fingerprint([input.activityId, input.actor, input.expectedActivityVersion, input.semesterId,
		input.policyKey, input.interpretationRevision, input.packageDigest, input.mode, input.ruleKey ?? null,
		input.publicationRef, input.reason]);
	if (existing && existing.approvedBy === input.actor && head.status !== 'draft') {
		const replay = await db.query(`SELECT 1 FROM "AuditLog"
			WHERE entity_type='ActivityTrainingPolicy' AND entity_id=$1 AND actor_user_id=$2
			  AND action='training.activity.publish' AND after_values->>'requestFingerprint'=$3`,
		[input.activityId, input.actor, requestFingerprint]);
		if (replay.rowCount === 1) return receipt(existing);
	}
	if (input.mode === 'outcome_deferred') {
		throw new Function7Error(422, 'VALIDATION_FAILED', 'Select a Base rule or no participation points');
	}
	if (existing || head.status !== 'draft' || activity.hasScoringHistory) {
		throw new Function7Error(409, 'INVALID_STATE', 'Scoring can only be bound on the first Activity publication');
	}
	if (head.version !== input.expectedActivityVersion) {
		throw new Function7Error(412, 'PRECONDITION_FAILED', 'Reload the Activity draft');
	}
	if (!activity.categoryId) throw new Function7Error(422, 'VALIDATION_FAILED', 'Select an Activity category before publishing');
	const { rows: [storage] } = await db.query<{ allowed: boolean }>(`
		SELECT has_table_privilege('"ActivityTrainingPolicy"','INSERT') AS allowed`);
	if (!storage.allowed) throw new Function7Error(503, 'SCORING_CONFIGURATION_REQUIRED', 'Activity policy publication is unavailable');
	await db.query('SELECT 1 FROM "Semester" WHERE semester_id=$1 FOR SHARE', [input.semesterId]);
	const policy = activity.semester === input.semesterId ? await designatedPolicy(db, input.semesterId) : null;
	if (!policy || policy.binding.policyKey !== input.policyKey ||
		policy.binding.interpretationRevision !== input.interpretationRevision || policy.compiled.digest !== input.packageDigest) {
		throw new Function7Error(409, 'SCORING_CONFIGURATION_REQUIRED', 'The designated semester policy is unavailable or changed');
	}

	let points: number | null = null;
	let projection = null;
	if (input.mode === 'required_numeric_base') {
		const rule = declarativeActivityBaseRule(policy, input.ruleKey);
		if (!rule) throw new Function7Error(422, 'VALIDATION_FAILED', 'Select an exact Base rule from the designated policy');
		points = rule.metadata.points;
		projection = await readDeclarativeScoreProjection(db, policy, input.ruleKey, 'base_activity', points, true);
		if (!projection) throw new Function7Error(409, 'SCORING_CONFIGURATION_REQUIRED', 'The approved DB03 projection is unavailable');
	}
	await publishActivity(db);
	const transitioned = await db.query(`SELECT 1 FROM "Activity" WHERE activity_id=$1 AND status='published'
		AND version=$2 AND scoring_semester_id=$3 AND category_id=$4`,
	[input.activityId, head.version + 1, input.semesterId, activity.categoryId]);
	if (transitioned.rowCount !== 1) throw new Function7Error(409, 'INVALID_STATE', 'The Activity publication transition did not complete');
	if (projection) {
		await db.query('INSERT INTO "ActivityScore" (activity_id,policy_version_id,base_points) VALUES ($1,$2,$3)',
			[input.activityId, projection.policyVersionId, points]);
	}
	const { rows: [auditBinding] } = await db.query(`WITH clock AS MATERIALIZED (SELECT clock_timestamp() AS now)
		INSERT INTO "ActivityTrainingPolicy" (activity_id,semester_id,policy_key,interpretation_revision,mode,
			base_rule_key,criterion_id,policy_version_id,approved_by_user_id,approval_ref,publication_ref,approved_at,published_at)
		SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now,now FROM clock RETURNING *`,
	[input.activityId, input.semesterId, input.policyKey, input.interpretationRevision, input.mode, input.ruleKey ?? null,
		projection?.criterionId ?? null, projection?.policyVersionId ?? null, input.actor,
		projection?.approvalRef ?? policy.binding.approvalRef, input.publicationRef]);
	const saved = await readActivityBinding(db, bindingInput);
	if (!saved) throw new Function7Error(409, 'EVIDENCE_CONFLICT', 'Unable to read the published Activity scoring binding');
	if (projection && !await verifiedDesignatedActivitySemester(db, input.semesterId, input.activityId)) {
		throw new Function7Error(422, 'VALIDATION_FAILED', 'The numerical Base award requires a valid Activity schedule');
	}
	await writeAudit(db, { actorUserId: input.actor, entityType: 'ActivityTrainingPolicy', entityId: input.activityId,
		action: 'training.activity.publish', reason: input.reason,
		after: { ...auditBinding, packageDigest: input.packageDigest,
			categoryId: activity.categoryId, requestFingerprint } });
	return receipt(saved);
}
