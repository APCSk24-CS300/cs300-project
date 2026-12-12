import type { Pool } from 'pg';
import { withTransaction, writeAudit } from '../repositories/AdminAudit.ts';
import { fingerprint } from './Function7PreviewService.ts';

export const missingParticipation = 'MISSING_VERIFIED_PARTICIPATION';

interface IntegrityFinding {
	kind: typeof missingParticipation | 'DUPLICATE_ACTIVITY_AWARD' | 'INVALID_AWARD_SOURCE';
	studentId: string;
	activityId: string | null;
	subjectRef: string;
	evidenceRefs: string[];
}

/** The authorized audit log retains first detection and restricted evidence references. */
export async function reportFunction7Integrity(pool: Pool, actor: string, finding: IntegrityFinding) {
	const issueRef = fingerprint([finding.kind, finding.studentId, finding.activityId, finding.subjectRef]);
	await withTransaction(pool, async db => {
		// Serialize reports for this key across concurrent history reads without adding a table.
		await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`function7:integrity:${issueRef}`]);
		const existing = await db.query(`SELECT 1 FROM "AuditLog"
			WHERE entity_type = 'IntegrityFinding' AND entity_id = $1 AND action = 'function7.integrity.detected'`, [issueRef]);
		if (existing.rowCount) return;
		await writeAudit(db, {
			actorUserId: actor, entityType: 'IntegrityFinding', entityId: issueRef, action: 'function7.integrity.detected',
			reason: finding.kind,
			after: { kind: finding.kind, studentId: finding.studentId, activityId: finding.activityId, evidenceRefs: finding.evidenceRefs },
		});
	});
	return issueRef;
}
