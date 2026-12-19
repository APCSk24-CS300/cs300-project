import type { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { withTransaction, writeAudit } from '../../src/repositories/AdminAudit.ts';
import { attendanceSessionCards } from '../../src/repositories/AttendanceListRepository.ts';
import { recordParticipationListVersion } from '../../src/repositories/ParticipationListVersionRepository.ts';
import { readTrainingEvidenceIdentity, type EvidenceReviewRow } from '../../src/repositories/TrainingEvidenceRepository.ts';
import type { AppealAuthority } from '../../src/services/AppealFilingService.ts';
import { nonActivityResultRef } from '../../src/services/NonActivityAppealApproval.ts';
import { readOfficialParticipationReview } from '../../src/services/ParticipationVerificationService.ts';
import { controlledTrainingEvidenceFaculty } from '../../src/services/TrainingEvidenceFaculty.ts';
import { TrainingEvidenceLifecycle, type EvidenceDependencies } from '../../src/services/TrainingEvidenceLifecycle.ts';
import { distinctEntitlementRevision, interpretationRevision, policyKey } from '../../src/services/TrainingPolicyInterpretation.ts';
import { seedConfirmationFixture } from './function7C2bFixture.ts';
import { function7Http } from './function7Http.ts';
import { defaultReferences, requestRecognitionHttp } from './requestRecognitionHttp.ts';
import { applyActivityAppealCompatibility, applyRecognitionEntitlementMigration, applyRequestsMigration } from './requestsPostgres.ts';

const student = 'f7-s1';
const manager = 'f7-manager';
const activity = 'F7-ACT';
const baseRule = '1.3.2.participation';
const research = '1.3.1.participation';
const survey = '2.4.survey';
const scope = { kind:'faculty',facultyId:'HIST',semesterId:'1' } as const;

export async function requestScoringFixture(pool: Pool, port?: number) {
	await seedConfirmationFixture(pool);
	await applyRequestsMigration(pool);
	await applyActivityAppealCompatibility(pool);
	await applyRecognitionEntitlementMigration(pool);
	await pool.query(`UPDATE "ActivityScore" SET base_points=5 WHERE activity_id='F7-ACT';
		INSERT INTO "Faculty" (faculty_id,code,name) VALUES ('HIST','HIST','Historical fixture faculty');
		INSERT INTO "Permission"(permission_id,code,description) VALUES (9903,'score.read_own','Read own score') ON CONFLICT (code) DO NOTHING;
		INSERT INTO "RoleAllowedPermission"(role_id,permission_code) VALUES (42,'score.read_own'),(41,'score.submit') ON CONFLICT DO NOTHING;
		INSERT INTO "UserPermission"(user_id,permission_id)
			SELECT u.user_id,p.permission_id FROM "User" u CROSS JOIN "Permission" p
			WHERE (u.user_id IN ('f7-s1','f7-s2') AND p.code='score.read_own') OR (u.user_id='f7-manager' AND p.code='score.submit')
			ON CONFLICT DO NOTHING;
		INSERT INTO "TrainingAssessmentContext"(student_user_id,semester_id,discipline,disability,suspended,expelled,evidence_ref,verified_by_user_id)
			VALUES ('f7-s1',1,'none',false,false,false,'fixture classification','f7-manager')`);
	await pool.query(`INSERT INTO "SemesterTrainingPolicy" VALUES
		(1,$1,$2,'f7-manager','historical policy','fixture','2026-04-01','2026-05-01'),
		(2,$1,$3,'f7-manager','later policy','fixture','2026-06-01','2026-07-01')`,[policyKey,distinctEntitlementRevision,interpretationRevision]);
	await pool.query(`INSERT INTO "ActivityTrainingPolicy" VALUES
		($1,1,$2,$3,'required_numeric_base',$4,1,1,'f7-manager','fixture-activity','fixture-publication','2026-06-01','2026-07-01')`,
	[activity,policyKey,distinctEntitlementRevision,baseRule]);
	const attendance = await function7Http(pool);
	try {
		for (const [session,registrationIds] of [[1,['1']],[2,[]]] as const) {
			const preview = await attendance.call('POST',`/manager/attendance-result/activities/${activity}/sessions/${session}/previews`,201,
				{ data:{ operation:'create',registrationIds } });
			await attendance.call('POST',`/manager/attendance-result/previews/${preview.body.data.previewId}/confirm`,200,
				{ etag:preview.etag,data:{ confirmed:true,acknowledgeDestructive:true,reason:'Fixture official attendance' } });
		}
	} finally { await attendance.close(); }
	// Published historical result with verified Participation and a missing base award.
	await withTransaction(pool,async db => {
		const reviewed = await readOfficialParticipationReview(db,activity,'approved_binding',true);
		const auditId = await writeAudit(db,{ actorUserId:manager,entityType:'ParticipationListVersion',entityId:activity,
			action:'participation.list.confirm',reason:'Controlled historical publication' },true);
		const sessions = (await attendanceSessionCards(db,activity)).map(card => ({
			sessionId:card.sessionId,startsAt:card.startsAt.toISOString(),endsAt:card.endsAt.toISOString(),location:card.location,
			registeredCount:card.registeredCount!,attendedCount:card.attendedCount!,
		}));
		await recordParticipationListVersion(db,{ activityId:activity,actor:manager,version:1,confirmedAt:new Date().toISOString(),
			completedAt:reviewed.completedAt!,evidenceKey:reviewed.revision,reviewToken:reviewed.revision,auditId,scoringSemesterId:'1',
			minimum:1,snapshot:{ schemaVersion:1,evidence:reviewed.evidence,participants:reviewed.participants,sessions } });
		await db.query(`INSERT INTO "Participation"(registration_id,verified_by_user_id) VALUES (1,$1)`,[manager]);
	});

	const faculty = controlledTrainingEvidenceFaculty(({ actor,facultyId }) => ({
		assigned:actor === manager && facultyId === scope.facultyId,currentSemesterId:'2',
		historicalFaculty:new Map([[student,scope.facultyId]]),revision:'historical fixture',
	}));
	const insertRuleEvidence: NonNullable<EvidenceDependencies['insertRuleEvidence']> = async (db,input) => {
		const { rows:[row] } = await db.query<{ id:string }>(`INSERT INTO "TrainingPolicyEvidence"
			(student_user_id,semester_id,policy_key,rule_key,occurrence_key,evidence_ref,reviewed_points,status,verified_by_user_id,verified_at)
			VALUES ($1,$2,$3,$4,$5,$6,$7,'verified',$8,now()) RETURNING evidence_id::text AS id`,
		[input.studentId,input.scope.semesterId,input.policyKey,input.ruleKey,input.occurrenceKey,input.submissionRef,input.points,input.actor]);
		return row.id;
	};
	const direct = new TrainingEvidenceLifecycle(pool,{ faculty,insertRuleEvidence });
	const writeNative = async (rows: EvidenceReviewRow[]) => {
		const review = await direct.createReview(manager,scope,rows);
		return direct.confirm(manager,{ reviewId:review.reviewId,revision:review.revision,
			confirmationKey:randomUUID(),rowIds:review.rows.map(item => item.row.rowId),acknowledgeChanges:true });
	};
	await writeNative([{ studentId:student,group:'orientation',rowId:'1',inputRows:[1],expectedRevision:0,
		operation:'confirm',entry:{ kind:'orientation',status:'completed' } }]);
	const filingSubjects: AppealAuthority['subjects'] = async (db,actor,semesterId) => {
		if (actor !== student || semesterId !== '1') return [];
		const current = await readTrainingEvidenceIdentity(db,scope,{ studentId:actor,group:survey });
		return [{ subject:{ subjectRef:'verified-survey',label:'Survey',kind:'semester_assessment' },record:current?.status === 'confirmed'
			? { state:'recorded',ref:nonActivityResultRef(current.recordId),revision:String(current.revision),effectivePoints:String(current.points) }
			: { state:'missing' } }];
	};
	const instant = '2026-09-10T09:00:00+07:00';
	const http = await requestRecognitionHttp(pool,{ port,lifecycle:true,activityApproval:true,ownedTrainingPolicy:true,filingSubjects,
		recognitionApproval:async (_db,{ head,assignment }) => head.ownerId === student && assignment.managerId === manager ? {
			occurrenceRef:'verified:external-research',occurredAt:instant,revision:'fixture verified occurrence',legacyCategory:'academic',
			choices:[{ ruleKey:research,criterionId:'1',policyVersionId:'1' }],
		} : null,
		nonActivityApproval:{ faculty,insertRuleEvidence,subject:async (_db,input) =>
			input.actor === manager && input.studentId === student && input.subjectRef === 'verified-survey'
				? { facultyId:scope.facultyId,group:survey,revision:'fixture survey',ruleKeys:[survey] } : null },
	});
	http.setOfficial('function7');
	http.setReferences({ ...defaultReferences,rules:[{ rule:{ policyKey,ruleKey:research },label:'Verified research' }] });
	return { http, writeNative, instant };
}
