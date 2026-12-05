import type { Pool } from 'pg';
import { scoreTrainingPolicy } from '../services/TrainingPolicyScorer.ts';
import type { TrainingPolicy, AssessmentContext, VerifiedEvidence } from '../services/TrainingPolicyScorer.ts';
export const TRAINING_POLICY_KEY = 'hcmus-1028-2020-v1';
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
   const policy=await client.query<{definition:TrainingPolicy}>(`SELECT p.definition || jsonb_build_object('rules', (SELECT jsonb_agg(r.metadata ORDER BY r.rule_key) FROM "TrainingPolicyRule" r WHERE r.policy_key=p.policy_key)) definition FROM "TrainingPolicy" p WHERE p.policy_key=$1`,[TRAINING_POLICY_KEY]);
   if (!policy.rowCount) throw new Error('Training policy migration is not installed');
   const evidence=await client.query<VerifiedEvidence>(`SELECT rule_key AS "ruleId",occurrence_key AS occurrence,evidence_ref AS "evidenceRef",true AS verified, measurement::float8 AS measurement,reviewed_points::float8 AS "reviewedPoints" FROM "TrainingPolicyEvidence" WHERE student_user_id=$1 AND semester_id=$2 AND policy_key=$3 AND status='verified' ORDER BY evidence_id`,[studentId,semesterId,TRAINING_POLICY_KEY]);
   const contexts=await client.query<AssessmentContext>('SELECT discipline,disability,suspended,expelled FROM "TrainingAssessmentContext" WHERE student_user_id=$1 AND semester_id=$2',[studentId,semesterId]);
   // SQL NULL is absence, not an attempt to override a fixed policy award.
   const normalized=evidence.rows.map(e=>({...e,measurement:e.measurement??undefined,reviewedPoints:e.reviewedPoints??undefined}));
   const result=scoreTrainingPolicy(policy.rows[0].definition,normalized,contexts.rows[0]??{});
   await client.query('COMMIT');
   return {...result,policyKey:TRAINING_POLICY_KEY,contextVerified:contexts.rowCount===1,verifiedEvidenceCount:normalized.length,final:false,
    warnings:[...result.warnings,...(contexts.rowCount ? [] : ['Administrative assessment context has not been reviewed'])]};
  } catch(error) {await client.query('ROLLBACK');throw error;} finally {client.release();}
 }
}
