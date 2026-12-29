import type { Pool, PoolClient } from 'pg';
import { readRequestActor, requestNotFound, requestUnavailable, RequestError, requireRequestActor, requireRequestOwner, type RequestReviewScopeProvider } from '../middleware/RequireRequestAccess.ts';
import { withTransaction } from '../repositories/AdminAudit.ts';
import { parseRequestId, readManagedRequest, requestIsTerminal, type ManagedRequest, type RequestStatus } from '../repositories/RequestWorkflowRepository.ts';
import type { RequestEvidenceService } from './RequestEvidenceService.ts';
import type { RequestEditContext } from './StudentRequestMutationService.ts';
import type { RequestSchemas } from './RequestInputs.ts';
import { requestContributionRef } from './RequestScoringContext.ts';
import { bindPrivateScoringScope } from '../repositories/PrivateScoringScope.ts';
import { TrainingPolicyTextRepository, type PolicyTextCatalogue } from '../repositories/TrainingPolicyTextRepository.ts';

type LegacyType = 'recognition' | 'participation_correction' | 'score_correction';
type CardRow = {
	requestId: string; type: RequestSchemas['RequestType'] | null; status: RequestStatus; version: number;
	submittedAt: Date; cursorAt: string; semesterId: string | null; activityId: string | null;
	legacyCriterionId: string | null; subjectLabel: string; legacyType: LegacyType | null;
};
const statuses = new Set(['pending_assignment','pending_review','under_review','additional_information_required','approved','rejected','withdrawn']);
const types = new Set(['external_recognition','activity_score_appeal','non_activity_score_appeal']);
const pageSize = 20;

export const requestCard = ({ submittedAt, cursorAt: _cursor, legacyType, ...row }: CardRow): RequestSchemas['RequestCard'] => ({
	...row, submittedAt: submittedAt.toISOString(), subjectState: row.type ? 'known' : 'legacy',
	...(legacyType ? { legacyType } : {}),
});
// A display-only catalogue must never turn a previously readable legacy request into a scoring write or a missing record.
async function requestTextAvailable(db: PoolClient, requireBinding = false) {
 const { rows: [access] } = await db.query<{ text: boolean; binding: boolean }>(`SELECT
  COALESCE(has_table_privilege(to_regclass('public."TrainingPolicyLocalizedText"'), 'SELECT'), false) AS text,
  COALESCE(has_table_privilege(to_regclass('public."SemesterTrainingPolicy"'), 'SELECT'), false) AS binding`);
 return !!access?.text && (!requireBinding || !!access?.binding);
}
function requestCatalogue(db: PoolClient) {
 const reader = new TrainingPolicyTextRepository(db);
 const cache = new Map<string, Promise<PolicyTextCatalogue>>();
 return (policyKey: string) => {
  let loaded = cache.get(policyKey);
  if (!loaded) { loaded = reader.load(policyKey); cache.set(policyKey, loaded); }
  return loaded;
 };
}
async function decorateOwnedCards(db: PoolClient, rows: CardRow[], ownerId: string): Promise<RequestSchemas['RequestCard'][]> {
 const cards = rows.map(requestCard);
 const candidates = cards.flatMap((card, index) => {
  if (card.type !== 'non_activity_score_appeal' || !card.semesterId) return [];
  const match = /^(achievement|assessment):([1-6]\.\d+)$/.exec(card.subjectLabel);
  const occurrence = /^occurrence:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(card.subjectLabel);
  return match ? [{ card, index, kind: match[1], group: match[2], occurrenceId: undefined as string|undefined }] :
   occurrence ? [{card,index,kind:'occurrence',group:'',occurrenceId:occurrence[1]}] : [];
 });
 if (!candidates.length || !await requestTextAvailable(db, true)) return cards;
 const { rows: bindings } = await db.query<{ semesterId: string; policyKey: string }>(`SELECT semester_id::text AS "semesterId", policy_key AS "policyKey"
  FROM "SemesterTrainingPolicy" WHERE semester_id = ANY($1::int[])`, [[...new Set(candidates.map(item => item.card.semesterId))]]);
 const catalogue = requestCatalogue(db);
 for (const item of candidates) {
  // Occurrence refs are opaque; only an owner+semester-matched record may establish its group.
  let group=item.group;
  let recordedPolicy:string|undefined;
  if(item.occurrenceId) {
   const {rows:[access]}=await db.query<{allowed:boolean}>(`SELECT COALESCE(has_table_privilege(to_regclass('public."TrainingEvidenceState"'),'SELECT'),false) AS allowed`);
   if(!access?.allowed || !await bindPrivateScoringScope(db,{operation:'student_subject',actor:ownerId,student:ownerId,semester:item.card.semesterId})) continue;
   const {rows: [record]}=await db.query<{group:string;policyKey:string}>(`SELECT group_key AS "group", policy_key AS "policyKey" FROM "TrainingEvidenceState"
    WHERE record_id::text=$1 AND student_user_id=$2 AND semester_id=$3 AND activity_id IS NULL AND occurrence_ref IS NOT NULL`,[item.occurrenceId,ownerId,item.card.semesterId]);
   group=record?.group??''; recordedPolicy=record?.policyKey;
  }
  if (!/^[1-6]\.\d+$/.test(group)) continue;
  const matches = bindings.filter(binding => binding.semesterId === item.card.semesterId);
  if (!recordedPolicy && matches.length !== 1) continue;
  const text = await catalogue(recordedPolicy ?? matches[0].policyKey);
  const display = text.display('scoring_group', group) ?? (item.kind === 'assessment' ? text.display('assessment_group', group) : undefined);
  cards[item.index] = { ...item.card, criterionCode:group, ...(display ? {subjectDisplay:display}: {}) };
 }
 return cards;
}
const unavailableEvidenceName = 'legacy-evidence';
const legacyColumns = `a.appeal_id::text AS "requestId", NULL::text AS type, a.status, 0 AS version,
	a.submitted_at AS "submittedAt", a.submitted_at::text AS "cursorAt", d.target_semester_id::text AS "semesterId",
	a.activity_id AS "activityId", d.proposed_criterion_id::text AS "legacyCriterionId",
	COALESCE(d.title, activity.title, a.appeal_id::text) AS "subjectLabel", a.type AS "legacyType"`;
const legacyJoins = `FROM "Appeal" a LEFT JOIN "RecognitionRequestDetail" d USING (appeal_id)
	LEFT JOIN "Activity" activity ON activity.activity_id=a.activity_id`;
// Legacy approval supplies score lineage while the managed request keeps its filed m- identity.
const unprojectedAppeal = `NOT EXISTS (
	SELECT FROM "ManagedRequestDecision" decision JOIN "ManagedRequest" h USING (request_id)
	WHERE h.owner_id=a.submitted_by_user_id AND (
		(h.kind='activity_score_appeal' AND h.activity_id=a.activity_id)
		OR (h.kind='external_recognition' AND a.type='recognition' AND a.activity_id IS NULL)
	)
		AND decision.outcome='approved' AND decision.basis->>'appealId'=a.appeal_id::text
)`;
export const managedRequestColumns = `COALESCE(appeal_id::text,'m-' || request_id::text) AS "requestId", kind AS type,
	status, version, submitted_at AS "submittedAt", submitted_at::text AS "cursorAt", semester_id::text AS "semesterId",
	activity_id AS "activityId", NULL::text AS "legacyCriterionId",
	COALESCE(external_subject,(SELECT title FROM "Activity" a WHERE a.activity_id="ManagedRequest".activity_id),policy_subject) AS "subjectLabel",
	NULL::text AS "legacyType"`;

function invalidQuery(): never {
	throw new RequestError(400, 'VALIDATION_FAILED', 'Reload the request list with valid filters');
}

function listCursor(value: unknown) {
	if (value === undefined) return [null, null];
	if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,180}$/.test(value)) return invalidQuery();
	const [date, id, extra] = Buffer.from(value, 'base64url').toString('utf8').split('|');
	if (!id || extra !== undefined || !parseRequestId(id) || !/^\d{4}-\d{2}-\d{2} [\d:.]+(?:[+-][\d:]+)$/.test(date) ||
		!Number.isFinite(Date.parse(date))) return invalidQuery();
	return [date, id];
}

export class StudentRequestReadService {
	private readonly pool: Pick<Pool, 'connect'>;
	private readonly evidence: RequestEvidenceService;
	private readonly edit?: RequestEditContext;
	private readonly subjectOption?: (db: PoolClient, student: string, semester: string, ref: string, ownerRead: boolean) =>
		Promise<RequestSchemas['PolicySubjectOption'] | undefined>;
	private readonly reviewScope?: RequestReviewScopeProvider;

	constructor(pool: Pick<Pool, 'connect'>, evidence: RequestEvidenceService, options?: {
		edit?: RequestEditContext; subjectOption?: StudentRequestReadService['subjectOption']; reviewScope?: RequestReviewScopeProvider;
	}) {
		this.pool = pool;
		this.evidence = evidence;
		this.edit = options?.edit;
		this.subjectOption = options?.subjectOption;
		this.reviewScope = options?.reviewScope;
	}

	async list(actor: string, query: Record<string, unknown>) {
		const { type, status } = query;
		if ((type !== undefined && (typeof type !== 'string' || !types.has(type))) ||
			(status !== undefined && (typeof status !== 'string' || !statuses.has(status)))) invalidQuery();
		const cursor = listCursor(query.cursor);
		return withTransaction(this.pool, async db => {
			requireRequestActor(await readRequestActor(db, actor), 'student', 'appeal.submit');
			const { rows } = await db.query<CardRow>(`SELECT * FROM (
				SELECT ${managedRequestColumns} FROM "ManagedRequest" WHERE owner_id=$1
				UNION ALL
				SELECT ${legacyColumns} ${legacyJoins} WHERE a.submitted_by_user_id=$1
				 AND NOT EXISTS (SELECT FROM "ManagedRequest" h WHERE h.appeal_id=a.appeal_id)
				 AND ${unprojectedAppeal}
			) cases WHERE ($2::text IS NULL OR type=$2) AND ($3::text IS NULL OR status=$3)
			 AND ($4::timestamptz IS NULL OR ("submittedAt","requestId" COLLATE "C") < ($4,$5::text))
			ORDER BY "submittedAt" DESC, "requestId" COLLATE "C" DESC LIMIT $6`,
			[actor, type, status, ...cursor, pageSize + 1]);
			const items = rows.slice(0, pageSize);
			const tail = items[items.length - 1];
			return { items: await decorateOwnedCards(db, items, actor), nextCursor: rows.length > pageSize
				? Buffer.from(`${tail.cursorAt}|${tail.requestId}`).toString('base64url') : null };
		});
	}

	async detail(actorId: string, requestId: string) {
		return withTransaction(this.pool, async db => {
			const actor = await readRequestActor(db, actorId);
			requireRequestActor(actor, 'student', 'appeal.submit');
			const head = await readManagedRequest(db, requestId, true);
			if (!head) return this.legacyDetail(db, actorId, requestId);
			requireRequestOwner(actor, actorId, head.ownerId);
			return this.managedDetail(db, head, true);
		});
	}

	/** Call with the request lock held after owner or assigned-review authorization. */
	async managedDetail(db: PoolClient, head: ManagedRequest, ownerActions = false): Promise<RequestSchemas['Detail']> {
			const { rows: [row] } = await db.query<CardRow & {
				categoryCode:string; registrationId:string; policySubject:string; claim:RequestSchemas['NonActivityAppealSubject']['claim'];
			}>(
				`SELECT ${managedRequestColumns}, external_category AS "categoryCode", registration_id::text AS "registrationId",
				 policy_subject AS "policySubject", claim FROM "ManagedRequest" WHERE request_id=$1`, [head.id]);
			const { categoryCode, registrationId, policySubject, claim, ...summary } = row;
			let subjectDetails: RequestSchemas['Detail']['subjectDetails'];
			if (head.kind === 'external_recognition') subjectDetails = { type:head.kind, subject:row.subjectLabel, categoryCode };
			else if (head.kind === 'activity_score_appeal' && head.activityId) {
				subjectDetails = { type:head.kind, activity:{ id:head.activityId,label:row.subjectLabel }, registrationId };
			} else {
				const option = await this.subjectOption?.(db,head.ownerId,String(head.semesterId),policySubject,ownerActions) ?? requestUnavailable();
				subjectDetails = { type:'non_activity_score_appeal', policySubject:option, claim };
			}
			const { rows } = await db.query<{ revision: number; kind: RequestSchemas['Revision']['kind']; description: string; recordedAt: Date; proposedRule: RequestSchemas['Revision']['proposedRule'] }>(
				`SELECT revision, CASE edit_kind WHEN 'submit' THEN 'initial' WHEN 'edit' THEN 'ordinary' ELSE 'reply' END AS kind,
				 description, created_at AS "recordedAt", proposed_rule AS "proposedRule"
				 FROM "ManagedRequestRevision" WHERE request_id=$1 AND revision <= $2 ORDER BY revision DESC`, [head.id, head.revision]);
			const files = (await db.query<{
				revision: number; evidenceId: string; fileName: string; mimeType: RequestSchemas['File']['mimeType']; sizeBytes: number; available: boolean;
			}>(`SELECT e.revision, e.evidence_id::text AS "evidenceId", m.file_name AS "fileName", m.mime_type AS "mimeType",
				m.size_bytes AS "sizeBytes", p.evidence_id IS NOT NULL AS available
				FROM "ManagedRequestRevisionEvidence" e JOIN "ManagedRequestEvidence" m USING(request_id,evidence_id)
				LEFT JOIN "ManagedRequestEvidencePayload" p USING(evidence_id) WHERE e.request_id=$1 ORDER BY e.evidence_id`, [head.id])).rows;
			const evidence = new Map<number, RequestSchemas['Evidence'][]>();
			for (const { revision, evidenceId, available, ...file } of files) {
				const group = evidence.get(revision) ?? [];
				group.push({ evidenceId, file, availability: available ? 'available' : 'unavailable' });
				evidence.set(revision, group);
			}
			if (!rows.length || rows[0].revision !== head.revision) return requestNotFound();
			const prompts = (await this.managerPrompts(db,head)).map(({ askedBy, repliedBy: _reply, ...prompt }) =>
				({ ...prompt, askedByLabel:askedBy.label }));
			const actions: RequestSchemas['Detail']['actions'] = [];
			const blockerCodes: string[] = [];
			let editContextToken: string | undefined;
			if (ownerActions && this.edit && head.appealId === null && !requestIsTerminal(head.status)) {
				actions.push('withdraw');
				if (prompts.some(prompt => prompt.state === 'outstanding')) actions.push('reply');
				try {
					const edit = await this.edit.describe(db,head);
					if (edit.canEdit) actions.push('edit');
					if (edit.blocker) blockerCodes.push(edit.blocker);
					editContextToken = edit.editContextToken;
				} catch (error) {
					if (!(error instanceof RequestError) || error.status !== 503) throw error;
					blockerCodes.push('SERVICE_UNAVAILABLE');
				}
			}
			const decision = await this.decision(db,head);
            const catalogue = rows.some(row => row.proposedRule) && await requestTextAvailable(db) ? requestCatalogue(db) : undefined;
            const revisions = [];
            for (const { revision, recordedAt, ...entry } of rows) {
                const display = catalogue && entry.proposedRule ? (await catalogue(entry.proposedRule.policyKey)).display('rule', entry.proposedRule.ruleKey) : undefined;
                revisions.push({ ...entry, revisionId: String(revision), number: revision, recordedAt: recordedAt.toISOString(),
                    evidence: evidence.get(revision) ?? [], ...(display ? { proposedRuleDisplay: display } : {}) });
            }
			return { request: requestCard(summary), description: rows[0].description,
				revisions,
				prompts, actions, blockerCodes, subjectDetails,
				...(editContextToken ? { editContextToken } : {}), ...(decision ? { decision } : {}) };
	}

	async managerPrompts(db: PoolClient, head: ManagedRequest): Promise<RequestSchemas['ManagerPrompt'][]> {
		const { rows } = await db.query<{ id:string; note:string; asked:Date; closed:Date|null; reply:string|null;
			revision:string|null; manager:string; label:string; studentLabel:string; closure:string|null }>(
			`SELECT p.prompt_id::text AS id,p.note,p.asked_at AS asked,p.closed_at AS closed,p.reply,
			 p.reply_revision::text AS revision,p.manager_id AS manager,m.full_name AS label,u.full_name AS "studentLabel",p.closure
			 FROM "RequestInformationPrompt" p JOIN "User" m ON m.user_id=p.manager_id
			 JOIN "User" u ON u.user_id=$2 WHERE p.request_id=$1 ORDER BY p.prompt_id`, [head.id,head.ownerId]);
		return rows.map(row => ({ promptId:row.id,note:row.note,askedAt:row.asked.toISOString(),reply:row.reply,
			replyRevisionId:row.revision,state:row.closure === 'reply' ? 'answered' : row.closed ? 'closed_unanswered' : 'outstanding',
			askedBy:{id:row.manager,label:row.label}, ...(row.closure === 'reply' && row.closed ? {
				repliedAt:row.closed.toISOString(),repliedBy:{id:head.ownerId,label:row.studentLabel} } : {}) }));
	}

	private async decision(db: PoolClient, head: ManagedRequest): Promise<RequestSchemas['Decision'] | undefined> {
		const { rows: [row] } = await db.query<{ revision:string; outcome:'approved'|'rejected'; disposition:string;
			reason:string|null; note:string|null; decided:Date; relatedRef:string|null; effectRef:string|null }>(
			`SELECT revision::text,outcome,disposition,reason,note,decided_at AS decided,
			 basis->>'relatedResultRef' AS "relatedRef",effect_ref AS "effectRef"
			 FROM "ManagedRequestDecision" WHERE request_id=$1`,[head.id]);
		if (!row) return;
		return { decisionId:head.id, revisionId:row.revision,outcome:row.outcome,
			disposition:row.outcome === 'approved' ? 'approved'
				: row.disposition === 'duplicate' || row.disposition === 'already_reflected' ? row.disposition : 'ordinary_rejection',
			reason:row.reason,note:row.note,relatedResultRef:row.outcome === 'approved'
				? requestContributionRef(head.kind,row.effectRef) : row.relatedRef,decidedAt:row.decided.toISOString() };
	}

	private async legacyDetail(db: PoolClient, actor: string, requestId: string) {
		const identity = parseRequestId(requestId);
		if (identity?.namespace !== 'appeal') return requestNotFound();
		const { rows: [row] } = await db.query<CardRow & { description: string; response: string | null }>(
			`SELECT ${legacyColumns}, a.description, a.response ${legacyJoins}
			 WHERE a.appeal_id=$1 AND a.submitted_by_user_id=$2 AND ${unprojectedAppeal}`, [identity.id, actor]);
		if (!row) return requestNotFound();
		const { description, response, ...summary } = row;
		return { request: requestCard(summary), description, revisions: [], prompts: [], actions: [], blockerCodes: [],
			...(response ? { legacyResponse: response } : {}), subjectDetails: { source: 'legacy', legacyType: row.legacyType } };
	}

	async file(actor: string, requestId: string, evidenceId: string, bytes: boolean, revision?: number) {
		const identity = parseRequestId(requestId);
		if (!identity) return requestNotFound();
		const managed = identity.namespace === 'managed' || await withTransaction(this.pool, async db => {
			const user = await readRequestActor(db, actor);
			requireRequestActor(user, 'student', 'appeal.submit');
			const head = await readManagedRequest(db, requestId);
			if (!head) return false;
			requireRequestOwner(user, actor, head.ownerId);
			return true;
		});
		if (managed) return this.evidence.readManaged(actor, { requestId, evidenceId, bytes, revision },
			(db, head, assignment, _association, historical) => !historical && assignment && this.reviewScope
				? this.reviewScope(db,actor,assignment.scope,head) : Promise.resolve('denied'));
		if (revision !== undefined) return requestNotFound();
		const legacy = await this.evidence.readLegacyOwner(actor, requestId, evidenceId, bytes);
		return { fileName: unavailableEvidenceName, mimeType: legacy.mimeType, sizeBytes: legacy.sizeBytes, available: false, payload: null };
	}
}
