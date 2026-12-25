import jwt from 'jsonwebtoken';
import type { Pool, PoolClient } from 'pg';
import { readRequestActor, RequestError, requestNotFound, requestUnavailable, requireRequestActor } from '../middleware/RequireRequestAccess.ts';
import { withTransaction } from '../repositories/AdminAudit.ts';
import { requestFingerprint, type ManagedRequest, type RequestStatus, type RequestSubject } from '../repositories/RequestWorkflowRepository.ts';
import { inspectActivityAward } from '../repositories/ActivityAwardRepository.ts';
import { hasActivityPolicyAccess, readApprovedActivityBaseConfiguration } from '../repositories/ActivityTrainingPolicyRepository.ts';
import { readParticipationListVersion } from '../repositories/ParticipationListVersionRepository.ts';
import { readDeclarativeActivityAppeal } from './ActivityAppealApproval.ts';
import type { FacultyAppealWindowService } from './FacultyAppealWindowService.ts';
import { invalidRequest, optionalRequestText, requestBody, requestIdList, requestSemester, requestText, type RequestSchemas } from './RequestInputs.ts';
import { RequestWorkflowService, type RequestFiling } from './RequestWorkflowService.ts';

type AppealType = 'activity_score_appeal' | 'non_activity_score_appeal';
type ActivityOption = RequestSchemas['ActivityOption'];
type SubjectOption = RequestSchemas['PolicySubjectOption'];
type EffectiveRecord = RequestSchemas['EffectiveRecordContext'];
type Subject = Exclude<RequestSubject, { kind: 'external_recognition' }>;
type Registration = { id: string; title: string; semester: string; registration: string };
type ActivityRead = Pick<ActivityOption, 'officialResult' | 'awardState' | 'baseRule'> & { revision: string; relatedReference?: string };
type PolicySubjectRead = { subject: SubjectOption; record: EffectiveRecord; disputedRevisionRef?:string };
export type AppealAuthority = {
	activityResult(db: PoolClient, actor: string, activity: Registration): Promise<ActivityRead | null>;
	semesters(db: PoolClient, actor: string): Promise<RequestSchemas['Ref'][] | null>;
	subjects(db: PoolClient, student: string, semester: string, ownerRead?: boolean, includeDisplay?: boolean): Promise<PolicySubjectRead[] | null>;
};
type Context = { kind: AppealType; semester: string; selected: string; fence: string };
type Selection = { subject: Subject; options: RequestSchemas['FilingOptions']; window: Awaited<ReturnType<FacultyAppealWindowService['student']>>;
	snapshot: ActivityRead | PolicySubjectRead };

/** Read-only Function 7 adapter. Callers must separately verify the combined target's read readiness. */
export async function readActivityAppealResult(db: PoolClient, actor: string, activity: Registration): Promise<ActivityRead | null> {
	if (!await hasActivityPolicyAccess(db, ['ParticipationListVersion','ActivityAwardCandidate','ActivityScoreAwardClaim',
		'TrainingScore','Participation','ScoreChange','Appeal'])) return null;
	const declarative = await readDeclarativeActivityAppeal(db,{ activityId:activity.id,studentId:actor,
		semesterId:activity.semester,registrationId:activity.registration },{ ownerRead:true });
	if (declarative) {
		const { official,source,rule,version,fence } = declarative;
		return { officialResult:official === 'missing_participation' ? 'integrity_conflict' : official,
			awardState:source === 'recorded' ? 'present' : source === 'missing' ? 'missing' : source === 'unavailable' ? 'unavailable' :
				source === 'not_applicable' ? 'not_applicable' : 'integrity_conflict',
			baseRule:rule,revision:fence ?? String(version ?? official) };
	}
	const first = await readParticipationListVersion(db, activity.id, 1);
	if (!first) return { officialResult: 'not_published', awardState: 'unavailable', revision: 'none' };
	const latest = await readParticipationListVersion(db, activity.id);
	if (!latest || [first, latest].some(version => version.scoringSemesterId !== activity.semester)) {
		return { officialResult: 'integrity_conflict', awardState: 'integrity_conflict', revision: 'inconsistent' };
	}
	const base = await readApprovedActivityBaseConfiguration(db, { activityId: activity.id, scoringSemesterId: activity.semester });
	if (!base) return null;
	const present = latest.snapshot.participants.find(participant => participant.student.studentNumber === actor);
	const officialResult = present ? present.student.registrationId === activity.registration ? 'eligible' : 'integrity_conflict' : 'ineligible';
	if (base.mode !== 'required_numeric_base') return { officialResult, awardState: 'not_applicable', revision: String(latest.version) };
	const award = await inspectActivityAward(db, { activityId: activity.id, studentId: actor }, base.legacy);
	return { officialResult, awardState: award.kind === 'unclaimed' ? 'missing' : award.kind === 'claimed' ? 'present' : 'integrity_conflict',
		baseRule: { policyKey: base.binding.policyKey, ruleKey: base.rule.key }, revision: String(latest.version) };
}

const audience = 'requests:appeal-filing';
export class AppealFilingService {
	private readonly workflow: RequestWorkflowService;
	constructor(private readonly pool: Pick<Pool, 'connect'>, private readonly windows: FacultyAppealWindowService,
		private readonly authority: AppealAuthority, private readonly key: string,
		routeInitial: (db: PoolClient, head: ManagedRequest) => Promise<ManagedRequest>) {
		if (!key) throw new Error('Appeal context signing requires a key');
		this.workflow = new RequestWorkflowService(pool, { routeInitial,
			authorizeFiling: (db, actor, input) => this.authorize(db, actor, input),
			authorizeEdit: async () => requestUnavailable(), reviewScope: async () => 'unavailable',
			prepareReview: async () => requestUnavailable() });
	}

	async options(actor: string, type: AppealType, query: Record<string, unknown>) {
		const { semesterId, activityId, policySubjectRef } = requestBody(query,
			type === 'activity_score_appeal' ? ['type','semesterId','activityId'] : ['type','semesterId','policySubjectRef']);
		const term = semesterId === undefined ? undefined : requestSemester(semesterId);
		return withTransaction(this.pool, async db => {
			requireRequestActor(await readRequestActor(db, actor), 'student', 'appeal.submit');
			const base: RequestSchemas['FilingOptions'] = { type, availability: 'ready', blockerCodes: [], nextCursor: null };
			if (activityId !== undefined || policySubjectRef !== undefined) {
				const id = requestText(activityId ?? policySubjectRef, 256);
				const selected = await this.selection(db, actor, type, id, term, false);
				const output = selected.options;
				if (output.availability === 'ready') {
					output.contextToken = jwt.sign({ kind:type, semester:selected.window.window.semesterId, selected:id,
						fence:this.fence(selected) }, this.key, { algorithm:'HS256', audience, subject:actor, expiresIn:'15m' });
				}
				return output;
			}
			if (type === 'activity_score_appeal') {
				const registered = await this.registrations(db, actor, term);
				base.activities = await Promise.all(registered.map(async activity => this.activityOption(activity,
					await this.authority.activityResult(db, actor, activity))));
				if (!registered.length) base.availability = 'empty';
				return base;
			}
			base.semesters = await this.authority.semesters(db, actor) ?? requestUnavailable();
			if (!base.semesters.length) base.availability = 'empty';
			if (term) {
				if (!base.semesters.some(semester => semester.id === term)) requestNotFound();
				base.policySubjects = (await this.authority.subjects(db, actor, term, true, true) ?? requestUnavailable()).map(item => item.subject);
				if (!base.policySubjects.length) base.availability = 'empty';
			}
			return base;
		});
	}

	async submit(actor: string, key: string, type: AppealType, input: unknown) {
		const body = requestBody(input, ['type','draftKey','contextToken','uploadHandles','description',
			...(type === 'activity_score_appeal' ? ['activityId','relatedReference'] : ['semesterId','policySubjectRef','claim','disputedResultRef'])]);
		const contextToken = requestText(body.contextToken, 4096);
		const token = this.context(actor, contextToken, true);
		const selected = requestText(type === 'activity_score_appeal' ? body.activityId : body.policySubjectRef, 256);
		if (token.kind !== type || selected !== token.selected ||
			(type === 'non_activity_score_appeal' && requestSemester(body.semesterId) !== token.semester)) this.stale();
		const handles = requestIdList(body.uploadHandles, 'handle');
		if (!handles.length) return invalidRequest('Attach at least one evidence file');
		const claim = body.claim;
		if (type === 'non_activity_score_appeal' && claim !== 'missing' && claim !== 'incorrect' && claim !== 'revoke') return invalidRequest();
		// The workflow resolves the immutable subject after replay lookup, inside the filing transaction.
		const form = { draftKey: requestText(body.draftKey, 256), contextToken, semesterId: Number(token.semester),
			description: requestText(body.description), handles };
		const subject: Subject = type === 'activity_score_appeal'
			? { kind:type, activityId:selected, registrationId:'', baseAwardSubject:'', relatedRef:optionalRequestText(body.relatedReference) }
			: { kind:type, policySubject:selected, claim:claim as 'missing'|'incorrect'|'revoke',
				disputedResultRef:optionalRequestText(body.disputedResultRef) };
		const out = await this.workflow.file(actor, key, { ...form, subject });
		return { replayed:out.replayed, original: this.result(out.original), current: this.result(out.current) };
	}

	private result(row: { requestId:string; version:number; status:RequestStatus; revision:number; recordedAt:string }) {
		const { revision, ...base } = row;
		return { ...base, revisionId:String(revision) };
	}

	private async registrations(db: PoolClient, actor: string, term?: string, id?: string, lock = false) {
		return (await db.query<Registration>(`SELECT a.activity_id AS id,a.title,a.scoring_semester_id::text AS semester,
			r.registration_id::text AS registration FROM "Activity" a JOIN "Registration" r USING (activity_id)
			WHERE r.user_id=$1 AND r.status='confirmed' AND a.status='completed' AND a.scoring_semester_id IS NOT NULL
			AND ($2::int IS NULL OR a.scoring_semester_id=$2) AND ($3::text IS NULL OR a.activity_id=$3)
			ORDER BY a.activity_id LIMIT 100 ${lock ? 'FOR SHARE OF a,r' : ''}`, [actor, term, id])).rows;
	}

	private activityOption(activity: Registration, read: ActivityRead | null): ActivityOption {
		const officialResult = read?.officialResult ?? 'unavailable';
		const awardState = read?.awardState ?? 'unavailable';
		const eligibilityCode = officialResult === 'not_published' ? 'FIRST_RESULT_REQUIRED' :
			officialResult === 'unavailable' || awardState === 'unavailable' ? 'SOURCE_UNAVAILABLE' :
			officialResult === 'integrity_conflict' || awardState === 'integrity_conflict' ? 'INTEGRITY_CONFLICT' :
			awardState === 'not_applicable' ? 'NO_NUMERIC_BASE_AWARD' : awardState === 'present' ? 'BASE_AWARD_PRESENT' :
			officialResult !== 'eligible' ? 'APPROVAL_BLOCKED' : 'ELIGIBLE';
		return { activity:{ id:activity.id, label:activity.title }, semesterId:activity.semester, officialResult, awardState,
			eligibilityCode, ...(read?.baseRule ? { baseRule:read.baseRule } : {}) };
	}

	private async selection(db: PoolClient, actor: string, kind: AppealType, id: string, term: string | undefined,
		lock: boolean): Promise<Selection> {
		const options: RequestSchemas['FilingOptions'] = { type:kind, availability:'unavailable', blockerCodes:[], nextCursor:null };
		let subject: Subject;
		let snapshot: Selection['snapshot'];
		let matches: boolean;
		if (kind === 'activity_score_appeal') {
			const [activity] = await this.registrations(db, actor, term, id, lock);
			if (!activity) return requestNotFound();
			term = activity.semester;
			const source = await this.authority.activityResult(db, actor, activity);
			const option = this.activityOption(activity, source);
			options.activities = [option];
			options.blockerCodes = option.eligibilityCode === 'ELIGIBLE' ? [] : [option.eligibilityCode];
			matches = option.eligibilityCode === 'ELIGIBLE' || option.eligibilityCode === 'APPROVAL_BLOCKED';
			snapshot = source ?? { officialResult:'unavailable', awardState:'unavailable', revision:'unavailable' };
			subject = { kind, activityId:id, registrationId:activity.registration,
				baseAwardSubject:option.baseRule ? JSON.stringify([option.baseRule.policyKey, option.baseRule.ruleKey]) : 'ordinary_base' };
		} else {
			if (!term) return invalidRequest('Choose a scoring semester');
			const terms = await this.authority.semesters(db, actor) ?? requestUnavailable();
			if (!terms.some(item => item.id === term)) return requestNotFound();
			const available = await this.authority.subjects(db, actor, term, true, !lock) ?? requestUnavailable();
			const found = available.find(item => item.subject.subjectRef === id) ?? requestNotFound();
			options.semesters = terms;
			options.policySubjects = available.map(item => item.subject);
			options.selectedRecord = found.record;
			// Keep display text outside the signed selection snapshot.
			const { subjectRef, label, kind: subjectKind } = found.subject;
			snapshot = { ...found, subject:{ subjectRef, label, kind:subjectKind } };
			matches = !['unknown','unavailable','integrity_conflict'].includes(found.record.state);
			if (!matches) options.blockerCodes = [`RECORD_${found.record.state.toUpperCase()}`];
			subject = { kind, policySubject:id, claim:'missing' };
		}
		const window = await this.windows.student(db, actor, term, kind === 'non_activity_score_appeal' ? 'scoring_semester' : 'current',
			lock,kind === 'activity_score_appeal' ? id : undefined);
		options.window = window.window;
		if (matches) {
			options.availability = window.state;
			if (window.state !== 'ready') options.blockerCodes.push(window.state === 'closed' ? 'APPEAL_WINDOW_CLOSED' : 'APPEAL_WINDOW_NOT_CONFIGURED');
		}
		const { rows } = await db.query<{ id:string; status:RequestStatus; submitted:Date }>(
			`SELECT COALESCE(appeal_id::text, 'm-'||request_id::text) AS id,status,submitted_at AS submitted
			 FROM "ManagedRequest" WHERE owner_id=$1 AND kind=$2 AND semester_id=$3
			 AND (activity_id=$4 OR policy_subject=$4) ORDER BY submitted_at DESC, request_id DESC LIMIT 20`, [actor,kind,term,id]);
		options.potentialMatches = rows.map(row => ({ requestId:row.id,type:kind,status:row.status,submittedAt:row.submitted.toISOString(),
			matchBasis:kind === 'activity_score_appeal' ? 'activity_base_award_semester' : 'policy_subject_semester',hasAuthorizedDetail:true }));
		return { options, subject, snapshot, window };
	}

	private fence(selection: Selection) {
		return requestFingerprint([selection.subject, selection.snapshot, selection.window.window]);
	}

	private context(actor: string, token: string, ignoreExpiration: boolean) {
		try {
			const value = jwt.verify(token, this.key, { algorithms:['HS256'], audience, subject:actor, ignoreExpiration });
			if (typeof value !== 'string' && typeof value.fence === 'string') return value as Context;
		} catch { /* Malformed or stale signed selection. */ }
		return this.stale();
	}

	private stale(): never { throw new RequestError(412, 'PRECONDITION_FAILED', 'Reload the active filing context'); }

	private async authorize(db: PoolClient, actor: string, input: RequestFiling) {
		const { kind, selected, semester, fence } = this.context(actor, input.contextToken, false);
		const current = await this.selection(db, actor, kind, selected, semester, true);
		if (this.fence(current) !== fence) this.stale();
		this.windows.requireOpen(current.window.state);
		if (current.options.availability !== 'ready') return requestUnavailable();
		const supplied = input.subject;
		if (supplied.kind === 'activity_score_appeal' && current.subject.kind === 'activity_score_appeal' && 'awardState' in current.snapshot) {
			if (supplied.relatedRef && supplied.relatedRef !== current.snapshot.relatedReference) return requestNotFound();
			return { ...current.subject, relatedRef:supplied.relatedRef };
		}
		if (supplied.kind !== 'non_activity_score_appeal' || !('record' in current.snapshot)) return invalidRequest();
		const { record } = current.snapshot;
		if (supplied.disputedResultRef && (!('ref' in record) || record.ref !== supplied.disputedResultRef)) return requestNotFound();
		if (supplied.claim === 'missing' ? record.state !== 'missing' : record.state !== 'recorded') {
			return invalidRequest('The claim does not match the effective record state');
		}
		return current.snapshot.disputedRevisionRef && supplied.claim !== 'missing'
			? { ...supplied,disputedResultRef:current.snapshot.disputedRevisionRef } : supplied;
	}

	async subjectOption(db: PoolClient, student: string, term: string, ref: string, ownerRead: boolean) {
		const entries = await this.authority.subjects(db, student, term, ownerRead, true);
		return entries?.find(entry => entry.subject.subjectRef === ref)?.subject;
	}
}
