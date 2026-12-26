import { Function7Error } from './Function7Access.ts';
import { validateActivityPublication, type ActivityScoringPublication } from './ActivityPolicyPublisher.ts';
import { allowedTransitions, computeCancellationDeadline, publishReadiness, validateDraft } from '../helper/activityRules.ts';
import { NOTICE_TYPES, noticeMessage, type NoticeType } from '../helper/activityNotices.ts';
import { readRichField } from '../helper/richText.ts';
import { pageParams } from '../helper/adminResponses.ts';
import type {
	Activity, ActivityDraft, ActivityStatus, ActivitySummary, FieldError, HistoryEntry, ManagerActivityStore, NotificationOutcome, RuleContext
} from '../types/ManagerActivity.ts';
import { DRAFT_FIELDS } from '../types/ManagerActivity.ts';

export interface ActorContext {
	actorUserId: string
}

export type ActivityResult =
	| { kind: 'ok', activity: Activity, notifications: NotificationOutcome | null }
	| { kind: 'invalid', errors: FieldError[] }
	| { kind: 'not_found' }
	| { kind: 'forbidden' }
	| { kind: 'precondition_failed', current: Activity }
	| { kind: 'not_publishable', errors: FieldError[] }
	| { kind: 'invalid_transition', status: ActivityStatus, allowed: ActivityStatus[] }
	| { kind: 'closed', status: ActivityStatus }
	| { kind: 'session_in_use' }
	| { kind: 'scoring_semester_bound' }
	| { kind: 'eligibility_change_blocked', activeRegistrationCount: number }
	| { kind: 'capacity_confirmation_required', confirmedCount: number, excessCount: number };

export type ListResult =
	| { kind: 'ok', items: ActivitySummary[], total: number, page: number, limit: number }
	| { kind: 'invalid', errors: FieldError[] };

export type GetResult = { kind: 'ok', activity: Activity } | { kind: 'not_found' };

export type HistoryResult =
	| { kind: 'ok', items: HistoryEntry[], total: number, page: number, limit: number }
	| { kind: 'invalid', errors: FieldError[] }
	| { kind: 'not_found' };

const STATUSES: ActivityStatus[] = ['draft', 'published', 'ongoing', 'completed', 'cancelled'];
const TRANSITION_TARGETS: ActivityStatus[] = ['ongoing', 'completed', 'cancelled'];
const PATCH_FIELDS = DRAFT_FIELDS.filter(f => f !== 'organizationId');

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The stored activity as the rules see it (a draft), so a patch can be merged onto it and checked as a whole. */
function toDraft(a: Activity): ActivityDraft {
	return {
		title: a.title, description: a.description, organizationId: a.organizationId, categoryId: a.categoryId, topic: a.topic, semesterId: a.semesterId,
		secondSemesterId: a.secondSemesterId, scoringSemesterId: a.scoringSemesterId, eligibility: a.eligibility,
		registrationOpensAt: a.registrationOpensAt ?? undefined, registrationClosesAt: a.registrationClosesAt ?? undefined, waitlistEnabled: a.waitlistEnabled,
		capacity: a.capacity, minAttendedSessions: a.minAttendedSessions,
		sessions: a.sessions.map(s => ({ ...s })),
		trainingSection: a.trainingSection ? { policyKey: a.trainingSection.policyKey, sectionKey: a.trainingSection.sectionKey, reason: a.trainingSection.reason } : null
	};
}

/**
 * Manager activities (UC-18). Check order after the middleware chain (method, token, account, permission, content type): scope
 * (404 outside the manager's scope in the organization tree, 403 for a write without the ActivityManage link unless the manager is the office, D-055), validation, state.
 * Every refusal after authentication is audited. Notices run after the change is committed and can fail without undoing it (D-008).
 */
export class ManagerActivityService {
	private readonly store: ManagerActivityStore;

	constructor(store: ManagerActivityStore) {
		this.store = store;
	}

	private async context(): Promise<RuleContext> {
		return { semesters: await this.store.semesters() };
	}

	/**
	 * Loads the activity and applies the scope rules (D-055). Reads need the owning organization in scope; writes also need the ActivityManage
	 * link, except for an office manager (D-057). Where a change came from is recorded by the store that writes it (D-099).
	 */
	private async scoped(activityId: string, actor: ActorContext, write: boolean, action: string): Promise<{ kind: 'ok', activity: Activity } | { kind: 'not_found' } | { kind: 'forbidden' }> {
		const activity = await this.store.find(activityId, actor.actorUserId);
		if (!activity) return { kind: 'not_found' };
		const scope = await this.store.scopeFor(actor.actorUserId);
		if (!scope.organizationIds.includes(activity.organizationId)) {
			await this.store.recordDenied(actor.actorUserId, 'Activity', activityId, action);
			return { kind: 'not_found' };
		}
		if (write && !activity.canManage && !scope.office) {
			await this.store.recordDenied(actor.actorUserId, 'Activity', activityId, action);
			return { kind: 'forbidden' };
		}
		return { kind: 'ok', activity: { ...activity, canManage: activity.canManage || scope.office } };
	}

	async list(query: Record<string, unknown>, actor: ActorContext): Promise<ListResult> {
		const paging = pageParams(query);
		const errors: FieldError[] = 'errors' in paging ? [...paging.errors] : [];
		const status = query.status;
		if (status !== undefined && (typeof status !== 'string' || !STATUSES.includes(status as ActivityStatus))) {
			errors.push({ field: 'status', code: 'INVALID_VALUE', message: `Use one of: ${STATUSES.join(', ')}` });
		}
		for (const field of ['manageable', 'createdByMe']) {
			const v = query[field];
			if (v !== undefined && v !== 'true' && v !== 'false') errors.push({ field, code: 'INVALID_VALUE', message: 'Use true or false' });
		}
		const organizationId = typeof query.organizationId === 'string' && query.organizationId !== '' ? query.organizationId : undefined;
		const q = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : undefined;
		if (errors.length > 0 || 'errors' in paging) return { kind: 'invalid', errors };
		const scope = await this.store.scopeFor(actor.actorUserId);
		const wanted = organizationId ? scope.organizationIds.filter(o => o === organizationId) : scope.organizationIds;
		// An office manager may change everything in scope (D-057), so "can manage" narrows nothing for them.
		const linkedOnly = query.manageable === 'true' && !scope.office;
		const out = await this.store.list(actor.actorUserId, wanted, {
			page: paging.page, limit: paging.limit, status: status as ActivityStatus | undefined, organizationId, q: q || undefined,
			linkedOnly, createdByViewer: query.createdByMe === 'true'
		});
		const items = scope.office ? out.items.map(i => ({ ...i, canManage: true })) : out.items;
		return { kind: 'ok', items, total: out.total, page: paging.page, limit: paging.limit };
	}

	async get(activityId: string, actor: ActorContext): Promise<GetResult> {
		const out = await this.scoped(activityId, actor, false, 'activity.read');
		return out.kind === 'ok' ? { kind: 'ok', activity: out.activity } : { kind: 'not_found' };
	}

	/** The change history (D-100): readable by anyone whose scope contains the owning organization, linked or not. */
	async history(activityId: string, query: Record<string, unknown>, actor: ActorContext): Promise<HistoryResult> {
		const scope = await this.scoped(activityId, actor, false, 'activity.history');
		if (scope.kind !== 'ok') return { kind: 'not_found' };
		const paging = pageParams(query);
		if ('errors' in paging) return { kind: 'invalid', errors: paging.errors };
		const out = await this.store.history(activityId, paging.page, paging.limit);
		return { kind: 'ok', items: out.items, total: out.total, page: paging.page, limit: paging.limit };
	}

	async create(body: unknown, actor: ActorContext): Promise<ActivityResult> {
		const input = isRecord(body) ? body : {};
		const orgId = typeof input.organizationId === 'string' ? input.organizationId : '';
		if (orgId) {
			const orgs = await this.store.memberOrganizationIds(actor.actorUserId);
			if (!orgs.includes(orgId)) {
				await this.store.recordDenied(actor.actorUserId, 'Organization', orgId, 'activity.create');
				return { kind: 'forbidden' };
			}
		}
		const ctx = await this.context();
		const draft = { ...input } as ActivityDraft & Record<string, unknown>;
		// A new activity has no attachments yet, so a description cannot carry an image (D-048).
		const richErrors = readRichField(draft, 'description', 'descriptionDoc', { imageIds: new Set() }, true);
		const errors = [...richErrors, ...validateDraft(draft, ctx)];
		if (!orgId) errors.push({ field: 'organizationId', code: 'REQUIRED', message: 'Choose the organization' });
		errors.push(...await this.store.unknownReferences(draft));
		if (errors.length > 0) return { kind: 'invalid', errors };
		// A single-semester activity scores in that semester unless the manager chose otherwise.
		if (!draft.scoringSemesterId && draft.semesterId && !draft.secondSemesterId) draft.scoringSemesterId = draft.semesterId;
		const deadline = computeCancellationDeadline(draft.sessions ?? []);
		const activity = await this.store.create(actor.actorUserId, draft, deadline);
		return { kind: 'ok', activity, notifications: null };
	}

	async update(activityId: string, body: unknown, version: number | null, actor: ActorContext): Promise<ActivityResult> {
		const scope = await this.scoped(activityId, actor, true, 'activity.update');
		if (scope.kind !== 'ok') return scope;
		const current = scope.activity;
		const raw = isRecord(body) ? { ...body } : {};
		const confirm = raw.confirmCapacityReduction === true;
		const errors: FieldError[] = [];
		if (raw.confirmCapacityReduction !== undefined && typeof raw.confirmCapacityReduction !== 'boolean') errors.push({ field: 'confirmCapacityReduction', code: 'INVALID_VALUE', message: 'Use true or false' });
		delete raw.confirmCapacityReduction;
		errors.push(...readRichField(raw, 'description', 'descriptionDoc', { imageIds: (await this.store.inlineImageIds?.(activityId)) ?? new Set() }, true));
		for (const key of Object.keys(raw)) {
			if (key === 'organizationId') errors.push({ field: key, code: 'INVALID_VALUE', message: 'The organization of an activity cannot be changed' });
			else if (!PATCH_FIELDS.includes(key)) errors.push({ field: key, code: 'INVALID_VALUE', message: `${key} cannot be set` });
		}
		const known = Object.fromEntries(Object.entries(raw).filter(([k]) => PATCH_FIELDS.includes(k)));
		const merged = { ...toDraft(current), ...known } as ActivityDraft & Record<string, unknown>;
		const ctx = await this.context();
		// Once an activity is published it must stay publishable: the same readiness rules apply to every later edit.
		errors.push(...(current.status === 'draft' ? validateDraft(merged, ctx) : publishReadiness(merged, ctx)));
		errors.push(...await this.store.unknownReferences(known as ActivityDraft));
		if (errors.length > 0) return { kind: 'invalid', errors: dedupe(errors) };

		const sessionsForDeadline = (merged.sessions ?? []);
		const out = await this.store.update({
			activityId, expectedVersion: version, actorUserId: actor.actorUserId, next: known as ActivityDraft,
			deadline: computeCancellationDeadline(sessionsForDeadline), confirmCapacityReduction: confirm
		});
		switch (out.kind) {
			case 'not_found': return { kind: 'not_found' };
			case 'precondition_failed': return out;
			case 'closed': return out;
			case 'session_in_use': return out;
			case 'scoring_semester_bound': return out;
			case 'eligibility_change_blocked': return out;
			case 'capacity_confirmation_required': return out;
		}
		const notices: Promise<NotificationOutcome>[] = [];
		const title = out.activity.title;
		if (out.activity.status !== 'draft') {
			if (out.scheduleChanged) notices.push(this.notify(activityId, NOTICE_TYPES.scheduleChanged, title));
			for (const [type, to] of [[NOTICE_TYPES.capacityWaitlisted, 'waitlisted'], [NOTICE_TYPES.capacityCancelled, 'cancelled']] as const) {
				const people = out.displaced.filter(d => d.to === to).map(d => d.userId);
				if (people.length > 0) notices.push(this.notify(activityId, type, title, people));
			}
			if (out.promoted && out.promoted.length > 0) {
				notices.push(this.store.queueNotices({
					activityId, type: 'registration.promoted',
					message: `Một chỗ đã mở trong hoạt động “${title}”. Đăng ký của bạn đã được xác nhận.`,
					userIds: out.promoted.map(person => person.userId)
				}).then(recipientCount => ({ status: 'queued' as const, recipientCount })).catch(error => ({ status: 'failed' as const, recipientCount: 0, failedReason: error instanceof Error ? error.message : String(error) })));
			}
		}
		return { kind: 'ok', activity: out.activity, notifications: combine(await Promise.all(notices)) };
	}

	async publish(activityId: string, version: number, actor: ActorContext, body: unknown): Promise<ActivityResult> {
		const scope = await this.scoped(activityId, actor, true, 'activity.publish');
		if (scope.kind !== 'ok') return scope;
		const fields = ['semesterId', 'policyKey', 'interpretationRevision', 'packageDigest', 'mode', 'publicationRef', 'reason'];
		if (isRecord(body) && body.mode === 'required_numeric_base') fields.push('ruleKey');
		if (!isRecord(body) || Object.keys(body).length !== fields.length ||
			!fields.every(key => Object.hasOwn(body, key) && typeof body[key] === 'string') ||
			(body.mode !== 'required_numeric_base' && body.mode !== 'participation_only' && body.mode !== 'outcome_deferred')) {
			throw new Function7Error(422, 'VALIDATION_FAILED', 'Supply an explicit scoring selection and only the publication fields');
		}
		const input: ActivityScoringPublication = {
			actor: actor.actorUserId, activityId, expectedActivityVersion: version,
			semesterId: String(body.semesterId), policyKey: String(body.policyKey),
			interpretationRevision: String(body.interpretationRevision), packageDigest: String(body.packageDigest),
			publicationRef: String(body.publicationRef), reason: String(body.reason),
			...(body.mode === 'required_numeric_base'
				? { mode: 'required_numeric_base', ruleKey: String(body.ruleKey) }
				: { mode: body.mode })
		};
		if (scope.activity.status === 'draft' && input.mode === 'outcome_deferred') {
			throw new Function7Error(422, 'VALIDATION_FAILED', 'Select a Base rule or no participation points');
		}
		validateActivityPublication(input);
		const out = await this.store.publish(input, (current, semesters) =>
			publishReadiness(toDraft(current) as ActivityDraft & Record<string, unknown>, { semesters }));
		if (out.kind === 'not_publishable' || out.kind === 'forbidden') return out;
		return this.afterTransition(out, activityId);
	}

	async transition(activityId: string, body: unknown, version: number | null, actor: ActorContext): Promise<ActivityResult> {
		const scope = await this.scoped(activityId, actor, true, 'activity.transition');
		if (scope.kind !== 'ok') return scope;
		const to = isRecord(body) ? body.to : undefined;
		if (typeof to !== 'string' || !TRANSITION_TARGETS.includes(to as ActivityStatus)) {
			return { kind: 'invalid', errors: [{ field: 'to', code: 'INVALID_VALUE', message: `Use one of: ${TRANSITION_TARGETS.join(', ')}` }] };
		}
		const status = scope.activity.status;
		if (status === 'completed' || status === 'cancelled') return { kind: 'closed', status };
		const out = await this.store.transition(activityId, to as ActivityStatus, version, actor.actorUserId);
		const result = await this.afterTransition(out, activityId);
		// A cancellation of an activity that people may have joined is announced to them (D-028); other moves send nothing.
		if (result.kind === 'ok' && to === 'cancelled' && out.kind === 'ok' && out.previous !== 'draft') {
			return { ...result, notifications: await this.notify(activityId, NOTICE_TYPES.cancelled, result.activity.title) };
		}
		return result;
	}

	private afterTransition(out: Awaited<ReturnType<ManagerActivityStore['transition']>>, _activityId: string): ActivityResult {
		switch (out.kind) {
			case 'ok': return { kind: 'ok', activity: out.activity, notifications: null };
			case 'not_found': return { kind: 'not_found' };
			case 'precondition_failed': return out;
			case 'invalid_transition': return { kind: 'invalid_transition', status: out.status, allowed: allowedTransitions(out.status) };
		}
	}

	/** Creates the notifications after the change is committed; a failure becomes `failed`, never an exception (UC-19 A6). */
	private async notify(activityId: string, type: NoticeType, title: string, userIds?: string[]): Promise<NotificationOutcome> {
		try {
			const count = await this.store.queueNotices({ activityId, type, message: noticeMessage(type, title), userIds });
			return { status: 'queued', recipientCount: count };
		} catch (err) {
			console.error(`[MANAGER] ${new Date().toISOString()} activity=${activityId} kind=notice_failed type=${type}`, err);
			return { status: 'failed', recipientCount: 0, failedReason: 'Notifications could not be created; the change itself was saved' };
		}
	}
}

function dedupe(errors: FieldError[]): FieldError[] {
	const seen = new Set<string>();
	return errors.filter(e => { const k = `${e.field}|${e.code}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

function combine(outcomes: NotificationOutcome[]): NotificationOutcome | null {
	if (outcomes.length === 0) return null;
	const failed = outcomes.find(o => o.status === 'failed');
	return {
		status: failed ? 'failed' : 'queued',
		recipientCount: outcomes.reduce((n, o) => n + o.recipientCount, 0),
		failedReason: failed?.failedReason ?? null
	};
}
