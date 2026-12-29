import type { Pool, PoolClient } from 'pg';
import { createHash, randomUUID } from 'node:crypto';
import { MAX_ATTACHMENT_BYTES, sniffMime } from '../helper/fileSignature.ts';
import { readRequestActor, requestNotFound, RequestError, requireRequestActor, requireRequestEvidence, requireRequestOwner,
	requireRequestSession, type ScopedGrant } from '../middleware/RequireRequestAccess.ts';
import { withTransaction } from '../repositories/AdminAudit.ts';
import { bindSharedEvidenceScope } from '../repositories/PrivateScoringScope.ts';
async function bindEvidenceStage(db: PoolClient, actor: string) {
 const { rows:[mode] }=await db.query<{ shared:boolean }>("SELECT current_user='app_runtime' AS shared");
 if (mode.shared) {
  if (!await bindSharedEvidenceScope(db,{operation:'evidence_stage',actor}))
   throw new RequestError(503,'SERVICE_UNAVAILABLE','Evidence scope is unavailable');
 } else {
  // Compatibility for legacy owner-only fixtures; normal runtime uses signed scope.
  await db.query("SELECT set_config('myhcmus.request_stage_owner',$1,true)",[actor]);
 }
}
import { currentRequestAssignment, lockRequestReplay, outstandingRequestPrompt, parseRequestId, readManagedRequest,
	requestFingerprint, requestIsTerminal, saveRequestReplay, type ManagedRequest,
	type RequestAssignment } from '../repositories/RequestWorkflowRepository.ts';

export type EvidenceTarget = { operation: 'create'; draftKey: string } |
	{ operation: 'edit'; requestId: string } | { operation: 'reply'; requestId: string; promptId: string };

/** Pin available evidence for the acted-on revision through the decision. */
export async function requireCurrentDecisionEvidence(db: PoolClient, head: ManagedRequest, evidenceIds: readonly string[]) {
	const selected = await db.query(`SELECT FROM "ManagedRequestRevisionEvidence" e
		JOIN "ManagedRequestEvidencePayload" p USING (evidence_id)
		WHERE e.request_id=$1 AND e.revision=$2 AND e.evidence_id=ANY($3::bigint[])
		ORDER BY e.evidence_id FOR SHARE OF p`,[head.id,head.revision,evidenceIds]);
	if (!evidenceIds.length || selected.rowCount !== evidenceIds.length) return requestNotFound();
}
type EvidenceMime = 'application/pdf' | 'image/jpeg' | 'image/png';
type FileMetadata = { fileName: string; mimeType: EvidenceMime; sizeBytes: number };
type UploadStage = { handle: string; file: FileMetadata; uploadState: 'staged' };
type StageState = 'staged' | 'consumed' | 'expired';
type Upload = { fileName: string; declaredMime: string; bytes: Buffer };
type StageRow = {
	handle: string; file_name: string; mime_type: EvidenceMime; size_bytes: number; digest: string;
	operation: EvidenceTarget['operation']; draft_key: string | null; request_id: string | null;
	request_version: number | null; prompt_id: string | null;
};

const limits = { target: 256, fileName: 240, batch: 100 };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const extensionByMime = { 'application/pdf': /\.pdf$/i, 'image/png': /\.png$/i, 'image/jpeg': /\.jpe?g$/i };
const pngEnd = Buffer.from('0000000049454e44ae426082', 'hex');

function invalidEvidence(): never {
	throw new RequestError(422, 'UNSUPPORTED_FILE', 'Choose a valid PDF, JPEG or PNG file');
}

export function validateRequestEvidence(upload: Upload): FileMetadata {
	const { bytes } = upload;
	if (bytes.length > MAX_ATTACHMENT_BYTES) throw new RequestError(413, 'FILE_TOO_LARGE', 'Choose a file of 10 MB or less');
	const fileName = upload.fileName.normalize('NFC').trim();
	const mimeType = sniffMime(bytes);
	if (!mimeType || mimeType === 'image/webp' || mimeType !== upload.declaredMime.toLowerCase() ||
		!fileName || fileName.length > limits.fileName || /[\/\\\p{Cc}\p{Cf}]/u.test(fileName) || !extensionByMime[mimeType].test(fileName)) {
		return invalidEvidence();
	}
	if (mimeType === 'application/pdf' && (!/^%PDF-\d\.\d(?:\r|\n)/.test(bytes.subarray(0, 12).toString('latin1')) ||
		!bytes.subarray(-1024).toString('latin1').trimEnd().endsWith('%%EOF'))) return invalidEvidence();
	if (mimeType === 'image/png' && (bytes.length < 45 || bytes.readUInt32BE(8) !== 13 ||
		bytes.toString('ascii', 12, 16) !== 'IHDR' || !bytes.readUInt32BE(16) || !bytes.readUInt32BE(20) ||
		!bytes.subarray(-pngEnd.length).equals(pngEnd))) return invalidEvidence();
	if (mimeType === 'image/jpeg' && (bytes.length < 12 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9 ||
		bytes.indexOf(Buffer.from([0xff, 0xda]), 3) < 0)) return invalidEvidence();
	return { fileName, mimeType, sizeBytes: bytes.length };
}

export function requestEvidenceTarget(fields: Record<string, string>): EvidenceTarget {
	const { operation, draftKey, requestId, promptId } = fields;
	if (operation === 'create' && draftKey?.trim() && draftKey.length <= limits.target &&
		requestId === undefined && promptId === undefined) return { operation, draftKey: draftKey.trim() };
	const request = requestId && parseRequestId(requestId);
	const prompt = promptId && parseRequestId(promptId);
	if (request && draftKey === undefined) {
		if (operation === 'edit' && promptId === undefined) return { operation, requestId };
		if (operation === 'reply' && prompt && prompt.namespace === 'appeal') return { operation, requestId, promptId };
	}
	throw new RequestError(400, 'VALIDATION_FAILED', 'Provide the draft or request context for this upload');
}

export class RequestEvidenceService {
	private readonly pool: Pick<Pool, 'connect'>;
	private readonly stageLeaseSeconds: number;

	constructor(pool: Pick<Pool, 'connect'>, stageLeaseSeconds = 24 * 60 * 60, private readonly scopedPayload = false) {
		if (!Number.isSafeInteger(stageLeaseSeconds) || stageLeaseSeconds <= 0 || stageLeaseSeconds > 2147483647) {
			throw new Error('A finite technical staging lease is required');
		}
		this.pool = pool;
		this.stageLeaseSeconds = stageLeaseSeconds;
	}

	async stage(actorId: string, target: EvidenceTarget, key: string, upload: Upload) {
		const file = validateRequestEvidence(upload);
		const digest = createHash('sha256').update(upload.bytes).digest('hex');
		return withTransaction(this.pool, async db => {
			const actor = await readRequestActor(db, actorId);
			requireRequestActor(actor, 'student', 'appeal.submit');
			await bindEvidenceStage(db,actorId);
			let head: ManagedRequest | undefined;
			if (target.operation !== 'create') {
				head = await readManagedRequest(db, target.requestId, true) ?? requestNotFound();
				requireRequestOwner(actor, actorId, head.ownerId);
			}
			const replay = {
				actorId, operation: 'stage_evidence', key,
				target: target.operation === 'create' ? `draft:${target.draftKey}` : `request:${head!.id}`,
				fingerprint: requestFingerprint({ target, file, digest }),
			};
			const existing = await lockRequestReplay<UploadStage>(db, replay);
			if (existing) {
				const { rows: [row] } = await db.query<{ state: StageState }>(
					`SELECT CASE WHEN consumed_at IS NOT NULL THEN 'consumed'
					  WHEN expires_at <= clock_timestamp() OR payload IS NULL THEN 'expired' ELSE 'staged' END AS state
					 FROM "RequestEvidenceStage" WHERE handle = $1 AND owner_id = $2`, [existing.handle, actorId]
				);
				return { replayed: true, original: existing, currentState: row?.state ?? 'expired' };
			}
			if (head && (requestIsTerminal(head.status) || head.appealId !== null ||
				(target.operation === 'reply' && (await outstandingRequestPrompt(db, head.id))?.id !== target.promptId))) {
				throw new RequestError(409, 'INVALID_STATE', 'This request cannot accept evidence for the selected action');
			}
			const handle = randomUUID();
			await db.query(`WITH stamp AS (SELECT clock_timestamp() AS now)
				INSERT INTO "RequestEvidenceStage"
				(handle,owner_id,operation,draft_key,request_id,request_version,prompt_id,file_name,mime_type,size_bytes,digest,
				 payload,created_at,expires_at)
				SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now,now+make_interval(secs => $13) FROM stamp`,
			[handle, actorId, target.operation, target.operation === 'create' ? target.draftKey : null, head?.id, head?.version,
				target.operation === 'reply' ? target.promptId : null, file.fileName, file.mimeType, file.sizeBytes, digest,
				upload.bytes, this.stageLeaseSeconds]);
			const original: UploadStage = { handle, file, uploadState: 'staged' };
			await saveRequestReplay(db, replay, original, head);
			return { replayed: false, original, currentState: 'staged' as const };
		});
	}

	/** Clear unpublished bytes only. Preserve the stage receipt for exact retries. */
	async cleanExpired(limit: number) {
		if (!Number.isInteger(limit) || limit < 1 || limit > limits.batch) throw new RangeError('Invalid staging batch size');
		return withTransaction(this.pool, async db => (await db.query(
			`WITH due AS (SELECT handle FROM "RequestEvidenceStage"
			 WHERE payload IS NOT NULL AND consumed_at IS NULL AND expires_at <= clock_timestamp()
			 ORDER BY expires_at, handle LIMIT $1 FOR UPDATE SKIP LOCKED)
			 UPDATE "RequestEvidenceStage" s SET payload=NULL FROM due WHERE s.handle=due.handle`, [limit]
		)).rowCount ?? 0);
	}

	/** Access checks and both queries use one transaction. The caller supplies exact staff scope facts. */
	async readManaged(actorId: string, input: { requestId: string; revision?: number; evidenceId: string; bytes: boolean },
		staffGrant?: (db: PoolClient, head: ManagedRequest, assignment: RequestAssignment | null,
			association: { revision: number; evidenceId: string }, historical: boolean) => Promise<ScopedGrant>) {
		return withTransaction(this.pool, async db => {
			const actor = requireRequestSession(await readRequestActor(db, actorId));
			const student = actor.roles[0] === 'student';
			requireRequestActor(actor, student ? 'student' : 'manager', student ? 'appeal.submit' : undefined);
			const identity = parseRequestId(input.evidenceId);
			if (identity?.namespace !== 'appeal' || (input.revision !== undefined && (!Number.isInteger(input.revision) ||
				input.revision < 1 || input.revision > 2147483647))) return requestNotFound();
			const head = await readManagedRequest(db, input.requestId, true) ?? requestNotFound();
			if (student) requireRequestOwner(actor, actorId, head.ownerId);
			const revision = input.revision ?? (student ? (await db.query<{ revision: number }>(
				`SELECT revision FROM "ManagedRequestRevisionEvidence"
				 WHERE request_id=$1 AND evidence_id=$2 AND revision <= $3 ORDER BY revision DESC LIMIT 1`,
				[head.id, identity.id, head.revision])).rows[0]?.revision : head.revision);
			if (revision === undefined) return requestNotFound();
			const historical = requestIsTerminal(head.status) || revision !== head.revision;
			const assignment = student ? null : await currentRequestAssignment(db, head.id);
			const grant = !student && (historical || (assignment?.managerId === actorId && actor.permissions.includes('appeal.review')))
				? await staffGrant?.(db, head, assignment, { revision, evidenceId: identity.id }, historical)
				: undefined;
			requireRequestEvidence(actor, { actorId, ownerId: head.ownerId, currentAssignee: assignment?.managerId ?? null,
				terminalOrHistorical: historical, scope: grant, historicalGrant: historical ? grant : undefined });
			if (this.scopedPayload && input.bytes) {
    const { rows:[mode] }=await db.query<{ shared:boolean }>("SELECT current_user='app_runtime' AS shared");
    if (mode.shared && !await bindSharedEvidenceScope(db,{operation:'evidence_read',actor:actorId,
      request:head.id,revision,evidence:identity.id}))
      throw new RequestError(503,'SERVICE_UNAVAILABLE','Evidence scope is unavailable');
   }
   const { rows: [file] } = await db.query<FileMetadata & { available: boolean; payload: Buffer | null }>(
				`SELECT m.file_name AS "fileName",m.mime_type AS "mimeType",m.size_bytes AS "sizeBytes",
				 p.evidence_id IS NOT NULL AS available,
				 CASE WHEN $4 THEN ${this.scopedPayload ? 'public.phase_c_request_payload($5,$1,$2,$3)' : 'p.payload'} END AS payload
				 FROM "ManagedRequestRevisionEvidence" e JOIN "ManagedRequestEvidence" m USING (request_id, evidence_id)
				 LEFT JOIN "ManagedRequestEvidencePayload" p USING (evidence_id)
				 WHERE e.request_id=$1 AND e.revision=$2 AND e.evidence_id=$3`,
				[head.id, revision, identity.id, input.bytes, ...(this.scopedPayload ? [actorId] : [])]
			);
			if (!file) return requestNotFound();
			if (input.bytes && (!file.available || !file.payload)) throw new RequestError(410, 'EVIDENCE_UNAVAILABLE', 'The evidence is unavailable');
			return file;
		});
	}

	/** Legacy keys have no verified byte mapping. This projection exposes safe metadata to the owner. */
	async readLegacyOwner(actorId: string, requestId: string, evidenceId: string, bytes: boolean) {
		return withTransaction(this.pool, async db => {
			const actor = await readRequestActor(db, actorId);
			requireRequestActor(actor, 'student', 'appeal.submit');
			const request = parseRequestId(requestId);
			const evidence = parseRequestId(evidenceId);
			if (request?.namespace !== 'appeal' || evidence?.namespace !== 'appeal') return requestNotFound();
			const { rows: [file] } = await db.query<{ mimeType: EvidenceMime; sizeBytes: number; uploadedAt: Date }>(
				`SELECT e.mime_type AS "mimeType",e.size_bytes::integer AS "sizeBytes",e.uploaded_at AS "uploadedAt"
				 FROM "AppealEvidence" e JOIN "Appeal" a USING (appeal_id)
				 WHERE e.appeal_id=$1 AND e.evidence_id=$2 AND a.submitted_by_user_id=$3`,
				[request.id, evidence.id, actorId]
			);
			if (!file) return requestNotFound();
			if (bytes) throw new RequestError(410, 'EVIDENCE_UNAVAILABLE', 'The evidence is unavailable');
			return { ...file, available: false as const };
		});
	}
}

/** Promote within the request's transaction after locking the head and authorizing the action. */
export async function promoteRequestEvidence(db: PoolClient, head: ManagedRequest, revision: number,
	target: EvidenceTarget, handles: readonly string[], keep: readonly string[]) {
	if (handles.length + keep.length < 1 || handles.length + keep.length > limits.batch ||
		new Set(handles).size !== handles.length || new Set(keep).size !== keep.length ||
		handles.some(handle => !uuidPattern.test(handle)) ||
		keep.some(id => parseRequestId(id)?.namespace !== 'appeal') || (target.operation === 'create' && keep.length > 0)) {
		throw new RequestError(422, 'VALIDATION_FAILED', 'Select valid, distinct evidence for the revision');
	}
	await bindEvidenceStage(db,head.ownerId);
	if (keep.length) {
		const retained = await db.query(`INSERT INTO "ManagedRequestRevisionEvidence"(request_id,revision,evidence_id)
			SELECT request_id,$3,evidence_id FROM "ManagedRequestRevisionEvidence"
			WHERE request_id=$1 AND revision=$2 AND evidence_id=ANY($4::bigint[])`, [head.id, head.revision, revision, keep]);
		if (retained.rowCount !== keep.length) requestNotFound();
	}
	const { rows } = await db.query<StageRow>(`SELECT handle::text, operation, draft_key, request_id::text, request_version,
		prompt_id::text, file_name, mime_type, size_bytes, digest
		FROM "RequestEvidenceStage" WHERE owner_id=$1 AND handle=ANY($2::uuid[]) ORDER BY handle FOR UPDATE`,
	[head.ownerId, handles]);
	if (rows.length !== handles.length) requestNotFound();
	for (const row of rows) {
		const bound = row.operation === target.operation && (target.operation === 'create'
			? row.draft_key === target.draftKey
			: row.request_id === head.id && row.request_version === head.version &&
				(target.operation !== 'reply' || row.prompt_id === target.promptId));
		if (!bound) throw new RequestError(412, 'PRECONDITION_FAILED', 'The evidence belongs to a different request context');
		const { rows: [{ id }] } = await db.query<{ id: string }>(`INSERT INTO "ManagedRequestEvidence"
			(request_id,owner_id,file_name,mime_type,size_bytes,digest) VALUES ($1,$2,$3,$4,$5,$6)
			RETURNING evidence_id::text AS id`, [head.id, head.ownerId, row.file_name, row.mime_type, row.size_bytes, row.digest]);
		const payload = await db.query(`INSERT INTO "ManagedRequestEvidencePayload"(evidence_id,payload)
			SELECT $1,payload FROM "RequestEvidenceStage"
			WHERE handle=$2 AND payload IS NOT NULL AND expires_at > clock_timestamp()`, [id, row.handle]);
		if (!payload.rowCount) throw new RequestError(410, 'EVIDENCE_UNAVAILABLE', 'Upload the evidence again before confirming');
		await db.query('INSERT INTO "ManagedRequestRevisionEvidence"(request_id,revision,evidence_id) VALUES ($1,$2,$3)', [head.id, revision, id]);
		await db.query('UPDATE "RequestEvidenceStage" SET payload=NULL, consumed_at=clock_timestamp() WHERE handle=$1', [row.handle]);
	}
	const available = await db.query(`SELECT 1 FROM "ManagedRequestRevisionEvidence" e
		JOIN "ManagedRequestEvidencePayload" p USING(evidence_id)
		WHERE e.request_id=$1 AND e.revision=$2 LIMIT 1`, [head.id, revision]);
	if (!available.rowCount) throw new RequestError(410, 'EVIDENCE_UNAVAILABLE', 'Upload the evidence again before confirming');
}
