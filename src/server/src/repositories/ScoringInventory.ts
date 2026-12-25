import type { PoolClient } from 'pg';
import { hasActivityPolicyAccess } from './ActivityTrainingPolicyRepository.ts';

type Query = Pick<PoolClient,'query'>;

export async function hasScoringRoutine(db: Query, signature: string) {
	const { rows:[access] } = await db.query<{ available:boolean }>(`
		SELECT coalesce(has_function_privilege(to_regprocedure($1),'EXECUTE'),false) AS available`,[signature]);
	return access.available;
}

// Reference tables outside the inventory still need unrestricted row visibility.
const inventoried = new Set([
	'TrainingEvidenceState','TrainingEvidenceEvent','TrainingEvidenceReview','TrainingPolicyEvidence',
	'ActivityScoreAwardClaim','ActivityAwardCandidate','TrainingScore','TrainingScoreRuleLink','RecognitionEntitlement',
	'ScoreChange','ScoreAdjustment','Appeal','Recognition','RecognitionRequestDetail','Participation','Registration',
]);

export async function hasCompleteScoringInventory(db: Query, students: readonly string[], relations: readonly string[]) {
	if (!await hasActivityPolicyAccess(db,relations)) return false;
	const proof = await hasScoringRoutine(db,'public.phase_d_score_inventory_reference(text)') &&
		await hasScoringRoutine(db,'public.phase_d_score_inventory(text)');
	if (proof && !await hasActivityPolicyAccess(db,[...inventoried])) return false;
	const unproved = proof ? relations.filter(name => !inventoried.has(name)) : relations;
	if (unproved.length) {
		const { rows:[access] } = await db.query<{ complete:boolean }>(`
			SELECT bool_and(NOT row_security_active(to_regclass(format('%I',name)))) AS complete
			FROM unnest($1::text[]) AS name`,[unproved]);
		if (!access.complete) return false;
	}
	if (!proof) return true;
	const { rows:[access] } = await db.query<{ complete:boolean }>(`
		SELECT NOT EXISTS (SELECT FROM unnest($1::text[]) AS subject(student)
			CROSS JOIN LATERAL (SELECT public.phase_d_score_inventory_reference(student) AS counts) reference
			WHERE reference.counts IS NULL OR public.phase_d_score_inventory(student) IS DISTINCT FROM reference.counts) AS complete
	`,[[...new Set(students)]]);
	return access.complete;
}
