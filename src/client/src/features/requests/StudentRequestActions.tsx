"use client";

import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { FormField } from "@/components/ui/FormField";
import { ApiError, isApiError } from "@/libs/api-client";
import { requestsApi, type RequestDetail, type RequestReceipt } from "./requests-api";
import { requestMessages, type RequestsLocale } from "./messages";
import { workflowCopy } from "./workflow-copy";
import { useRequestCommand } from "./useRequestCommand";

type Mode = "edit"|"reply"|"withdraw";

export function StudentRequestActions({detail,locale,reload}:{detail:RequestDetail;locale:RequestsLocale;reload:()=>void}) {
  const m=requestMessages[locale],d=workflowCopy[locale];
  const [mode,setMode]=useState<Mode>();
  const [text,setText]=useState("");
  const [keep,setKeep]=useState<string[]>([]);
  const [uploaded,setUploaded]=useState<{file:File;key:string}[]>([]);
  const command=useRequestCommand<RequestReceipt>();
  const prompt=detail.prompts.find(entry=>entry.state==="outstanding");
  const evidence=detail.revisions[0]?.evidence ?? [];
  const labels={edit:d.edit,reply:d.reply,withdraw:d.withdraw};
  const allowed=(["edit","reply","withdraw"] as const).filter(action => detail.actions.includes(action));
  const blocked=command.busy || command.retryable;

  function select(value:Mode) {
    setText(value==="edit" ? detail.description : "");
    setKeep(evidence.filter(item=>item.availability==="available").map(item=>item.evidenceId));
    setUploaded([]);
    setMode(value);
  }

  async function submit() {
    if (!mode || blocked) return;
    const operation=mode;
    const handles: string[] = [];
    const result=await command.run(async key=>{
      const id=detail.request.requestId;
      if (operation==="withdraw") return requestsApi.mutate(id,"withdrawal",{confirmed:true},key,detail.request.version);
      for(const {file,key:stageKey} of uploaded.slice(handles.length)) {
        const stage=await requestsApi.stage("",file,stageKey,{operation,requestId:id,promptId:operation==="reply" ? prompt?.promptId : undefined});
        if (stage.currentState!=="staged") throw new ApiError({status:410,code:"EVIDENCE_UNAVAILABLE",message:m.staleFile});
        handles.push(stage.original.handle);
      }
      const selection={keepEvidenceIds:keep,uploadHandles:handles};
      const body=operation==="reply"
        ? {promptId:prompt!.promptId,reply:text,evidence:selection}
        : {description:text,evidence:selection,...(detail.editContextToken ? {contextToken:detail.editContextToken} : {})};
      return requestsApi.mutate(id,operation==="reply" ? "replies" : "revisions",body,key,detail.request.version);
    });
    if (result) {setMode(undefined);reload();}
  }

  async function retry() {
    if(await command.retry()){setMode(undefined);reload();}
  }

  return <section className="space-y-3">
    {detail.blockerCodes.includes("APPEAL_WINDOW_CLOSED") && <Alert variant="warning">{d.closed}</Alert>}
    {detail.blockerCodes.includes("APPEAL_WINDOW_NOT_CONFIGURED") && <Alert variant="warning">{d.unconfigured}</Alert>}
    {detail.blockerCodes.includes("SERVICE_UNAVAILABLE") && <Alert variant="warning">{d.unavailable}</Alert>}
    {detail.prompts.map(item=><article key={item.promptId} className="space-y-1 rounded-xl border border-divider p-4">
      <h3 className="font-semibold">{d.prompt}{item.askedByLabel && ` · ${item.askedByLabel}`}</h3>
      <p className="whitespace-pre-wrap">{item.note}</p>
      {item.reply && <p className="whitespace-pre-wrap">{d.reply} · {item.reply}</p>}
    </article>)}
    {detail.decision && <Alert title={d.decision}>{detail.decision.reason ?? requestStatusLabel(detail.decision.outcome,locale)}</Alert>}
    {!!allowed.length && <div className="flex flex-wrap gap-2">
      {allowed.map(action=><Button key={action} type="button" variant="outline" onClick={()=>select(action)}>{labels[action]}</Button>)}
    </div>}
    <Dialog open={!!mode} title={mode ? labels[mode] : m.details} onClose={()=>{if(!blocked)setMode(undefined);}}>
      {!!mode && <div className="space-y-4">
        {mode!=="withdraw" && <fieldset disabled={blocked} className="space-y-3">
          <FormField label={mode==="reply" ? d.reply : m.description} required hideRequirementBadge>
            <textarea rows={4} className="w-full rounded-lg border border-border p-3" value={text} onChange={e=>setText(e.target.value)} />
          </FormField>
          {evidence.filter(item=>item.availability==="available").map(item=><label key={item.evidenceId} className="flex gap-2 text-sm">
            <input type="checkbox" checked={keep.includes(item.evidenceId)} onChange={event=>setKeep(previous=>event.target.checked ?
              [...previous,item.evidenceId] : previous.filter(id=>id!==item.evidenceId))} />
            {d.keep} {item.file.fileName}
          </label>)}
          <FormField label={d.evidence} hint={m.fileHint} hideRequirementBadge>
            <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png" onChange={event=>setUploaded(
              Array.from(event.target.files ?? []).map(file=>({file,key:crypto.randomUUID()})))} />
          </FormField>
        </fieldset>}
        {!!command.error && <Alert variant="error">{command.retryable ? m.uncertain : isApiError(command.error) &&
          command.error.status===412 ? m.contextChanged : isApiError(command.error) &&
          command.error.status===410 ? m.staleFile : m.error}</Alert>}
        <div className="flex flex-wrap gap-2">
          {command.retryable ? <Button disabled={command.busy} type="button" onClick={()=>void retry()}>{m.retry}</Button> :
            <Button type="button" disabled={command.busy || (mode!=="withdraw" && (!text.trim() ||
              (!keep.length && !uploaded.length)))} onClick={()=>void submit()}>{mode==="withdraw" ? d.withdraw : m.confirm}</Button>}
          <Button type="button" disabled={blocked} variant="outline" onClick={()=>setMode(undefined)}>{m.back}</Button>
          {!blocked && isApiError(command.error) && command.error.status===412 &&
            <Button type="button" variant="outline" onClick={()=>{setMode(undefined);reload();}}>{m.retry}</Button>}
        </div>
      </div>}
    </Dialog>
  </section>;
}

function requestStatusLabel(outcome: "approved"|"rejected",locale: RequestsLocale) {
  return outcome==="approved" ? (locale==="vi" ? "Đã chấp thuận" : "Approved") :
    (locale==="vi" ? "Đã từ chối" : "Rejected");
}
