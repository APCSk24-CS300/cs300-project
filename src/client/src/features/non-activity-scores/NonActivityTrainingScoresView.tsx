"use client";

import { policyDisplay } from "@/features/participation-shared/policy-display";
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
import { nonActivityScoreApi as api, type EvidenceGroup, type EvidenceInput, type EvidenceReceipt,
  type EvidenceRecord, type EvidenceReview, type EvidenceValue, type EvidenceScope } from "./non-activity-score-api";

type Copy = (typeof evidenceMessages)[keyof typeof evidenceMessages];
type Row = EvidenceReview["data"]["items"][number];
type Entry = {
  studentNumber: string; groupKey: string; occurrenceRef?: string; sourceReference: string; occurrenceCode?: string; choice: string; points: string;
  status: "" | Extract<EvidenceValue,{ kind:"status" }>["status"];
  action: EvidenceInput["action"]; recordId?: string; expectedRevision?: number; reason: string;
};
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
  };
  return messages[code] ?? m.error;
}
const errorMessage = (error: unknown, m: Copy) => isApiError(error)
  ? message(typeof error.body.code === "string" ? error.body.code : error.code,m) : m.error;
const fromInput = (input?: EvidenceInput, occurrenceCode?: string): Entry => {
  const value=input?.value;
  return input ? { ...emptyEntry,...input,groupKey:input.groupKey ?? "",occurrenceCode,reason:input.reason ?? "",
    choice:value?.kind === "rule" ? "rule:"+value.ruleKey : value?.kind ?? "",
    points:value?.kind === "measurement" ? String(value.measurement)
      : value && "points" in value && value.points !== undefined ? String(value.points) : "",
    status:value?.kind === "status" ? value.status : "",
  } : { ...emptyEntry };
};

function toInput(entry: Entry, group?: EvidenceGroup): EvidenceInput | undefined {
  const { studentNumber,groupKey,action,recordId,expectedRevision,reason,occurrenceRef,sourceReference,choice,points,status }=entry;
  const needsSource=group?.identity==="occurrence" && action==="record" && !occurrenceRef;
  const needsReason=action!=="record" || needsSource || group?.identity==="activity_group" || group?.requiresVerificationBasis;
  if (!studentNumber.trim() || !group || needsSource && !sourceReference.trim() || needsReason && !reason.trim() ||
    action!=="record" && (!recordId || !expectedRevision)) return;
  let value: EvidenceValue | undefined;
  const whole = /^-?\d+$/.test(points.trim()) && Number.isSafeInteger(Number(points));
  if (choice.startsWith("rule:")) {
    const rule=group.rules.find(item=>item.ruleKey === choice.slice(5));
    if (!rule || rule.fixedPoints === null && !whole) return;
    value={ kind:"rule",ruleKey:rule.ruleKey,...(rule.fixedPoints === null && { points:Number(points) }) };
  } else if (choice === "points" && whole) value={ kind:"points",points:Number(points) };
  else if (choice === "measurement" && group.measurement && /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(points.trim())) {
    const measurement=Number(points);
    if (measurement<group.measurement.minimum || measurement>group.measurement.maximum) return;
    value={ kind:"measurement",measurement };
  }
  else if (choice === "unknown") value={ kind:"unknown" };
  else if (choice === "status" && status) value={ kind:"status",status };
  if (action !== "revoke" && !value) return;
  return { studentNumber:studentNumber.trim(),groupKey,action,
    ...(needsSource && { sourceReference:sourceReference.trim() }),
    ...(action==="record" && group.identity==="occurrence" && occurrenceRef && { occurrenceRef }),
    ...(action !== "record" && { recordId,expectedRevision }),
    ...(needsReason && { reason:reason.trim() }),
    ...(action !== "revoke" && { value }) };
}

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

function EntryFields({ entry, groups, m, locale, set, disabled }: {
  entry:Entry;groups:EvidenceGroup[];m:Copy;locale:string;set:(entry:Entry)=>void;disabled:boolean;
}) {
  const group=groups.find(item=>item.groupKey===entry.groupKey);
  const rule=group?.rules.find(item=>"rule:"+item.ruleKey===entry.choice);
  const change=(patch:Partial<Entry>)=>set({ ...entry,...patch });
  const existing=entry.action!=="record";
  const choices=group ? [
    ...group.rules.map(item=>({ value:"rule:"+item.ruleKey,label:policyDisplay(locale,item.display,"label",item.label)+" ("+item.ruleKey+")" })),
    ...(group.allowedPoints.length ? [{ value:"points",label:m.points }] : []),
    ...(group.measurement ? [{ value:"measurement",label:m.measurement }] : []),
    ...(group.allowedStatuses.length ? [{ value:"status",label:m.status }] : []),
    ...(group.identity==="semester_assessment" && !group.allowedStatuses.length ? [{ value:"unknown",label:m.unknown }] : []),
  ] : [];
  return <div className="grid gap-3 sm:grid-cols-2">
    <FormField label={m.student} hideRequirementBadge><TextInput value={entry.studentNumber} disabled={disabled||existing}
      onChange={event=>change({ studentNumber:event.target.value })}/></FormField>
    <Picker label={m.group} value={entry.groupKey} placeholder={m.choose} disabled={disabled||existing}
      options={groups.map(item=>({ value:item.groupKey,label:policyDisplay(locale,item.display,"label",item.awardEffect==="context"?m.status:item.groupKey) }))}
      onChange={groupKey=>change({ groupKey,choice:"",points:"",status:"",occurrenceRef:undefined,occurrenceCode:undefined,sourceReference:"" })}/>
    {group?.identity==="occurrence" && !existing && !entry.occurrenceRef && <FormField label={m.sourceReference} hint={m.sourceHint} hideRequirementBadge>
      <TextInput value={entry.sourceReference} maxLength={200} disabled={disabled}
        onChange={event=>change({ sourceReference:event.target.value,occurrenceCode:undefined })}/></FormField>}
    {(entry.occurrenceCode || entry.occurrenceRef) && <FormField label={m.occurrence} hideRequirementBadge>
      <TextInput value={entry.occurrenceCode ?? entry.occurrenceRef} readOnly/></FormField>}
    {group && entry.action!=="revoke" && <Picker label={m.choice} value={entry.choice} placeholder={m.choose} disabled={disabled}
      options={choices} onChange={choice=>change({ choice,points:"",status:"" })}/>}
    {entry.action!=="revoke" && (entry.choice==="points" || rule?.fixedPoints===null) &&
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
    {(existing || group?.identity === "activity_group" || group?.requiresVerificationBasis ||
      group?.identity === "occurrence" && !entry.occurrenceRef) &&
      <FormField label={existing ? m.reason : group?.identity === "occurrence" ? m.sourceVerification : m.attestation}
        hideRequirementBadge><TextInput value={entry.reason} disabled={disabled}
      onChange={event=>change({ reason:event.target.value })}/></FormField>}
  </div>;
}

export function NonActivityTrainingScoresView({ language, activityId }: { language?: string; activityId?: string }) {
  const locale=participationLocale(language), m=evidenceMessages[locale];
  const [facultyId,setFaculty]=useState(""), [semesterId,setSemester]=useState("");
  const [entry,setEntry]=useState<Entry>(emptyEntry), [batch,setBatch]=useState<EvidenceInput[]>([]);
  const [file,setFile]=useState<File>(), [preview,setPreview]=useState<EvidenceReview>();
  const [receipt,setReceipt]=useState<EvidenceReceipt>(), [selected,setSelected]=useState<string[]>([]);
  const [editor,setEditor]=useState<{ rowId?:string; entry:Entry }>();
  const [confirming,setConfirming]=useState(false), [ack,setAck]=useState(false), [pending,setPending]=useState(false);
  const [error,setError]=useState<{ failure: unknown } | { validation: true } | null>(null), [page,setPage]=useState(1);
  const locked=useRef(false), attempt=useRef<{ intent:string; key:string }|undefined>(undefined);
  const scope: EvidenceScope=activityId ? { kind:"additional_award",activityId } : { kind:"non_activity",facultyId,semesterId };
  const scoped=Boolean(activityId || facultyId&&semesterId);
  const faculties=useAsyncResource(api.faculties,[],!activityId);
  const semesters=useAsyncResource(()=>api.semesters(facultyId),[facultyId],Boolean(facultyId));
  const options=useAsyncResource(()=>api.options(scope),[activityId,facultyId,semesterId],scoped);
  const records=useAsyncResource(()=>api.records(scope,page),[activityId,facultyId,semesterId,page],scoped&&options.status==="success");
  const groups=options.data?.groups ?? [];
  const current=toInput(entry,groups.find(group=>group.groupKey===entry.groupKey));
  const groupLabel=(key: string) => policyDisplay(locale,groups.find(group=>group.groupKey===key)?.display,"label",key);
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
  const begin=(body:{scope:EvidenceScope;rows:EvidenceInput[]}|FormData)=>run(async()=>{
    accept(await api.create(body));setReceipt(undefined);setEditor(undefined);setBatch([]);setEntry(emptyEntry);setFile(undefined);
  });
  const changeScope=(faculty:string,semester:string)=>{
    setFaculty(faculty);setSemester(semester);setPage(1);setPreview(undefined);setReceipt(undefined);
    setEntry(emptyEntry);setBatch([]);setFile(undefined);setError(null);
  };
  const editRecord=(record:EvidenceRecord,action:"correct"|"revoke")=>{
    setEditor({ entry:fromInput({ action,studentNumber:record.studentNumber,groupKey:record.groupKey,
      recordId:record.recordId,expectedRevision:record.revision,value:record.value },record.occurrenceCode ?? record.occurrenceRef ?? undefined) });
  };
  const saveEdit=()=>{
    if (!editor) return;
    const value=toInput(editor.entry,groups.find(group=>group.groupKey===editor.entry.groupKey));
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
    setReceipt(result);setPreview(undefined);setConfirming(false);setSelected([]);records.retry();
  });

  const feedback=error && <Alert variant="error">{"validation" in error ? m.validation : errorMessage(error.failure,m)}</Alert>;
  const Container = activityId ? "section" : "main";
  return <Container lang={locale} aria-label={activityId ? m.activityTitle : undefined} className={activityId ? "space-y-6" : "space-y-6 p-4 sm:p-6"}>
    {activityId ? <h2 className="text-xl font-semibold">{m.activityTitle}</h2> : <h1 className="text-2xl font-semibold">{m.title}</h1>}
    {!activityId && <div className="grid gap-3 sm:grid-cols-2">
      <ResourceView resource={faculties} m={m}>{data=>data.items.length ?
        <Picker label={m.faculty} value={facultyId} placeholder={m.choose} disabled={pending||!!preview}
          options={data.items.map(item=>({ value:item.facultyId,label:item.name }))}
          onChange={value=>changeScope(value,"")}/> : <EmptyState title={m.empty}/>}</ResourceView>
      {facultyId && <ResourceView resource={semesters} m={m}>{data=><Picker label={m.semester} value={semesterId}
        placeholder={m.choose} disabled={pending||!!preview} options={data.items.map(item=>({ value:item.semesterId,label:item.name+" · "+item.academicYear }))}
        onChange={value=>changeScope(facultyId,value)}/>}</ResourceView>}
    </div>}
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
          <EntryFields entry={entry} groups={groups} m={m} locale={locale} set={setEntry} disabled={pending}/>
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
            { key:"points",header:m.points,cell:item=>fmt(item.rawPoints) },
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
      {editor && <div className="space-y-3"><EntryFields entry={editor.entry} groups={groups} m={m} locale={locale} disabled={pending}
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
