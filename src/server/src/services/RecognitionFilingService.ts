import { compiledDisplay, criterionMetadata } from './PolicySelectorDisplay.ts';
import { TrainingPolicyTextRepository } from '../repositories/TrainingPolicyTextRepository.ts';
import type { Pool, PoolClient } from 'pg';
import jwt from 'jsonwebtoken';
import { RequestError, readRequestActor, requireRequestActor, requestUnavailable } from '../middleware/RequireRequestAccess.ts';
import { withTransaction } from '../repositories/AdminAudit.ts';
import { parseRequestId, requestFingerprint, type ManagedRequest, type RequestStatus } from '../repositories/RequestWorkflowRepository.ts';
import { RequestWorkflowService, type RequestFiling } from './RequestWorkflowService.ts';
import { semesterName } from '../repositories/AdminLookupRepository.ts';
import { activeActivityCategories } from '../repositories/ManagerLookupRepository.ts';
import { readCurrentTrainingPolicy, readDeclarativeWorkflowPolicy, readHistoricalTrainingPolicy,
	trainingPolicyRetiredForWrites } from '../repositories/TrainingPolicyRepository.ts';
import { declarativeRecognitionRules } from './RecognitionApproval.ts';
import { requestSemester } from './RequestInputs.ts';
import { currentStudentSemester } from './StudentScoreSemesterService.ts';
import { hasScoringRoutine } from '../repositories/ScoringInventory.ts';
import { bindPrivateScoringScope } from '../repositories/PrivateScoringScope.ts';
import { hasCertifiedSchoolMembership } from './DeclarativeTrainingScore.ts';

type Ref = { id: string; label: string };
type Rule = { policyKey: string; ruleKey: string };
type RuleOption = { rule: Rule; label: string; criterionCode?:string;
 display?: ReturnType<typeof compiledDisplay>; criterionDisplay?: ReturnType<typeof compiledDisplay>; categoryDisplay?: ReturnType<typeof compiledDisplay> };
export type RecognitionReferences = {
	semester: Ref;
	revision: string;
	categories: readonly Ref[];
	rules: readonly RuleOption[];
};
export type RecognitionAuthority = {
	references(db: PoolClient, actor: string, target?: string): Promise<RecognitionReferences | null>;
	verifySubject(db: PoolClient, actor: string, input: { subject: string; description: string }):
		Promise<'eligible' | 'internal' | 'invalid' | 'unavailable'>;
};

/** Filing uses the shared category catalogue and the published policy independently. */
export const recognitionReferencesFromCurrentPolicy: RecognitionAuthority['references'] = async (db,actor,target) => {
	const scopedSemester = await hasScoringRoutine(db,'public.student_semester_references(text)');
	const current = scopedSemester ? null : await readCurrentTrainingPolicy(db);
	const lifecycle = await hasScoringRoutine(db,'public.d2b_feedback(text,integer,text)');
	const currentId = scopedSemester ? await currentStudentSemester(db,actor) : null;
	const selected = scopedSemester ? (currentId ? (await db.query<{ id:string;code:string }>(
		'SELECT semester_id::text AS id,btrim(quarter_academic_year) AS code FROM "Semester" WHERE semester_id=$1',[currentId])).rows[0] ?? null : null)
		: current?.term.kind === 'resolved' ? current.term.semester : null;
	const term = target && target !== selected?.id && lifecycle
		? (await db.query<{ id: string; code: string }>(
			'SELECT semester_id::text AS id,btrim(quarter_academic_year) AS code FROM "Semester" WHERE semester_id=$1',[target])).rows[0]
		: selected;
	if (!term) return null;
	const { id, code } = term;
	if (lifecycle) {
		if (id !== selected?.id && !await hasCertifiedSchoolMembership(db,actor,id)) return null;
		if (!await bindPrivateScoringScope(db,{ operation:'student_subject',actor,student:actor,semester:id })) return null;
		const { rows: [feedback] } = await db.query<{ finalized: boolean; applicable: boolean }>(
			'SELECT finalized,applicable FROM public.d2b_feedback($1,$2,NULL)',[actor,id]);
		if (feedback?.finalized || id !== selected?.id && !feedback?.applicable) return null;
	}
	const bound = await readDeclarativeWorkflowPolicy(db,id);
	if (bound) {
		if (bound.kind !== 'resolved' || await trainingPolicyRetiredForWrites(db,bound.binding.policyKey)) return null;
		const categories = (await activeActivityCategories(db)).map(({ id, name }) => ({ id, label:name }));
		const rules = declarativeRecognitionRules(bound.compiled).map(({ rule,group }) => ({
			rule:{ policyKey:bound.binding.policyKey,ruleKey:rule.ruleKey },label:rule.metadata.description ?? rule.ruleKey, ...criterionMetadata(bound.compiled,group.sectionKey),
            display:compiledDisplay(bound.compiled,'rule',rule.ruleKey) }));
		// Keep the signed filing token bounded when the seal carries a full projection inventory.
		return { categories,rules,semester:{ id,label:semesterName(code) },revision:requestFingerprint([bound.binding,categories]) };
	}
	const policy = current && id === selected?.id ? current.policy : await readHistoricalTrainingPolicy(db,id);
	if (policy?.kind !== 'resolved' || await trainingPolicyRetiredForWrites(db, policy.binding.policyKey)) return null;
	const categories = (await activeActivityCategories(db)).map(({ id, name }) => ({ id, label: name }));
	const rules = [...policy.policy.rules.values()].filter(rule => rule.scope === 'occurrence' && !rule.override &&
		(!rule.config || rule.config.eligibility !== 'review_required' && rule.points! >= 0))
		.sort((a, b) => a.key.localeCompare(b.key))
		.map(rule => ({ rule: { policyKey: policy.binding.policyKey, ruleKey: rule.key }, label: rule.applicability, criterionCode:rule.section }));
	return { categories, rules, semester: { id, label: semesterName(code) },
		revision: JSON.stringify([policy.binding.interpretationRevision, policy.binding.publicationRef, categories]) };
};
export type RecognitionSubmit = {
	type: 'external_recognition'; draftKey: string; contextToken: string; uploadHandles: string[];
	subject: string; description: string; categoryCode: string; proposedRule?: Rule | null;
};

class RecognitionInputError extends RequestError {
	readonly field: string;
	constructor(field: string, message: string, status = 422) {
		super(status, 'VALIDATION_FAILED', message);
		this.field = field;
	}
}

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

function field(value: unknown, name: string, limit: number) {
	if (typeof value !== 'string' || !value.trim() || value.length > limit || value.includes('\0')) {
		throw new RecognitionInputError(name, `Provide a valid ${name}`);
	}
	return value.trim();
}

const keys = new Set(['type','draftKey','contextToken','uploadHandles','subject','description','categoryCode','proposedRule']);
const handles = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function recognitionInput(body: unknown): RecognitionSubmit {
	if (!isObject(body)) throw new RecognitionInputError('body', 'Send a Recognition request', 400);
	if (body.type === 'activity_score_appeal' || body.type === 'non_activity_score_appeal') requestUnavailable();
	if (body.type !== 'external_recognition') throw new RecognitionInputError('type', 'Select external Recognition');
	if (Object.keys(body).some(key => !keys.has(key))) {
		throw new RecognitionInputError('subject', 'Use one external subject. Internal activities require a score appeal.');
	}
	if (!Array.isArray(body.uploadHandles) || body.uploadHandles.length < 1 || body.uploadHandles.length > 100 ||
		body.uploadHandles.some(handle => typeof handle !== 'string' || !handles.test(handle)) ||
		new Set(body.uploadHandles).size !== body.uploadHandles.length) {
		throw new RecognitionInputError('uploadHandles', 'Attach at least one valid, distinct evidence file');
	}
	let proposedRule: Rule | undefined;
	if (body.proposedRule !== undefined && body.proposedRule !== null) {
		const rule = body.proposedRule;
		if (!isObject(rule) || Object.keys(rule).some(key => key !== 'policyKey' && key !== 'ruleKey')) {
			throw new RecognitionInputError('proposedRule', 'Select an offered rule or leave it blank');
		}
		proposedRule = { policyKey: field(rule.policyKey, 'proposedRule', 256), ruleKey: field(rule.ruleKey, 'proposedRule', 256) };
	}
	return { type: 'external_recognition', draftKey: field(body.draftKey, 'draftKey', 256),
		contextToken: field(body.contextToken, 'contextToken', 4096), uploadHandles: body.uploadHandles,
		subject: field(body.subject, 'subject', 512), description: field(body.description, 'description', 16000),
		categoryCode: field(body.categoryCode, 'categoryCode', 256), ...(proposedRule ? { proposedRule } : {}) };
}

const tokenAudience = 'requests:external-recognition';
const pageSize = 20;

export class RecognitionFilingService {
	private readonly pool: Pick<Pool, 'connect'>;
	private readonly authority: RecognitionAuthority;
	private readonly tokenKey: string;
	private readonly workflow: RequestWorkflowService;

	constructor(pool: Pick<Pool, 'connect'>, authority: RecognitionAuthority, tokenKey: string,
		routeInitial: (db: PoolClient, head: ManagedRequest) => Promise<ManagedRequest>) {
		if (!tokenKey) throw new Error('Recognition context signing requires a key');
		this.pool = pool;
		this.authority = authority;
		this.tokenKey = tokenKey;
		this.workflow = new RequestWorkflowService(pool, {
			authorizeFiling: (db, actor, input) => this.authorize(db, actor, input),
			routeInitial,
			authorizeEdit: async () => requestUnavailable(),
			reviewScope: async () => 'unavailable',
			prepareReview: async () => requestUnavailable(),
		});
	}

	async options(actor: string, query: Record<string, unknown>) {
		if (query.type === 'activity_score_appeal' || query.type === 'non_activity_score_appeal') requestUnavailable();
		if (query.type !== 'external_recognition' ||
			Object.keys(query).some(key => !['type','semesterId','categoryCode','cursor'].includes(key))) {
			throw new RecognitionInputError('type', 'Select external Recognition filing options', 400);
		}
		const category = query.categoryCode === undefined ? undefined : field(query.categoryCode, 'categoryCode', 256);
		const cursor = query.cursor === undefined ? undefined : parseRequestId(field(query.cursor, 'cursor', 19));
		if (query.cursor !== undefined && (!cursor || cursor.namespace !== 'appeal')) {
			throw new RecognitionInputError('cursor', 'Reload the request options', 400);
		}
		return withTransaction(this.pool, async db => {
			requireRequestActor(await readRequestActor(db, actor), 'student', 'appeal.submit');
			const refs = await this.readReferences(db, actor,query.semesterId === undefined ? undefined : requestSemester(query.semesterId));
			if (query.semesterId !== undefined && query.semesterId !== refs.semester.id) {
				throw new RequestError(412, 'PRECONDITION_FAILED', 'Reload the current submission semester');
			}
			if (category && !refs.categories.some(item => item.id === category)) {
				throw new RecognitionInputError('categoryCode', 'Select an available category', 400);
			}
			const rows = category ? (await db.query<{ id: string; requestId: string; status: RequestStatus; submittedAt: Date; subjectLabel: string }>(
				`SELECT request_id::text AS id, COALESCE(appeal_id::text,'m-' || request_id::text) AS "requestId",
				 status, submitted_at AS "submittedAt", external_subject AS "subjectLabel"
				 FROM "ManagedRequest" WHERE owner_id=$1 AND external_category=$2
				 AND ($3::bigint IS NULL OR request_id < $3) ORDER BY request_id DESC LIMIT $4`,
				[actor, category, cursor?.id, pageSize + 1])).rows : [];
			const page = rows.slice(0, pageSize);
			const empty = refs.categories.length === 0;
			const reader = new TrainingPolicyTextRepository(db);
			const catalogues = new Map(await Promise.all([...new Set(refs.rules.filter(option=>!option.display).map(({ rule }) => rule.policyKey))]
				.map(async policyKey => [policyKey,await reader.load(policyKey)] as const)));
			return { type: 'external_recognition', semesters: [refs.semester], categories: refs.categories,
				ruleChoices: refs.rules.map(({ rule, label, criterionCode, display, criterionDisplay, categoryDisplay }) => ({ rule, label, semesterId: refs.semester.id, display:display ?? catalogues.get(rule.policyKey)?.display('rule',rule.ruleKey), ...(criterionCode?{criterionCode,criterionDisplay:criterionDisplay ?? catalogues.get(rule.policyKey)?.display('section',criterionCode),categoryDisplay}:{}) })),
				availability: empty ? 'empty' : 'ready', blockerCodes: [],
				...(empty ? {} : { contextToken: jwt.sign({ semester: refs.semester.id, revision: refs.revision },
					this.tokenKey, { algorithm: 'HS256', subject: actor, audience: tokenAudience, expiresIn: '15m' }) }),
				potentialMatches: page.map(({ requestId, status, submittedAt, subjectLabel }) => ({ requestId, status,
					submittedAt: submittedAt.toISOString(), subjectLabel, type: 'external_recognition',
					matchBasis: 'category', hasAuthorizedDetail: true })),
				nextCursor: rows.length > pageSize ? page[page.length - 1].id : null };
		});
	}

	async submit(actor: string, key: string, body: unknown) {
		const input = recognitionInput(body);
		// An expired but authentic context can identify a committed retry. New writes recheck expiry inside the transaction.
		const context = this.context(actor, input.contextToken, true);
		const result = await this.workflow.file(actor, key, { draftKey: input.draftKey, contextToken: input.contextToken,
			semesterId: Number(context.semester), subject: { kind: 'external_recognition', subject: input.subject, category: input.categoryCode },
			description: input.description, handles: input.uploadHandles, proposedRule: input.proposedRule });
		const project = ({ revision, ...record }: typeof result.current) => ({ ...record, revisionId: String(revision) });
		return { replayed: result.replayed, original: project(result.original), current: project(result.current) };
	}

	private async readReferences(db: PoolClient, actor: string, target?: string) {
		const refs = await this.authority.references(db, actor,target);
		if (!refs || !refs.revision || !/^[1-9]\d{0,9}$/.test(refs.semester.id) ||
			Number(refs.semester.id) > 2147483647) return requestUnavailable();
		return refs;
	}

	private context(actor: string, token: string, ignoreExpiration: boolean) {
		try {
			const context = jwt.verify(token, this.tokenKey, { algorithms: ['HS256'], audience: tokenAudience,
				subject: actor, ignoreExpiration });
			if (typeof context !== 'string' && typeof context.semester === 'string' && typeof context.revision === 'string') {
				return { semester: context.semester as string, revision: context.revision as string };
			}
		} catch { /* Return a safe refresh error for bad or expired context. */ }
		throw new RequestError(412, 'PRECONDITION_FAILED', 'Reload the current filing options');
	}

	private async authorize(db: PoolClient, actor: string, input: RequestFiling) {
		if (input.subject.kind !== 'external_recognition') return requestUnavailable();
		const context = this.context(actor, input.contextToken, false);
		const refs = await this.readReferences(db, actor,context.semester);
		if (refs.semester.id !== context.semester || refs.revision !== context.revision) {
			throw new RequestError(412, 'PRECONDITION_FAILED', 'The filing context changed. Review the current options.');
		}
		const { subject, category } = input.subject;
		const { proposedRule } = input;
		if (!refs.categories.some(item => item.id === category)) {
			throw new RecognitionInputError('categoryCode', 'Select an available category');
		}
		if (proposedRule && !refs.rules.some(option => option.rule.policyKey === proposedRule.policyKey && option.rule.ruleKey === proposedRule.ruleKey)) {
			throw new RecognitionInputError('proposedRule', 'Select an offered historical rule or leave it blank');
		}
		const eligibility = await this.authority.verifySubject(db, actor, { subject, description: input.description });
		if (eligibility === 'unavailable') requestUnavailable();
		if (eligibility === 'internal') throw new RecognitionInputError('subject', 'For an internal activity, use a score appeal');
		if (eligibility !== 'eligible') throw new RecognitionInputError('subject', 'Describe one external entitlement');
	}
}

export { RecognitionInputError };
