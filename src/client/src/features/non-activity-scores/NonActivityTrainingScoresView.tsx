"use client";

import { CriterionSelect, type CriterionOption } from "../participation-shared/CriterionSelect";
import { criterionOption, criterionText } from "../participation-shared/criterion-options";
import { useRef, useState, type ReactNode } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { LoadingState } from "@/components/ui/LoadingState";
import { Select, type SelectOption } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { participationLocale } from "@/features/participation-shared/locale";
import { useAsyncResource, type Resource } from "@/hooks/useAsyncResource";
import { isApiError } from "@/libs/api-client";
import { evidenceMessages } from "./messages";
import { ActivityScoreFinalization } from "./ActivityScoreFinalization";
import { AssessmentContextFields, assessmentCopy, completeAssessment, type AssessmentFacts } from "./AssessmentContextFields";
import { nonActivityScoreApi as api, type EvidenceGroup, type EvidenceInput, type EvidenceReceipt,
  type EvidenceRecord, type EvidenceReview, type ManagerEvidenceScope,
  type ProofBinding, type AssessmentContext, type Scope } from "./non-activity-score-api";
import { toInput, type Entry } from "./evidence-entry";

type Copy = (typeof evidenceMessages)[keyof typeof evidenceMessages];
type Row = EvidenceReview["data"]["items"][number];
const emptyEntry: Entry = { studentNumber:"",groupKey:"",sourceReference:"",choice:"",points:"",status:"",action:"record",reason:"" };
const selectable = (row: Row) => row.disposition === "ready" || row.disposition === "unchanged";

function message(code: string, m: Copy) {
  const messages: Record<string,string> = {
    EVIDENCE_SCOPE_UNAVAILABLE:m.activityAuthority, INVALID_STATE:m.activityOfficial, INVALID_ACTIVITY_AWARD:m.activityEligibility,
    FACULTY_EVIDENCE_UNAVAILABLE:m.authority, SCORING_CONFIGURATION_REQUIRED:m.configuration, EVIDENCE_WRITER_UNAVAILABLE:m.writer,
    FORBIDDEN:m.denied, PRECONDITION_FAILED:m.stale, EVIDENCE_CONFLICT:m.conflict, CONFLICTING_EVIDENCE:m.conflict,
    EXISTING_EVIDENCE:m.conflict, STALE_EVIDENCE:m.stale, INVALID_INPUT:m.validation, INVALID_POLICY_VALUE:m.validation,
    VALIDATION_FAILED:m.validation, INVALID_EVIDENCE_REVIEW:m.validation, UNSUPPORTED_FILE:m.unsupported,
    POLICY_REVIEW:m.prerequisite,DUPLICATE_EVIDENCE:m.duplicateIssue,
    VERIFIED_SOURCE_REQUIRED:m.sourceRequired,
    STRUCTURED_PROOF_REQUIRED:m.sourceRequired, INVALID_POLICY_PROOF:m.validation, ENTITLEMENT_REVIEW_REQUIRED:m.held,
    POLICY_PROOF_UNAVAILABLE:m.held, POLICY_PROOF_INELIGIBLE:m.deniedFacts, POLICY_PROOF_NOT_APPLICABLE:m.notApplicable,
  };
  return messages[code] ?? m.error;
}
const errorMessage = (error: unknown, m: Copy) => isApiError(error)
  ? message(typeof error.body.code === "string" ? error.body.code : error.code,m) : m.error;
const fromInput = (input?: EvidenceInput, occurrenceCode?: string): Entry => {
  const value=input?.value;
  const proof=input?.policyProof;
  return input ? { ...emptyEntry,...input,groupKey:input.groupKey ?? "",occurrenceCode,reason:input.reason ?? "",
    choice:proof ? "rule:"+proof.ruleKey : value?.kind === "rule" ? "rule:"+value.ruleKey : value?.kind ?? "",
    points:value?.kind === "measurement" ? String(value.measurement)
      : value && "points" in value && value.points !== undefined ? String(value.points) : "",
    status:value?.kind === "status" ? value.status : "",
    ...(proof && { sourceReference:proof.source.evidenceId,sourceRevision:proof.source.revision,
      proofOccurrence:proof.unit.kind === "occurrence" ? proof.unit.occurrenceRef : undefined,
      achievement:proof.achievementRef,occurredOn:proof.occurredAt?.slice(0,10),eligible:String(proof.eligible ?? ""),
      facts:Object.fromEntries(Object.entries(proof.facts).map(([key,fact])=>[key,
        fact.status === "verified" ? String(fact.value) : fact.status])) }),
  } : { ...emptyEntry };
};

function ResourceView<T>({ resource, m, children }: { resource:Resource<T>;m:Copy;children:(data:T)=>ReactNode }) {
  if (resource.status === "loading") return <LoadingState label={m.loading}/>;
  if (resource.status !== "success" || !resource.data) {
    return <ErrorState title={errorMessage(resource.error,m)} onRetry={resource.retry} retryLabel={m.retry}/>;
  }
  return children(resource.data);
}

function Picker({ label,value,options,onChange,placeholder,disabled }: {
  label:string;value:string;options:SelectOption[];onChange:(value:string)=>void;placeholder:string;disabled?:boolean;
}) {
  return <FormField label={label} hideRequirementBadge><Select value={value} placeholder={placeholder} options={options}
    disabled={disabled} onChange={event=>onChange(event.target.value)}/></FormField>;
}

function EntryFields({ entry, groups, m, locale, set, disabled, binding, activityId, fixedIdentity }: {
  entry:Entry;groups:EvidenceGroup[];m:Copy;locale:"vi"|"en";set:(entry:Entry)=>void;disabled:boolean;
  binding?:ProofBinding;activityId?:string;fixedIdentity?:boolean;
}) {
  const group=groups.find(item=>item.groupKey===entry.groupKey);
  const rule=binding && group?.groupKey === "2.2" ? group.rules[0] : group?.rules.find(item=>"rule:"+item.ruleKey===entry.choice);
  const change=(patch:Partial<Entry>)=>set({ ...entry,...patch });
  const existing=entry.action!=="record";
  const required = binding && entry.action !== "revoke" ? [
    [m.student, entry.studentNumber], [m.group, entry.groupKey], [m.choice, rule?.ruleKey],
    [m.sourceReference, entry.sourceReference], [m.sourceRevision, entry.sourceRevision],
    [m.reason, entry.reason],
    ...(group?.occurrenceKind && !(activityId && group.occurrenceKind === "activity") ? [[m.occurrence, entry.proofOccurrence]] : []),
    ...(group?.occurrenceKind && !activityId ? [[m.occurrenceDate, entry.occurredOn]] : []),
    ...(group?.groupKey === "5.2" ? [[m.achievement, entry.achievement]] : []),
  ].filter(([, value]) => !value?.trim()).map(([label]) => label) : [];
  const candidateGroups=existing||fixedIdentity?groups.filter(item=>item.groupKey===entry.groupKey):groups;
  const encode=(groupKey:string,choice:string)=>JSON.stringify([groupKey,choice]);
  const choices:CriterionOption[]=candidateGroups.flatMap(item=>{
    const metadata={criterionCode:item.sectionKey,criterionDisplay:item.criterionDisplay,categoryDisplay:item.categoryDisplay,category:item.category};
    const rules=item.rules.map(config=>criterionOption(locale,encode(item.groupKey,"rule:"+config.ruleKey),{...metadata,display:config.display},config.label,config.ruleKey));
    if(binding) return item.groupKey==="2.2"?rules.slice(0,1):rules;
    const other=[
      ...(item.allowedPoints.length ? [{value:"points",label:m.points}] : []),
      ...(item.measurement ? [{value:"measurement",label:m.measurement}] : []),
      ...(item.allowedStatuses.length ? [{value:"status",label:m.status}] : []),
      ...(item.identity==="semester_assessment" && !item.allowedStatuses.length ? [{value:"unknown",label:m.unknown}] : []),
    ];
    return [...rules,...other.map(config=>criterionOption(locale,encode(item.groupKey,config.value),metadata,undefined,item.sectionKey,
      `${criterionText(locale,item.display,undefined,item.groupKey)} · ${config.label}`))];
  });
  function chooseCriterion(value:string) {
    if (!value) {
      if(existing||fixedIdentity)return;
      change({groupKey:"",choice:"",points:"",status:"",occurrenceRef:undefined,occurrenceCode:undefined,sourceReference:"",facts:{},eligible:undefined,sourceRevision:undefined,occurredOn:undefined,proofOccurrence:undefined,achievement:undefined});return;
    }
    if(!choices.some(option=>option.value===value))return;
    const [groupKey,choice]=JSON.parse(value) as [string,string];
    if(groupKey===entry.groupKey) {if(choice!==selectedChoice)change({choice,points:"",status:"",facts:{}});return;}
    change({groupKey,choice,points:"",status:"",occurrenceRef:undefined,occurrenceCode:undefined,sourceReference:"",facts:{},eligible:undefined,sourceRevision:undefined,occurredOn:undefined,proofOccurrence:undefined,achievement:undefined});
  }
  const selectedChoice=binding&&group?.groupKey==="2.2"&&group.rules[0]?"rule:"+group.rules[0].ruleKey:entry.choice;
  return <div className="grid gap-3 sm:grid-cols-2">
    {!!required.length && <p className="text-sm text-text-muted sm:col-span-2" role="status">
      {locale === "vi" ? "Cần nhập" : "Required fields"}: {required.join(", ")}
    </p>}
    <FormField label={m.student} hideRequirementBadge><TextInput value={entry.studentNumber} disabled={disabled||existing||fixedIdentity}
      onChange={event=>change({ studentNumber:event.target.value })}/></FormField>
    {entry.action==="revoke" ? <FormField label={m.group} hideRequirementBadge><TextInput readOnly value={criterionText(locale,group?.criterionDisplay??group?.display,undefined,entry.groupKey)}/></FormField> :
      <FormField label={m.group} required hideRequirementBadge className="sm:col-span-2">
        <CriterionSelect value={entry.groupKey&&selectedChoice?encode(entry.groupKey,selectedChoice):""}
          disabled={disabled||fixedIdentity} onValueChange={chooseCriterion}
          options={[{value:"",label:m.choose,disabled:existing||fixedIdentity},...choices]}/>
      </FormField>}
    {!binding && group?.identity==="occurrence" && !existing && !entry.occurrenceRef && <FormField label={m.sourceReference} hint={m.sourceHint} hideRequirementBadge>
      <TextInput value={entry.sourceReference} maxLength={200} disabled={disabled}
        onChange={event=>change({ sourceReference:event.target.value,occurrenceCode:undefined })}/></FormField>}
    {!binding && (entry.occurrenceCode || entry.occurrenceRef) && <FormField label={m.occurrence} hideRequirementBadge>
      <TextInput value={entry.occurrenceCode ?? entry.occurrenceRef} readOnly/></FormField>}
    {binding && group && entry.action!=="revoke" && <>
      <FormField label={m.sourceReference} hideRequirementBadge><TextInput value={entry.sourceReference} maxLength={200} disabled={disabled}
        onChange={event=>change({ sourceReference:event.target.value })}/></FormField>
      <FormField label={m.sourceRevision} hideRequirementBadge><TextInput value={entry.sourceRevision ?? ""} disabled={disabled}
        onChange={event=>change({ sourceRevision:event.target.value })}/></FormField>
      {group.occurrenceKind && <>
        <FormField label={m.occurrence} hideRequirementBadge><TextInput value={group.occurrenceKind === "activity" && activityId ? activityId : entry.proofOccurrence ?? ""}
          readOnly={existing || group.occurrenceKind === "activity" && !!activityId} disabled={disabled}
          onChange={event=>change({ proofOccurrence:event.target.value })}/></FormField>
        <FormField label={m.achievement} hideRequirementBadge
          hint={group.groupKey === "5.2" ? (locale === "vi" ? "Bắt buộc với tiêu chí 5.2: nhập mã minh chứng thành tích/giải thưởng." : "Required for criterion 5.2: enter an achievement or award evidence reference.") : undefined}>
          <TextInput value={entry.achievement ?? ""} maxLength={200} disabled={disabled}
          onChange={event=>change({ achievement:event.target.value })}/></FormField>
        {!activityId && <FormField label={m.occurrenceDate} hideRequirementBadge><TextInput type="date" value={entry.occurredOn ?? ""} disabled={disabled}
          onChange={event=>change({ occurredOn:event.target.value })}/></FormField>}
      </>}
      <Picker label={m.verification} value={entry.eligible ?? ""} options={[{ value:"true",label:m.verified },{ value:"false",label:m.deniedFacts }]}
        placeholder={m.unknown} disabled={disabled} onChange={eligible=>change({ eligible })}/>
      {rule?.proofFacts?.map(fact => {
        const setFact = (value:string) => change({ facts:{ ...entry.facts,[fact.id]:value } });
        const label = (m.factLabels as Record<string,string>)[fact.id.replaceAll(".","_")] ?? fact.id;
        if (fact.type === "boolean" || fact.type === "enum") {
          const prizeLabels: Record<string,string> = locale === "vi"
            ? { second: "Giải nhì", university: "Trường đại học" }
            : { second: "Second prize", university: "University" };
          const options = fact.type === "boolean" ? [{ value:"true",label:m.yes },{ value:"false",label:m.no }] :
            (fact.values ?? []).map(value=>({ value,label:prizeLabels[value] ?? value.replaceAll("_"," ") }));
          return <Picker key={fact.id} label={label} value={entry.facts?.[fact.id] ?? ""} options={options}
            placeholder={m.unknown} disabled={disabled} onChange={setFact}/>;
        }
        return <FormField key={fact.id} label={label} hint={m.emptyFact} hideRequirementBadge>
          <TextInput value={entry.facts?.[fact.id] ?? ""} inputMode={fact.type === "integer" ? "numeric" : "decimal"} disabled={disabled}
            onChange={event=>setFact(event.target.value)}/></FormField>;
      })}
    </>}
    {entry.action!=="revoke" && (entry.choice==="points" || !binding && rule?.fixedPoints===null) &&
      <FormField label={m.points} hint={entry.choice==="points" ? group?.allowedPoints.join(", ") : rule?.minimumPoints+"–"+rule?.maximumPoints}
        hideRequirementBadge><TextInput value={entry.points} inputMode="numeric" disabled={disabled}
          onChange={event=>change({ points:event.target.value })}/></FormField>}
    {entry.action!=="revoke" && entry.choice==="measurement" && group?.measurement &&
      <FormField label={m.measurement} hint={group.measurement.minimum+"–"+group.measurement.maximum} hideRequirementBadge>
        <TextInput value={entry.points} inputMode="decimal" disabled={disabled} onChange={event=>change({ points:event.target.value })}/>
      </FormField>}
    {entry.action!=="revoke" && entry.choice==="status" && <Picker label={m.status} value={entry.status} placeholder={m.choose}
      disabled={disabled} options={(group?.allowedStatuses ?? []).map(status=>({ value:status,label:m[status] }))}
      onChange={status=>change({ status:status as Entry["status"] })}/>}
    {(binding && entry.action !== "revoke" || existing || group?.identity === "activity_group" || group?.requiresVerificationBasis ||
      group?.identity === "occurrence" && !entry.occurrenceRef) &&
      <FormField label={existing ? m.reason : group?.identity === "occurrence" ? m.sourceVerification : m.attestation}
        hideRequirementBadge><TextInput value={entry.reason} disabled={disabled}
      onChange={event=>change({ reason:event.target.value })}/></FormField>}
  </div>;
}

export function NonActivityTrainingScoresView({ language, activityId, baseActivity, baseStudentNumber, onRecorded }: {
  language?:string;activityId?:string;baseActivity?:boolean;baseStudentNumber?:string;onRecorded?:()=>void;
}) {
  const locale=participationLocale(language), m=evidenceMessages[locale];
  const [facultyId,setFaculty]=useState(""), [semesterId,setSemester]=useState("");
  const [entry,setEntry]=useState<Entry>(emptyEntry), [batch,setBatch]=useState<EvidenceInput[]>([]);
  const [file,setFile]=useState<File>(), [preview,setPreview]=useState<EvidenceReview>();
  const [receipt,setReceipt]=useState<EvidenceReceipt>(), [selected,setSelected]=useState<string[]>([]);
  const [editor,setEditor]=useState<{ rowId?:string; entry:Entry }>();
  const [confirming,setConfirming]=useState(false), [ack,setAck]=useState(false), [pending,setPending]=useState(false);
  const [error,setError]=useState<{ failure: unknown } | { validation: true } | null>(null), [page,setPage]=useState(1);
  const locked=useRef(false), attempt=useRef<{ intent:string; key:string }|undefined>(undefined);
  const scope: ManagerEvidenceScope=activityId ? { kind:baseActivity ? "base_activity" : "additional_award",activityId } :
    { kind:"non_activity",facultyId,semesterId };
  const scoped=Boolean(activityId || facultyId&&semesterId);
  const faculties=useAsyncResource(api.faculties,[],!activityId);
  const semesters=useAsyncResource(()=>api.semesters(facultyId),[facultyId],Boolean(facultyId));
  const options=useAsyncResource(()=>api.options(scope),[activityId,facultyId,semesterId,scope.kind],scoped);
  const records=useAsyncResource(()=>api.records(scope,page),[activityId,facultyId,semesterId,scope.kind,page],scoped&&options.status==="success");
  const groups=options.data?.groups ?? [];
  const binding=options.data?.proof;
  const preset=baseActivity&&baseStudentNumber&&groups.length===1&&groups[0].rules.length===1 ? groups[0] : undefined;
  const effectiveEntry:Entry=preset?{...entry,studentNumber:baseStudentNumber!,groupKey:preset.groupKey,choice:"rule:"+preset.rules[0].ruleKey}:entry;
  const current=toInput(effectiveEntry,groups.find(group=>group.groupKey===effectiveEntry.groupKey),binding,activityId);
  const groupLabel=(key: string) => criterionText(locale,groups.find(group=>group.groupKey===key)?.display,undefined,key);
  const open=preview?.data.status==="open";
  const selectedRows=preview?.data.items.filter(row=>selected.includes(row.rowId)) ?? [];
  const needsAck=selectedRows.some(row=>row.input?.action!=="record");
  const fmt=(value:string|null|undefined)=>value===null||value===undefined?"—":locale==="vi"?value.replace(".",","):value;
  const run=async (work:()=>Promise<void>)=>{
    if (locked.current) return;
    locked.current=true; setPending(true); setError(null);
    try { await work(); } catch (failure) { setError({ failure }); }
    finally { locked.current=false; setPending(false); }
  };
  const accept=(next:EvidenceReview)=>{ setPreview(next);setSelected([]);setConfirming(false);setAck(false); };
  const begin=(body:{scope:ManagerEvidenceScope;rows:EvidenceInput[]}|FormData)=>run(async()=>{
    accept(await api.create(body));setReceipt(undefined);setEditor(undefined);setBatch([]);setEntry(emptyEntry);setFile(undefined);
  });
  const changeScope=(faculty:string,semester:string)=>{
    setFaculty(faculty);setSemester(semester);setPage(1);setPreview(undefined);setReceipt(undefined);
    setEntry(emptyEntry);setBatch([]);setFile(undefined);setError(null);
  };
  const editRecord=(record:EvidenceRecord,action:"correct"|"revoke")=>{
    setEditor({ entry:fromInput({ action,studentNumber:record.studentNumber,groupKey:record.groupKey,
      recordId:record.recordId,expectedRevision:record.revision,value:record.value,policyProof:record.policyProof },record.occurrenceCode ?? record.occurrenceRef ?? undefined) });
  };
  const saveEdit=()=>{
    if (!editor) return;
    const value=toInput(editor.entry,groups.find(group=>group.groupKey===editor.entry.groupKey),binding,activityId);
    if (!value) { setError({ validation: true });return; }
    if (!editor.rowId || !preview) { void begin({ scope,rows:[value] });return; }
    const rowId=editor.rowId;
    void run(async()=>{ accept(await api.repair(preview.data.previewId,preview.etag,{ edits:[{ rowId,replacement:value }] }));setEditor(undefined); });
  };
  const confirm=()=>preview && run(async()=>{
    const confirmedRowIds=[...selected].sort();
    const intent=JSON.stringify([preview.etag,confirmedRowIds,ack]);
    if (attempt.current?.intent!==intent) attempt.current={ intent,key:crypto.randomUUID() };
    const result=await api.confirm(preview.data.previewId,preview.etag,attempt.current.key,
      { confirmedRowIds,acknowledgeCorrectionsAndRevocations:ack });
    setReceipt(result);setPreview(undefined);setConfirming(false);setSelected([]);records.retry();onRecorded?.();
  });

  const feedback=error && <Alert variant="error">{"validation" in error ? m.validation : errorMessage(error.failure,m)}</Alert>;
  const Container = activityId ? "section" : "main";
  return <Container lang={locale} aria-label={activityId ? baseActivity ? m.activityBase : m.activityTitle : undefined} className={activityId ? "space-y-6" : "space-y-6 p-4 sm:p-6"}>
    {activityId ? <h2 className="text-xl font-semibold">{baseActivity ? m.activityBase : m.activityTitle}</h2> : <h1 className="text-2xl font-semibold">{m.title}</h1>}
    {activityId && !baseActivity && options.data?.activityFinalizationAvailable && !preview &&
      <ActivityScoreFinalization key={activityId} activityId={activityId} locale={locale} />}
    {!activityId && <div className="grid gap-3 sm:grid-cols-2">
      <ResourceView resource={faculties} m={m}>{data=>data.items.length ?
        <Picker label={m.faculty} value={facultyId} placeholder={m.choose} disabled={pending||!!preview}
          options={data.items.map(item=>({ value:item.facultyId,label:item.name }))}
          onChange={value=>changeScope(value,"")}/> : <EmptyState title={m.empty}/>}</ResourceView>
      {facultyId && <ResourceView resource={semesters} m={m}>{data=><Picker label={m.semester} value={semesterId}
        placeholder={m.choose} disabled={pending||!!preview} options={data.items.map(item=>({ value:item.semesterId,label:item.name+" · "+item.academicYear }))}
        onChange={value=>changeScope(facultyId,value)}/>}</ResourceView>}
    </div>}
    {!activityId && scoped && <AssessmentContextEditor key={`${facultyId}:${semesterId}`} locale={locale}
      scope={{ kind:"non_activity",facultyId,semesterId }} m={m} />}
    {!editor&&!confirming&&feedback}
    {receipt && <section aria-label={m.receipt} className="space-y-2">
      <Alert variant="success">{m.receipt}</Alert>
      <DataTable caption={m.receipt} rows={receipt.items} rowKey={item=>item.rowId} columns={[
        { key:"student",header:m.student,cell:item=>item.record.studentNumber },
        { key:"group",header:m.group,cell:item=>groupLabel(item.record.groupKey) },
        { key:"points",header:m.points,cell:item=>fmt(item.record.rawPoints) },
        { key:"result",header:m.status,cell:item=>m[item.disposition] },
      ]}/>
    </section>}
    {scoped && <ResourceView resource={options} m={m}>{()=> <>
      {!preview && <div className="grid items-start gap-4 lg:grid-cols-2">
        <section aria-label={m.manual} className="space-y-3 rounded-xl border border-divider bg-surface p-4">
          <h2 className="text-lg font-semibold">{m.manual}</h2>
          <EntryFields entry={effectiveEntry} groups={groups} m={m} locale={locale} set={setEntry} disabled={pending} binding={binding} activityId={activityId} fixedIdentity={!!preset}/>
          {batch.length>0 && <ul className="space-y-1">{batch.map((item,index)=><li key={index} className="flex items-center justify-between gap-2">
            <span>{item.studentNumber} · {item.groupKey ? groupLabel(item.groupKey) : "—"}</span>
            <Button variant="secondary" disabled={pending} onClick={()=>setBatch(rows=>rows.filter((_,i)=>i!==index))}>{m.remove}</Button>
          </li>)}</ul>}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={pending||!current||batch.length>=4999} onClick={()=>{
              if (current) { setBatch([...batch,current]);setEntry(emptyEntry); }
            }}>{m.enqueue}</Button>
            <Button disabled={pending||(!current&&!batch.length)} onClick={()=>void begin({ scope,rows:current?[...batch,current]:batch })}>{m.review}</Button>
          </div>
        </section>
        <section aria-label={m.importFile} className="space-y-3 rounded-xl border border-divider bg-surface p-4">
          <h2 className="text-lg font-semibold">{m.importFile}</h2>
          <div className="flex gap-4 text-sm underline"><a href="/templates/training-evidence.csv" download>{m.csv}</a>
            <a href="/templates/training-evidence.xlsx" download>{m.xlsx}</a></div>
          {binding && <p className="text-sm text-text-muted">{m.proofUpload}</p>}
          {!activityId && <p className="text-sm">{m.importOccurrences}</p>}
          <FormField label={m.file} hideRequirementBadge><TextInput type="file" accept=".csv,.xlsx" disabled={pending}
            onChange={event=>setFile(event.target.files?.[0])}/></FormField>
          <Button disabled={pending||!file} onClick={()=>{
            if (!file) return;
            const body=new FormData();
            for (const [key,value] of Object.entries(scope)) body.set(key,value);
            body.set("file",file);void begin(body);
          }}>{m.upload}</Button>
        </section>
      </div>}
      {preview && <section className="space-y-3" aria-label={m.preview} aria-busy={pending}>
        <h2 className="text-xl font-semibold">{m.preview}</h2>
        {!open && <Alert variant="warning">{preview.data.status==="expired"?m.expired:preview.data.status==="cancelled"?m.cancelled:m.confirmed}</Alert>}
        <DataTable caption={m.preview} rows={preview.data.items} rowKey={row=>row.rowId} columns={[
          { key:"select",header:m.select,cell:row=>selectable(row)&&<input type="checkbox" disabled={pending||!open}
            aria-label={m.select+" "+row.inputRows.join(", ")} checked={selected.includes(row.rowId)}
            onChange={event=>setSelected(ids=>event.target.checked?[...ids,row.rowId]:ids.filter(id=>id!==row.rowId))}/> },
          { key:"row",header:m.row,cell:row=>row.inputRows.join(", ") },
          { key:"student",header:m.student,cell:row=>row.input?.studentNumber ?? "—" },
          { key:"group",header:m.group,cell:row=>row.input?.groupKey ? groupLabel(row.input.groupKey) : "—" },
          ...(!activityId ? [{ key:"occurrence",header:m.occurrence,cell:(row:Row)=>row.occurrenceCode ?? row.input?.occurrenceRef ?? "—" }] : []),
          { key:"before",header:m.before,cell:row=>fmt(row.before?.rawPoints) },
          { key:"proposed",header:m.proposed,cell:row=>row.proposedValue?.kind==="status" ? m[row.proposedValue.status]
            : row.proposedValue?.kind==="unknown"?m.unknown:fmt(row.proposedPoints) },
          { key:"delta",header:m.delta,cell:row=>fmt(row.deltaPoints) },
          { key:"state",header:m.status,cell:row=><>{m[row.disposition]}{row.issues.map(problem=><p key={problem.code}>{message(problem.code,m)}</p>)}</> },
          { key:"actions",header:m.repair,cell:row=><div className="flex gap-2">
            <Button variant="secondary" disabled={pending||!open} onClick={()=>setEditor({ rowId:row.rowId,entry:fromInput(row.input,row.occurrenceCode) })}>{m.repair}</Button>
            <Button variant="secondary" disabled={pending||!open||row.disposition==="excluded"} onClick={()=>void run(async()=>{
              accept(await api.repair(preview.data.previewId,preview.etag,{ excludedRowIds:[row.rowId] }));
            })}>{m.exclude}</Button>
          </div> },
        ]}/>
        <div className="flex flex-wrap gap-2">
          {open && <><Button variant="secondary" disabled={pending} onClick={()=>setSelected(preview.data.items.filter(selectable).map(row=>row.rowId))}>{m.selectAll}</Button>
            <Button disabled={pending||!selected.length} onClick={()=>{ setConfirming(true);setAck(false); }}>{m.confirm}</Button>
            <Button variant="secondary" disabled={pending} onClick={()=>void run(async()=>{ await api.cancel(preview.data.previewId,preview.etag);setPreview(undefined); })}>{m.cancel}</Button></>}
          <Button variant="secondary" disabled={pending} onClick={()=>void run(async()=>accept(await api.get(preview.data.previewId)))}>{m.refresh}</Button>
          {!open&&<Button variant="secondary" onClick={()=>setPreview(undefined)}>{m.close}</Button>}
        </div>
      </section>}
      <section className="space-y-3" aria-label={m.records}>
        <h2 className="text-xl font-semibold">{m.records}</h2>
        <ResourceView resource={records} m={m}>{data=><>
          <DataTable caption={m.records} rows={data.items} rowKey={item=>item.recordId} empty={<EmptyState title={m.empty}/>} columns={[
            { key:"student",header:m.student,cell:item=>item.studentNumber },
            { key:"group",header:m.group,cell:item=>groupLabel(item.groupKey) },
            { key:"occurrence",header:m.occurrence,cell:item=>item.occurrenceCode ?? item.occurrenceRef ?? "—" },
            { key:"points",header:m.points,cell:item=>item.eligibility === "unavailable" ? m.held :
              item.eligibility === "ineligible" ? m.deniedFacts : item.eligibility === "not_applicable" ? m.notApplicable : fmt(item.rawPoints) },
            { key:"state",header:m.status,cell:item=>m[item.state] },
            { key:"actions",header:m.correct,cell:item=><div className="flex gap-2">
              <Button variant="secondary" disabled={pending||!!preview} onClick={()=>editRecord(item,"correct")}>{m.correct}</Button>
              <Button variant="secondary" disabled={pending||!!preview||item.state==="revoked"} onClick={()=>editRecord(item,"revoke")}>{m.revoke}</Button>
            </div> },
          ]}/>
          {data.pagination.totalPages>1 && <div className="flex items-center gap-2">
            <Button variant="secondary" aria-label={m.previousPage} disabled={page<=1} onClick={()=>setPage(page-1)}>‹</Button>
            <span>{page} / {data.pagination.totalPages}</span>
            <Button variant="secondary" aria-label={m.nextPage} disabled={page>=data.pagination.totalPages} onClick={()=>setPage(page+1)}>›</Button>
          </div>}
        </>}</ResourceView>
      </section>
    </>}</ResourceView>}
    <Dialog open={!!editor} title={editor?.rowId?m.repair:editor?.entry.action==="revoke"?m.revoke:m.correct}
      onClose={()=>{ if (!pending) { setEditor(undefined);setError(null); } }}>
      {feedback}
      {editor && <div className="space-y-3"><EntryFields entry={editor.entry} groups={groups} m={m} locale={locale} disabled={pending} binding={binding} activityId={activityId}
        set={value=>setEditor({ ...editor,entry:value })}/>
        <Button disabled={pending} onClick={saveEdit}>{m.save}</Button></div>}
    </Dialog>
    <Dialog open={confirming} title={m.confirm} onClose={()=>{ if (!pending) { setConfirming(false);setError(null); } }}>
      {feedback}
      {needsAck&&<label className="flex items-center gap-2"><input type="checkbox" checked={ack}
        onChange={event=>setAck(event.target.checked)}/>{m.acknowledge}</label>}
      <Button disabled={pending||needsAck&&!ack} onClick={()=>void confirm()}>{m.confirm}</Button>
    </Dialog>
  </Container>;
}

function AssessmentContextEditor({ scope,locale,m }:{ scope:Scope;locale:"en"|"vi";m:Copy }) {
  const copy=assessmentCopy[locale];
  const [student,setStudent]=useState("");
  const [context,setContext]=useState<{ student:string; row:AssessmentContext|null }>();
  const [facts,setFacts]=useState<Partial<AssessmentFacts>>({});
  const [reason,setReason]=useState("");
  const [pending,setPending]=useState(false);
  const [error,setError]=useState<unknown>();
  const [saved,setSaved]=useState(false);
  const attempt=useRef<{ intent:string; key:string }|undefined>(undefined);
  const selected=context?.student===student.trim() ? context : undefined;
  async function load() {
    setPending(true);setError(undefined);setSaved(false);setContext(undefined);setFacts({});setReason("");
    try {
      const id=student.trim(),row=await api.assessment(scope,id);
      setContext({student:id,row});
      if (row) setFacts({ discipline:row.discipline,disability:row.disability,suspended:row.suspended,expelled:row.expelled,handbookStatus:row.handbookStatus ?? null });
    } catch (error) { setError(error); } finally { setPending(false); }
  }
  async function save() {
    if (!selected || !completeAssessment(facts) || !reason.trim()) return;
    setPending(true);setSaved(false);setError(undefined);
    try {
      const revision=selected.row?.verifiedAt ?? null;
      const intent=JSON.stringify([selected.student,facts,reason,revision]);
      if (attempt.current?.intent!==intent) attempt.current={intent,key:crypto.randomUUID()};
      const row=await api.publishAssessment(scope,selected.student,facts,reason,revision,attempt.current.key);
      setContext({student:selected.student,row});setReason("");setSaved(true);
    } catch (error) { setError(error); } finally { setPending(false); }
  }
  return <details className="space-y-3 rounded-xl border border-divider p-4">
    <summary className="cursor-pointer font-semibold">{copy.title}</summary>
    <FormField label={m.student} hideRequirementBadge><TextInput disabled={pending} value={student} onChange={event=>setStudent(event.target.value)} /></FormField>
    <Button type="button" variant="secondary" disabled={pending || !student.trim()} onClick={()=>void load()}>{copy.load}</Button>
    {selected && (selected.row?.editable === false ? <Alert>{copy.protected}</Alert> : <fieldset className="space-y-3" disabled={pending}>
      {!selected.row && <Alert>{copy.empty}</Alert>}
      <AssessmentContextFields facts={facts} change={setFacts} locale={locale} />
      <FormField label={m.reason} hideRequirementBadge><TextInput value={reason} onChange={event=>setReason(event.target.value)} /></FormField>
      <Button type="button" disabled={!completeAssessment(facts) || !reason.trim()} onClick={()=>void save()}>{m.confirm}</Button>
    </fieldset>)}
    {saved && <Alert variant="success">{m.receipt}</Alert>}
    {!!error && <Alert variant="error">{errorMessage(error,m)}</Alert>}
  </details>;
}
