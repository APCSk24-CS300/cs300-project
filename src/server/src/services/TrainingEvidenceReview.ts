import { bindF7ScoringSubjects } from '../repositories/PrivateScoringScope.ts';
import { TrainingPolicyTextRepository } from '../repositories/TrainingPolicyTextRepository.ts';
import type { Pool, PoolClient } from 'pg';
import { createHash } from 'node:crypto';
import { withTransaction } from '../repositories/AdminAudit.ts';
import {
	readActivityTrainingEvidence, readTrainingEvidenceForStudents, type CurrentTrainingEvidence, type EvidenceReviewRow,
	type EvidenceScope, type StoredEvidenceReview,
} from '../repositories/TrainingEvidenceRepository.ts';
import { readHistoricalTrainingPolicy } from '../repositories/TrainingPolicyRepository.ts';
import { activityAwardIssues, activityAwardRule, authorizeActivityAwards, readActivityAwardScope } from './ActivityAwardEligibility.ts';
import { Function7Error, requireActor } from './Function7Access.ts';
import { authorizeTrainingEvidenceFaculty, trainingEvidenceFacultyMemberships } from './TrainingEvidenceFaculty.ts';
import { TrainingEvidenceLifecycle, type EvidenceDependencies } from './TrainingEvidenceLifecycle.ts';
import { evaluateTrainingPolicy, validateTrainingPolicyEntry, type EffectivePolicyInput, type PolicyEntry } from './TrainingPolicyEvaluator.ts';
import { findEvidenceOccurrenceConflicts } from './TrainingEvidenceOccurrence.ts';
import { isCanonicalAchievement, isOccurrenceDisplayCode, reviewedOccurrenceRef } from './TrainingPolicyOccurrence.ts';
import type { PolicyInterpretation, Rule } from './TrainingPolicyInterpretation.ts';
import { parseUpload } from './import/parsers.ts';
import type { TrainingAssessmentPublisher } from './TrainingAssessmentPublisher.ts';

type Scope = EvidenceScope;
export type Value = { kind: 'rule'; ruleKey: string; points?: number } | { kind: 'points'; points: number }
	| { kind: 'measurement'; measurement: number }
	| { kind: 'status'; status: 'completed' | 'mandatory_not_completed' | 'unknown' } | { kind: 'unknown' };
export interface Input {
	studentNumber: string;
	groupKey: string;
	action: 'record' | 'correct' | 'revoke';
	occurrenceRef?: string;
	sourceReference?: string;
	recordId?: string;
	expectedRevision?: number;
	reason?: string;
	value?: Value;
}

interface DraftInput { rowId: string; inputRows: number[]; raw: unknown; excluded?: boolean }
type ParsedInput = Omit<Input, 'groupKey'> & { groupKey?: string };
interface ReviewItem {
	rowId: string;
	inputRows: number[];
	input?: Input;
	occurrenceCode?: string;
	disposition: 'ready' | 'unchanged' | 'duplicate' | 'conflict' | 'invalid' | 'excluded';
	before?: ReturnType<typeof evidenceRecord>;
	proposedValue?: Value;
	proposedPoints: string | null;
	deltaPoints: string | null;
	issues: { code: string; message: string }[];
}
interface Draft { inputs: DraftInput[]; items: ReviewItem[] }
export interface EvidenceReviewOptions extends EvidenceDependencies {
	listFacultyIds?: (db: PoolClient, actor: string) => Promise<readonly string[] | null>;
	assessment?: TrainingAssessmentPublisher;
}

export const evidenceUploadLimits = { maxBytes: 2 * 1024 * 1024, maxRows: 5000, maxColumns: 20, maxExpandedBytes: 16 * 1024 * 1024 };
export const evidenceHeaders = ['studentNumber', 'groupKey', 'sourceReference', 'occurrenceRef', 'action', 'recordId', 'expectedRevision',
	'kind', 'ruleKey', 'points', 'measurement', 'status', 'reason'] as const;
const forbidden = (message: string) => new Function7Error(400, 'VALIDATION_FAILED', message);
const isText = (value: unknown): value is string => typeof value === 'string' && !!value.trim() && value.length <= 500;
const object = (value: unknown): Record<string, unknown> | null =>
	value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;

export async function parseEvidenceUpload(name: string, bytes: Buffer) {
	const parsed = await parseUpload(name, bytes, evidenceUploadLimits);
	if (parsed.kind !== 'ok') throw new Function7Error(parsed.limit === 'bytes' ? 413 : parsed.limit === 'rows' ? 422 : 400,
		parsed.limit === 'bytes' ? 'FILE_TOO_LARGE' : parsed.limit === 'rows' ? 'VALIDATION_FAILED' : 'UNSUPPORTED_FILE', parsed.message);
	const allowed = new Set<string>(evidenceHeaders.map(key => key.toLowerCase()));
	allowed.add('occurrence_ref');
	allowed.add('source_reference');
	if (!parsed.headers.includes('studentnumber') ||
		[['occurrenceref','occurrence_ref'],['sourcereference','source_reference']].some(pair=>pair.every(header=>parsed.headers.includes(header))) ||
		new Set(parsed.headers).size !== parsed.headers.length || !parsed.headers.every(header => allowed.has(header))) {
		throw forbidden('Use the evidence template headers');
	}
	const integer = (cell?: string) => cell && /^-?\d+$/.test(cell) ? Number(cell) : cell || undefined;
	return parsed.records.map(row => {
		const kind = row.kind || (row.rulekey ? 'rule' : row.points ? 'points' :
			row.measurement ? 'measurement' : row.status ? 'status' : undefined);
		return {
			studentNumber: row.studentnumber, groupKey: row.groupkey || undefined, action: row.action || undefined,
			occurrenceRef: row.occurrenceref || row.occurrence_ref || undefined,
			sourceReference: row.sourcereference || row.source_reference || undefined, recordId: row.recordid || undefined,
			expectedRevision: integer(row.expectedrevision), reason: row.reason || undefined,
			value: kind ? { kind, ...(row.rulekey && { ruleKey: row.rulekey }),
				...(row.points && { points: integer(row.points) }),
				...(row.measurement && { measurement: /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(row.measurement) ? Number(row.measurement) : row.measurement }),
				...(row.status && { status: row.status }) } : undefined,
		};
	});
}

function normalize(raw: unknown, policy: PolicyInterpretation): ParsedInput | null {
	const value = object(raw);
	if (!value || !isText(value.studentNumber) ||
		Object.keys(value).some(key => !['studentNumber','groupKey','action','occurrenceRef','sourceReference','recordId','expectedRevision','reason','value'].includes(key))) return null;
	const action = value.action === undefined ? 'record' : value.action;
	if (action !== 'record' && action !== 'correct' && action !== 'revoke') return null;
	const entry = object(value.value);
	const inferred = entry?.kind === 'rule' && isText(entry.ruleKey) ? policy.rules.get(entry.ruleKey.trim())?.group :
		entry?.kind === 'status' ? 'orientation' : undefined;
	const group = value.groupKey === undefined ? action === 'record' ? inferred : undefined : value.groupKey;
	if ((value.groupKey !== undefined || action === 'record') && !isText(group)) return null;
	const occurrenceRef = value.occurrenceRef;
	if (occurrenceRef !== undefined && (!isText(occurrenceRef) || occurrenceRef.trim().length > 200)) return null;
	const sourceReference = value.sourceReference;
	if (sourceReference !== undefined && (!isText(sourceReference) || action !== 'record' || occurrenceRef !== undefined)) return null;
	const result: ParsedInput = { studentNumber: value.studentNumber.trim(), action,
		...(typeof group === 'string' && { groupKey:group.trim() }),
		...(typeof sourceReference === 'string' && { sourceReference: sourceReference.trim() }),
		...(typeof occurrenceRef === 'string' && { occurrenceRef: occurrenceRef.trim() }) };
	if (action === 'record' && (value.recordId !== undefined || value.expectedRevision !== undefined)) return null;
	if (action !== 'record') {
		if (!isText(value.recordId) || !isText(value.reason) || typeof value.expectedRevision !== 'number' ||
			!Number.isSafeInteger(value.expectedRevision) || value.expectedRevision < 1 || value.expectedRevision > 2147483646) return null;
		Object.assign(result, { recordId: value.recordId.trim(), expectedRevision: value.expectedRevision, reason: value.reason.trim() });
	}
	if (action === 'revoke') return value.value === undefined ? result : null;
	if (action === 'record' && value.reason !== undefined) {
		if (!isText(value.reason)) return null;
		result.reason = value.reason.trim();
	}
	if (!entry) return null;
	const integer = (points: unknown): points is number => Number.isSafeInteger(points);
	const shape = (...fields: string[]) => Object.keys(entry).every(key => key === 'kind' || fields.includes(key));
	switch (entry.kind) {
	case 'rule':
		if (!shape('ruleKey','points') || !isText(entry.ruleKey) || entry.points !== undefined && !integer(entry.points)) return null;
		result.value = { kind:'rule', ruleKey:entry.ruleKey.trim(), ...(integer(entry.points) && { points:entry.points }) };
		break;
	case 'points':
		if (!shape('points') || !integer(entry.points)) return null;
		result.value = { kind:'points', points:entry.points };
		break;
	case 'measurement':
		if (!shape('measurement') || typeof entry.measurement !== 'number' || !Number.isFinite(entry.measurement)) return null;
		result.value = { kind:'measurement', measurement:entry.measurement };
		break;
	case 'status':
		if (!shape('status') || entry.status !== 'completed' && entry.status !== 'mandatory_not_completed' && entry.status !== 'unknown') return null;
		result.value = { kind:'status', status:entry.status };
		break;
	case 'unknown':
		if (!shape()) return null;
		result.value = { kind:'unknown' };
		break;
	default: return null;
	}
	return result;
}

const scopeFields = (scope: Scope) => scope.kind === 'activity' ? { kind:'additional_award' as const,activityId:scope.activityId }
	: { kind:'non_activity' as const,facultyId:scope.facultyId,semesterId:scope.semesterId };
const wireValue = (entry: PolicyEntry): Value => entry.kind === 'orientation' ? { kind:'status', status:entry.status }
	: entry.kind === 'rule' ? { kind:'rule',ruleKey:entry.ruleKey,...(entry.points !== undefined && { points:entry.points }) }
	: entry.kind === 'points' ? { kind:'points', points:entry.points }
	: entry.kind === 'measurement' ? { kind:'measurement', measurement:entry.measurement } : { kind:'unknown' };
const policyEntry = (value: Value, group: string): PolicyEntry => value.kind === 'status' ? { kind:'orientation',status:value.status }
	: value.kind === 'rule' ? value : { ...value, group };
const stringPoints = (points: number | null) => points === null ? null : String(points);
function occurrenceCode(semester: string, student: string, group: string, ref?: string | null) {
	if (ref && !isCanonicalAchievement(ref)) return ref;
	const label = group.toUpperCase().replace(/[^A-Z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40);
	const suffix = createHash('sha256').update(JSON.stringify([semester,student,group,ref ?? null])).digest('hex').slice(0,12).toUpperCase();
	return `NONACT-${semester}-${label}-${suffix}`;
}
export const evidenceRecord = (row: CurrentTrainingEvidence) => ({
	recordId:row.recordId, revision:row.revision, studentNumber:row.studentId, groupKey:row.group, occurrenceRef:row.occurrenceRef,
	...(row.activityId === null && { occurrenceCode:occurrenceCode(row.semesterId,row.studentId,row.group,row.occurrenceRef) }),
	state:row.status, rawPoints:stringPoints(row.points), ...(row.entry && { value:wireValue(row.entry) }),
});
const identity = (student: string, group: string, ref: string | null | undefined) => JSON.stringify([student,group,ref ?? null]);
const issue = (code: string, message: string) => ({ code, message });
const issueItem = (row: ReviewItem, disposition: 'conflict'|'invalid', code: string, message: string) =>
	Object.assign(row, { disposition, issues:[issue(code,message)] });

async function prepareDraft(db: PoolClient, actor: string, scope: Scope, policy: PolicyInterpretation, inputs: DraftInput[],
	provider: EvidenceReviewOptions['faculty']) {
	const normalized = inputs.map(item => ({ item, input:normalize(item.raw,policy) }));
	const studentIds = [...new Set(normalized.flatMap(({ item,input }) => input && !item.excluded ? [input.studentNumber] : []))].sort();
	const faculty = scope.kind === 'faculty' ? await trainingEvidenceFacultyMemberships(db,{ actor,...scope,studentIds },provider) : undefined;
	const fence = faculty?.fence ?? (scope.kind === 'activity' ? await authorizeActivityAwards(db,actor,scope,[],studentIds) : '');
 if (scope.kind==='faculty') await bindF7ScoringSubjects(db,studentIds.filter(id=>faculty?.memberships.get(id)===scope.facultyId),'staff_scoring',actor);
	const current = scope.kind === 'activity' ? await readActivityTrainingEvidence(db,scope.activityId,scope.semesterId)
		: await readTrainingEvidenceForStudents(db,scope.semesterId,studentIds.filter(id => faculty?.memberships.get(id) === scope.facultyId));
	const before = new Map(current.map(row => [identity(row.studentId,row.group,row.occurrenceRef),row]));
	const byRecord = new Map(current.map(row => [row.recordId,row]));
	const sourcesInDraft = new Set(normalized.flatMap(({ item,input })=>
		!item.excluded && input?.sourceReference && input.groupKey
			? [identity(input.studentNumber,input.groupKey,reviewedOccurrenceRef(input.sourceReference))] : []));
	const legacySources = new Set(current.flatMap(row => {
		const ref = row.occurrenceRef;
		return ref && !isCanonicalAchievement(ref) ? [identity(row.studentId,row.group,reviewedOccurrenceRef(ref))] : [];
	}));
	const items: ReviewItem[] = [];
	const candidates = new Map<string, { item:ReviewItem; row:EvidenceReviewRow; canonical:string }[]>();
	for (const { item:source,input:parsed } of normalized) {
		const previousRevision = parsed?.recordId ? byRecord.get(parsed.recordId) : undefined;
		const input = parsed && { ...parsed,groupKey:parsed.groupKey ?? previousRevision?.group ?? '' };
		const item: ReviewItem = { rowId:source.rowId,inputRows:source.inputRows,disposition:'ready',
			...(input && { input }), proposedPoints:null,deltaPoints:null,issues:[] };
		items.push(item);
		if (source.excluded) { item.disposition='excluded'; continue; }
		if (!input) { issueItem(item,'invalid','INVALID_INPUT','Check the entry fields and integer values'); continue; }
		if (scope.kind === 'faculty' && faculty?.memberships.get(input.studentNumber) !== scope.facultyId) {
			issueItem(item,'invalid','FACULTY_EVIDENCE_UNAVAILABLE','Student membership is unavailable in this faculty scope'); continue;
		}
		if (scope.kind === 'activity' && (input.sourceReference || (input.occurrenceRef !== undefined && input.occurrenceRef !== scope.activityId) ||
			(input.action !== 'revoke' && (input.value?.kind !== 'rule' || !input.reason)))) {
			issueItem(item,'invalid','INVALID_INPUT','Select a rule and attest eligibility for this activity'); continue;
		}
		if (input.action !== 'record' && (!previousRevision || previousRevision.studentId !== input.studentNumber ||
			previousRevision.group !== input.groupKey || previousRevision.revision !== input.expectedRevision ||
			(scope.kind === 'faculty' && input.occurrenceRef !== undefined && previousRevision.occurrenceRef !== input.occurrenceRef))) {
			issueItem(item,'conflict','STALE_EVIDENCE','Review the current record and revision'); continue;
		}
		const generatedRef = input.sourceReference && reviewedOccurrenceRef(input.sourceReference);
		const verifiedSource = input.sourceReference?.normalize('NFKC').trim();
		if (verifiedSource && (!generatedRef || verifiedSource.toLowerCase().startsWith('existing:') || !input.reason)) {
			issueItem(item,'invalid','VERIFIED_SOURCE_REQUIRED','Enter the verified issuer reference and how it was checked'); continue;
		}
		const ref = scope.kind === 'activity' ? undefined : previousRevision?.occurrenceRef ?? generatedRef ?? input.occurrenceRef;
		const key = identity(input.studentNumber,input.groupKey,ref);
		const previous = previousRevision ?? before.get(key);
		if (previous) item.before = evidenceRecord(previous);
		if (!previous && generatedRef && legacySources.has(key)) {
			issueItem(item,'conflict','EXISTING_EVIDENCE','Review the existing record with the legacy reference'); continue;
		}
		if (scope.kind === 'faculty' && !previous && input.occurrenceRef && isOccurrenceDisplayCode(input.occurrenceRef)) {
			issueItem(item,'invalid','VERIFIED_SOURCE_REQUIRED','Use the issuer reference instead of the display code'); continue;
		}
		if (scope.kind === 'faculty' && !previous && input.occurrenceRef && !isCanonicalAchievement(input.occurrenceRef)) {
			const alias = identity(input.studentNumber,input.groupKey,reviewedOccurrenceRef(input.occurrenceRef));
			if (before.has(alias) || sourcesInDraft.has(alias)) {
				issueItem(item,'conflict','EXISTING_EVIDENCE','Use the verified issuer reference for this occurrence'); continue;
			}
		}
		const base = { rowId:item.rowId,inputRows:item.inputRows,studentId:input.studentNumber,group:input.groupKey,
			occurrenceRef:ref,expectedRevision:previous?.revision ?? 0 };
		let row:EvidenceReviewRow;
		if (input.action === 'revoke') {
			row = { ...base,operation:'revoke',reason:input.reason! };
			if (previous?.status === 'revoked') item.disposition='unchanged';
		} else {
			const entry = policyEntry(input.value!,input.groupKey);
			const result = validateTrainingPolicyEntry(policy,entry);
			if (scope.kind === 'faculty' && result.kind === 'accepted' && result.rule?.scope === 'occurrence' && !ref) {
				issueItem(item,'invalid','VERIFIED_SOURCE_REQUIRED','Enter the verified issuer reference and how it was checked'); continue;
			}
			if (result.kind !== 'accepted' || result.group !== input.groupKey ||
				(scope.kind === 'activity' ? !result.rule || !activityAwardRule(result.rule)
					: (result.rule?.scope === 'occurrence') !== !!ref)) {
				issueItem(item,'invalid','INVALID_POLICY_VALUE','Select a permitted value and occurrence identity'); continue;
			}
			if (policy.config && (!input.reason || scope.kind === 'faculty' && result.rule?.scope === 'occurrence' &&
				input.action === 'record' && !generatedRef && !previous)) {
				issueItem(item,'invalid','VERIFIED_SOURCE_REQUIRED','Record the verified source, semester and eligibility basis'); continue;
			}
			const resolved: PolicyEntry = result.rule && entry.kind !== 'measurement'
				? { kind:'rule',ruleKey:result.rule.key,points:result.points! } : entry;
			item.proposedValue=wireValue(resolved);
			item.proposedPoints=stringPoints(result.points);
			const same = previous?.entry && JSON.stringify(wireValue(previous.entry)) === JSON.stringify(item.proposedValue);
			if (input.action === 'record' && previous && !same) {
				issueItem(item,'conflict','EXISTING_EVIDENCE','Use a reviewed correction to change this record'); continue;
			}
			if (same) item.disposition='unchanged';
			row=input.action === 'record' ? { ...base,operation:'confirm',entry:resolved,
				...(input.sourceReference ? { reason:`${input.sourceReference} | ${input.reason}` } :
					(scope.kind === 'activity' || policy.config) && { reason:input.reason }) }
				: { ...base,operation:'correct',reason:input.reason!,entry:resolved };
		}
		if (scope.kind === 'faculty') item.occurrenceCode=occurrenceCode(scope.semesterId,input.studentNumber,input.groupKey,ref);
		item.deltaPoints=String(BigInt(item.proposedPoints ?? '0')-BigInt(previous?.points ?? 0));
		const canonical = JSON.stringify([row.operation,row.expectedRevision,item.proposedValue,input.reason]);
		const group = candidates.get(key) ?? [];
		group.push({ item,row,canonical });
		candidates.set(key,group);
	}
	const rows: EvidenceReviewRow[] = [];
	for (const group of candidates.values()) {
		if (group.some(candidate => candidate.canonical !== group[0].canonical)) {
			for (const { item } of group) issueItem(item,'conflict','CONFLICTING_EVIDENCE','Repair or exclude conflicting inputs');
			continue;
		}
		const [first,...duplicates] = group;
		first.item.inputRows = first.row.inputRows = group.flatMap(candidate => candidate.item.inputRows).sort((a,b)=>a-b);
		rows.push(first.row);
		for (const { item } of duplicates) Object.assign(item,{ disposition:'duplicate',issues:[issue('DUPLICATE_EVIDENCE','Select the grouped row once')] });
	}
	// Surface policy dependencies for review. G resolves the complete semester and external sources.
	const students = new Map<string, { rows: EvidenceReviewRow[]; current: CurrentTrainingEvidence[] }>();
	for (const row of rows) {
		const subject = students.get(row.studentId) ?? { rows: [], current: [] };
		subject.rows.push(row);
		students.set(row.studentId, subject);
	}
	for (const record of current) students.get(record.studentId)?.current.push(record);
	const byRow = new Map(items.map(item => [item.rowId, item]));
	for (const [student, work] of scope.kind === 'faculty' ? students : []) {
		const contributions: EffectivePolicyInput[] = [];
		const changed = new Set(work.rows.map(row => identity(student,row.group,row.occurrenceRef)));
		for (const record of work.current) if (record.entry && !changed.has(identity(student,record.group,record.occurrenceRef))) {
			contributions.push({ id:record.recordId,studentId:student,semesterId:scope.semesterId,entry:record.entry,
				state:record.status,occurrenceRef:record.occurrenceRef ?? undefined,eligibility:'verified',provenance:'verified' });
		}
		for (const row of work.rows) if (row.operation !== 'revoke') {
			contributions.push({ id:row.rowId,studentId:student,semesterId:scope.semesterId,entry:row.entry,state:'confirmed',
				occurrenceRef:row.occurrenceRef,eligibility:'verified',provenance:'verified' });
		}
		for (const finding of evaluateTrainingPolicy({ policy,studentId:student,semesterId:scope.semesterId,
			contributions,orientation:'unknown' }).issues) {
			if (finding.reason === 'missing_prerequisite' && finding.id) byRow.get(finding.id)?.issues.push(
				issue('POLICY_REVIEW','This contribution has a prerequisite to review'));
		}
	}

	const conflicts = await findEvidenceOccurrenceConflicts(db,policy,scope,rows,false);
	for (const item of items) if (conflicts.has(item.rowId)) {
		issueItem(item,'conflict','CONFLICTING_EVIDENCE','Repair or exclude overlapping occurrence claims');
	}
	const candidatesWithoutConflicts = rows.filter(row => !conflicts.has(row.rowId));
	const eligibility = scope.kind === 'activity' ? await activityAwardIssues(db,scope,candidatesWithoutConflicts) : new Map<string,string>();
	for (const item of items) {
		const message = eligibility.get(item.rowId);
		if (message) issueItem(item,'invalid','INVALID_ACTIVITY_AWARD',message);
	}
	return { rows:candidatesWithoutConflicts.filter(row => !eligibility.has(row.rowId)),fence,payload:{ inputs,items } satisfies Draft };
}

export class TrainingEvidenceReviewService {
	private readonly lifecycle: TrainingEvidenceLifecycle;
	constructor(private readonly pool: Pick<Pool,'connect'>, private readonly options: EvidenceReviewOptions = {}) {
		this.lifecycle = new TrainingEvidenceLifecycle(pool,{
			...options,authorizeActivity:authorizeActivityAwards,validateActivity:activityAwardIssues,
		});
	}

	async faculties(actor: string) {
		return withTransaction(this.pool,async db => {
			await requireActor(db,actor,'manager',['score.submit'],true);
			const ids=await this.options.listFacultyIds?.(db,actor);
			if (!ids) throw new Function7Error(503,'FACULTY_EVIDENCE_UNAVAILABLE','Faculty assignments are unavailable');
			return { items:(await db.query('SELECT faculty_id AS "facultyId", name FROM "Faculty" WHERE faculty_id=ANY($1::text[]) ORDER BY name,faculty_id',[ids])).rows };
		});
	}

	async semesters(actor: string, facultyId: string, year?: string) {
		return withTransaction(this.pool,async db => {
			await requireActor(db,actor,'manager',['score.submit'],true);
			const ids=await this.options.listFacultyIds?.(db,actor);
			if (!ids) throw new Function7Error(503,'FACULTY_EVIDENCE_UNAVAILABLE','Faculty assignments are unavailable');
			if (!ids.includes(facultyId)) throw new Function7Error(403,'FORBIDDEN','The faculty is outside your assigned scope');
			const { rows } = await db.query(`SELECT semester_id::text AS "semesterId", substr(quarter_academic_year,2,1) AS name,
				'20'||substr(quarter_academic_year,3,2)||'-20'||substr(quarter_academic_year,5,2) AS "academicYear",
				starts_at::text AS "startsOn", ends_at::text AS "endsOn" FROM "Semester" ORDER BY starts_at DESC, semester_id DESC`);
			return { items:year ? rows.filter(row => row.academicYear === year) : rows };
		});
	}

	async activityScope(actor:string, activityId:string) {
		return withTransaction(this.pool,async db => (await readActivityAwardScope(db,actor,activityId,false)).scope);
	}

	async listOptions(actor: string, scope: Scope) {
		return withTransaction(this.pool,async db => {
			const activity = scope.kind === 'activity' ? await readActivityAwardScope(db,actor,scope.activityId,false) : null;
			if (scope.kind === 'faculty') await authorizeTrainingEvidenceFaculty(db,{ actor,...scope,studentIds:[] },this.options.faculty);
			const result=await readHistoricalTrainingPolicy(db,scope.semesterId);
			if (result.kind !== 'resolved') throw new Function7Error(503,'SCORING_CONFIGURATION_REQUIRED','Historical policy is unavailable');
			const text = await new TrainingPolicyTextRepository(db).load(result.binding.policyKey);
			const groups=new Map<string,Rule[]>();
			for (const rule of result.policy.rules.values()) {
				if (rule.config?.eligibility === 'review_required') continue;
				if (scope.kind === 'faculty' || activityAwardRule(rule) && rule.key !== activity?.config.binding.baseRuleKey) groups.set(rule.group,[...(groups.get(rule.group) ?? []),rule]);
			}
			return { policyKey:result.policy.policyKey,interpretationRevision:result.policy.revision,semesterId:scope.semesterId,
				groups:[...groups.entries()].map(([groupKey,rules]) => {
					const rule=rules[0];
					return { groupKey,sectionKey:rule.section,category:rule.category,
						display: text.display('scoring_group',groupKey),
						identity:scope.kind === 'activity' ? 'activity_group' : rule.scope === 'occurrence' ? 'occurrence' : 'semester_assessment',
						awardEffect:rule.override ? 'context' : rule.requires ? 'supplementary' : rules.length > 1 ? 'replacement' : 'contribution',
						requiresOccurrenceRef:scope.kind === 'faculty' && rule.scope === 'occurrence',
						allowedStatuses:rule.override ? ['completed','mandatory_not_completed','unknown'] : [],
						...(rule.config && { frequency:rule.config.frequency, requiresVerificationBasis:true,
							measurement:result.policy.assessments.get(groupKey)?.domain }),
						allowedPoints:rule.scope === 'semester' && !rule.override ? [...new Set([
							...rules.flatMap(option => option.points === null ? [] : [option.points]),
							...(result.policy.assessments.get(groupKey)?.zero ? [0] : []),
						])].sort((a,b)=>a-b) : [],
						rules:rule.override ? [] : rules.map(option => ({ ruleKey:option.key,label:option.applicability,display:text.display('rule',option.key),
							fixedPoints:option.points, minimumPoints:option.maxPoints === undefined ? null : 0, maximumPoints:option.maxPoints ?? null })),
					};
				}) };
		});
	}

	async records(actor:string,scope:Scope,page:number,limit:number,studentNumber?:string) {
		return withTransaction(this.pool,async db => {
			if (scope.kind === 'activity') await readActivityAwardScope(db,actor,scope.activityId,false);
			else await authorizeTrainingEvidenceFaculty(db,{ actor,...scope,studentIds:[] },this.options.faculty);
			if ((await readHistoricalTrainingPolicy(db,scope.semesterId)).kind !== 'resolved') {
				throw new Function7Error(503,'SCORING_CONFIGURATION_REQUIRED','Historical policy is unavailable');
			}
			if (scope.kind === 'activity') {
				const records = await readActivityTrainingEvidence(db,scope.activityId,scope.semesterId,studentNumber);
				return { items:records.slice((page-1)*limit,page*limit).map(evidenceRecord),
					pagination:{ page,limit,totalItems:records.length,totalPages:Math.max(1,Math.ceil(records.length/limit)) } };
			}
			const candidate = await db.query<{ studentId:string }>(`SELECT DISTINCT student_user_id AS "studentId" FROM "TrainingEvidenceState"
				WHERE semester_id=$1 AND activity_id IS NULL AND ($2::text IS NULL OR student_user_id=$2) ORDER BY 1`,[scope.semesterId,studentNumber ?? null]);
			const ids=candidate.rows.map(row=>row.studentId);
			const { memberships }=await trainingEvidenceFacultyMemberships(db,{ actor,...scope,studentIds:ids },this.options.faculty);
			const authorized=ids.filter(id=>memberships.get(id)===scope.facultyId);
            await bindF7ScoringSubjects(db,authorized,'staff_scoring',actor);
            const result=await readTrainingEvidenceForStudents(db,scope.semesterId,authorized);
			return { items:result.slice((page-1)*limit,page*limit).map(evidenceRecord),
				pagination:{ page,limit,totalItems:result.length,totalPages:Math.max(1,Math.ceil(result.length/limit)) } };
		});
	}

	async create(actor:string,scope:Scope,raw:unknown[]) {
		if (!raw.length || raw.length > evidenceUploadLimits.maxRows) throw forbidden('Provide between 1 and 5000 review rows');
		return this.present(await this.lifecycle.preparedReview(actor,{ operation:'create',scope,
			build:(db,_scope,policy)=>prepareDraft(db,actor,scope,policy,raw.map((value,index)=>({
				rowId:String(index+1),inputRows:[index+1],raw:value,
			})),this.options.faculty) }));
	}

	publishAssessment(input: Parameters<TrainingAssessmentPublisher['publish']>[0]) {
		if (!this.options.assessment) throw new Function7Error(503, 'EVIDENCE_WRITER_UNAVAILABLE', 'The assessment writer is unavailable');
		return this.options.assessment.publish(input);
	}

	async get(actor:string,reviewId:string) {
		return this.present(await this.lifecycle.preparedReview(actor,{ operation:'get',reviewId }));
	}

	async repair(actor:string,reviewId:string,revision:number,edits:ReadonlyMap<string,unknown>,exclusions:ReadonlySet<string>) {
		return this.present(await this.lifecycle.preparedReview(actor,{ operation:'repair',reviewId,revision,
			build:(db,scope,policy,prior)=>{
				const { inputs }=prior as Draft;
				for (const id of [...edits.keys(),...exclusions]) if (!inputs.some(row=>row.rowId===id)) throw forbidden('Unknown review row');
				const next=inputs.map(row=>({ ...row,raw:edits.has(row.rowId) ? edits.get(row.rowId) : row.raw,
					excluded:exclusions.has(row.rowId) || (!edits.has(row.rowId) && row.excluded) }));
				return prepareDraft(db,actor,scope as Scope,policy,next,this.options.faculty);
			} }));
	}

	async cancel(actor:string,reviewId:string,revision:number) {
		await this.lifecycle.preparedReview(actor,{ operation:'cancel',reviewId,revision });
	}

	async confirm(actor:string,reviewId:string,revision:number,key:string,rowIds:string[],acknowledgeChanges:boolean) {
		const receipt=await this.lifecycle.confirm(actor,{ reviewId,revision,confirmationKey:key,rowIds,acknowledgeChanges });
		return { previewId:receipt.reviewId,items:receipt.rows.map(row=>({ rowId:row.rowId,
			disposition:!row.changed ? 'unchanged' : row.record.status === 'revoked' ? 'revoked' : row.revision>1 ? 'corrected' : 'recorded',
			record:evidenceRecord(row.record) })) };
	}

	private present(review:StoredEvidenceReview) {
		return { previewId:review.reviewId,scope:scopeFields(review.scope as Scope),revision:review.revision,policyKey:review.policyKey,
			interpretationRevision:review.interpretationRevision,expiresAt:new Date(review.expiresAt).toISOString(),
			status:review.receipt ? 'confirmed' : review.cancelled ? 'cancelled' : review.expired ? 'expired' : 'open',
			items:(review.prepared as Draft).items };
	}
}
