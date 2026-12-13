import { http, HttpResponse } from "msw";
import { mockAdditionalAwardScope } from "@/mocks/handlers/function7-attendance-lists";
import { withAuth, type AuthContext } from "@/mocks/handlers/guards";
import { boundedMockWorkbook } from "@/mocks/handlers/function7-attendance-upload";
import { mockPage } from "@/mocks/handlers/function7-attendance";
import { parseCsv } from "@/mocks/utils/csv";
import { fail, ok } from "@/mocks/utils/envelope";
import { apiUrl, permissionsOf } from "@/mocks/utils/shape";
import type { EvidenceGroup, EvidenceInput, EvidenceReceipt, EvidenceRecord, EvidenceReview, EvidenceScope } from
  "@/features/non-activity-scores/non-activity-score-api";

const root="/manager/training-score-evidence";
const cache={ "Cache-Control":"no-store" };
const problem=(status:number,code:string)=>fail(status,code,code,undefined,cache);
const guard=(handler:Parameters<typeof withAuth>[0])=>withAuth((info,ctx)=>permissionsOf(ctx.db,ctx.user).includes("score.submit")
  ? handler(info,ctx) : problem(403,"FORBIDDEN"),{ requireRole:"manager" });
const rule=(ruleKey:string,label:string,fixedPoints:number|null,maximumPoints:number|null=null)=>({
  ruleKey,label,fixedPoints,minimumPoints:maximumPoints===null?null:0,maximumPoints,
});
const fixture=(groupKey:string,sectionKey:string,identity:EvidenceGroup["identity"],rules:EvidenceGroup["rules"],
  allowedPoints:number[]=[]):EvidenceGroup=>({
  groupKey,sectionKey,category:Number(sectionKey[0]),identity,rules,allowedPoints,allowedStatuses:[],
  awardEffect:"contribution",requiresOccurrenceRef:identity==="occurrence",
});
const groups:EvidenceGroup[]=[
  fixture("4.1.blood","4.1","occurrence",[rule("4.1.blood","Blood donation",5)]),
  fixture("1.1.violation","1.1","occurrence",[rule("1.1.violation","Academic violation",-10)]),
  fixture("gpa","1.2","semester_assessment",[
    rule("1.2.gpa-pass","Pass",5),rule("1.2.gpa-good","Good",7),rule("1.2.gpa-excellent","Excellent",10),
  ],[0,5,7,10]),
  fixture("gpa-improvement","1.2","semester_assessment",[2,4,6,8,10].map((points,index)=>
    rule("1.2.improvement-"+index,"Improvement",points)),[0,2,4,6,8,10]),
  fixture("2.4.survey","2.4","semester_assessment",[rule("2.4.survey","Reviewed survey",null,10)]),
  { ...fixture("orientation","2.5","semester_assessment",[]),awardEffect:"context",
    allowedStatuses:["completed","mandatory_not_completed","unknown"] },
];
const activityGroups:EvidenceGroup[]=[
  { ...fixture("1.3.2.contestant","1.3.2","activity_group",[
    rule("1.3.2.first","First prize",10),rule("1.3.2.second","Second prize",9),
  ]), awardEffect:"replacement" },
  fixture("1.3.2.organizing-role","1.3.2","activity_group",[
    rule("1.3.2.organizer","Organizer",10),rule("1.3.2.collaborator","Collaborator",5),
  ]),
  fixture("1.3.1.prize","1.3.1","activity_group",[rule("1.3.1.first","Research first prize",10)]),
];
const viewGroups=(scope:EvidenceScope)=>scope.kind==="additional_award"?activityGroups:groups;
const scopeKey=(scope:EvidenceScope)=>scope.kind==="additional_award"?scope.activityId:scope.semesterId;
type View=EvidenceReview["data"];
type Row=Omit<View["items"][number],"occurrenceCode"> & { occurrenceCode?:string };
type Draft={ actor:string; view:View; rows:EvidenceInput[]; excluded:Set<string> };
type Lookup=(actor:string,facultyId:string|null,semesterId?:string|null)=>Response|undefined;
const previews=new Map<string,Draft>();
const records=new Map<string,EvidenceRecord>();
const receipts=new Map<string,{ fingerprint:string; receipt:EvidenceReceipt }>();
function reference(scope:EvidenceScope,input:EvidenceInput) {
  if (scope.kind==="additional_award") return null;
  const current=[...records.values()].find(row=>row.recordId===input.recordId);
  return current?.occurrenceRef ?? input.occurrenceRef ?? (input.sourceReference
    ? "mock-achievement:"+input.sourceReference.normalize("NFKC").trim().replace(/\s+/gu," ").toLowerCase() : null);
}
const key=(scope:EvidenceScope,input:EvidenceInput)=>JSON.stringify(
  [scope.kind,scopeKey(scope),input.studentNumber,input.groupKey,reference(scope,input)]);
function code(scope:EvidenceScope,input:EvidenceInput) {
  const ref=reference(scope,input);
  if (ref && !ref.startsWith("mock-achievement:")) return ref;
  const suffix=Array.from(key(scope,input)).reduce((hash,char)=>Math.imul(hash^char.charCodeAt(0),16777619)>>>0,2166136261);
  return `NONACT-${scopeKey(scope)}-${input.groupKey?.toUpperCase().replace(/[^A-Z0-9]+/g,"-")}-${suffix.toString(16).padStart(12,"0").toUpperCase()}`;
}
const tag=(draft:Draft)=>'"'+draft.view.previewId+':'+draft.view.revision+'"';
const result=(draft:Draft,status=200)=>ok(draft.view,status,{ ...cache,ETag:tag(draft),
  ...(status===201 && { Location:"/api/v1"+root+"/previews/"+draft.view.previewId }) });
const checked=(request:Request,draft:Draft)=>!request.headers.has("If-Match") ? problem(428,"PRECONDITION_REQUIRED")
  : request.headers.get("If-Match")!==tag(draft) ? problem(412,"PRECONDITION_FAILED") : undefined;

async function importRows(file:File) {
  if (file.size>2*1024*1024 || !file.size) return null;
  try {
    let table: string[][] | null = null;
    if (file.name.toLowerCase().endsWith(".csv")) table=parseCsv(await file.text());
    if (file.name.toLowerCase().endsWith(".xlsx")) {
      const bytes=await file.arrayBuffer();
      if (!boundedMockWorkbook(bytes)) return null;
      const { readSheet }=await import("read-excel-file/universal");
      table=(await readSheet(new Uint8Array(bytes))).map(row=>row.map(cell=>String(cell??"").trim()));
    }
    if (!table?.length) return null;
    const [header,...rows]=table;
    const names=header.map(cell=>cell.trim().toLowerCase());
    if (new Set(names).size!==names.length || !["studentnumber","groupkey"].every(name=>names.includes(name))) return null;
    return rows.filter(row=>row.some(Boolean)).map(cells=>{
      const values=Object.fromEntries(names.map((name,index)=>[name,cells[index]??""]));
      const number=(cell:string)=>/^-?\d+$/.test(cell)?Number(cell):NaN;
      const value=values.kind==="rule" ? { kind:"rule",ruleKey:values.rulekey,...(values.points && { points:number(values.points) }) }
        : values.kind==="points" ? { kind:"points",points:number(values.points) }
          : values.kind==="status" ? { kind:"status",status:values.status } : values.kind==="unknown" ? { kind:"unknown" } : undefined;
      return { studentNumber:values.studentnumber,groupKey:values.groupkey,action:values.action||"record",
        occurrenceRef:values.occurrenceref||values.occurrence_ref||undefined,
        sourceReference:values.sourcereference||values.source_reference||undefined,recordId:values.recordid||undefined,
        expectedRevision:values.expectedrevision ? number(values.expectedrevision):undefined,reason:values.reason||undefined,value } as EvidenceInput;
    });
  } catch { return null; }
}

function effect(input:EvidenceInput,group:EvidenceGroup):{ value?:EvidenceInput["value"]; points:string|null }|undefined {
  if (input.action==="revoke") return { points:null };
  const value=input.value;
  if (value?.kind==="unknown" && group.identity==="semester_assessment") return { value,points:null };
  if (value?.kind==="status" && group.allowedStatuses.includes(value.status)) return { value,points:null };
  if (value?.kind==="points" && group.allowedPoints.includes(value.points)) {
    const rule=group.rules.find(rule=>rule.fixedPoints===value.points);
    return { value:rule ? { kind:"rule",ruleKey:rule.ruleKey,points:value.points } : value,points:String(value.points) };
  }
  if (value?.kind==="rule") {
    const rule=group.rules.find(rule=>rule.ruleKey===value.ruleKey);
    const points=value.points??rule?.fixedPoints;
    if (rule && points!==null && points!==undefined && Number.isSafeInteger(points) &&
      (rule.fixedPoints===points || rule.fixedPoints===null && points>=0 && points<=(rule.maximumPoints??-1))) {
      return { value:{ kind:"rule",ruleKey:rule.ruleKey,points },points:String(points) };
    }
  }
}

// The mock's repeatable rules belong to distinct sections. It has no trusted cross-section identity provider.
function occurrenceConflicts(scope: EvidenceScope, rows: readonly Row[]) {
  if (scope.kind==="additional_award") return new Set<EvidenceInput>();
  const inputs=rows.flatMap(row=>row.input&&reference(scope,row.input)?[row.input]:[]);
  const changed=new Set(inputs.map(input=>key(scope,input)));
  const candidates=inputs.filter(input=>input.action!=="revoke");
  const same=(a:EvidenceInput,b:EvidenceInput)=>a.studentNumber===b.studentNumber&&reference(scope,a)===reference(scope,b);
  return new Set(candidates.filter(candidate=>candidates.some(other=>other!==candidate&&same(candidate,other))||
    [...records].some(([identity,record])=>JSON.parse(identity)[0]===scope.kind&&!changed.has(identity)&&record.state==="confirmed"&&
      candidate.studentNumber===record.studentNumber&&reference(scope,candidate)===record.occurrenceRef)));
}

export function policyEvidenceHandlers(scopeError:Lookup, member:(semester:string,student:string,faculty:string)=>boolean) {
  function refresh(draft:Draft) {
    const scope=draft.view.scope as EvidenceScope;
    const duplicates=new Map<string,Row[]>();
    draft.view.items=draft.rows.map((input,index)=>{
      const row:Row={ rowId:String(index+1),inputRows:[index+1],disposition:"ready",proposedPoints:null,deltaPoints:null,issues:[] };
      const error=(code:string,disposition:Row["disposition"]="invalid")=>({ ...row,disposition,issues:[{ code,message:code }] });
      if (draft.excluded.has(row.rowId)) return { ...row,input,disposition:"excluded" };
      if (!input || typeof input.studentNumber!=="string" || typeof input.groupKey!=="string" ||
        !["record","correct","revoke"].includes(input.action)) return error("INVALID_INPUT");
      const group=viewGroups(scope).find(group=>group.groupKey===input.groupKey);
      const next=group&&effect(input,group);
      if (scope.kind==="non_activity" && input.action==="record" && group?.identity==="occurrence" &&
        (!reference(scope,input) || input.sourceReference && !input.reason?.trim())) {
        return { ...error("VERIFIED_SOURCE_REQUIRED"),input };
      }
      // Invalid raw input is left out of the wire row shape.
      if (!group || !next || (scope.kind==="additional_award"
        ? !!input.occurrenceRef && input.occurrenceRef!==scope.activityId : group.requiresOccurrenceRef!==!!reference(scope,input))) return error("INVALID_POLICY_VALUE");
      row.input=input;
      if (scope.kind==="non_activity") row.occurrenceCode=code(scope,input);
      if (scope.kind==="additional_award" && !input.reason?.trim()) return error("INVALID_ACTIVITY_AWARD");
      if (scope.kind==="non_activity" && !member(scope.semesterId,input.studentNumber,scope.facultyId)) return error("FACULTY_EVIDENCE_UNAVAILABLE");
      const id=key(scope,input), before=records.get(id);
      if (before) row.before=before;
      if (input.action!=="record" && (!before || before.recordId!==input.recordId ||
        before.revision!==input.expectedRevision || !input.reason?.trim())) return error("STALE_EVIDENCE","conflict");
      row.proposedValue=next.value;
      row.proposedPoints=next.points;
      row.deltaPoints=String(Number(next.points)-Number(before?.rawPoints??0));
      const same=before && before.rawPoints===next.points && JSON.stringify(before.value)===JSON.stringify(next.value);
      if (input.action==="record" && before && !same) return error("EXISTING_EVIDENCE","conflict");
      if (before && same) row.disposition="unchanged";
      duplicates.set(id,[...(duplicates.get(id)??[]),row]);
      return row;
    });
    for (const rows of duplicates.values()) {
      if (rows.length<2) continue;
      const fingerprint=(row:Row)=>JSON.stringify([row.input?.action,row.proposedValue,row.input?.reason]);
      if (rows.some(row=>fingerprint(row)!==fingerprint(rows[0]))) {
        for (const row of rows) { row.disposition="conflict";row.issues=[{ code:"CONFLICTING_EVIDENCE",message:"Conflicting inputs" }]; }
      } else {
        rows[0].inputRows=rows.flatMap(row=>row.inputRows);
        for (const row of rows.slice(1)) { row.disposition="duplicate";row.issues=[{ code:"DUPLICATE_EVIDENCE",message:"Duplicate input" }]; }
      }
    }
    const conflicts=occurrenceConflicts(scope,draft.view.items.filter(row=>["ready","unchanged"].includes(row.disposition)));
    for (const row of draft.view.items) if (row.input && conflicts.has(row.input)) {
      row.disposition="conflict";row.issues=[{code:"CONFLICTING_EVIDENCE",message:"Overlapping occurrence claims"}];
    }
  }
  const authorize=(ctx:AuthContext,scope:EvidenceScope)=>{
    if (scope.kind==="additional_award") {
      const award=mockAdditionalAwardScope(ctx,scope.activityId);
      return "status" in award ? problem(award.status!,award.code!) : undefined;
    }
    return scope.kind==="non_activity"
      ? scopeError(ctx.user.id,scope.facultyId,scope.semesterId) ?? (scope.semesterId==="20251"?problem(503,"SCORING_CONFIGURATION_REQUIRED"):undefined)
      : problem(400,"VALIDATION_FAILED");
  };
  const semester=(ctx:AuthContext,scope:EvidenceScope)=>scope.kind==="non_activity" ? scope.semesterId
    : mockAdditionalAwardScope(ctx,scope.activityId).semesterId;
  const selection=(request:Request)=>Object.fromEntries(new URL(request.url).searchParams) as EvidenceScope;
  const access=(ctx:AuthContext,id:string)=>{
    const draft=previews.get(id);
    if (!draft || draft.actor!==ctx.user.id) return problem(404,"NOT_FOUND");
    const denied=authorize(ctx,draft.view.scope as EvidenceScope);
    if (denied) return denied;
    if (draft.view.status==="open" && Date.parse(draft.view.expiresAt)<=Date.now()) draft.view.status="expired";
    return draft;
  };
  return [
    http.get(apiUrl(root+"/options"),guard(({ request },ctx)=>{
      const scope=selection(request), denied=authorize(ctx,scope);
      return denied??ok({ policyKey:"hcmus-1028-2020-v1",interpretationRevision:scope.kind==="additional_award"?"function7-v2.2":"function7-v2.1",semesterId:semester(ctx,scope),groups:viewGroups(scope) },200,cache);
    })),
    http.get(apiUrl(root+"/records"),guard(({ request },ctx)=>{
      const scope=selection(request),denied=authorize(ctx,scope);
      const student=new URL(request.url).searchParams.get("studentNumber");
      return denied??ok(mockPage([...records].filter(([id,record])=>JSON.parse(id)[0]===scope.kind && JSON.parse(id)[1]===scopeKey(scope) &&
        (!student||student===record.studentNumber) && (scope.kind==="additional_award" || member(scope.semesterId,record.studentNumber,scope.facultyId)))
        .map(([,record])=>record),request),200,cache);
    })),
    http.post(apiUrl(root+"/previews"),guard(async ({ request },ctx)=>{
      let scope:EvidenceScope, rows:EvidenceInput[]|null;
      if (request.headers.get("content-type")?.includes("multipart/form-data")) {
        const form=await request.formData(), file=form.get("file");
        if (!file||typeof file==="string"||[...form.keys()].length!==(form.get("kind")==="additional_award"?3:4)) return problem(400,"VALIDATION_FAILED");
        scope=Object.fromEntries(form) as unknown as EvidenceScope;
        const denied=authorize(ctx,scope);
        if (denied) return denied;
        if (file.size>2*1024*1024) return problem(413,"FILE_TOO_LARGE");
        rows=await importRows(file);
        if (!rows) return problem(400,"UNSUPPORTED_FILE");
      } else {
        const body=await request.json() as { scope:EvidenceScope;rows:EvidenceInput[] };
        if (!body?.scope) return problem(400,"VALIDATION_FAILED");
        scope=body.scope; rows=body.rows;
      }
      const denied=authorize(ctx,scope);
      if (denied||!Array.isArray(rows)||!rows.length||rows.length>5000) return denied??problem(400,"VALIDATION_FAILED");
      const previewId=crypto.randomUUID();
      const draft:Draft={ actor:ctx.user.id,rows,excluded:new Set(),view:{ previewId,
        scope:scope.kind==="additional_award"?{ kind:scope.kind,activityId:scope.activityId }
          : { kind:scope.kind,facultyId:scope.facultyId,semesterId:scope.semesterId },policyKey:"hcmus-1028-2020-v1",
        interpretationRevision:scope.kind==="additional_award"?"function7-v2.2":"function7-v2.1",revision:1,status:"open",expiresAt:new Date(Date.now()+1800000).toISOString(),items:[] } };
      refresh(draft);previews.set(previewId,draft);return result(draft,201);
    })),
    http.get(apiUrl(root+"/previews/:id"),guard(({ params },ctx)=>{
      const draft=access(ctx,String(params.id));return draft instanceof Response?draft:result(draft);
    })),
    http.patch(apiUrl(root+"/previews/:id"),guard(async ({ params,request },ctx)=>{
      const draft=access(ctx,String(params.id));
      if (draft instanceof Response) return draft;
      const mismatch=checked(request,draft);
      if (mismatch||draft.view.status!=="open") return mismatch??problem(409,"EVIDENCE_CONFLICT");
      const body=await request.json() as { edits?:{rowId:string;replacement:EvidenceInput}[];excludedRowIds?:string[] };
      const known=new Set(draft.view.items.map(row=>row.rowId));
      const affected=[...(body.edits??[]).map(item=>item.rowId),...(body.excludedRowIds??[])];
      if (!affected.length||new Set(affected).size!==affected.length||affected.some(id=>!known.has(id))) return problem(400,"VALIDATION_FAILED");
      for (const edit of body.edits??[]) { draft.rows[Number(edit.rowId)-1]=edit.replacement;draft.excluded.delete(edit.rowId); }
      for (const id of body.excludedRowIds??[]) draft.excluded.add(id);
      ++draft.view.revision;refresh(draft);return result(draft);
    })),
    http.delete(apiUrl(root+"/previews/:id"),guard(({ params,request },ctx)=>{
      const draft=access(ctx,String(params.id));
      if (draft instanceof Response) return draft;
      const mismatch=checked(request,draft);
      if (mismatch||draft.view.status!=="open") return mismatch??problem(409,"EVIDENCE_CONFLICT");
      draft.view.status="cancelled";++draft.view.revision;
      return new HttpResponse(null,{ status:204,headers:cache });
    })),
    http.post(apiUrl(root+"/previews/:id/confirm"),guard(async ({ params,request },ctx)=>{
      const draft=access(ctx,String(params.id));
      if (draft instanceof Response) return draft;
      const keyHeader=request.headers.get("Idempotency-Key");
      if (!keyHeader) return problem(400,"VALIDATION_FAILED");
      const body=await request.json() as { confirmedRowIds:string[];acknowledgeCorrectionsAndRevocations?:boolean };
      if (!Array.isArray(body.confirmedRowIds)||!body.confirmedRowIds.length||new Set(body.confirmedRowIds).size!==body.confirmedRowIds.length)
        return problem(400,"VALIDATION_FAILED");
      const receiptKey=JSON.stringify([ctx.user.id,keyHeader]);
      const fingerprint=JSON.stringify([draft.view.previewId,request.headers.get("If-Match"),[...body.confirmedRowIds].sort(),
        body.acknowledgeCorrectionsAndRevocations===true]);
      const earlier=receipts.get(receiptKey);
      const scope=draft.view.scope as EvidenceScope;
      const selected=draft.view.items.filter(row=>body.confirmedRowIds.includes(row.rowId));
      if (scope.kind==="non_activity" && selected.some(row=>row.input&&!member(scope.semesterId,row.input.studentNumber,scope.facultyId))) return problem(403,"FORBIDDEN");
      if (earlier) return earlier.fingerprint===fingerprint?ok(earlier.receipt,200,cache):problem(409,"EVIDENCE_CONFLICT");
      const mismatch=checked(request,draft);
      if (mismatch||draft.view.status!=="open") return mismatch??problem(409,"EVIDENCE_CONFLICT");
      if (selected.length!==body.confirmedRowIds.length||selected.some(row=>!["ready","unchanged"].includes(row.disposition)||
        row.input?.action!=="record"&&!body.acknowledgeCorrectionsAndRevocations)) return problem(422,"INVALID_EVIDENCE_REVIEW");
      if (occurrenceConflicts(scope,selected).size ||
        selected.some(row=>records.get(key(scope,row.input!))?.revision!==row.before?.revision)) return problem(409,"EVIDENCE_CONFLICT");
      const items:EvidenceReceipt["items"]=selected.map(row=>{
        const input=row.input!, previous=row.before;
        if (row.disposition==="unchanged"&&previous) return { rowId:row.rowId,disposition:"unchanged",record:previous };
        const state=input.action==="revoke"?"revoked":row.proposedValue?.kind==="unknown"||
          (row.proposedValue?.kind==="status"&&row.proposedValue.status==="unknown")?"unknown":"confirmed";
        const record:EvidenceRecord={ recordId:previous?.recordId??crypto.randomUUID(),revision:(previous?.revision??0)+1,
          studentNumber:input.studentNumber,groupKey:input.groupKey!,occurrenceRef:reference(scope,input),occurrenceCode:row.occurrenceCode,
          state,value:row.proposedValue,rawPoints:row.proposedPoints };
        records.set(key(scope,input),record);
        return { rowId:row.rowId,disposition:state==="revoked"?"revoked":input.action==="correct"?"corrected":"recorded",record };
      });
      const receipt={ previewId:draft.view.previewId,items };
      receipts.set(receiptKey,{ fingerprint,receipt });draft.view.status="confirmed";
      return ok(receipt,200,cache);
    })),
  ];
}
