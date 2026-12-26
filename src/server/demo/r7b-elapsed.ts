import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import { withTransaction } from '../src/repositories/AdminAudit.ts';
import { bindTrainingScoreLifecycleScope } from '../src/repositories/PrivateScoringScope.ts';
import { normalActivityEligibility } from '../src/services/ActivityEligibilityEvidence.ts';
import { FacultyAuthority } from '../src/services/FacultyAuthority.ts';
import { OwnedTrainingPolicyScoreService, readAuthoritativeTrainingScore } from '../src/services/OwnedTrainingPolicyScore.ts';
import { ParticipationReviewService } from '../src/services/ParticipationReviewService.ts';
import { ParticipationVerificationService } from '../src/services/ParticipationVerificationService.ts';
import { reviewedEvidencePublication } from '../src/services/TrainingAssessmentPublisher.ts';
import { TrainingEvidenceLifecycle } from '../src/services/TrainingEvidenceLifecycle.ts';
import { TrainingEvidenceReviewService } from '../src/services/TrainingEvidenceReview.ts';
import { reviewedOccurrenceRef } from '../src/services/TrainingPolicyOccurrence.ts';
import { advanceTrainingScoreLifecycle } from '../src/services/TrainingScoreLifecycle.ts';
import { achievement, activities, activityManager, faculty, prize, requestManager, student, type DemoFixture } from './r7b-fixture.ts';

export async function verifyElapsedFeedback(owner: Pool, runtime: Pool, fixture: DemoFixture) {
	const [hk1, hk2, hk3] = fixture.policies;
	const authority = new FacultyAuthority(fixture.office);
	const reviews = new TrainingEvidenceLifecycle(runtime, { ...reviewedEvidencePublication(), faculty: authority.scoreEvidence });
	const owned = new OwnedTrainingPolicyScoreService(runtime);
	const subject = (term: typeof hk1) => ({ student, semester: Number(term.id) });

	for (const [term, occurrences, total] of [[hk1, 2, 40], [hk2, 1, 25]] as const) {
		const historical = await withTransaction(runtime, async db => {
			assert.ok(await bindTrainingScoreLifecycleScope(db, { operation: 'lifecycle_subject', student, semester: term.id }));
			return readAuthoritativeTrainingScore(db, student, term.id);
		});
		assert.equal(historical.profile, 'declarative');
		// No reviewed contribution was available when the synthetic preliminary opened.
		assert.equal(historical.summary.total, null);
		assert.deepEqual(historical.items, []);
		// Represent the elapsed preliminary before the synthetic awards were reviewed.
		// Match the production due date and its full feedback window, as in the R7A elapsed fixture.
		const seeded = await owner.query(`
			INSERT INTO "TrainingScoreResult"(student_user_id,semester_id,term_id,stage,policy_key,
				policy_revision,policy_digest,published_at,feedback_until,summary,contributions,provenance)
			SELECT student_user_id,semester_id,term_id,'preliminary',$3,$4,$5,
				public.d2b_due(end_date),public.d2b_due(end_date)+interval '360 hours',$6,$7,
				jsonb_build_object('producer','r7b-synthetic-elapsed-non-activity','calendar',source)
			FROM "TrainingScoreStudentTerm" pinned
			WHERE (student_user_id,semester_id)=($1,$2)
				AND public.d2b_due(end_date)+interval '360 hours' < statement_timestamp()
				AND NOT EXISTS (SELECT FROM "Registration" r JOIN "Activity" a USING (activity_id)
					WHERE (r.user_id,a.scoring_semester_id)=(pinned.student_user_id,pinned.semester_id))
			RETURNING published_at,feedback_until`,
		[student, term.id, term.policyKey, term.evaluator, term.packageDigest, historical.summary, JSON.stringify(historical.items)]);
		assert.equal(seeded.rowCount, 1, 'Expected an elapsed synthetic preliminary with no historical Activity');
		const fence = { packageDigest: term.packageDigest, populationRef: term.populationRef, lane: 'non_activity' as const, eligible: true };
		const gpaRule = '1.2.gpa-8';
		const grade = {
			rowId: '1', inputRows: [1], studentId: student, group: '1.2', expectedRevision: 0,
			reason: 'Verified synthetic transcript GPA of 8.5', operation: 'confirm' as const,
			entry: { kind: 'rule' as const, ruleKey: gpaRule },
			policyProofInput: { ...fence, ruleKey: gpaRule, unit: { kind: 'semester' as const },
				facts: { 'academic.gpa': { status: 'verified' as const, value: '8.5' } },
				source: { kind: 'manager_review' as const, evidenceId: 'r7b-transcript-' + term.id, revision: '1' } },
		};
		const work = [grade, ...Array.from({ length: occurrences }, (_, index) => {
			const rowId = String(index + 2);
			const occurrenceRef = reviewedOccurrenceRef(`R7B synthetic city team ${term.id} edition ${rowId}`)!;
			return {
				rowId, inputRows: [index + 2], studentId: student, group: '5.3', occurrenceRef, expectedRevision: 0,
				reason: 'Verified independent synthetic city team selection', operation: 'confirm' as const,
				entry: { kind: 'rule' as const, ruleKey: achievement },
				policyProofInput: { ...fence, ruleKey: achievement, unit: { kind: 'occurrence' as const,
					occurrenceKind: 'reviewed_occurrence' as const, occurrenceRef }, achievementRef: occurrenceRef,
					occurredAt: new Date(term.start).toISOString(), facts: {},
					source: { kind: 'manager_review' as const, evidenceId: occurrenceRef, revision: '1' } },
			};
		})];
		const draft = await reviews.createReview(requestManager, { kind: 'faculty', facultyId: faculty, semesterId: term.id }, work);
		assert.ok(draft.rows.every(row => row.comparison?.reason === null), JSON.stringify(draft.rows.map(row => row.comparison?.reason)));
		await reviews.confirm(requestManager, {
			reviewId: draft.reviewId, revision: draft.revision, confirmationKey: draft.reviewId,
			rowIds: work.map(row => row.rowId), acknowledgeChanges: true,
		});
		const evaluated = await owned.read(student, term.id);
		assert.equal(evaluated.summary.total, total);
		assert.deepEqual(evaluated.items.map(row => Number(row.rawPoints)).sort((a, b) => a - b), [10, ...Array(occurrences).fill(15)]);
		assert.equal(await advanceTrainingScoreLifecycle(runtime, subject(term), true), 'final_published');
		console.log('PASS elapsed semester', JSON.stringify({ term: term.id, total, preliminary: seeded.rows[0] }));
	}

	const verification = new ParticipationVerificationService(runtime, 'approved_binding', normalActivityEligibility);
	const participation = new ParticipationReviewService(runtime, undefined, undefined, verification);
	const proposal = await participation.proposal(activityManager, activities.live, { page: 1, limit: 20 });
	assert.equal(proposal.data.canConfirm, true);
	await verification.confirm(activityManager, activities.live, `"${proposal.revision}"`, true);
	const activityReviews = new TrainingEvidenceReviewService(runtime, reviewedEvidencePublication());
	const livePrize = reviewedOccurrenceRef('R7B HK3 verified university competition prize')!;
	const draft = await activityReviews.create(activityManager, { kind: 'activity', activityId: activities.live, semesterId: hk3.id }, [{
		studentNumber: student, groupKey: '5.2', reason: 'Verified second prize in a synthetic university competition',
		policyProof: {
			packageDigest: hk3.packageDigest, populationRef: hk3.populationRef, lane: 'reviewed_activity',
			ruleKey: prize, eligible: true, unit: { kind: 'occurrence', occurrenceKind: 'prize', occurrenceRef: livePrize },
			achievementRef: livePrize, facts: { 'competition.prizeLevel': { status: 'verified', value: 'second' },
				'event.organizingLevel': { status: 'verified', value: 'university' } },
			source: { kind: 'manager_review', evidenceId: activities.live + '-results', revision: '1' },
		},
	}], 'reviewed_activity');
	assert.equal(draft.items[0].proposedPoints, '3');
	await activityReviews.confirm(activityManager, draft.previewId, draft.revision, draft.previewId, ['1'], true);
	const live = await owned.read(student, hk3.id);
	assert.deepEqual([live.summary.resultStage, live.summary.total], ['live', 3]);

	const report = async () => (await owner.query(`
		SELECT f.semester_id,to_jsonb(f)::text AS snapshot,f.provenance->>'producer' AS producer,
			(SELECT count(*)::int FROM "Notification" n
			 WHERE n.recipient_user_id=$1 AND n.event_key='training-score-final:'||f.semester_id) AS notices,
			(SELECT count(*)::int FROM "Notification" n JOIN "NotificationDelivery" d USING(notification_id)
			 WHERE n.recipient_user_id=$1 AND n.event_key='training-score-final:'||f.semester_id) AS deliveries
		FROM "TrainingScoreResult" f WHERE f.student_user_id=$1 AND f.stage='final' ORDER BY f.semester_id`, [student])).rows;
	const originals = await report();
	assert.deepEqual(originals.map(({ semester_id, producer, notices, deliveries }) => [semester_id, producer, notices, deliveries]),
		[[Number(hk1.id), 'training_score_lifecycle', 1, 1], [Number(hk2.id), 'training_score_lifecycle', 1, 1]]);
	for (const [term, total] of [[hk1, 40], [hk2, 25]] as const) {
		const result = await owned.read(student, term.id, true);
		assert.deepEqual([result.summary.resultStage, result.summary.total], ['final', total]);
		const aggregates = 'finalAggregates' in result ? result.finalAggregates : undefined;
		assert.equal(aggregates?.academicYear, fixture.academicYear);
		for (const scope of [aggregates.annual, aggregates.degree]) {
			assert.equal(scope?.status, 'incomplete');
			assert.equal(scope.assessedSemesters, 2);
			assert.deepEqual(scope.mean, { numerator: '65', denominator: '2' });
			assert.deepEqual(scope.coverage.map(row => [row.semesterId, row.status]),
				[[hk1.id, 'assessed'], [hk2.id, 'assessed'], [hk3.id, 'ongoing']]);
		}
		assert.equal(await advanceTrainingScoreLifecycle(runtime, subject(term), true), 'already_finalized');
	}
	assert.deepEqual(await report(), originals);
	console.log('PASS B06/B07 elapsed non-Activity finals 40 and 25, HK3 live 3, year and degree 65/2 (two assessed), immutable snapshots and one notice/delivery per final');
}
