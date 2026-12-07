import type { PoolClient } from 'pg';
import { hasActivityPolicyAccess, type ActivityBaseConfiguration } from '../repositories/ActivityTrainingPolicyRepository.ts';
import type { EvidenceReviewRow, EvidenceScope } from '../repositories/TrainingEvidenceRepository.ts';
import type { PolicyInterpretation } from './TrainingPolicyInterpretation.ts';
import { activityPolicyEntitlementRef, conflictsOnPolicyOccurrence, isActivityBaseReplacement, policyOccurrenceKey } from './TrainingPolicyOccurrence.ts';

export async function findEvidenceOccurrenceConflicts(db: Pick<PoolClient, 'query'>, policy: PolicyInterpretation,
	scope: EvidenceScope, rows: readonly EvidenceReviewRow[], lock: boolean): Promise<Set<string>> {
	const activityId = scope.kind === 'activity' ? scope.activityId : null;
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
	if (lock) await lockTrainingPolicyOccurrences(db, [...occurrences.keys()]);
	const current = await readEvidenceOccurrenceClaims(db, [...occurrences.values()]);
	const bases = await readMappedBaseOccurrences(db, [...occurrences.values()]);
	const byOccurrence = new Map<string, typeof current>();
	for (const row of current) {
		const key = policyOccurrenceKey(row.studentId, row.ref);
		const previous = byOccurrence.get(key) ?? [];
		previous.push(row);
		byOccurrence.set(key, previous);
	}
	const conflicts = new Set<string>();
	for (const [key, { studentId, ref, changes }] of occurrences) {
		const changedGroups = new Set(changes.map(row => row.group));
		const after = (byOccurrence.get(key) ?? []).filter(row =>
			row.semesterId !== scope.semesterId || row.activityId !== activityId || !changedGroups.has(row.group));
		const proposed = changes.flatMap(row => row.operation !== 'revoke' && row.entry.kind === 'rule' ? [{
			rowId: row.rowId, activityId, attested:!!row.reason?.trim(), semesterId: scope.semesterId, group: row.group, ruleKey: row.entry.ruleKey,
		}] : []);
		if (!proposed.length) continue;
		const mapped = bases.filter(row => policyOccurrenceKey(row.studentId, row.ref) === key);
		const aliases = new Set(mapped.flatMap(row => row.evidenceId ? [row.evidenceId] : []));
		const stored = after.filter(row => !aliases.has(row.evidenceId ?? ''));
		const activityOutcomes = [
			...stored.filter(row => row.activityId === row.ref && row.attested),
			...proposed.filter(row => activityId === ref && row.attested),
		];
		const effectiveBases = mapped.filter(base => !activityOutcomes.some(outcome =>
			outcome.semesterId === base.semesterId && isActivityBaseReplacement(policy,base.ruleKey,outcome.ruleKey)));
		const claims = [...stored, ...effectiveBases.map(row => ({ ...row,activityId:ref,attested:true })), ...proposed].map(row => {
			const rule = policy.rules.get(row.ruleKey);
			const group = row.group || rule?.group || '';
			return { ...row,group,section:rule?.section ?? '',
				entitlementRef:row.activityId === ref && row.attested && group ? activityPolicyEntitlementRef(studentId,ref,group) : undefined };
		});
		if (conflictsOnPolicyOccurrence(claims, policy.revision)) {
			for (const row of proposed) conflicts.add(row.rowId);
		}
	}
	return conflicts;
}


type Query = Pick<PoolClient, 'query'>;
type Occurrence = { studentId: string; ref: string };
type Claim = Occurrence & { semesterId: string; group: string; ruleKey: string; evidenceId: string | null };

export async function lockTrainingPolicyOccurrences(db: Query, keys: readonly string[]) {
	for (const key of [...new Set(keys)].sort()) {
		await db.query("SELECT pg_advisory_xact_lock(hashtextextended('training-evidence-occurrence:' || $1, 0))", [key]);
	}
}

async function readEvidenceOccurrenceClaims(db: Query, requested: readonly Occurrence[]) {
	const { rows } = await db.query<Claim & { activityId: string | null; attested: boolean }>(`
		SELECT s.student_user_id AS "studentId", scope.ref, s.semester_id::text AS "semesterId",
			s.activity_id AS "activityId", s.group_key AS "group", e.rule_key AS "ruleKey", e.evidence_id::text AS "evidenceId",
				nullif(btrim(e.reason),'') IS NOT NULL AS attested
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
			m.rule_key AS "ruleKey", m.evidence_id::text AS "evidenceId", '' AS "group"
		FROM unnest($1::text[], $2::text[]) AS scope(student_id, ref)
		JOIN "ActivityScoreAwardClaim" c ON c.student_id=scope.student_id AND c.activity_id=scope.ref
		JOIN "TrainingScoreRuleLink" m USING (score_id,activity_id)
		JOIN "TrainingScore" t USING (score_id)
		JOIN "Participation" p USING (participation_id)
		JOIN "Registration" r USING (registration_id)
		WHERE c.state='claimed' AND c.origin='participation' AND ($3 OR (p.invalidated_at IS NULL AND r.status='confirmed'))
	`, [requested.map(item => item.studentId), requested.map(item => item.ref), includeInactive]);
	return rows;
}

/** Call after locking Activity, including participants removed by reconfirmation. */
export async function findActivityBaseOccurrenceConflicts(db: Query,
	config: Extract<ActivityBaseConfiguration, { mode:'required_numeric_base' }>,
	students: readonly string[], previous: readonly string[], lock: boolean) {
	const ref = config.binding.activityId;
	if (lock) await lockTrainingPolicyOccurrences(db, [...students,...previous].map(id => policyOccurrenceKey(id,ref)));
	if (!students.length) return false;
	const requested = students.map(studentId => ({ studentId,ref }));
	const current = await readEvidenceOccurrenceClaims(db,requested);
	if (!current.length) return false;
	const bases = await readMappedBaseOccurrences(db,requested,true);
	return students.some(studentId => {
		const alias = bases.find(row => row.studentId === studentId)?.evidenceId;
		const evidence = current.filter(row => row.studentId === studentId && (!alias || alias !== row.evidenceId));
		const replacesBase = evidence.some(row => row.activityId === ref && row.attested && row.semesterId === config.semesterId &&
			isActivityBaseReplacement(config.interpretation,config.rule.key,row.ruleKey));
		return conflictsOnPolicyOccurrence([
			...(!replacesBase ? [{ semesterId:config.semesterId, group:config.rule.group, ruleKey:config.rule.key, section:config.rule.section,
				entitlementRef:activityPolicyEntitlementRef(studentId,ref,config.rule.group) }] : []),
			...evidence.map(row => ({ ...row, section:config.interpretation.rules.get(row.ruleKey)?.section ?? '',
				entitlementRef:row.activityId === ref && row.attested ? activityPolicyEntitlementRef(studentId,ref,row.group) : undefined })),
		], config.interpretation.revision);
	});
}
