import { bindF7ScoringSubjects } from './PrivateScoringScope.ts';
import type { Pool, PoolClient } from 'pg';
import { scoreTrainingPolicy } from '../services/TrainingPolicyScorer.ts';
import type { TrainingPolicy, AssessmentContext, VerifiedEvidence } from '../services/TrainingPolicyScorer.ts';
import { loadTrainingPolicy, policyKey as legacyPolicyKey, type PolicyInterpretation, type PolicyMetadata } from '../services/TrainingPolicyInterpretation.ts';
import { currentSemesterCandidates, resolveCurrentSemester, semesterSourceUnavailable, vietnamSemesterStart } from './SemesterRepository.ts';
import { readOwnedTrainingPolicySnapshot } from './OwnedTrainingPolicyScoreRepository.ts';
import { evaluateOwnedTrainingPolicy } from '../services/OwnedTrainingPolicyScore.ts';
import { readRequestScoringContext } from '../services/RequestScoringContext.ts';

export const TRAINING_POLICY_KEY = legacyPolicyKey;

/** Migration 037 installs the handbook catalogue and its evidence guard together. */
export async function trainingPolicyRetiredForWrites(db: Pick<PoolClient, 'query'>, key = legacyPolicyKey) {
	if (key !== legacyPolicyKey) return false;
	const { rows: [release] } = await db.query<{ installed: boolean }>(
		"SELECT to_regprocedure('public.handbook_verified_evidence_amount()') IS NOT NULL AS installed");
	return release.installed;
}
/** Only reviewed policy evidence is scored. Activity section proposals never create evidence. */
export class TrainingPolicyRepository {
 private readonly pool: Pool;
 constructor(pool: Pool) {this.pool=pool;}
 async preview(studentId: string, semesterId: number) {
  const client=await this.pool.connect();
  try {
   await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   const exists=await client.query('SELECT 1 FROM "Student" s CROSS JOIN "Semester" sem WHERE s.user_id=$1 AND sem.semester_id=$2',[studentId,semesterId]);
   if (!exists.rowCount) {await client.query('COMMIT');return null;}
    // The existing reports.view route has already authorized this preview.
    await bindF7ScoringSubjects(client,[studentId],'staff_report');
   const historical=await readHistoricalTrainingPolicy(client,String(semesterId));
   if (historical.kind !== 'resolved') throw new Error('The semester policy is unavailable');
   const { policyKey }=historical.binding;
   if (historical.policy.config) {
    const snapshot=await readOwnedTrainingPolicySnapshot(client,studentId,String(semesterId),readRequestScoringContext);
    const { summary,items }=evaluateOwnedTrainingPolicy(studentId,String(semesterId),snapshot);
    await client.query('COMMIT');
    return {...summary,preview:true,assessed:summary.status==='available',final:false,
     coreTotal:summary.total,contextVerified:!!snapshot.context,verifiedEvidenceCount:items.length,warnings:summary.reasonCodes};
   }
   const policy=await client.query<{definition:TrainingPolicy}>(`SELECT p.definition || jsonb_build_object('rules', (SELECT jsonb_agg(r.metadata ORDER BY r.rule_key) FROM "TrainingPolicyRule" r WHERE r.policy_key=p.policy_key)) definition FROM "TrainingPolicy" p WHERE p.policy_key=$1`,[policyKey]);
   if (!policy.rowCount) throw new Error('Training policy migration is not installed');
   const evidence=await client.query<VerifiedEvidence>(`SELECT rule_key AS "ruleId",occurrence_key AS occurrence,evidence_ref AS "evidenceRef",true AS verified, measurement::float8 AS measurement,reviewed_points::float8 AS "reviewedPoints" FROM "TrainingPolicyEvidence" WHERE student_user_id=$1 AND semester_id=$2 AND policy_key=$3 AND status='verified' ORDER BY evidence_id`,[studentId,semesterId,policyKey]);
   const contexts=await client.query<AssessmentContext>('SELECT discipline,disability,suspended,expelled FROM "TrainingAssessmentContext" WHERE student_user_id=$1 AND semester_id=$2',[studentId,semesterId]);
   // SQL NULL is absence, not an attempt to override a fixed policy award.
   const normalized=evidence.rows.map(e=>({...e,measurement:e.measurement??undefined,reviewedPoints:e.reviewedPoints??undefined}));
   const result=scoreTrainingPolicy(policy.rows[0].definition,normalized,contexts.rows[0]??{});
   await client.query('COMMIT');
   return {...result,policyKey,contextVerified:contexts.rowCount===1,verifiedEvidenceCount:normalized.length,final:false,
    warnings:[...result.warnings,...(contexts.rowCount ? [] : ['Administrative assessment context has not been reviewed'])]};
  } catch(error) {await client.query('ROLLBACK');throw error;} finally {client.release();}
 }
}

export interface ApprovedSemesterPolicy {
	semesterId: string;
	policyKey: string;
	interpretationRevision: string;
	approvedBy: string;
	approvalRef: string;
	publicationRef: string;
	approvedAt: string;
	publishedAt: string;
	initializedCurrent?: true;
}

interface HistoricalPolicySnapshot {
	effectiveAt: string | null;
	bindings: readonly ApprovedSemesterPolicy[];
	metadata: PolicyMetadata | null;
}

type InterpretationLoader = (key: string, revision: string, metadata: PolicyMetadata) => PolicyInterpretation | undefined;
const metadataProjection = `jsonb_build_object(
	'definition', p.definition,
	'sections', (SELECT coalesce(jsonb_agg(jsonb_build_object('sectionKey', section_key,
		'category', category)), '[]') FROM "TrainingPolicySection" WHERE policy_key = p.policy_key),
	'rules', (SELECT coalesce(jsonb_agg(jsonb_build_object('ruleKey', rule_key,
		'sectionKey', section_key, 'metadata', metadata)), '[]') FROM "TrainingPolicyRule" WHERE policy_key = p.policy_key))`;

export async function readTrainingPolicyMetadata(db: Pick<PoolClient, 'query'>, key: string) {
	const { rows: [row] } = await db.query<{ metadata: PolicyMetadata }>(`
		SELECT ${metadataProjection} AS metadata FROM "TrainingPolicy" p WHERE p.policy_key=$1`, [key]);
	return row?.metadata ?? null;
}

const termPolicyProjection = `
	SELECT s.semester_id::text AS id, btrim(s.quarter_academic_year) AS code,
		(${vietnamSemesterStart})::text AS "effectiveAt",
		CASE WHEN b.semester_id IS NOT NULL THEN jsonb_build_object(
			'semesterId', b.semester_id::text, 'policyKey', b.policy_key,
			'interpretationRevision', b.interpretation_revision, 'approvedBy', b.approved_by_user_id,
			'approvalRef', b.approval_ref, 'publicationRef', b.publication_ref,
			'approvedAt', b.approved_at, 'publishedAt', b.published_at)
			|| CASE WHEN (to_jsonb(b)->>'initialized_current')::boolean THEN '{"initializedCurrent":true}'::jsonb ELSE '{}'::jsonb END END AS binding,
		CASE WHEN p.policy_key IS NOT NULL THEN ${metadataProjection} END AS metadata
	FROM "Semester" s LEFT JOIN "SemesterTrainingPolicy" b USING (semester_id)
	LEFT JOIN "TrainingPolicy" p USING (policy_key)`;
type TermPolicyRow = { id: string; code: string; effectiveAt: string; binding: ApprovedSemesterPolicy | null; metadata: PolicyMetadata | null };

/** Resolve the current calendar term and its exact binding in a single statement. */
export async function readCurrentTrainingPolicy(db: Pick<PoolClient, 'query'>) {
	try {
		const { rows } = await db.query<TermPolicyRow>(`${termPolicyProjection}
			WHERE s.semester_id::text IN (SELECT id FROM (${currentSemesterCandidates}) current_terms)`);
		const term = resolveCurrentSemester(rows.map(({ id, code }) => ({ id, code })));
		if (term.kind !== 'resolved') return { term, policy: null };
		const row = rows[0];
		return { term, policy: resolveHistoricalTrainingPolicy(term.semester.id, {
			effectiveAt: row.effectiveAt, bindings: row.binding ? [row.binding] : [], metadata: row.metadata,
		}) };
	} catch (error) {
		if (semesterSourceUnavailable(error)) return { term: { kind: 'unavailable' as const }, policy: null };
		throw error;
	}
}
export type HistoricalPolicyResolution =
	| { kind: 'resolved'; binding: ApprovedSemesterPolicy; policy: PolicyInterpretation }
	| { kind: 'unavailable'; reason: 'missing' | 'ambiguous' | 'unapproved' | 'incompatible' };

export function resolveHistoricalTrainingPolicy(semesterId: string, snapshot: HistoricalPolicySnapshot,
	load: InterpretationLoader = loadTrainingPolicy): HistoricalPolicyResolution {
	const matches = snapshot.bindings.filter(binding => binding.semesterId === semesterId);
	if (matches.length !== 1) return { kind: 'unavailable', reason: matches.length ? 'ambiguous' : 'missing' };
	const binding = matches[0];
	const [approval, publication, effective] =
		[binding.approvedAt, binding.publishedAt, snapshot.effectiveAt ?? ''].map(value => Date.parse(value));
	if (![binding.approvedBy, binding.approvalRef, binding.publicationRef].every(value => value.trim()) ||
		![approval, publication, effective].every(Number.isFinite) || approval > publication ||
		(!binding.initializedCurrent && publication >= effective)) {
		return { kind: 'unavailable', reason: 'unapproved' };
	}
	const policy = snapshot.metadata && load(binding.policyKey, binding.interpretationRevision, snapshot.metadata);
	if (!policy || policy.policyKey !== binding.policyKey || policy.revision !== binding.interpretationRevision) {
		return { kind: 'unavailable', reason: 'incompatible' };
	}
	return { kind: 'resolved', binding, policy };
}

/** Reads approval, designated semester and immutable metadata in one database snapshot. */
export async function readHistoricalTrainingPolicy(db: Pick<PoolClient, 'query'>, semesterId: string) {
	if (!/^[1-9][0-9]{0,9}$/.test(semesterId) || Number(semesterId) > 2147483647) {
		return { kind: 'unavailable', reason: 'incompatible' } as const;
	}
	try {
		const { rows } = await db.query<TermPolicyRow>(`${termPolicyProjection} WHERE s.semester_id=$1`, [semesterId]);
		const row = rows[0];
		return resolveHistoricalTrainingPolicy(semesterId, {
			effectiveAt: row?.effectiveAt ?? null,
			bindings: rows.flatMap(result => result.binding ? [result.binding] : []),
			metadata: row?.metadata ?? null,
		});
	} catch (error) {
		if (typeof error === 'object' && error !== null && 'code' in error &&
			(error.code === '42P01' || error.code === '42501')) {
			return { kind: 'unavailable', reason: 'missing' } as const;
		}
		throw error;
	}
}
