import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { ActivityScoringClosure } from '../src/services/ActivityScoringClosure.ts';
import { normalActivityEligibility } from '../src/services/ActivityEligibilityEvidence.ts';
import { FacultyAuthority } from '../src/services/FacultyAuthority.ts';
import { normalRequests } from '../src/services/NormalRequests.ts';
import { OwnedTrainingPolicyScoreService } from '../src/services/OwnedTrainingPolicyScore.ts';
import { renderParticipationExport } from '../src/services/ParticipationExportService.ts';
import { ParticipationHistoryService } from '../src/services/ParticipationHistoryService.ts';
import { ParticipationReviewService } from '../src/services/ParticipationReviewService.ts';
import { ParticipationVerificationService } from '../src/services/ParticipationVerificationService.ts';
import { reviewedEvidencePublication } from '../src/services/TrainingAssessmentPublisher.ts';
import { TrainingEvidenceLifecycle } from '../src/services/TrainingEvidenceLifecycle.ts';
import type { PolicyProofInput } from '../src/services/TrainingEvidenceProof.ts';
import { TrainingEvidenceReviewService } from '../src/services/TrainingEvidenceReview.ts';
import { reviewedOccurrenceRef } from '../src/services/TrainingPolicyOccurrence.ts';
import { advanceTrainingScoreLifecycle } from '../src/services/TrainingScoreLifecycle.ts';
import { PDF } from '../tests/helpers/fileBytes.ts';
import { achievement, activities, activityManager, donation, faculty, prize, requestManager, student,
	type DemoFixture, type DemoPolicy } from './r7b-fixture.ts';

export async function runSmoke(owner: Pool, runtime: Pool, fixture: DemoFixture, manual = false) {
	const [hk1, hk2, hk3] = fixture.policies;
	const errors: string[] = [];
	async function check(name: string, execute: () => Promise<unknown>) {
		try {
			const observed = await execute();
			console.log(`PASS ${name}`, JSON.stringify(observed));
		} catch (error) {
			const message = error instanceof Error ? error : new Error(String(error));
			errors.push(name);
			console.error(`BLOCKED ${name}`, message);
		}
	}
	const authority = new FacultyAuthority(fixture.office);
	const requests = normalRequests(runtime, runtime, authority, randomUUID());
	const decision = requests.staff.decisions;
	const review = requests.staff.review;
	const verification = new ParticipationVerificationService(runtime, 'approved_binding', normalActivityEligibility);
	const participation = new ParticipationReviewService(runtime, undefined, undefined, verification);
	const evidenceReview = new TrainingEvidenceReviewService(runtime, reviewedEvidencePublication());
	const evidenceLifecycle = new TrainingEvidenceLifecycle(runtime, { ...reviewedEvidencePublication(), faculty: authority.scoreEvidence });
	const owned = new OwnedTrainingPolicyScoreService(runtime);
	const verifyFact = <T>(value: T) => ({ status: 'verified' as const, value });
	const page = { page: 1, limit: 20 };
	const now = () => new Date().toISOString();
	const occurrenceAt = (term: DemoPolicy) => new Date(term.start).toISOString();
	const subject = (term: DemoPolicy) => ({ student, semester: Number(term.id) });
	const proofFence = (term: DemoPolicy) => ({ packageDigest: term.packageDigest, populationRef: term.populationRef, eligible: true as const });

	async function confirmParticipation(id: string) {
		const proposal = await participation.proposal(activityManager, id, page);
		assert.deepEqual(proposal.data.blockers, []);
		assert.equal(proposal.data.canConfirm, true);
		return verification.confirm(activityManager, id, `"${proposal.revision}"`, true);
	}

	async function activityProof(term: DemoPolicy, id: string, proof: PolicyProofInput, points: string | null,
		correction?: { recordId: string; expectedRevision: number }) {
		const preview = await evidenceReview.create(activityManager, { kind: 'activity', activityId: id, semesterId: term.id }, [{
			studentNumber: student, groupKey: proof.ruleKey.split('.').slice(0, 2).join('.'), reason: 'Verified synthetic source',
			...(correction && { ...correction, action: 'correct' as const }), policyProof: proof,
		}], proof.lane === 'base_activity' ? 'base_activity' : 'reviewed_activity');
		assert.equal(preview.items[0].disposition, 'ready', JSON.stringify(preview.items[0]));
		assert.equal(preview.items[0].proposedPoints, points);
		return (await evidenceReview.confirm(activityManager, preview.previewId, preview.revision, preview.previewId, ['1'], true)).items[0].record;
	}
	const certifyDonation = (term: DemoPolicy, id: string, eligible: boolean, recordId?: string) =>
		activityProof(term, id, {
			...proofFence(term), ruleKey: donation, lane: 'base_activity',
			unit: { kind: 'occurrence', occurrenceKind: 'donation', occurrenceRef: id },
			achievementRef: reviewedOccurrenceRef(id + ' independently issued synthetic donation certificate'),
			facts: { 'donation.successful': verifyFact(true), 'donation.certificateVerified': verifyFact(eligible) },
			source: { kind: 'manager_review', evidenceId: id + '-certificate', revision: recordId ? '2' : '1' },
		}, null, recordId ? { recordId, expectedRevision: 1 } : undefined);

	const confirmPrize = (term: DemoPolicy, id: string) => activityProof(term, id, {
		...proofFence(term), ruleKey: prize, lane: 'reviewed_activity',
		unit: { kind: 'occurrence', occurrenceKind: 'prize', occurrenceRef: id + '-second-prize' },
		achievementRef: reviewedOccurrenceRef(id + ' verified university competition prize'),
		facts: { 'competition.prizeLevel': verifyFact('second'), 'event.organizingLevel': verifyFact('university') },
		source: { kind: 'manager_review', evidenceId: id + '-official-results', revision: '1' },
	}, '3');

	const directIssuer = 'R7B synthetic city team selection, occurrence one';
	const directOccurrence = reviewedOccurrenceRef(directIssuer)!;
	const draftAchievement = (term: DemoPolicy, occurrenceRef: string, issuer: string) => evidenceLifecycle.createReview(
		requestManager, { kind: 'faculty', facultyId: faculty, semesterId: term.id }, [{
			rowId: '1', inputRows: [1], studentId: student, group: '5.3', occurrenceRef, expectedRevision: 0,
			reason: 'Verified synthetic issuer and city-level team selection', operation: 'confirm',
			entry: { kind: 'rule', ruleKey: achievement }, policyProofInput: {
				...proofFence(term), ruleKey: achievement, lane: 'non_activity',
				unit: { kind: 'occurrence', occurrenceKind: 'reviewed_occurrence', occurrenceRef },
				achievementRef: reviewedOccurrenceRef(issuer), occurredAt: occurrenceAt(term), facts: {},
				source: { kind: 'manager_review', evidenceId: occurrenceRef, revision: '1' },
			},
		}]);
	const confirmAchievement = (draft: Awaited<ReturnType<typeof draftAchievement>>) => evidenceLifecycle.confirm(requestManager, {
		reviewId: draft.reviewId, revision: draft.revision, confirmationKey: draft.reviewId, rowIds: ['1'], acknowledgeChanges: true,
	});

	async function upload(draftKey: string) {
		return (await requests.evidence.stage(student, { operation: 'create', draftKey }, 'upload-' + draftKey,
			{ fileName: 'r7b-synthetic-proof.pdf', declaredMime: 'application/pdf', bytes: PDF() })).original.handle;
	}

	async function reviewRequest(actor: string, filed: { requestId: string; status: string; version: number }) {
		assert.equal(filed.status, 'pending_review');
		const open = await decision.open(actor, filed.requestId, 'open', filed.version, { open: true });
		assert.equal(open.receipt.current.status, 'under_review');
		const { version } = open.receipt.current;
		const { rows: [{ evidence }] } = await owner.query(`
			SELECT e.evidence_id::text AS evidence FROM "ManagedRequest" h JOIN "ManagedRequestRevisionEvidence" e USING (request_id)
			WHERE 'm-'||h.request_id::text=$1 AND h.current_revision=e.revision`, [filed.requestId]);
		return { id: filed.requestId, version, evidence: String(evidence) };
	}
	const appeals = requests.appeals;
	const typeActivity = 'activity_score_appeal';
	const typeNonActivity = 'non_activity_score_appeal';
	const typeRecognition = 'external_recognition';
	const reviewBasis = 'Verified current synthetic PDF and issuer';
	const policyRule = (term: DemoPolicy) => ({ policyKey: term.policyKey, ruleKey: achievement });
	const scoreRows = async (term: DemoPolicy) => {
		const { summary, items } = await owned.contributions(student, term.id);
		return { status: summary.status, stage: summary.resultStage, total: summary.total,
			provisional: summary.provisionalTotal, categories: summary.categories,
			rows: items.map(item => ({ rule: item.ruleKey, raw: item.rawPoints, effective: item.effectivePoints, source: item.source })) };
	};
	async function effects() {
		const { rows } = await owner.query(`
			SELECT h.kind,h.status,count(d.*)::int AS decisions,max(d.effect_ref) AS effect,
				(SELECT count(*)::int FROM "RequestReplayReceipt" r WHERE r.request_id=h.request_id) AS replays,
				(SELECT count(*)::int FROM "RequestNoticeCorrelation" n WHERE n.request_id=h.request_id) AS notices
			FROM "ManagedRequest" h LEFT JOIN "ManagedRequestDecision" d USING (request_id)
			WHERE h.owner_id=$1 GROUP BY h.request_id ORDER BY h.request_id`, [student]);
		return rows;
	}

	if (manual) {
		await certifyDonation(hk1, activities.base, true);
		const missing = await certifyDonation(hk2, activities.appeal, false);
		await confirmParticipation(activities.appeal);
		for (const term of [hk1, hk2]) {
			assert.equal(await advanceTrainingScoreLifecycle(runtime, subject(term)), 'preliminary_published');
		}
		const activityDraft = 'r7b-manual-activity';
		const activityOptions = await appeals.options(student, typeActivity, { semesterId: hk2.id, activityId: activities.appeal });
		const activityRequest = await appeals.submit(student, activityDraft, typeActivity, {
			type: typeActivity, draftKey: activityDraft, contextToken: activityOptions.contextToken,
			uploadHandles: [await upload(activityDraft)], activityId: activities.appeal, description: 'Missing synthetic donation Base award',
		});
		await certifyDonation(hk2, activities.appeal, true, missing.recordId);

		const otherDraft = 'r7b-manual-non-activity';
		const policySubjectRef = 'achievement:5.3';
		const otherOptions = await appeals.options(student, typeNonActivity, { semesterId: hk2.id, policySubjectRef });
		const otherRequest = await appeals.submit(student, otherDraft, typeNonActivity, {
			type: typeNonActivity, draftKey: otherDraft, contextToken: otherOptions.contextToken,
			uploadHandles: [await upload(otherDraft)], semesterId: hk2.id, policySubjectRef, claim: 'missing',
			description: 'Synthetic city academic team selection',
		});
		const recognitionDraft = 'r7b-manual-recognition';
		const recognitionOptions = await requests.filing.options(student, { type: typeRecognition, semesterId: hk1.id, categoryCode: fixture.category });
		const recognitionRequest = await requests.filing.submit(student, recognitionDraft, {
			type: typeRecognition, draftKey: recognitionDraft, contextToken: recognitionOptions.contextToken,
			uploadHandles: [await upload(recognitionDraft)], categoryCode: fixture.category, proposedRule: policyRule(hk1),
			subject: 'Synthetic city research award', description: 'Verify the attached synthetic city award in manager review',
		});
		for (const request of [activityRequest, otherRequest, recognitionRequest]) assert.equal(request.current.status, 'pending_review');
		await confirmParticipation(activities.live);
		await confirmPrize(hk3, activities.live);
		console.log('MANUAL', JSON.stringify({ activities, registrations: fixture.registrations, semesters: [hk1.id, hk2.id, hk3.id],
			activityAppeal: activityRequest.current.requestId, nonActivityAppeal: otherRequest.current.requestId,
			recognition: recognitionRequest.current.requestId, verifiedOccurrenceTimes: [occurrenceAt(hk1), occurrenceAt(hk2), occurrenceAt(hk3)] }));
		return;
	}

	await check('B01 UC21 native Base and explicit no-Base', async () => {
		await certifyDonation(hk1, activities.base, true);
		await confirmParticipation(activities.base);
		await confirmParticipation(activities.prize);
		const { rows: claims } = await owner.query(`
			SELECT c.activity_id AS activity,c.origin,s.points_awarded::int AS points,
				s.policy_version_id::text AS version,s.criterion_id::text AS criterion
			FROM "ActivityScoreAwardClaim" c JOIN "TrainingScore" s USING (score_id)
			WHERE c.student_id=$1 AND c.activity_id=ANY($2) ORDER BY c.activity_id`, [student, [activities.base, activities.prize]]);
		const tuple = hk1.projections.find(item => item.ruleKey === donation)!;
		assert.deepEqual(claims, [{ activity: activities.base, origin: 'participation', points: 10,
			version: tuple.policyVersionId, criterion: tuple.criterionId }]);
		return claims;
	});

	await check('B02 UC22 Additional and Non-Activity', async () => {
		await confirmPrize(hk1, activities.prize);
		const draft = await draftAchievement(hk1, directOccurrence, directIssuer);
		assert.equal(draft.rows[0].comparison?.reason, null);
		await confirmAchievement(draft);
		const scored = await scoreRows(hk1);
		assert.ok(scored.rows.some(row => row.rule === prize && row.raw === '3' && row.source === 'additional_award'));
		assert.ok(scored.rows.some(row => row.rule === achievement && row.raw === '15' && row.source === 'non_activity'));
		return scored.rows;
	});

	// Use production preliminary publication. The ordinary feedback and late Activity deadlines use the real DB clock.
	const preliminaries = [];
	for (const term of [hk1, hk2]) preliminaries.push({ term: term.id, result: await advanceTrainingScoreLifecycle(runtime, subject(term)) });
	console.log('LIFECYCLE preliminary attempts', JSON.stringify(preliminaries));
	await check('B03 UC25 Recognition and HK1 cap', async () => {
		const options = await requests.filing.options(student, { type: typeRecognition, semesterId: hk1.id, categoryCode: fixture.category });
		assert.equal(options.availability, 'ready');
		assert.ok(options.ruleChoices.some(choice => choice.rule.ruleKey === achievement));
		console.log('RECOGNITION filing context length', options.contextToken?.length);
		assert.ok(options.contextToken && options.contextToken.length <= 4096);
		const draftKey = 'r7b-recognition';
		const filed = await requests.filing.submit(student, draftKey, {
			type: typeRecognition, draftKey, contextToken: options.contextToken, uploadHandles: [await upload(draftKey)],
			categoryCode: fixture.category, subject: 'Synthetic city research award, occurrence two',
			description: 'Synthetic award with evidence', proposedRule: policyRule(hk1),
		});
		const request = await reviewRequest(requestManager, filed.current);
		const proof = {
			rule: policyRule(hk1), evidenceIds: [request.evidence],
			occurrenceVerification: { occurredAt: occurrenceAt(hk1), sourceReference: 'R7B synthetic city award occurrence two', verificationBasis: reviewBasis },
			recognitionProof: { evidenceId: request.evidence, externalSubjectVerified: true, eligible: true, facts: {} },
		};
		const preview = await review.previewProof(requestManager, request.id, request.version, proof);
		assert.ok('points' in preview);
		assert.equal(preview.points, 15);
		const command = { ...proof, type: typeRecognition, action: 'approve', decisionToken: preview.decisionToken,
			verificationBasis: reviewBasis, entitlementBasis: 'Verified city award', ruleSelectionBasis: 'Qualifying city research award' };
		const receipt = await decision.act(requestManager, request.id, 'approve', request.version, command);
		assert.equal(receipt.current.status, 'approved');
		const stored = await requests.ownerReads.file(student, request.id, request.evidence, true);
		assert.ok('payload' in stored && stored.payload?.equals(PDF()));
		const scored = await scoreRows(hk1);
		assert.deepEqual(scored.rows.map(row => [row.rule, row.raw, row.source]).sort(), [
			[donation, '10', 'base_award'], [prize, '3', 'additional_award'],
			[achievement, '15', 'approved_recognition'], [achievement, '15', 'non_activity'],
		]);
		assert.equal(scored.rows.reduce((sum, row) => sum + Number(row.raw), 0), 43);
		assert.equal(scored.total, 40);
		return { rows: scored.rows, status: scored.status, effective: scored.total, request: receipt.current.status, pdfCustody: 'verified' };
	});

	await check('B04 UC26 Activity Appeal and replay', async () => {
		const missingProof = await certifyDonation(hk2, activities.appeal, false);
		await confirmParticipation(activities.appeal);
		const options = await appeals.options(student, typeActivity, { semesterId: hk2.id, activityId: activities.appeal });
		assert.equal(options.availability, 'ready', JSON.stringify(options.blockerCodes));
		const draftKey = 'r7b-activity-appeal';
		const filed = await appeals.submit(student, draftKey, typeActivity, {
			type: typeActivity, draftKey, contextToken: options.contextToken, uploadHandles: [await upload(draftKey)],
			activityId: activities.appeal, description: 'Missing Base score and corrected certificate',
		});
		const request = await reviewRequest(activityManager, filed.current);
		await certifyDonation(hk2, activities.appeal, true, missingProof.recordId);
		const preview = await review.context(activityManager, request.id, 'review');
		assert.ok('decisionToken' in preview && preview.decisionToken, JSON.stringify(preview));
		const body = { type: typeActivity, action: 'approve', decisionToken: preview.decisionToken,
			evidenceIds: [request.evidence], verificationBasis: reviewBasis };
		const receipt = await decision.act(activityManager, request.id, 'approve', request.version, body);
		assert.equal(receipt.current.status, 'approved');
		const state = await effects();
		assert.equal((await decision.act(activityManager, request.id, 'approve', request.version, body)).replayed, true);
		assert.deepEqual(await effects(), state);
		const scored = await scoreRows(hk2);
		assert.ok(scored.rows.some(row => row.rule === donation && row.raw === '10'));
		return { rows: scored.rows, replayed: true, effects: state };
	});

	await check('B05 UC33 Non-Activity Appeal and unauthorized decision', async () => {
		const subjectRef = 'achievement:5.3';
		const options = await appeals.options(student, typeNonActivity, { semesterId: hk2.id, policySubjectRef: subjectRef });
		assert.equal(options.availability, 'ready', JSON.stringify(options.blockerCodes));
		const draftKey = 'r7b-non-activity-appeal';
		const filed = await appeals.submit(student, draftKey, typeNonActivity, {
			type: typeNonActivity, draftKey, contextToken: options.contextToken, uploadHandles: [await upload(draftKey)],
			semesterId: hk2.id, policySubjectRef: subjectRef, claim: 'missing', description: 'Qualifying academic team membership',
		});
		const request = await reviewRequest(requestManager, filed.current);
		const issuer = 'R7B synthetic city contest team, occurrence three';
		const proof = {
			evidenceIds: [request.evidence], verificationBasis: reviewBasis,
			recordChange: {
				operation: 'record_missing', value: { kind: 'rule', rule: policyRule(hk2) },
				occurrenceBasis: 'Verified city contest issuer and edition', occurrenceReference: issuer,
				policyProof: { evidenceId: request.evidence, eligible: true, occurredAt: occurrenceAt(hk2), achievementReference: issuer, facts: {} },
			},
		};
		const before = await effects();
		await assert.rejects(decision.act(activityManager, request.id, 'wrong-scope', request.version,
			{ ...proof, type: typeNonActivity, action: 'approve', decisionToken: 'r7b-invalid-token' }), { status: 404 });
		assert.deepEqual(await effects(), before);
		console.log('B08 out-of-scope UC33 decision denied (404) without changes');
		const preview = await review.previewProof(requestManager, request.id, request.version, proof);
		const command = { ...proof, type: typeNonActivity, action: 'approve', decisionToken: preview.decisionToken };
		const receipt = await decision.act(requestManager, request.id, 'approve', request.version, command);
		assert.equal(receipt.current.status, 'approved');
		const scored = await scoreRows(hk2);
		assert.equal(scored.rows.reduce((sum, row) => sum + Number(row.raw), 0), 25);
		assert.equal(scored.total, 25);
		return { rows: scored.rows, request: receipt.current.status, effective: scored.total, unauthorized: 'denied without effects' };
	});

	await check('B06 UC23 history and official PDF', async () => {
		assert.ok(fixture.registrations.base);
		const history = await new ParticipationHistoryService(runtime).detail(student, fixture.registrations.base);
		assert.equal(history.outcome, 'verified');
		assert.equal(history.officialVersion?.version, 1);
		const stored = await participation.latestForExport(activityManager, activities.base);
		const pdf = await renderParticipationExport(stored, 'en');
		assert.equal(pdf.bytes.subarray(0, 5).toString(), '%PDF-');
		return { outcome: history.outcome, officialVersion: history.officialVersion.version, pdfBytes: pdf.bytes.length };
	});

	await check('B08 duplicate canonical achievement and unbound Activity', async () => {
		const before = await scoreRows(hk1);
		const draft = await draftAchievement(hk1, directOccurrence, directIssuer);
		assert.ok(draft.rows[0].comparison?.reason, 'An independently established duplicate must be held');
		await assert.rejects(confirmAchievement(draft), { code: 'EVIDENCE_CONFLICT' });
		assert.deepEqual(await scoreRows(hk1), before);
		const proposal = await participation.proposal(activityManager, activities.unbound, page);
		assert.equal(proposal.data.canConfirm, false);
		assert.ok(proposal.data.blockers.includes('SCORING_CONFIGURATION_REQUIRED'), JSON.stringify(proposal.data.blockers));
		const { rows: [{ count }] } = await owner.query('SELECT count(*)::int FROM "ActivityScoreAwardClaim" WHERE activity_id=$1', [activities.unbound]);
		assert.equal(count, 0);
		return { duplicate: 'EVIDENCE_CONFLICT', unbound: proposal.data.blockers, claims: count };
	});

	await check('B07 HK3 live score', async () => {
		await confirmParticipation(activities.live);
		await confirmPrize(hk3, activities.live);
		const scored = await scoreRows(hk3);
		assert.equal(scored.stage, 'live');
		assert.equal(scored.total, 3);
		return { stage: scored.stage, total: scored.total };
	});

	const closure = new ActivityScoringClosure(runtime);
	await check('B06 Activity and semester finalization', async () => {
		const relevant = [activities.base, activities.prize, activities.appeal];
		const closureStates = [];
		for (const id of relevant) {
			const inspect = await closure.review(activityManager, id);
			closureStates.push({ id, status: inspect.status, ...('subjects' in inspect && { subjects: inspect.subjects }) });
			if (inspect.status === 'ready') {
				const noAward = inspect.subjects.filter(row => row.status === 'requires_no_award_confirmation').map(row => row.studentId);
				assert.equal((await closure.confirm(activityManager, id, inspect.reviewToken, noAward)).status, 'closed');
			} else if (inspect.status === 'held') {
				await assert.rejects(closure.confirm(activityManager, id, inspect.reviewToken, []), { code: 'INVALID_STATE' });
			}
		}
		const final = [];
		for (const term of [hk1, hk2]) final.push({ term: term.id, status: await advanceTrainingScoreLifecycle(runtime, subject(term), true) });
		const readFinals = async () => (await owner.query(`SELECT to_jsonb(f)::text AS snapshot FROM "TrainingScoreResult" f
			WHERE student_user_id=$1 AND semester_id=ANY($2::int[]) AND stage='final' ORDER BY semester_id`,
			[student, [hk1.id, hk2.id]])).rows;
		const snapshots = await readFinals();
		console.log('FINALITY', JSON.stringify({ at: now(), closureStates, final, storedFinals: snapshots.length }));
		assert.deepEqual(final.map(item => item.status), ['final_published', 'final_published']);
		assert.equal(snapshots.length, 2);
		for (const term of [hk1, hk2]) {
			assert.equal(await advanceTrainingScoreLifecycle(runtime, subject(term), true), 'already_finalized');
			assert.equal((await owned.read(student, term.id)).summary.resultStage, 'final');
		}
		assert.deepEqual(await readFinals(), snapshots);
		return final;
	});

	await check('B07 UC24 cumulative selected-term, academic year and degree', async () => {
		const selected = await owned.read(student, hk1.id, true);
		const aggregate = 'finalAggregates' in selected ? selected.finalAggregates : undefined;
		console.log('AGGREGATES', JSON.stringify({ selected: selected.summary.total, stage: selected.summary.resultStage, aggregate }));
		assert.equal(selected.summary.total, 40);
		assert.equal(aggregate?.academicYear, fixture.academicYear);
		for (const scope of [aggregate.annual, aggregate.degree]) {
			assert.ok(scope?.coverage.some(term => term.semesterId === hk3.id && term.status === 'ongoing'));
		}
		if (selected.summary.resultStage !== 'final') {
			assert.deepEqual([aggregate.annual?.mean, aggregate.degree.mean], [null, null]);
			assert.deepEqual([aggregate.annual?.assessedSemesters, aggregate.degree.assessedSemesters], [0, 0]);
			console.log('B07 live and preliminary scores excluded from annual and degree means');
		}
		assert.equal(selected.summary.resultStage, 'final');
		for (const scope of [aggregate.annual, aggregate.degree]) {
			assert.equal(scope?.status, 'incomplete');
			assert.equal(scope.assessedSemesters, 2);
			assert.deepEqual(scope.mean, { numerator: '65', denominator: '2' });
		}
		return aggregate;
	});
	if (errors.length) throw new Error('Smoke gates blocked: ' + errors.join(', '));
}
