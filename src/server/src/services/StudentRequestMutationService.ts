import jwt from 'jsonwebtoken';
import type { PoolClient } from 'pg';
import { RequestError, requestUnavailable } from '../middleware/RequireRequestAccess.ts';
import { requestFingerprint, type ManagedRequest } from '../repositories/RequestWorkflowRepository.ts';
import type { FacultyAppealWindowService } from './FacultyAppealWindowService.ts';
import { invalidRequest, optionalRequestText, requestBody, requestIdList, requestText } from './RequestInputs.ts';
import type { RequestAction, RequestWorkflowService, RevisionInput } from './RequestWorkflowService.ts';

const audience = 'requests:appeal-edit';

export class RequestEditContext {
	constructor(private readonly windows: FacultyAppealWindowService, private readonly key: string) {
		if (!key) throw new Error('Edit context signing requires a key');
	}

	async describe(db: PoolClient, head: ManagedRequest) {
		if (head.kind === 'external_recognition') return { canEdit: true };
		const current = await this.windows.student(db, head.ownerId, String(head.semesterId),
			head.kind === 'non_activity_score_appeal' ? 'scoring_semester' : 'current', false, head.activityId ?? undefined);
		if (current.state !== 'ready') return { canEdit: false, blocker: current.state === 'closed' ?
			'APPEAL_WINDOW_CLOSED' : 'APPEAL_WINDOW_NOT_CONFIGURED' };
		return { canEdit: true, editContextToken: jwt.sign({ fence:this.fence(head,current.window) }, this.key,
			{ algorithm:'HS256',subject:head.ownerId,audience,expiresIn:'15m' }) };
	}

	async authorize(db: PoolClient, head: ManagedRequest, input: RevisionInput, token?: string) {
		// Changing the historical rule suggestion requires an owner-provided historical catalogue.
		if (input.proposedRule) requestUnavailable();
		if (head.kind === 'external_recognition') return;
		const current = await this.windows.student(db, head.ownerId, String(head.semesterId),
			head.kind === 'non_activity_score_appeal' ? 'scoring_semester' : 'current', true, head.activityId ?? undefined);
		this.windows.requireOpen(current.state);
		if (token) {
			try {
				const context = jwt.verify(token, this.key, { algorithms:['HS256'], audience, subject:head.ownerId });
				if (typeof context !== 'string' && context.fence === this.fence(head,current.window)) return;
			} catch { /* A new scoped read is required. */ }
		}
		throw new RequestError(412, 'PRECONDITION_FAILED', 'Reload the active faculty window');
	}

	private fence(head: ManagedRequest, window: object) { return requestFingerprint([head.id,head.version,window]); }
}

export function mutationReceipt(result: Awaited<ReturnType<RequestWorkflowService['act']>>) {
	const project = ({ revision, ...row }: typeof result.original) => ({ ...row, revisionId:String(revision) });
	return { replayed:result.replayed, original:project(result.original), current:project(result.current) };
}

export class StudentRequestMutationService {
	constructor(private readonly workflow: RequestWorkflowService) {}

	async mutate(actor: string, id: string, key: string, version: number, kind: 'edit'|'reply'|'withdraw', payload: unknown) {
		let action: RequestAction;
		if (kind === 'withdraw') {
			if (requestBody(payload,['confirmed']).confirmed !== true) return invalidRequest('Confirm withdrawal');
			action = { kind };
		} else {
			const body = requestBody(payload, ['description','evidence','proposedRule',
				...(kind === 'edit' ? ['contextToken'] : ['promptId','reply'])]);
			const evidence = requestBody(body.evidence,['keepEvidenceIds','uploadHandles']);
			const keep = requestIdList(evidence.keepEvidenceIds,'numeric');
			const handles = requestIdList(evidence.uploadHandles,'handle');
			if (!keep.length && !handles.length) return invalidRequest('Retain or attach at least one evidence file');
			const rule = body.proposedRule;
			if (rule !== null && rule !== undefined) requestUnavailable();
			const revision = { keep, handles, proposedRule:rule as null | undefined };
			if (kind === 'edit') action = { kind, revision:{ ...revision,description:requestText(body.description) },
				contextToken:optionalRequestText(body.contextToken,4096) };
			else {
				const promptId = requestIdList([body.promptId],'numeric')[0];
				action = { kind, promptId, reply:requestText(body.reply),revision:{ ...revision,
					description:optionalRequestText(body.description,16000) } };
			}
		}
		return mutationReceipt(await this.workflow.act(actor,id,key,version,action));
	}
}
