import type { PoolClient } from 'pg';
import type { EvidenceReviewRow, EvidenceScope } from '../repositories/TrainingEvidenceRepository.ts';
import type { PolicyInterpretation } from './TrainingPolicyInterpretation.ts';
import { conflictsOnPolicyOccurrence, policyOccurrenceKey } from './TrainingPolicyOccurrence.ts';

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
	if (lock) {
		// Serialize cross-rule and cross-semester writes even when none of the individual state rows exists.
		for (const key of [...occurrences.keys()].sort()) {
			await db.query("SELECT pg_advisory_xact_lock(hashtextextended('training-evidence-occurrence:' || $1, 0))", [key]);
		}
	}
	const requested = [...occurrences.values()];
	const { rows: current } = await db.query<{
		studentId: string; ref: string; semesterId: string; activityId: string | null; group: string; ruleKey: string;
	}>(`
		SELECT s.student_user_id AS "studentId", scope.ref, s.semester_id::text AS "semesterId",
			s.activity_id AS "activityId", s.group_key AS "group", e.rule_key AS "ruleKey"
		FROM unnest($1::text[], $2::text[]) AS scope(student_id, ref)
		JOIN "TrainingEvidenceState" s ON s.student_user_id=scope.student_id
			AND (s.occurrence_ref=scope.ref OR (s.occurrence_ref IS NULL AND s.activity_id=scope.ref))
		JOIN "TrainingEvidenceEvent" e ON e.record_id=s.record_id AND e.revision=s.current_revision
		WHERE e.effect_status='confirmed' AND e.rule_key IS NOT NULL
	`, [requested.map(item => item.studentId), requested.map(item => item.ref)]);
	const byOccurrence = new Map<string, typeof current>();
	for (const row of current) {
		const key = policyOccurrenceKey(row.studentId, row.ref);
		const previous = byOccurrence.get(key) ?? [];
		previous.push(row);
		byOccurrence.set(key, previous);
	}
	const conflicts = new Set<string>();
	for (const [key, { changes }] of occurrences) {
		const changedGroups = new Set(changes.map(row => row.group));
		const after = (byOccurrence.get(key) ?? []).filter(row =>
			row.semesterId !== scope.semesterId || row.activityId !== activityId || !changedGroups.has(row.group));
		const proposed = changes.flatMap(row => row.operation !== 'revoke' && row.entry.kind === 'rule' ? [{
			rowId: row.rowId, semesterId: scope.semesterId, group: row.group, ruleKey: row.entry.ruleKey,
		}] : []);
		if (!proposed.length) continue;
		const claims = [...after, ...proposed].map(row => ({ ...row, section: policy.rules.get(row.ruleKey)?.section ?? '' }));
		if (conflictsOnPolicyOccurrence(claims, policy.revision)) {
			for (const row of proposed) conflicts.add(row.rowId);
		}
	}
	return conflicts;
}
