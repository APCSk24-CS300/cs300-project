import { json, Router, type Request } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import { NON_ACTIVITY_UPLOAD_FIELDS, readImportUpload } from '../middleware/ImportUpload.ts';
import { ok } from '../helper/adminResponses.ts';
import { activityParam, fields, function7Handler, invalid, pagination, previewParam } from '../controllers/ManagerAttendanceController.ts';
import type { ActivityScoringClosure } from '../services/ActivityScoringClosure.ts';
import { Function7Error } from '../services/Function7Access.ts';
import { isHandbookAssessmentStatus } from '../services/TrainingAssessmentPublisher.ts';
import { evidenceUploadLimits, parseEvidenceUpload, type TrainingEvidenceReviewService } from '../services/TrainingEvidenceReview.ts';
import { badFunction7Json, privateFunction7Response } from './ManagerAttendanceRoute.ts';

const parse = json({ limit:'2mb' });
const text = (value:unknown) => typeof value === 'string' && value.trim() && value.length <= 200 ? value.trim() : invalid();
async function scope(service:TrainingEvidenceReviewService,actor:string,value:unknown) {
	const input=fields(value,['kind','facultyId','semesterId','activityId']);
	if (input.kind === 'base_activity') {
		if (input.facultyId !== undefined || input.semesterId !== undefined) return invalid('Supply the activity ID only');
		return service.activityProofScope(actor,text(input.activityId));
	}
	if (input.kind === 'additional_award') {
		if (input.facultyId !== undefined || input.semesterId !== undefined) return invalid('Supply the activity ID only');
		return service.activityScope(actor,text(input.activityId));
	}
	if ((input.kind !== 'non_activity' && input.kind !== 'semester_base') || input.activityId !== undefined) return invalid('Choose a faculty scope');
	const facultyId=text(input.facultyId), semesterId=text(input.semesterId);
	if (!NON_ACTIVITY_UPLOAD_FIELDS.facultyId(facultyId) || !NON_ACTIVITY_UPLOAD_FIELDS.semesterId(semesterId)) return invalid('Invalid faculty or semester');
	return { kind:'faculty' as const,facultyId,semesterId };
}
const queryScope=(service:TrainingEvidenceReviewService,actor:string,req:Request)=>scope(service,actor,{ kind:req.query.kind,facultyId:req.query.facultyId,semesterId:req.query.semesterId,activityId:req.query.activityId });
const baseLane = (kind:unknown) => kind === 'base_activity' || kind === 'semester_base' ? 'base_activity' as const : undefined;
const tag=(id:string,revision:number)=>'"'+id+':'+revision+'"';
function revision(req:Request,id:string) {
	const header=req.get('If-Match');
	if (!header) throw new Function7Error(428,'PRECONDITION_REQUIRED','Supply the reviewed ETag');
	const match=/^"([^:]+):([1-9]\d{0,9})"$/.exec(header);
	if (!match || match[1] !== id) throw new Function7Error(412,'PRECONDITION_FAILED','Preview revision changed');
	return Number(match[2]);
}
function ids(value:unknown) {
	if (!Array.isArray(value) || value.length > evidenceUploadLimits.maxRows) return invalid();
	const result=value.map(text);
	if (new Set(result).size !== result.length) return invalid('Row identifiers must be unique');
	return result;
}

export function createTrainingEvidenceRoute(service:TrainingEvidenceReviewService,access:AdminAccess,closure?:ActivityScoringClosure) {
	const router=Router();
	const guard=[privateFunction7Response,...access.permission('score.submit')];
	const base='/training-score-evidence';
	const draft=base+'/previews/:previewId';
	if (closure) {
		const path=base+'/activities/:activityId/finalization';
		router.get(path,...guard,function7Handler(async (req,res,actor) => {
			ok(res,await closure.review(actor,activityParam(req.params.activityId)));
		}));
		router.post(path,...guard,access.json(['POST']),parse,function7Handler(async (req,res,actor) => {
			const body=fields(req.body,['confirmed','noAwardStudents']);
			if (body.confirmed !== true) return invalid('Confirm that all material scoring outcomes were reviewed');
			const header=req.get('If-Match');
			if (!header) throw new Function7Error(428,'PRECONDITION_REQUIRED','Supply the reviewed revision');
			const token=/^"([A-Za-z0-9_-]{43})"$/.exec(header)?.[1];
			if (!token) throw new Function7Error(412,'PRECONDITION_FAILED','Review the current official scoring outcomes');
			if (!Array.isArray(body.noAwardStudents)) return invalid('Supply the reviewed no-award students');
			const noAwards = body.noAwardStudents.map(text);
			if (new Set(noAwards).size !== noAwards.length) return invalid('Student identifiers must be unique');
			ok(res,await closure.confirm(actor,activityParam(req.params.activityId),token,noAwards));
		}),badFunction7Json);
	}
	router.all('/non-activity-scores/faculties',access.method(['GET']),...guard,function7Handler(async (_req,res,actor)=>{
		ok(res,await service.faculties(actor));
	}));
	router.all('/non-activity-scores/semesters',access.method(['GET']),...guard,function7Handler(async (req,res,actor)=>{
		const facultyId=text(req.query.facultyId);
		if (!NON_ACTIVITY_UPLOAD_FIELDS.facultyId(facultyId)) return invalid();
		const year=req.query.academicYear === undefined ? undefined : text(req.query.academicYear);
		ok(res,await service.semesters(actor,facultyId,year));
	}));
	router.all(base+'/options',access.method(['GET']),...guard,function7Handler(async (req,res,actor)=>{
		const selected=await queryScope(service,actor,req);
		const options=await service.listOptions(actor,selected,baseLane(req.query.kind));
		ok(res,{ ...options,...(closure && selected.kind === 'activity' && { activityFinalizationAvailable:true }) });
	}));
	router.all(base+'/records',access.method(['GET']),...guard,function7Handler(async (req,res,actor)=>{
		const {page,limit}=pagination(req);
		ok(res,await service.records(actor,await queryScope(service,actor,req),page,limit,
			req.query.studentNumber === undefined ? undefined : text(req.query.studentNumber),baseLane(req.query.kind)));
	}));
	router.get(base+'/assessment-context',...guard,function7Handler(async (req,res,actor)=>{
		const selected = await queryScope(service,actor,req);
		if (selected.kind !== 'faculty' || req.query.kind !== 'non_activity') return invalid('Choose a non-activity scope');
		ok(res,await service.readAssessment({ ...selected,actor,studentId:text(req.query.studentNumber) }));
	}));
	router.all(base+'/assessment-context',access.method(['POST']),...guard,access.json(['POST']),parse,
		function7Handler(async (req,res,actor)=>{
			const body=fields(req.body,['scope','studentNumber','facts','reason','expectedVerifiedAt']);
			if (fields(body.scope,['kind','facultyId','semesterId']).kind !== 'non_activity') return invalid('Choose a non-activity scope');
			const selected=await scope(service,actor,body.scope);
			if (selected.kind !== 'faculty') return invalid('Choose a non-activity scope');
			const { discipline, disability, suspended, expelled, handbookStatus }=fields(body.facts,
				['discipline','disability','suspended','expelled','handbookStatus']);
			if ((discipline !== 'none' && discipline !== 'reprimand' && discipline !== 'warning') ||
				typeof disability !== 'boolean' || typeof suspended !== 'boolean' || typeof expelled !== 'boolean' ||
				!isHandbookAssessmentStatus(handbookStatus)) return invalid();
			ok(res,await service.publishAssessment({ actor, facultyId:selected.facultyId, semesterId:selected.semesterId,
				studentId:text(body.studentNumber), reason:text(body.reason),
				expectedVerifiedAt:body.expectedVerifiedAt === null ? null : text(body.expectedVerifiedAt),
				facts:{ discipline, disability, suspended, expelled, handbookStatus } },req.get('Idempotency-Key')));
		}),badFunction7Json);
	router.all(base+'/previews',access.method(['POST']),...guard,parse,function7Handler(async (req,res,actor)=>{
		let selection:Awaited<ReturnType<typeof scope>>;
		let rows:unknown[];
		let lane:ReturnType<typeof baseLane>;
		if (req.is('multipart/form-data')) {
			const upload=await readImportUpload(req,evidenceUploadLimits.maxBytes,
				{ ...NON_ACTIVITY_UPLOAD_FIELDS,kind:value=>['non_activity','additional_award','base_activity','semester_base'].includes(value),
					activityId:value=>value.length>0 && value.length<=200 },['kind']);
			if (upload.kind === 'invalid') return invalid(upload.message);
			if (upload.kind === 'unsupported') {
				const tooLarge=upload.message === 'The file is too large';
				throw new Function7Error(tooLarge ? 413 : 400,tooLarge ? 'FILE_TOO_LARGE' : 'UNSUPPORTED_FILE',upload.message);
			}
			selection=await scope(service,actor,upload.upload.metadata);
			lane=baseLane(upload.upload.metadata?.kind);
			rows=await parseEvidenceUpload(upload.upload.fileName,upload.upload.buffer);
		} else if (req.is('application/json')) {
			const body=fields(req.body,['scope','rows']);
			if (!Array.isArray(body.rows)) return invalid('Supply reviewed input rows');
			selection=await scope(service,actor,body.scope);
			lane=baseLane((body.scope as { kind?:unknown }).kind);
			rows=body.rows;
		} else {
			throw new Function7Error(415,'UNSUPPORTED_MEDIA_TYPE','Send JSON or an evidence file');
		}
		const data=await service.create(actor,selection,rows,lane);
		res.set('ETag',tag(data.previewId,data.revision));
		res.set('Location','/api/v1/manager'+base+'/previews/'+data.previewId);
		ok(res,data,201);
	}),badFunction7Json);
	router.all(draft,access.method(['GET','PATCH','DELETE']),...guard,access.json(['PATCH']),parse,
		function7Handler(async (req,res,actor)=>{
			const id=previewParam(req);
			if (req.method === 'DELETE') {
				await service.cancel(actor,id,revision(req,id));
				res.status(204).end();
				return;
			}
			let data;
			if (req.method === 'PATCH') {
				const rev=revision(req,id);
				const body=fields(req.body,['edits','excludedRowIds']);
				const excluded=new Set(body.excludedRowIds === undefined ? [] : ids(body.excludedRowIds));
				const edits=new Map<string,unknown>();
				if (body.edits !== undefined) {
					if (!Array.isArray(body.edits) || !body.edits.length || body.edits.length > evidenceUploadLimits.maxRows) return invalid();
					for (const item of body.edits) {
						const input=fields(item,['rowId','replacement']);
						const rowId=text(input.rowId);
						if (edits.has(rowId) || excluded.has(rowId) || !input.replacement) return invalid('Choose one action per row');
						edits.set(rowId,input.replacement);
					}
				}
				if (!edits.size && !excluded.size) return invalid('Supply an edit or exclusion');
				data=await service.repair(actor,id,rev,edits,excluded);
			} else data=await service.get(actor,id);
			res.set('ETag',tag(data.previewId,data.revision));
			ok(res,data);
		}),badFunction7Json);
	router.all(draft+'/confirm',access.method(['POST']),...guard,access.json(['POST']),parse,
		function7Handler(async (req,res,actor)=>{
			const id=previewParam(req), rev=revision(req,id), key=text(req.get('Idempotency-Key'));
			const body=fields(req.body,['confirmedRowIds','acknowledgeCorrectionsAndRevocations']);
			const selected=ids(body.confirmedRowIds);
			if (!selected.length || (body.acknowledgeCorrectionsAndRevocations !== undefined &&
				typeof body.acknowledgeCorrectionsAndRevocations !== 'boolean')) return invalid('Select the rows and acknowledge changes');
			ok(res,await service.confirm(actor,id,rev,key,selected,body.acknowledgeCorrectionsAndRevocations===true));
		}),badFunction7Json);
	return router;
}
