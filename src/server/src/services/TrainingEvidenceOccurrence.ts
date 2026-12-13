import type { PoolClient } from 'pg';
import { hasActivityPolicyAccess, type ActivityBaseConfiguration } from '../repositories/ActivityTrainingPolicyRepository.ts';
import { hasCompleteScoringInventory } from '../repositories/ScoringInventory.ts';
import { hasConsistentAdjustments } from '../repositories/ParticipationRepository.ts';
import type { EvidenceIdentity, EvidenceReviewRow, EvidenceScope } from '../repositories/TrainingEvidenceRepository.ts';
import type { PolicyInterpretation } from './TrainingPolicyInterpretation.ts';
import { activityPolicyEntitlementRef, conflictsOnPolicyOccurrence, isActivityBaseReplacement,
	policyOccurrenceEntitlementRef, policyOccurrenceKey } from './TrainingPolicyOccurrence.ts';

export async function findEvidenceOccurrenceConflicts(db: Pick<PoolClient, 'query'>, policy: PolicyInterpretation,
	scope: EvidenceScope, rows: readonly EvidenceReviewRow[], lock: boolean): Promise<Set<string>> {
	const activityId = scope.kind === 'activity' ? scope.activityId : null;
	if (lock) await lockTrainingPolicyOccurrences(db, rows.map(row => trainingEvidenceLockKey(scope, row)));
	const occurrences = new Map<string, { studentId: string; ref: string; changes: EvidenceReviewRow[] }>();
	for (const row of rows) {
		const ref = row.occurrenceRef ?? activityId;
		if (!ref) continue;
		const key = policyOccurrenceKey(row.studentId, ref);
		const existing = occurrences.get(key) ?? { studentId: row.studentId, ref, changes: [] };
		existing.changes.push(row);
		occurrences.set(key, existing);
	}
	if (!occurrences.size) return new Set();
	if (!await hasCompleteScoringInventory(db,rows.map(row => row.studentId),evidenceRelations)) {
		return new Set(rows.filter(row => row.occurrenceRef || activityId).map(row => row.rowId));
	}
	const recognitions = await readRecognitionClaims(db,[...occurrences.values()]);
	const current = await readEvidenceOccurrenceClaims(db,[...occurrences.values()],
		!!recognitions?.length || [...occurrences.values()].some(item => item.ref.startsWith('achievement:')));
	const bases = await readMappedBaseOccurrences(db, [...occurrences.values()]);
	const unmapped = await readUnmappedBaseOccurrences(db,[...occurrences.values()],bases);
	const byOccurrence = new Map<string, typeof current>();
	for (const row of current) {
		const key = policyOccurrenceKey(row.studentId, row.ref);
		const previous = byOccurrence.get(key) ?? [];
		previous.push(row);
		byOccurrence.set(key, previous);
	}
	const conflicts = new Set<string>();
	for (const [key, { studentId, ref, changes }] of occurrences) {
		const recognition = recognitions?.filter(row => row.studentId === studentId &&
			(row.ref === ref || !row.ref && !ref.startsWith('achievement:')));
		const changedGroups = new Set(changes.map(row => row.group));
		const after = (byOccurrence.get(key) ?? []).filter(row =>
			row.semesterId !== scope.semesterId || row.activityId !== activityId || !changedGroups.has(row.group));
		const proposed = changes.flatMap(row => row.operation !== 'revoke' && row.entry.kind === 'rule' ? [{
			rowId: row.rowId, activityId, attested:!!row.reason?.trim(), verified:true,
			semesterId: scope.semesterId, group: row.group, ruleKey: row.entry.ruleKey,
		}] : []);
		const mapped = bases.filter(row => policyOccurrenceKey(row.studentId, row.ref) === key);
		const aliases = new Set(mapped.flatMap(row => row.evidenceId ? [row.evidenceId] : []));
		const stored = after.filter(row => !aliases.has(row.evidenceId ?? ''));
		const activityOutcomes = [
			...stored.filter(row => row.activityId === row.ref && row.attested),
			...proposed.filter(row => activityId === ref && row.attested),
		];
		const effectiveBases = mapped.filter(base => !activityOutcomes.some(outcome =>
			outcome.semesterId === base.semesterId && isActivityBaseReplacement(policy,base.ruleKey,outcome.ruleKey)));
		const claims = [...stored, ...effectiveBases.map(row => ({ ...row,activityId:ref,attested:true,verified:true })), ...proposed].map(row => {
			const rule = policy.rules.get(row.ruleKey);
			const group = row.group || rule?.group || '';
			return { ...row,group,section:rule?.section ?? '',
				entitlementRef:group && (row.activityId === ref && row.attested ||
					(recognition?.length || ref.startsWith('achievement:')) && row.activityId === null && row.verified)
					? policyOccurrenceEntitlementRef(studentId,ref,group) : undefined };
		});
		if (!recognition || unmapped.has(key) || recognition.some(row => !recognitionClaim(policy,row).valid) ||
			(recognition.length || ref.startsWith('achievement:')) && stored.some(row => !row.verified) ||
			recognition.some(row => {
				const requires = policy.rules.get(row.ruleKey)?.requires;
				return requires && !claims.some(claim => claim.ruleKey === requires && claim.semesterId === row.semesterId) &&
					!recognition.some(claim => claim.ruleKey === requires && claim.semesterId === row.semesterId);
			}) ||
			conflictsOnPolicyOccurrence([...claims,...recognition.map(row => recognitionClaim(policy,row))], policy.revision)) {
			for (const row of changes) conflicts.add(row.rowId);
		}
	}
	return conflicts;
}


type Query = Pick<PoolClient, 'query'>;
type Occurrence = { studentId: string; ref: string };
type Claim = Occurrence & { semesterId: string; group: string; ruleKey: string; evidenceId: string | null; sourceRevision: string };
type RecognitionClaim = Pick<Claim,'studentId'|'semesterId'|'ruleKey'> & {
	ref: string | null; entitlementRef: string; scoreId: string; valid: boolean;
};

const evidenceRelations = ['TrainingEvidenceState','TrainingEvidenceEvent','TrainingPolicyEvidence'];
const baseRelations = ['TrainingScoreRuleLink','ActivityScoreAwardClaim','TrainingScore','Participation','Registration'];

async function readRecognitionClaims(db: Query, requested: readonly Occurrence[], required = false) {
	const { rows:[storage] } = await db.query<{ present:boolean }>(
		`SELECT to_regclass('"RecognitionEntitlement"') IS NOT NULL AS present`);
	if (!storage.present) return required ? null : [];
	if (!await hasCompleteScoringInventory(db,requested.map(row => row.studentId),
		['RecognitionEntitlement','Recognition','TrainingScore','Appeal','RecognitionRequestDetail','SemesterTrainingPolicy','ScoreChange','ScoreAdjustment'])) return null;
	const { rows } = await db.query<RecognitionClaim & { rawPoints:string; adjusted:boolean }>(`
		SELECT r.student_user_id AS "studentId",coalesce(m.occurrence_ref, CASE WHEN d.is_internal THEN a.activity_id END) AS ref,t.semester_id::text AS "semesterId",
			m.rule_key AS "ruleKey",m.entitlement_ref AS "entitlementRef",t.score_id::text AS "scoreId",
			t.base_points::text AS "rawPoints",changes.adjusted,
			coalesce(m.student_id=r.student_user_id AND a.status='approved' AND a.type='recognition' AND a.activity_id IS NULL
				AND NOT d.is_internal AND d.occurred_at=r.occurred_at AND isfinite(r.occurred_at) AND d.target_semester_id=t.semester_id
				AND (t.points_awarded=t.base_points OR changes.adjusted) AND t.weighted_points=t.base_points
				AND (m.policy_key,m.interpretation_revision)=(p.policy_key,p.interpretation_revision),false) AS valid
		FROM "Recognition" r JOIN "TrainingScore" t USING (recognition_id) JOIN "Appeal" a USING (appeal_id)
		CROSS JOIN LATERAL (SELECT EXISTS (SELECT FROM "ScoreChange" sc WHERE sc.score_id=t.score_id) AS adjusted) changes
		LEFT JOIN "RecognitionRequestDetail" d USING (appeal_id)
		LEFT JOIN "RecognitionEntitlement" m ON m.score_id=t.score_id
		LEFT JOIN "SemesterTrainingPolicy" p ON p.semester_id=t.semester_id
		WHERE r.student_user_id=ANY($1::text[])
		ORDER BY t.score_id
	`,[[...new Set(requested.map(row => row.studentId))]]);
	for (const row of rows) {
		if (row.valid && row.adjusted && requested.some(item => item.studentId === row.studentId && item.ref === row.ref)) {
			row.valid = await hasConsistentAdjustments(db,row.scoreId,null,row.studentId,row.rawPoints);
		}
	}
	return rows;
}

function recognitionClaim(policy: PolicyInterpretation, row: RecognitionClaim) {
	const rule = policy.rules.get(row.ruleKey);
	const valid = !!(row.valid && row.ref && rule && row.entitlementRef === policyOccurrenceEntitlementRef(row.studentId,row.ref,rule.group));
	return { ...row,valid,group:rule?.group ?? '',section:rule?.section ?? '' };
}

/** Also serializes exact semester-assessment reads before a state row exists. */
export function trainingEvidenceLockKey(scope: EvidenceScope, identity: EvidenceIdentity) {
	const ref = identity.occurrenceRef ?? (scope.kind === 'activity' ? scope.activityId : undefined);
	return ref === undefined
		? JSON.stringify([identity.studentId, scope.semesterId, identity.group])
		: policyOccurrenceKey(identity.studentId, ref);
}

/** Call in a READ COMMITTED transaction before reading the current claims, with Activity locked first where applicable. */
export async function lockTrainingPolicyOccurrences(db: Query, keys: readonly string[]) {
	for (const key of [...new Set(keys)].sort()) {
		await db.query("SELECT pg_advisory_xact_lock(hashtextextended('training-evidence-occurrence:' || $1, 0))", [key]);
	}
}

async function readEvidenceOccurrenceClaims(db: Query, requested: readonly Occurrence[], verify = false) {
	const { rows } = await db.query<Claim & { activityId: string | null; attested: boolean; verified:boolean }>(`
		SELECT s.student_user_id AS "studentId", scope.ref, s.semester_id::text AS "semesterId",
			s.activity_id AS "activityId", s.group_key AS "group", e.rule_key AS "ruleKey", e.evidence_id::text AS "evidenceId",
			s.record_id::text || ':' || s.current_revision::text AS "sourceRevision",
			nullif(btrim(e.reason),'') IS NOT NULL AS attested,
			${verify ? `EXISTS (SELECT FROM "TrainingPolicyEvidence" proof WHERE proof.evidence_id=e.evidence_id
				AND proof.student_user_id=s.student_user_id AND proof.semester_id=s.semester_id
				AND proof.activity_id IS NOT DISTINCT FROM s.activity_id AND proof.policy_key=s.policy_key
				AND proof.rule_key=e.rule_key AND proof.reviewed_points=e.points
				AND proof.verified_by_user_id=e.actor_user_id AND proof.status='verified'
				AND proof.occurrence_key='function7:'||s.record_id::text||':'||e.revision::text
				AND proof.evidence_ref='function7-review:'||e.review_id::text||':rows:'||array_to_string(e.input_rows,','))` : 'false'} AS verified
		FROM unnest($1::text[], $2::text[]) AS scope(student_id, ref)
		JOIN "TrainingEvidenceState" s ON s.student_user_id=scope.student_id
			AND (s.occurrence_ref=scope.ref OR (s.occurrence_ref IS NULL AND s.activity_id=scope.ref))
		JOIN "TrainingEvidenceEvent" e ON e.record_id=s.record_id AND e.revision=s.current_revision
		WHERE e.effect_status='confirmed' AND e.rule_key IS NOT NULL
	`, [requested.map(item => item.studentId), requested.map(item => item.ref)]);
	return rows;
}

async function readMappedBaseOccurrences(db: Query, requested: readonly Occurrence[], includeInactive = false) {
	if (!await hasActivityPolicyAccess(db, ['TrainingScoreRuleLink','ActivityScoreAwardClaim','TrainingScore','Participation','Registration'])) return [];
	const { rows } = await db.query<Claim>(`
		SELECT c.student_id AS "studentId", c.activity_id AS ref, m.semester_id::text AS "semesterId",
			m.rule_key AS "ruleKey", m.evidence_id::text AS "evidenceId", '' AS "group",t.score_id::text AS "sourceRevision"
		FROM unnest($1::text[], $2::text[]) AS scope(student_id, ref)
		JOIN "ActivityScoreAwardClaim" c ON c.student_id=scope.student_id AND c.activity_id=scope.ref
		JOIN "TrainingScoreRuleLink" m USING (score_id,activity_id)
		JOIN "TrainingScore" t USING (score_id)
		JOIN "Participation" p USING (participation_id)
		JOIN "Registration" r USING (registration_id)
		WHERE c.state='claimed'
			AND (c.origin='internal_appeal' OR (c.origin='participation' AND
				($3 OR (p.invalidated_at IS NULL AND r.status='confirmed'))))
	`, [requested.map(item => item.studentId), requested.map(item => item.ref), includeInactive]);
	return rows;
}

async function readUnmappedBaseOccurrences(db: Query, requested: readonly Occurrence[], bases: readonly Claim[]) {
	if (!await hasActivityPolicyAccess(db,['ActivityAwardCandidate',...baseRelations])) return new Set<string>();
	const { rows } = await db.query<Occurrence>(`
		SELECT c.student_id AS "studentId", c.activity_id AS ref
		FROM unnest($1::text[], $2::text[]) AS scope(student_id,ref)
		JOIN "ActivityAwardCandidate" c ON c.student_id=scope.student_id AND c.activity_id=scope.ref
		JOIN "TrainingScore" t USING (score_id)
		JOIN "Participation" p USING (participation_id) JOIN "Registration" r USING (registration_id)
		WHERE ((r.status='confirmed' AND p.invalidated_at IS NULL)
			OR EXISTS (SELECT FROM "ActivityScoreAwardClaim" a WHERE a.score_id=t.score_id AND a.origin='internal_appeal'))
			AND NOT (t.score_id=ANY($3::bigint[]))
	`,[requested.map(item => item.studentId),requested.map(item => item.ref),bases.map(row => row.sourceRevision)]);
	return new Set(rows.map(row => policyOccurrenceKey(row.studentId,row.ref)));
}

/** Recognition must compare all semesters on the same occurrence key before claiming. */
export async function readRecognitionOccurrenceComparison(db: Query, policy: PolicyInterpretation, occurrence: Occurrence, reviewed = false) {
	if (!await hasCompleteScoringInventory(db,[occurrence.studentId],[...evidenceRelations,'ActivityAwardCandidate',...baseRelations])) return null;
	const recognitions = await readRecognitionClaims(db,[occurrence],true);
	if (!recognitions) return null;
	const relevant = recognitions.filter(row => row.ref === occurrence.ref || !row.ref && !reviewed);
	if (relevant.some(row => !recognitionClaim(policy,row).valid)) return null;
	const evidence = await readEvidenceOccurrenceClaims(db,[occurrence],true);
	const bases = await readMappedBaseOccurrences(db,[occurrence]);
	if ((await readUnmappedBaseOccurrences(db,[occurrence],bases)).size) return null;
	const stored = evidence.filter(row => !row.evidenceId || !bases.some(base => base.evidenceId === row.evidenceId));
	if (stored.some(row => !row.verified)) return null;
	const effectiveBases = bases.filter(base => !stored.some(row => row.activityId === row.ref && row.attested &&
		row.semesterId === base.semesterId && isActivityBaseReplacement(policy,base.ruleKey,row.ruleKey)));
	return [...relevant.map(row => recognitionClaim(policy,row)), ...[
		...stored,...effectiveBases.map(base => ({ ...base,activityId:base.ref,attested:true,verified:true })),
	].map(row => {
		const rule = policy.rules.get(row.ruleKey);
		const group = row.group || rule?.group || '';
		return { ...row,group,section:rule?.section ?? '',
			entitlementRef:group && (row.activityId === row.ref && row.attested || row.activityId === null && row.verified)
				? policyOccurrenceEntitlementRef(row.studentId,row.ref,group) : undefined };
	})].sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

/** Legacy numeric writers lack a rule binding for comparing a relevant Recognition. */
export async function hasLegacyActivityRecognitionConflict(db: Query, activityId: string, students: readonly string[], lock: boolean) {
	const requested = students.map(studentId => ({ studentId,ref:activityId }));
	if (!requested.length) return false;
	if (lock) await lockTrainingPolicyOccurrences(db,requested.map(row => policyOccurrenceKey(row.studentId,row.ref)));
	const rows = await readRecognitionClaims(db,requested);
	return !rows || rows.some(row => !row.ref || row.ref === activityId);
}

/** Call after locking Activity, including participants removed by reconfirmation. */
export async function findActivityBaseOccurrenceConflicts(db: Query,
	config: Extract<ActivityBaseConfiguration, { mode:'required_numeric_base' }>,
	students: readonly string[], previous: readonly string[], lock: boolean) {
	const ref = config.binding.activityId;
	if (lock) await lockTrainingPolicyOccurrences(db, [...students,...previous].map(id => policyOccurrenceKey(id,ref)));
	if (!students.length) return false;
	if (!await hasCompleteScoringInventory(db,students,[...evidenceRelations,...baseRelations])) return true;
	const requested = students.map(studentId => ({ studentId,ref }));
	const recognitions = await readRecognitionClaims(db,requested);
	if (!recognitions) return true;
	const current = await readEvidenceOccurrenceClaims(db,requested,!!recognitions.length);
	if (!current.length && !recognitions.length) return false;
	const bases = await readMappedBaseOccurrences(db,requested,true);
	return students.some(studentId => {
		const recognition = recognitions.filter(row => row.studentId === studentId && (!row.ref || row.ref === ref));
		if (recognition.some(row => !recognitionClaim(config.interpretation,row).valid)) return true;
		const alias = bases.find(row => row.studentId === studentId)?.evidenceId;
		const evidence = current.filter(row => row.studentId === studentId && (!alias || alias !== row.evidenceId));
		if (recognition.length && evidence.some(row => !row.verified)) return true;
		const replacesBase = evidence.some(row => row.activityId === ref && row.attested && row.semesterId === config.semesterId &&
			isActivityBaseReplacement(config.interpretation,config.rule.key,row.ruleKey));
		return conflictsOnPolicyOccurrence([
			...(!replacesBase ? [{ semesterId:config.semesterId, group:config.rule.group, ruleKey:config.rule.key, section:config.rule.section,
				entitlementRef:activityPolicyEntitlementRef(studentId,ref,config.rule.group) }] : []),
			...evidence.map(row => ({ ...row, section:config.interpretation.rules.get(row.ruleKey)?.section ?? '',
				entitlementRef:row.activityId === ref && row.attested || recognition.length && row.activityId === null && row.verified
					? policyOccurrenceEntitlementRef(studentId,ref,row.group) : undefined })),
			...recognition.map(row => recognitionClaim(config.interpretation,row)),
		], config.interpretation.revision);
	});
}
