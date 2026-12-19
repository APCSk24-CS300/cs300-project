import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PoolClient } from 'pg';
import { RequestError, requestNotFound, type RequestScopeProvider } from '../middleware/RequireRequestAccess.ts';
import { claimActivityAward, inspectActivityAward } from '../repositories/ActivityAwardRepository.ts';
import {
	hasActivityBaseRuleLink, hasActivityPolicyAccess, readApprovedActivityBaseConfiguration, recordActivityBaseRuleLink,
	type ActivityBaseConfiguration,
} from '../repositories/ActivityTrainingPolicyRepository.ts';
import { readParticipationListVersion } from '../repositories/ParticipationListVersionRepository.ts';
import { hasConsistentAdjustments, lockParticipationCredits } from '../repositories/ParticipationRepository.ts';
import { requestFingerprint, type ManagedRequest, type RequestAssignment } from '../repositories/RequestWorkflowRepository.ts';
import { readActivityTrainingEvidence } from '../repositories/TrainingEvidenceRepository.ts';
import { trainingPolicyRetiredForWrites } from '../repositories/TrainingPolicyRepository.ts';
import { activityAwardEligible } from './ActivityAwardEligibility.ts';
import { findActivityBaseOccurrenceConflicts, lockTrainingPolicyOccurrences } from './TrainingEvidenceOccurrence.ts';
import { isActivityBaseReplacement, policyOccurrenceKey } from './TrainingPolicyOccurrence.ts';
import type { RequestSchemas } from './RequestInputs.ts';
import { requireCurrentDecisionEvidence } from './RequestEvidenceService.ts';

type Submission = { decisionToken: string; verificationBasis: string; evidenceIds: string[] };
export type ActivityAppealCommand = Submission & (
	| { kind: 'approve'; note?: string }
	| { kind: 'already_reflected'; reason: string; relatedResultRef: string }
);
type OfficialState = NonNullable<RequestSchemas['ReviewContext']['officialParticipationState']>;
type SourceState = RequestSchemas['ReviewContext']['relatedSourceState'];
type Base = Extract<ActivityBaseConfiguration, { mode: 'required_numeric_base' }>;
type Ready = {
	token: string; config: Base; officialVersion: number; officialAuditId: string; registrationId: string; participationId: string;
	result?: { ref: string; awardedAt: Date; effectivePoints: string };
};
type Comparison = { official: OfficialState; source: SourceState; version?: number; ready?: Ready };

const blocked = () => new RequestError(409, 'SCORING_CONFIGURATION_REQUIRED', 'The scoring effect cannot be verified');
const stale = () => new RequestError(412, 'PRECONDITION_FAILED', 'Reload the current scoring context');
const activitySubject = (head: ManagedRequest) => head.kind === 'activity_score_appeal' && head.appealId === null ? head.activityId : null;
const decidable = (head: ManagedRequest) => head.status === 'under_review' || head.status === 'additional_information_required';

/** The controlled authority provider holds scoring scope through commit, separately from review assignment. */
export class ActivityAppealApproval {
	constructor(private readonly authorize: RequestScopeProvider, private readonly signingKey: string) {
		if (!signingKey) throw new Error('Activity Appeal approval requires a signing key');
	}

	async lock(db: PoolClient, head: ManagedRequest) {
		const activityId = activitySubject(head);
		if (!activityId) return false;
		const activity = await db.query('SELECT FROM "Activity" WHERE activity_id=$1 FOR UPDATE', [activityId]);
		if (!activity.rowCount) return false;
		if (!await this.readable(db)) throw blocked();
		await lockParticipationCredits(db, activityId);
		await lockTrainingPolicyOccurrences(db, [policyOccurrenceKey(head.ownerId,activityId)]);
		return true;
	}

	private readable(db: PoolClient) {
		return hasActivityPolicyAccess(db, ['ParticipationListVersion','ActivityAwardCandidate','ActivityScoreAwardClaim',
			'TrainingScore','Participation','ScoreChange','ScoreAdjustment','Appeal','TrainingScoreRuleLink',
			'TrainingEvidenceState','TrainingEvidenceEvent','TrainingPolicyEvidence']);
	}

	private async compare(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment, lock = false): Promise<Comparison> {
		const activityId = activitySubject(head);
		if (!activityId || !decidable(head) || assignment.scope.kind !== 'activity' || assignment.scope.id !== activityId ||
			await this.authorize(db,assignment.managerId,assignment.scope) !== 'allowed' || !await this.readable(db)) {
			return { official:'unavailable',source:'unavailable' };
		}
		const { rows:[subject] } = await db.query<{ registrationId:string; baseAwardSubject:string }>(`
			SELECT r.registration_id::text AS "registrationId", h.base_award_subject AS "baseAwardSubject"
			FROM "ManagedRequest" h JOIN "Registration" r ON
				(r.registration_id,r.user_id,r.activity_id)=(h.registration_id,h.owner_id,h.activity_id)
			JOIN "Activity" a ON a.activity_id=h.activity_id WHERE h.request_id=$1
				AND a.status='completed' AND a.scoring_semester_id=h.semester_id AND r.status='confirmed'
			${lock ? 'FOR SHARE OF r' : ''}
		`,[head.id]);
		if (!subject) return { official:'unavailable',source:'incompatible' };

		const first = await readParticipationListVersion(db,activityId,1);
		if (!first) return { official:'not_published',source:'unavailable' };
		const latest = await readParticipationListVersion(db,activityId);
		const semesterId = String(head.semesterId);
		if (!latest || first.scoringSemesterId !== semesterId || latest.scoringSemesterId !== semesterId) {
			return { official:'integrity_conflict',source:'integrity_conflict' };
		}
		const version = latest.version;
		const matches = latest.snapshot.participants.filter(participant => participant.student.studentNumber === head.ownerId ||
			participant.student.registrationId === subject.registrationId);
		if (matches.length > 1 || matches.some(({ student }) =>
			student.studentNumber !== head.ownerId || student.registrationId !== subject.registrationId)) {
			return { official:'integrity_conflict',source:'integrity_conflict',version };
		}
		const eligible = matches.length === 1;
		const official = eligible ? 'eligible' : 'ineligible';
		const config = await readApprovedActivityBaseConfiguration(db,{ activityId,scoringSemesterId:semesterId },lock);
		if (!config) return { official,source:'unavailable',version };
		if (config.mode !== 'required_numeric_base' ||
			subject.baseAwardSubject !== JSON.stringify([config.binding.policyKey,config.rule.key])) {
			return { official,source:'incompatible',version };
		}
		const award = await inspectActivityAward(db,{ activityId,studentId:head.ownerId },config.legacy);
		if (award.kind === 'quarantined' || award.kind === 'unattributed') return { official,source:'integrity_conflict',version };
		if (award.kind === 'unclaimed' && await trainingPolicyRetiredForWrites(db, config.binding.policyKey)) {
			return { official,source:'unavailable',version };
		}
		const { rows:[participation] } = await db.query<{ id:string; verifiedAt:Date; invalidated:boolean }>(`
			SELECT participation_id::text AS id,verified_at AS "verifiedAt",invalidated_at IS NOT NULL AS invalidated
			FROM "Participation" WHERE registration_id=$1 AND isfinite(verified_at)
		`,[subject.registrationId]);
		if (!participation || (award.kind === 'unclaimed' && participation.invalidated)) {
			return { official:eligible ? 'missing_participation' : official,source:award.kind === 'unclaimed' ? 'missing' : 'incompatible',version };
		}
		if (award.kind === 'unclaimed' && !eligible) return { official,source:'missing',version };
		if (await findActivityBaseOccurrenceConflicts(db,config,[head.ownerId],[],false)) {
			return { official,source:'integrity_conflict',version };
		}
		const evidence = await readActivityTrainingEvidence(db,activityId,semesterId,head.ownerId,true);
		if (evidence.some(row => row.policyKey === config.binding.policyKey &&
			row.interpretationRevision === config.binding.interpretationRevision && row.ruleKey &&
			(row.occurrenceRef ?? activityId) === activityId &&
			isActivityBaseReplacement(config.interpretation,config.rule.key,row.ruleKey) &&
			activityAwardEligible(config.interpretation.rules.get(row.ruleKey)!,head.ownerId,latest.snapshot))) {
			return { official,source:'incompatible',version };
		}
		let score: { awardedAt:Date; effectivePoints:string; lineage:unknown } | undefined;
		let result: Ready['result'];
		if (award.kind === 'claimed') {
			if (award.registrationId !== subject.registrationId || award.origin === 'participation' && (!eligible || participation.invalidated) ||
				!await hasActivityBaseRuleLink(db,award.scoreId,config) ||
				(award.hasScoreChanges && !await hasConsistentAdjustments(db,award.scoreId,activityId,head.ownerId,config.legacy.fixedPoints))) {
				return { official,source:'incompatible',version };
			}
			({ rows:[score] } = await db.query<NonNullable<typeof score>>(`
				SELECT t.awarded_at AS "awardedAt", t.points_awarded::text AS "effectivePoints",
					jsonb_build_array(c.appeal_id::text,
						(SELECT jsonb_agg(jsonb_build_array(sc.change_id::text,sa.adjustment_id::text,sc.old_points,sc.new_points,sa.delta)
							ORDER BY sc.changed_at,sc.change_id)
						 FROM "ScoreChange" sc JOIN "ScoreAdjustment" sa USING (change_id,score_id) WHERE sc.score_id=t.score_id)) AS lineage
				FROM "TrainingScore" t JOIN "ActivityScoreAwardClaim" c USING (score_id)
				JOIN "TrainingScoreRuleLink" m USING (score_id)
				WHERE t.score_id=$1 AND t.participation_id=$2 AND m.evidence_id IS NULL AND isfinite(t.awarded_at)
			`,[award.scoreId,participation.id]));
			// Evidence-backed aliases require the owner-approved effective-source comparator.
			if (!score) return { official,source:'incompatible',version };
			result = { ref:'activity-base:'+award.scoreId,awardedAt:score.awardedAt,effectivePoints:score.effectivePoints };
		}
		const fingerprint = requestFingerprint([head.id,head.version,head.revision,head.ownerId,assignment,
			subject,first.auditId,version,latest.auditId,config.binding,config.legacy,participation,award,score]);
		const token = createHmac('sha256',this.signingKey).update('activity-appeal-decision:'+fingerprint).digest('base64url');
		return { official,source:result ? 'recorded' : 'missing',version,ready:{
			token,config,officialVersion:version,officialAuditId:latest.auditId,registrationId:subject.registrationId,
			participationId:participation.id,result,
		} };
	}

	async review(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment) {
		const { official,source,version,ready } = await this.compare(db,head,assignment);
		const rule = ready && { policyKey:ready.config.binding.policyKey,ruleKey:ready.config.rule.key };
		const result = ready?.result;
		const data: Pick<RequestSchemas['ReviewContext'], 'decisionToken' | 'officialParticipationState' | 'officialResultVersion' |
			'relatedSourceState' | 'relatedResultRef' | 'blockerCodes' | 'duplicateReview'> = {
			officialParticipationState:official,relatedSourceState:source,
			blockerCodes:ready ? [] : ['SCORING_CONFIGURATION_REQUIRED'],
			duplicateReview:{ priorResults:result ? [{
				resultRef:result.ref,subjectLabel:'Ordinary activity base award',
				semester:{ id:String(head.semesterId),label:String(head.semesterId) },
				policyRule:rule,sourceKind:'participation',recordedAt:result.awardedAt.toISOString(),
			}] : [],comparators:ready ? 'available' : 'essential_unavailable' },
			...(version && { officialResultVersion:String(version) }),
			...(ready && { decisionToken:ready.token }),
			...(result && { relatedResultRef:result.ref }),
		};
		return data;
	}

	async decide(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment, command: ActivityAppealCommand) {
		const { ready } = await this.compare(db,head,assignment,true);
		const supplied = Buffer.from(command.decisionToken);
		if (!ready || supplied.length !== ready.token.length || !timingSafeEqual(supplied,Buffer.from(ready.token))) throw stale();
		if (command.kind === 'approve' ? !!ready.result : !ready.result) throw blocked();
		if (command.kind === 'already_reflected' && command.relatedResultRef !== ready.result?.ref) return requestNotFound();
		const evidenceIds = [...command.evidenceIds].sort();
		await requireCurrentDecisionEvidence(db,head,evidenceIds);
		const { config,officialVersion,officialAuditId,registrationId,participationId } = ready;
		const basis = { verificationBasis:command.verificationBasis,evidenceIds,officialVersion,officialAuditId,
			registrationId,participationId,policyKey:config.binding.policyKey,ruleKey:config.rule.key,
			interpretationRevision:config.binding.interpretationRevision,policyApprovalRef:config.binding.approvalRef };
		if (command.kind === 'already_reflected') {
			return { outcome:'rejected' as const,disposition:'already_reflected',reason:command.reason,note:null,effectRef:null,
				basis:{ ...basis,relatedResultRef:ready.result!.ref,effectivePoints:ready.result!.effectivePoints } };
		}

		const { rows:[appeal] } = await db.query<{ id:string }>(`INSERT INTO "Appeal"
			(submitted_by_user_id,activity_id,type,issue_type,description,status,assigned_to_user_id,
			 reviewed_by_user_id,response,submitted_at,reviewed_at)
			SELECT h.owner_id,h.activity_id,'score_correction','missing_score',r.description,'approved',$3,$3,
				'Approved ordinary activity base award.',h.submitted_at,clock_timestamp()
			FROM "ManagedRequest" h JOIN "ManagedRequestRevision" r USING (request_id)
			WHERE h.request_id=$1 AND r.revision=$2 RETURNING appeal_id::text AS id
		`,[head.id,head.revision,assignment.managerId]);
		let createdScoreId: string | undefined;
		const claim = await claimActivityAward(db,{ activityId:config.binding.activityId,studentId:head.ownerId },config.legacy,
			{ origin:'internal_appeal',appealId:appeal.id },async client => {
				const { rows:[score] } = await client.query<{ id:string }>(`INSERT INTO "TrainingScore"
					(participation_id,policy_version_id,criterion_id,semester_id,base_points,weighted_points,points_awarded,awarded_at,awarded_by_user_id)
					VALUES ($1,$2,$3,$4,$5,$5,$5,clock_timestamp(),$6) RETURNING score_id::text AS id
				`,[participationId,config.legacy.policyVersionId,config.legacy.criterionId,config.semesterId,
					config.legacy.fixedPoints,assignment.managerId]);
				createdScoreId = score.id;
				return createdScoreId;
			});
		if (claim.kind !== 'claimed' || claim.scoreId !== createdScoreId ||
			claim.origin !== 'internal_appeal' || claim.registrationId !== registrationId) throw stale();
		await recordActivityBaseRuleLink(db,claim.scoreId,config);
		return { outcome:'approved' as const,disposition:'approved',reason:null,note:command.note ?? null,
			effectRef:'activity-base:'+claim.scoreId,basis:{ ...basis,appealId:appeal.id,scoreId:claim.scoreId } };
	}
}
